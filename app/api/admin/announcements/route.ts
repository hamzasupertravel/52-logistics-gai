import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { adminAnnouncementSchema, findForbiddenLocationField } from '@/lib/admin/validation';
import { renderAndSendTemplateEmail } from '@/lib/email/mailer';
import { EMAIL_TEMPLATE_CATALOG } from '@/lib/email/templates';
import { getSiteUrl } from '@/lib/env';
import { validateTerminalIdsExist } from '@/lib/admin/terminals';
import { terminalApplies } from '@/lib/domain/terminals';

async function parseAnnouncementRequest(request: NextRequest): Promise<{
  payload: Record<string, unknown>;
  attachment: File | null;
}> {
  const contentType = request.headers.get('content-type') || '';
  if (contentType.includes('multipart/form-data')) {
    const fd = await request.formData();
    const fileEntry = fd.get('attachment');
    let terminalIds: unknown = [];
    const rawTerminalIds = fd.get('terminalIds');
    if (typeof rawTerminalIds === 'string' && rawTerminalIds.trim()) {
      terminalIds = JSON.parse(rawTerminalIds);
    } else {
      const multi = fd.getAll('terminalIds').filter((v): v is string => typeof v === 'string' && v.length > 0);
      if (multi.length > 0) terminalIds = multi;
    }
    return {
      payload: {
        id: fd.get('id') ? String(fd.get('id')) : undefined,
        title: String(fd.get('title') || ''),
        category: String(fd.get('category') || 'company'),
        priority: String(fd.get('priority') || 'normal'),
        audience: String(fd.get('audience') || 'all_drivers'),
        sourceAttribution: String(fd.get('sourceAttribution') || '52 Logistics, Inc.'),
        sourceDate: fd.get('sourceDate') ? String(fd.get('sourceDate')) : null,
        summary: String(fd.get('summary') || ''),
        contentMarkdown: String(fd.get('contentMarkdown') || ''),
        requiresAcknowledgement: fd.get('requiresAcknowledgement') === 'true',
        acknowledgementStatement: String(fd.get('acknowledgementStatement') || ''),
        deadlineAt: fd.get('deadlineAt') ? String(fd.get('deadlineAt')) : null,
        publishAt: fd.get('publishAt') ? String(fd.get('publishAt')) : null,
        expireAt: fd.get('expireAt') ? String(fd.get('expireAt')) : null,
        status: String(fd.get('status') || 'draft'),
        bumpMaterialVersion: fd.get('bumpMaterialVersion') === 'true',
        terminalIds,
      },
      attachment: fileEntry instanceof File && fileEntry.size > 0 ? fileEntry : null,
    };
  }
  return {
    payload: (await request.json()) as Record<string, unknown>,
    attachment: null,
  };
}

