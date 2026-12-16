import { NextRequest, NextResponse } from 'next/server';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { APPLICATION_STATUS_LABELS, type ApplicationStatus } from '@/lib/domain/rules';
import {
  formatHowHeardDisplay,
  HOW_HEARD_LABELS,
  isValidApplicationStatus,
  sanitizeCsvCell,
  type AllHowHeardOption,
} from '@/lib/recruiting/validation';
import { recordAuditEvent } from '@/lib/audit';
import { buildWatermarkText, watermarkPdf } from '@/lib/security/watermark';
import { formatExportUtcFilenameTimestamp } from '@/lib/security/watermark-text';

export async function GET(request: NextRequest) {
  const guard = await requireApiRole(['recruiter', 'admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database admin client unavailable.' }, { status: 503 });
  }

  const url = request.nextUrl;
  const format = url.searchParams.get('format') === 'pdf' ? 'pdf' : 'csv';
  const statusFilter = url.searchParams.get('status') || '';
  const jobId = url.searchParams.get('jobId') || '';
  const terminalId = url.searchParams.get('terminalId') || '';
  const q = (url.searchParams.get('q') || '').trim();
  const from = url.searchParams.get('from') || '';
  const to = url.searchParams.get('to') || '';

  // Strictly select approved recruiting fields ONLY — NEVER query voluntary_demographics, notes, tokens, or file URLs
  let query = admin
    .from('applications')
    .select(
      'id, reference_number, applicant_name, preferred_name, email, mobile_phone, city, state, zip, answers, status, submitted_at, created_at, qualification_flags, has_missing_items, is_flex, terminal_id, jobs(title, days_schedule), terminals(name, code), fadv_handoffs(handoff_status, external_case_id), assigned:profiles!applications_assigned_recruiter_id_fkey(full_name)'
    )
    .order('created_at', { ascending: false })
    .limit(500);

  if (statusFilter && isValidApplicationStatus(statusFilter)) {
    query = query.eq('status', statusFilter);
  }
  if (jobId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(jobId)) {
    query = query.eq('job_id', jobId);
  }
  if (terminalId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(terminalId)) {
    query = query.eq('terminal_id', terminalId);
  }
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
    query = query.gte('created_at', `${from}T00:00:00.000Z`);
  }
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
    query = query.lte('created_at', `${to}T23:59:59.999Z`);
  }
  if (q) {
    const safeQ = q.replace(/[%_,().*\\]/g, ' ').trim();
    if (safeQ) {
      query = query.or(
        `reference_number.ilike.%${safeQ}%,applicant_name.ilike.%${safeQ}%,email.ilike.%${safeQ}%`
      );
    }
  }

  const { data: rows, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message || 'Export query failed.' }, { status: 500 });
  }

  interface ExportRow {
    reference_number: string;
    applicant_name: string;
    preferred_name: string;
    email: string;
    mobile_phone: string;
    city: string;
    state: string;
    zip: string;
    answers: Record<string, unknown> | null;
    status: ApplicationStatus;
    submitted_at: string | null;
    created_at: string;
    qualification_flags: unknown;
    has_missing_items: boolean;
    is_flex?: boolean;
    jobs: { title?: string; days_schedule?: string } | { title?: string; days_schedule?: string }[] | null;
    terminals: { name?: string; code?: string } | { name?: string; code?: string }[] | null;
    fadv_handoffs:
      | { handoff_status?: string; external_case_id?: string | null }
      | { handoff_status?: string; external_case_id?: string | null }[]
      | null;
    assigned: { full_name?: string } | { full_name?: string }[] | null;
  }

  const normalizedRows = ((rows ?? []) as unknown as ExportRow[]).map((r) => {
    const jobObj = Array.isArray(r.jobs) ? r.jobs[0] : r.jobs;
    const termObj = Array.isArray(r.terminals) ? r.terminals[0] : r.terminals;
    const fadvObj = Array.isArray(r.fadv_handoffs) ? r.fadv_handoffs[0] : r.fadv_handoffs;
    const assignedObj = Array.isArray(r.assigned) ? r.assigned[0] : r.assigned;
    const ans = (r.answers ?? {}) as Record<string, unknown>;
    const howHeardRaw = String(ans.howHeard || '');
    const howHeardLabel =
      howHeardRaw && (howHeardRaw as AllHowHeardOption) in HOW_HEARD_LABELS
        ? HOW_HEARD_LABELS[howHeardRaw as AllHowHeardOption]
        : howHeardRaw;
    const howHeardPdf = formatHowHeardDisplay(ans.howHeard, ans.howHeardDetail);
    const flags = Array.isArray(r.qualification_flags)
      ? r.qualification_flags.map((f) => String((f as Record<string, unknown>)?.code || '')).filter(Boolean)
      : [];

    return {
      referenceNumber: r.reference_number,
      opening: jobObj?.title ? `${jobObj.title} (${jobObj.days_schedule || ''})` : 'Unassigned',
      terminal: termObj?.name ? `${termObj.name} (${termObj.code || ''})` : r.is_flex ? 'Flex (No Assigned Terminal)' : 'Unassigned',
      applicantName: r.applicant_name || 'Draft',
      preferredName: r.preferred_name || '',
      email: r.email || '',
      mobilePhone: r.mobile_phone || '',
      streetAddress: String(ans.streetAddress || ''),
      location: [r.city, r.state, r.zip].filter(Boolean).join(', '),
      cdlExpiration: String(ans.cdlExpiration || ''),
      totalTractorTrailerYears:
        ans.totalTractorTrailerYears != null ? String(ans.totalTractorTrailerYears) : '',
      tractorTrailerYearsLast3:
        ans.tractorTrailerYearsLast3 != null ? String(ans.tractorTrailerYearsLast3) : '',
      tractorTrailerYearsLast10:
        ans.tractorTrailerYearsLast10 != null ? String(ans.tractorTrailerYearsLast10) : '',
      doublesTriplesYears:
        ans.doublesTriplesYears != null ? String(ans.doublesTriplesYears) : '',
      doublesTriplesEndorsement:
        ans.doublesTriplesEndorsement === 'yes'
          ? 'Yes'
          : ans.doublesTriplesEndorsement === 'no'
            ? 'No'
            : '',
      tractorTrailer2of3: String(ans.tractorTrailer2of3 || ''),
      tractorTrailer5of10: String(ans.tractorTrailer5of10 || ''),
      howHeard: howHeardLabel,
      howHeardDetail: String(ans.howHeardDetail || ''),
      howHeardPdf,
      status: APPLICATION_STATUS_LABELS[r.status] || r.status,
      submittedAt: r.submitted_at ? r.submitted_at.slice(0, 10) : 'Draft',
      assignedRecruiter: assignedObj?.full_name || 'Unassigned',
      missingItemsFlag: r.has_missing_items ? 'Yes' : 'No',
      qualificationFlags: flags.join('; ') || 'None',
      fadvStatus: fadvObj?.handoff_status || 'not_started',
      fadvCaseId: fadvObj?.external_case_id || '',
    };
  });

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const stamp = formatExportUtcFilenameTimestamp();
  const auditFilters = {
    status: statusFilter || 'all',
    jobId: jobId || 'all',
    terminalId: terminalId || 'all',
    hasSearchQuery: Boolean(q),
    from: from || null,
    to: to || null,
  };

  if (format === 'csv') {
    const headers = [
      'Reference Number',
      'Opening',
      'Terminal',
      'Applicant Name',
      'Preferred Name',
      'Email',
      'Mobile Phone',
      'Street Address',
      'City / State / ZIP',
      'CDL Expiration',
      'Total Tractor-Trailer Yrs',
      'Tractor-Trailer Yrs (Last 3 Yrs)',
      'Tractor-Trailer Yrs (Last 10 Yrs)',
      'Doubles/Triples Yrs',
      'Doubles/Triples (T) Endorsement',
      'Tractor-Trailer 2+ Yrs (Last 3 Yrs)',
      'Tractor-Trailer 5+ Yrs (Last 10 Yrs)',
      'How Heard',
      'How Heard Detail',
      'Application Status',
      'Submitted Date',
      'Assigned Recruiter',
      'Missing Items Flagged',
      'Qualification Review Flags',
      'First Advantage Handoff Status',
      'First Advantage External Case ID',
    ];

    const lines = [
      headers.map(sanitizeCsvCell).join(','),
      ...normalizedRows.map((row) =>
        [
          row.referenceNumber,
          row.opening,
          row.terminal,
          row.applicantName,
          row.preferredName,
          row.email,
          row.mobilePhone,
          row.streetAddress,
          row.location,
          row.cdlExpiration,
          row.totalTractorTrailerYears,
          row.tractorTrailerYearsLast3,
          row.tractorTrailerYearsLast10,
          row.doublesTriplesYears,
          row.doublesTriplesEndorsement,
          row.tractorTrailer2of3,
          row.tractorTrailer5of10,
          row.howHeard,
          row.howHeardDetail,
          row.status,
          row.submittedAt,
          row.assignedRecruiter,
          row.missingItemsFlag,
          row.qualificationFlags,
          row.fadvStatus,
          row.fadvCaseId,
        ]
          .map(sanitizeCsvCell)
          .join(',')
      ),
    ];

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'recruiter_exported_applications',
      entityType: 'applications',
      metadata: {
        format,
        rowCount: normalizedRows.length,
        filters: auditFilters,
        excludedVoluntaryDemographics: true,
      },
      ip,
    });

    return new NextResponse(lines.join('\r\n'), {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="52logistics-applications-${stamp}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  // Generate clean audited PDF report using pdf-lib
  const pdfDoc = await PDFDocument.create();
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

  let page = pdfDoc.addPage([792, 612]); // Landscape US Letter
  const marginX = 36;
  let y = 570;

  const drawHeader = () => {
    page.drawText('52 Logistics, Inc. — Approved Recruiting Applications Export', {
      x: marginX,
      y,
      size: 13,
      font: fontBold,
      color: rgb(0.125, 0.047, 0.471),
    });
    y -= 16;
    page.drawText(
      `Generated ${new Date().toISOString()} by ${session.email} | Rows: ${normalizedRows.length} | Voluntary demographics excluded`,
      {
        x: marginX,
        y,
        size: 8.5,
        font: fontRegular,
        color: rgb(0.36, 0.35, 0.43),
      }
    );
    y -= 20;

    page.drawText('Reference', { x: marginX, y, size: 8.5, font: fontBold });
    page.drawText('Applicant', { x: marginX + 86, y, size: 8.5, font: fontBold });
    page.drawText('Opening', { x: marginX + 206, y, size: 8.5, font: fontBold });
    page.drawText('How Heard', { x: marginX + 356, y, size: 8.5, font: fontBold });
    page.drawText('Status', { x: marginX + 492, y, size: 8.5, font: fontBold });
    page.drawText('First Advantage', { x: marginX + 595, y, size: 8.5, font: fontBold });
    page.drawText('Submitted', { x: marginX + 680, y, size: 8.5, font: fontBold });
    y -= 10;
  };

  drawHeader();

  if (normalizedRows.length === 0) {
    page.drawText('No applications matched the selected export filters.', {
      x: marginX,
      y: y - 14,
      size: 10,
      font: fontRegular,
    });
  }

  for (const row of normalizedRows) {
    if (y < 54) {
      page = pdfDoc.addPage([792, 612]);
      y = 570;
      drawHeader();
    }
    const clean = (s: string, max: number) =>
      s.replace(/[^\x20-\x7E]/g, ' ').slice(0, max);

    page.drawText(clean(row.referenceNumber, 16), { x: marginX, y, size: 7.5, font: fontRegular });
    page.drawText(clean(row.applicantName, 22), { x: marginX + 86, y, size: 7.5, font: fontRegular });
    page.drawText(clean(row.opening, 28), { x: marginX + 206, y, size: 7.5, font: fontRegular });
    page.drawText(clean(row.howHeardPdf, 26), { x: marginX + 356, y, size: 7.5, font: fontRegular });
    page.drawText(clean(row.status, 18), { x: marginX + 492, y, size: 7.5, font: fontRegular });
    page.drawText(clean(row.fadvStatus, 16), { x: marginX + 595, y, size: 7.5, font: fontRegular });
    page.drawText(clean(row.submittedAt, 12), { x: marginX + 680, y, size: 7.5, font: fontRegular });
    y -= 10;

    const expSummary = row.totalTractorTrailerYears
      ? `Total ${row.totalTractorTrailerYears}y / 3y ${row.tractorTrailerYearsLast3 || '0'}y / 10y ${row.tractorTrailerYearsLast10 || '0'}y / Dbl ${row.doublesTriplesYears || '0'}y / T ${row.doublesTriplesEndorsement || 'N/A'}`
      : `2-in-3: ${row.tractorTrailer2of3 || 'N/A'} / 5-in-10: ${row.tractorTrailer5of10 || 'N/A'}`;
    page.drawText(clean(`Exp: ${expSummary} | Flags: ${row.qualificationFlags}`, 130), {
      x: marginX + 10,
      y,
      size: 6.8,
      font: fontRegular,
      color: rgb(0.36, 0.35, 0.43),
    });
    y -= 14;
  }

  const rawPdfBytes = await pdfDoc.save();
  const watermarkText = buildWatermarkText({
    fullName: session.fullName || session.preferredName,
    email: session.email,
    userId: session.userId,
  });

  let pdfBytes: Uint8Array;
  try {
    pdfBytes = await watermarkPdf(rawPdfBytes, watermarkText);
  } catch {
    return NextResponse.json(
      { error: 'Unable to watermark PDF export.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'recruiter_exported_applications',
    entityType: 'applications',
    metadata: {
      format,
      rowCount: normalizedRows.length,
      filters: auditFilters,
      excludedVoluntaryDemographics: true,
      watermarked: true,
    },
    ip,
  });

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="52logistics-applications-${stamp}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
}
