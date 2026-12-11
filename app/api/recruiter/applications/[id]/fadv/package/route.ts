import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { zipSync } from 'fflate';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import {
  buildFadvPackagePdfData,
  buildFadvPackageZipEntryName,
  cleanupExpiredFadvPackages,
  FADV_PACKAGE_BUCKET,
  FADV_PACKAGE_SIGNED_URL_TTL_SECONDS,
  generateFadvApplicationPdf,
  getRequiredFadvPackageFileLabel,
  isStatusAllowedForFadvPackage,
  sanitizeReferenceForFilename,
  type FadvPackageSourceFileKind,
} from '@/lib/recruiting/fadv-package';

interface ApplicationFileRecord {
  id: string;
  file_kind: string;
  original_filename: string;
  mime_type: string;
  storage_path: string;
  uploaded_at: string;
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiRole(['recruiter', 'admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid application ID.' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database admin client unavailable.' }, { status: 503 });
  }

  const { data: allowed } = await admin.rpc('check_rate_limit', {
    p_key: `fadv_package:${session.userId}`,
    p_max: 10,
    p_window_seconds: 3600,
  });
  if (allowed === false) {
    return NextResponse.json(
      {
        error:
          'Too many First Advantage package preparation requests. Please wait and try again.',
      },
      { status: 429 }
    );
  }

  // Query only approved application fields (strictly exclude qualification_flags, notes, demographics, etc.)
  const { data: appRow, error: appErr } = await admin
    .from('applications')
    .select(
      'id, reference_number, status, submitted_at, applicant_name, preferred_name, email, mobile_phone, city, state, zip, age_21_confirmed, age_18_confirmed, is_flex, flex_preferred_terminal, flex_days_available, flex_preferred_hours, flex_restrictions, fedex_id_status, fedex_id_number, answers, jobs(title, days_schedule, terminal_location), terminals(name, city, state)'
    )
    .eq('id', id)
    .maybeSingle();

  if (appErr) {
    return NextResponse.json({ error: 'Unable to load application.' }, { status: 500 });
  }
  if (!appRow) {
    return NextResponse.json({ error: 'Application not found.' }, { status: 404 });
  }

  if (!isStatusAllowedForFadvPackage(appRow.status)) {
    return NextResponse.json(
      {
        error:
          'First Advantage package can only be prepared when application status is Qualified for First Advantage, First Advantage Initiated, First Advantage In Progress, First Advantage Completed / FedEx Approval Confirmed, or Ready for Hiring.',
      },
      { status: 409 }
    );
  }

  // Delete expired package objects (> 1 hour) before creating a new package
  await cleanupExpiredFadvPackages(admin);

  const [
    { data: submissionRow, error: subErr },
    { data: fileRows, error: fileErr },
    { data: uploadSettings, error: settingsErr },
  ] = await Promise.all([
    admin
      .from('application_submissions')
      .select('job_title_snapshot, certification_text, typed_signature, signed_at')
      .eq('application_id', id)
      .maybeSingle(),
    admin
      .from('application_files')
      .select('id, file_kind, original_filename, mime_type, storage_path, uploaded_at')
      .eq('application_id', id)
      .order('uploaded_at', { ascending: false }),
    admin
      .from('settings')
      .select('key, value, verified')
      .in('key', ['cdl_upload_enabled', 'dot_medical_upload_enabled']),
  ]);

  if (subErr || fileErr || settingsErr) {
    return NextResponse.json(
      { error: 'Unable to load application submission, documents, or upload settings.' },
      { status: 500 }
    );
  }

  let cdlUploadEnabled = false;
  let dotMedicalUploadEnabled = false;
  for (const row of uploadSettings ?? []) {
    const val = (row.value ?? {}) as Record<string, unknown>;
    if (row.key === 'cdl_upload_enabled') {
      cdlUploadEnabled = Boolean(val.enabled === true && row.verified);
    }
    if (row.key === 'dot_medical_upload_enabled') {
      dotMedicalUploadEnabled = Boolean(val.enabled === true && row.verified);
    }
  }

  const latestByKind: Partial<Record<FadvPackageSourceFileKind, ApplicationFileRecord>> = {};
  for (const row of (fileRows ?? []) as ApplicationFileRecord[]) {
    const k = row.file_kind;
    if (
      (k === 'resume' || k === 'cdl_front' || k === 'cdl_back' || k === 'dot_medical_card') &&
      !latestByKind[k]
    ) {
      latestByKind[k] = row;
    }
  }

  const requiredKinds: FadvPackageSourceFileKind[] = [];
  if (cdlUploadEnabled) {
    requiredKinds.push('cdl_front', 'cdl_back');
  }
  if (dotMedicalUploadEnabled) {
    requiredKinds.push('dot_medical_card');
  }

  const missingRequiredLabels: string[] = [];
  for (const reqKind of requiredKinds) {
    if (!latestByKind[reqKind]) {
      missingRequiredLabels.push(getRequiredFadvPackageFileLabel(reqKind));
    }
  }

  if (missingRequiredLabels.length > 0) {
    return NextResponse.json(
      {
        error: `Cannot prepare First Advantage package because required file(s) are missing: ${missingRequiredLabels.join(', ')}.`,
        missingFiles: missingRequiredLabels,
      },
      { status: 409 }
    );
  }

  // Watermarking the First Advantage vendor package is a client decision; left unwatermarked here.
  // Download available files from private 'applicant-files' bucket (preserving original bytes)
  const orderedKinds: FadvPackageSourceFileKind[] = [
    'resume',
    'cdl_front',
    'cdl_back',
    'dot_medical_card',
  ];
  const downloadedFiles: Array<{
    kind: FadvPackageSourceFileKind;
    entryName: string;
    bytes: Uint8Array;
  }> = [];

  for (const kind of orderedKinds) {
    const fileRow = latestByKind[kind];
    if (!fileRow) continue;

    const { data: blob, error: dlErr } = await admin.storage
      .from('applicant-files')
      .download(fileRow.storage_path);

    if (dlErr || !blob) {
      if (requiredKinds.includes(kind)) {
        const label = getRequiredFadvPackageFileLabel(kind);
        return NextResponse.json(
          {
            error: `Required file (${label}) could not be retrieved from private storage.`,
            missingFiles: [label],
          },
          { status: 409 }
        );
      }
      // Optional resume failed to retrieve from storage -> fail clearly
      return NextResponse.json(
        { error: 'Unable to retrieve optional resume file from private storage.' },
        { status: 500 }
      );
    }

    const bytes = new Uint8Array(await blob.arrayBuffer());
    const entryName = buildFadvPackageZipEntryName(
      kind,
      appRow.reference_number,
      fileRow.original_filename,
      fileRow.mime_type
    );
    downloadedFiles.push({ kind, entryName, bytes });
  }

  const jobObj = Array.isArray(appRow.jobs) ? appRow.jobs[0] : appRow.jobs;
  const termObj = Array.isArray(appRow.terminals) ? appRow.terminals[0] : appRow.terminals;
  const openingTitle = jobObj?.title
    ? `${jobObj.title}${jobObj.days_schedule ? ` (${jobObj.days_schedule})` : ''}`
    : submissionRow?.job_title_snapshot || 'Unassigned Opening';
  const terminalLabel = termObj?.name
    ? `${termObj.name} (${termObj.city}, ${termObj.state})`
    : jobObj?.terminal_location || 'Multi-Terminal / Flex';

  const pdfData = buildFadvPackagePdfData({
    application: appRow,
    submission: submissionRow,
    openingTitle,
    terminalLabel,
  });
  const applicationPdfBytes = await generateFadvApplicationPdf(pdfData);
  const pdfEntryName = buildFadvPackageZipEntryName('application_pdf', appRow.reference_number);

  const zipEntries: Record<string, Uint8Array> = {
    [pdfEntryName]: applicationPdfBytes,
  };
  const includedFiles: Array<{ name: string; kind: string }> = [
    { name: pdfEntryName, kind: 'application_pdf' },
  ];

  for (const file of downloadedFiles) {
    zipEntries[file.entryName] = file.bytes;
    includedFiles.push({ name: file.entryName, kind: file.kind });
  }

  const zipBytes = zipSync(zipEntries);
  const storagePath = `${id}/${Date.now()}.zip`;

  const { error: uploadErr } = await admin.storage
    .from(FADV_PACKAGE_BUCKET)
    .upload(storagePath, zipBytes, {
      contentType: 'application/zip',
      upsert: false,
    });

  if (uploadErr) {
    return NextResponse.json(
      { error: uploadErr.message || 'Unable to store First Advantage package.' },
      { status: 500 }
    );
  }

  const safeRef = sanitizeReferenceForFilename(appRow.reference_number);
  const { data: signed, error: signErr } = await admin.storage
    .from(FADV_PACKAGE_BUCKET)
    .createSignedUrl(storagePath, FADV_PACKAGE_SIGNED_URL_TTL_SECONDS, {
      download: `First_Advantage_Package_${safeRef}.zip`,
    });

  if (signErr || !signed?.signedUrl) {
    return NextResponse.json(
      { error: signErr?.message || 'Unable to generate temporary download link.' },
      { status: 500 }
    );
  }

  const preparedAt = new Date().toISOString();
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'fadv_package_prepared',
    entityType: 'applications',
    entityId: id,
    metadata: {
      applicationId: id,
      referenceNumber: appRow.reference_number,
      preparedAt,
      expiresInSeconds: FADV_PACKAGE_SIGNED_URL_TTL_SECONDS,
      files: includedFiles,
    },
    ip,
  });

  return NextResponse.json({
    ok: true,
    url: signed.signedUrl,
    expiresInSeconds: FADV_PACKAGE_SIGNED_URL_TTL_SECONDS,
    files: includedFiles.map((f) => f.name),
  });
}