async function saveAnnouncement(request: NextRequest, isCreate: boolean) {
  const guard = await requireApiRole(['admin', 'content_manager']);
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let rawPayload: Record<string, unknown>;
  let attachment: File | null = null;
  try {
    const parsedReq = await parseAnnouncementRequest(request);
    rawPayload = parsedReq.payload;
    attachment = parsedReq.attachment;
  } catch {
    return NextResponse.json({ error: 'Invalid announcement request body.' }, { status: 400 });
  }

  // Optional reminder trigger on existing announcement
  if (rawPayload.action === 'send_reminders' && typeof rawPayload.id === 'string') {
    if (session.role !== 'admin') {
      return NextResponse.json(
        { error: 'Only an Administrator may dispatch acknowledgement reminders.' },
        { status: 403 }
      );
    }
    const admin = createSupabaseAdminClient();
    if (!admin) {
      return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
    }
    const { data: ann } = await admin
      .from('announcements')
      .select('id, title, version, deadline_at, status, terminal_ids')
      .eq('id', rawPayload.id)
      .maybeSingle();

    if (!ann || ann.status !== 'approved') {
      return NextResponse.json({ error: 'Approved announcement not found.' }, { status: 404 });
    }

    const annTerminalIds = (ann.terminal_ids as string[] | null) ?? [];

    const [{ data: drivers }, { data: existingAcks }] = await Promise.all([
      admin
        .from('drivers')
        .select('id, terminal_id, profiles(email, account_status)')
        .is('disabled_at', null),
      admin
        .from('acknowledgements')
        .select('user_id')
        .eq('object_type', 'announcement')
        .eq('object_id', ann.id)
        .eq('object_version', String(ann.version)),
    ]);

    const ackedSet = new Set((existingAcks ?? []).map((a) => a.user_id));
    const tpl = EMAIL_TEMPLATE_CATALOG.find((t) => t.event_key === 'acknowledgement_assigned')!;
    const portalUrl = `${getSiteUrl()}/portal/announcements`;
    let processed = 0;

    for (const dr of drivers ?? []) {
      if (ackedSet.has(dr.id)) continue;
      if (!terminalApplies(annTerminalIds, dr.terminal_id)) continue;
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
          item_title: ann.title,
          version_label: `v${ann.version}`,
          deadline: ann.deadline_at ? ann.deadline_at.slice(0, 10) : 'Promptly',
          portal_url: portalUrl,
          support_email: 'office@52logisticsinc.com',
        },
      });
      processed += 1;
    }

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_announcement_reminders_sent',
      entityType: 'announcements',
      entityId: ann.id,
      metadata: { recipientsProcessed: processed, version: ann.version },
      ip,
    });

    return NextResponse.json({ ok: true, recipientsProcessed: processed });
  }

  const parsed = adminAnnouncementSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid announcement payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const forbidden = findForbiddenLocationField({
    title: d.title,
    sourceAttribution: d.sourceAttribution,
    summary: d.summary,
    contentMarkdown: d.contentMarkdown,
    acknowledgementStatement: d.acknowledgementStatement,
  });
  if (forbidden) {
    return NextResponse.json({ error: forbidden }, { status: 400 });
  }

  if (d.status === 'approved' && session.role !== 'admin') {
    return NextResponse.json(
      { error: 'Only an Administrator may approve and publish announcements.' },
      { status: 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const termCheck = await validateTerminalIdsExist(admin, d.terminalIds);
  if (!termCheck.ok) {
    return NextResponse.json({ error: termCheck.error }, { status: 400 });
  }

  let attachmentPath: string | undefined;
  if (attachment) {
    const allowedMime = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    if (!allowedMime.includes(attachment.type)) {
      return NextResponse.json(
        { error: 'Attachments must be PDF, JPG, PNG, or WebP.' },
        { status: 400 }
      );
    }
    if (attachment.size > 26_214_400) {
      return NextResponse.json({ error: 'Attachment exceeds 25 MB limit.' }, { status: 400 });
    }
    const bytes = new Uint8Array(await attachment.arrayBuffer());
    const cleanName = attachment.name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
    const storagePath = `announcements/${Date.now()}-${cleanName}`;
    const { error: uploadErr } = await admin.storage
      .from('portal-documents')
      .upload(storagePath, bytes, { contentType: attachment.type, upsert: false });
    if (uploadErr) {
      return NextResponse.json({ error: uploadErr.message }, { status: 500 });
    }
    attachmentPath = storagePath;
  }

  let nextVersion = 1;
  if (!isCreate && d.id) {
    const { data: existing } = await admin
      .from('announcements')
      .select('version')
      .eq('id', d.id)
      .maybeSingle();
    const curr = Number(existing?.version || 1);
    nextVersion = d.bumpMaterialVersion ? curr + 1 : curr;
  }

  const dbPayload: Record<string, unknown> = {
    title: d.title,
    category: d.category,
    priority: d.priority,
    audience: d.audience,
    source_attribution: d.sourceAttribution,
    source_date: d.sourceDate || null,
    summary: d.summary,
    content_markdown: d.contentMarkdown,
    requires_acknowledgement: d.requiresAcknowledgement,
    acknowledgement_statement: d.acknowledgementStatement,
    deadline_at: d.deadlineAt || null,
    publish_at: d.publishAt || null,
    expire_at: d.expireAt || null,
    version: nextVersion,
    status: d.status,
    terminal_ids: termCheck.terminalIds,
  };
  if (attachmentPath) {
    dbPayload.attachment_path = attachmentPath;
  }
  if (isCreate) {
    dbPayload.created_by = session.userId;
  }

  const query =
    !isCreate && d.id
      ? admin.from('announcements').update(dbPayload).eq('id', d.id).select('*').single()
      : admin.from('announcements').insert(dbPayload).select('*').single();

  const { data: saved, error } = await query;
  if (error || !saved) {
    return NextResponse.json(
      { error: error?.message || 'Unable to save announcement.' },
      { status: 500 }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: isCreate ? 'admin_announcement_created' : 'admin_announcement_updated',
    entityType: 'announcements',
    entityId: saved.id,
    metadata: {
      category: saved.category,
      priority: saved.priority,
      version: saved.version,
      status: saved.status,
      terminalIds: termCheck.terminalIds,
    },
    ip,
  });

  return NextResponse.json({ ok: true, announcement: saved });
}

export async function POST(request: NextRequest) {
  return saveAnnouncement(request, true);
}

export async function PATCH(request: NextRequest) {
  return saveAnnouncement(request, false);
}
