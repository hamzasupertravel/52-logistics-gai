import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { APPROVAL_STATUS_VALUES, findForbiddenLocationField } from '@/lib/admin/validation';
import { renderAndSendTemplateEmail } from '@/lib/email/mailer';
import { EMAIL_TEMPLATE_CATALOG } from '@/lib/email/templates';
import { getSiteUrl } from '@/lib/env';

const handbookPatchSchema = z.object({
  id: z.string().uuid(),
  versionLabel: z.string().trim().min(1).max(60).optional(),
  title: z.string().trim().min(3).max(180).optional(),
  effectiveDate: z.string().trim().optional().nullable(),
  changeSummary: z.string().trim().max(2000).optional(),
  contentMarkdown: z.string().trim().max(80_000).optional(),
  acknowledgementStatement: z.string().trim().min(10).max(1000).optional(),
  approvalState: z.enum(APPROVAL_STATUS_VALUES),
  setAsCurrent: z.boolean().default(false),
  notifyDrivers: z.boolean().default(false),
});

type ApprovalState = (typeof APPROVAL_STATUS_VALUES)[number];

function parseApprovalState(raw: string): ApprovalState {
  return (APPROVAL_STATUS_VALUES as readonly string[]).includes(raw)
    ? (raw as ApprovalState)
    : 'draft';
}

export async function POST(request: NextRequest) {
  const guard = await requireApiRole(['admin', 'content_manager']);
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const contentType = request.headers.get('content-type') || '';
  let versionLabel = '';
  let title = '';
  let effectiveDate: string | null = null;
  let changeSummary = '';
  let contentMarkdown = '';
  let acknowledgementStatement = '';
  let approvalState: ApprovalState = 'draft';
  let setAsCurrent = false;
  let pdfFile: File | null = null;

  if (contentType.includes('multipart/form-data')) {
    const formData = await request.formData();
    versionLabel = String(formData.get('versionLabel') || '').trim();
    title = String(formData.get('title') || '').trim();
    effectiveDate = String(formData.get('effectiveDate') || '').trim() || null;
    changeSummary = String(formData.get('changeSummary') || '').trim();
    contentMarkdown = String(formData.get('contentMarkdown') || '').trim();
    acknowledgementStatement = String(formData.get('acknowledgementStatement') || '').trim();
    approvalState = parseApprovalState(String(formData.get('approvalState') || 'draft'));
    setAsCurrent = formData.get('setAsCurrent') === 'true';
    const fileEntry = formData.get('file');
    if (fileEntry instanceof File && fileEntry.size > 0) {
      pdfFile = fileEntry;
    }
  } else {
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }
    versionLabel = String(body.versionLabel || '').trim();
    title = String(body.title || '').trim();
    effectiveDate = body.effectiveDate ? String(body.effectiveDate).trim() : null;
    changeSummary = String(body.changeSummary || '').trim();
    contentMarkdown = String(body.contentMarkdown || '').trim();
    acknowledgementStatement = String(body.acknowledgementStatement || '').trim();
    approvalState = parseApprovalState(String(body.approvalState || 'draft'));
    setAsCurrent = Boolean(body.setAsCurrent);
  }

  if (!versionLabel || !title || !acknowledgementStatement) {
    return NextResponse.json(
      { error: 'Version label, title, and acknowledgement statement are required.' },
      { status: 400 }
    );
  }

  const forbidden = findForbiddenLocationField({
    title,
    changeSummary,
    contentMarkdown,
    acknowledgementStatement,
  });
  if (forbidden) {
    return NextResponse.json({ error: forbidden }, { status: 400 });
  }

  if ((approvalState === 'approved' || setAsCurrent) && session.role !== 'admin') {
    return NextResponse.json(
      { error: 'Only an Administrator may approve or activate the current Driver Handbook.' },
      { status: 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  let pdfStoragePath: string | null = null;
  if (pdfFile) {
    if (pdfFile.type !== 'application/pdf') {
      return NextResponse.json({ error: 'Handbook upload must be a PDF file.' }, { status: 400 });
    }
    if (pdfFile.size > 26_214_400) {
      return NextResponse.json({ error: 'Handbook PDF exceeds 25 MB limit.' }, { status: 400 });
    }
    const bytes = new Uint8Array(await pdfFile.arrayBuffer());
    const safeLabel = versionLabel.toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
    const storagePath = `handbook/${Date.now()}-${safeLabel}.pdf`;
    const { error: uploadErr } = await admin.storage
      .from('portal-documents')
      .upload(storagePath, bytes, { contentType: 'application/pdf', upsert: false });

    if (uploadErr) {
      return NextResponse.json({ error: uploadErr.message }, { status: 500 });
    }
    pdfStoragePath = storagePath;
  }

  if (setAsCurrent) {
    await admin.from('handbook_versions').update({ is_current: false }).eq('is_current', true);
  }

  const { data: created, error } = await admin
    .from('handbook_versions')
    .insert({
      version_label: versionLabel,
      title,
      effective_date: effectiveDate,
      change_summary: changeSummary,
      content_markdown: contentMarkdown,
      pdf_storage_path: pdfStoragePath,
      approval_state: approvalState,
      is_current: setAsCurrent,
      acknowledgement_statement: acknowledgementStatement,
      created_by: session.userId,
      approved_by: approvalState === 'approved' ? session.userId : null,
      approved_at: approvalState === 'approved' ? new Date().toISOString() : null,
    })
    .select('*')
    .single();

  if (error || !created) {
    return NextResponse.json({ error: error?.message || 'Unable to create handbook version.' }, { status: 500 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_handbook_version_created',
    entityType: 'handbook_versions',
    entityId: created.id,
    metadata: {
      versionLabel: created.version_label,
      approvalState: created.approval_state,
      isCurrent: created.is_current,
      hasPdf: Boolean(created.pdf_storage_path),
    },
    ip,
  });

  return NextResponse.json({ ok: true, handbook: created });
}

export async function PATCH(request: NextRequest) {
  const guard = await requireApiRole(['admin', 'content_manager']);
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = handbookPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid handbook update payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const forbidden = findForbiddenLocationField({
    title: d.title,
    changeSummary: d.changeSummary,
    contentMarkdown: d.contentMarkdown,
    acknowledgementStatement: d.acknowledgementStatement,
  });
  if (forbidden) {
    return NextResponse.json({ error: forbidden }, { status: 400 });
  }

  if ((d.approvalState === 'approved' || d.setAsCurrent || d.notifyDrivers) && session.role !== 'admin') {
    return NextResponse.json(
      { error: 'Only an Administrator may approve, activate, or issue handbook acknowledgement notices.' },
      { status: 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  if (d.setAsCurrent) {
    await admin
      .from('handbook_versions')
      .update({ is_current: false })
      .neq('id', d.id);
  }

  const updateFields: Record<string, unknown> = {
    approval_state: d.approvalState,
  };
  if (d.versionLabel !== undefined) updateFields.version_label = d.versionLabel;
  if (d.title !== undefined) updateFields.title = d.title;
  if (d.effectiveDate !== undefined) updateFields.effective_date = d.effectiveDate || null;
  if (d.changeSummary !== undefined) updateFields.change_summary = d.changeSummary;
  if (d.contentMarkdown !== undefined) updateFields.content_markdown = d.contentMarkdown;
  if (d.acknowledgementStatement !== undefined) {
    updateFields.acknowledgement_statement = d.acknowledgementStatement;
  }
  if (d.setAsCurrent) updateFields.is_current = true;
  if (d.approvalState === 'approved') {
    updateFields.approved_by = session.userId;
    updateFields.approved_at = new Date().toISOString();
  }

  const { data: updated, error } = await admin
    .from('handbook_versions')
    .update(updateFields)
    .eq('id', d.id)
    .select('*')
    .single();

  if (error || !updated) {
    return NextResponse.json({ error: error?.message || 'Unable to update handbook version.' }, { status: 500 });
  }

  let notifiedCount = 0;
  if (d.notifyDrivers && updated.approval_state === 'approved') {
    const { data: drivers } = await admin
      .from('drivers')
      .select('id, disabled_at, profiles(email, account_status)')
      .is('disabled_at', null);

    const tpl = EMAIL_TEMPLATE_CATALOG.find((t) => t.event_key === 'acknowledgement_assigned')!;
    const portalUrl = `${getSiteUrl()}/portal/handbook`;

    for (const dr of drivers ?? []) {
      const pRaw = dr.profiles as unknown as
        | { email?: string; account_status?: string }
        | Array<{ email?: string; account_status?: string }>
        | null;
      const prof = Array.isArray(pRaw) ? pRaw[0] : pRaw;
      if (!prof?.email || prof.account_status !== 'active') continue;
      await renderAndSendTemplateEmail({
        eventKey: 'acknowledgement_assigned',
        to: prof.email,
        recipientRef: dr.id,
        fallbackSubject: tpl.defaultSubject,
        fallbackBody: tpl.defaultBody,
        variables: {
          item_title: updated.title,
          version_label: updated.version_label,
          deadline: updated.effective_date || '14 days',
          portal_url: portalUrl,
          support_email: 'office@52logisticsinc.com',
        },
      });
      notifiedCount += 1;
    }
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_handbook_version_updated',
    entityType: 'handbook_versions',
    entityId: updated.id,
    metadata: {
      versionLabel: updated.version_label,
      approvalState: updated.approval_state,
      isCurrent: updated.is_current,
      notifiedCount,
    },
    ip,
  });

  return NextResponse.json({ ok: true, handbook: updated, notifiedCount });
}
