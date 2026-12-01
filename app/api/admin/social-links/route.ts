import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import {
  adminSocialLinkSchema,
  findForbiddenLocationField,
  isSafePublicHttpsUrl,
} from '@/lib/admin/validation';

const testSchema = z.object({
  action: z.literal('check_link'),
  id: z.string().uuid(),
});

const deleteSchema = z.object({
  id: z.string().uuid(),
});

async function saveSocialLink(body: unknown, request: NextRequest, isCreate: boolean) {
  const guard = await requireApiRole(['admin', 'content_manager']);
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const parsed = adminSocialLinkSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid social link payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const forbidden = findForbiddenLocationField({
    platform: d.platform,
    label: d.label,
    accessibleLabel: d.accessibleLabel,
  });
  if (forbidden) {
    return NextResponse.json({ error: forbidden }, { status: 400 });
  }

  if (d.ownerApproved && session.role !== 'admin') {
    return NextResponse.json(
      { error: 'Only an Administrator may mark social or Indeed links owner-approved.' },
      { status: 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const payload = {
    platform: d.platform,
    label: d.label,
    url: d.url,
    accessible_label: d.accessibleLabel,
    is_active: d.isActive,
    owner_approved: d.ownerApproved,
    sort_order: d.sortOrder,
    verifier_name: d.verifierName || null,
    verified_at: d.verifiedAt || (d.verifierName ? new Date().toISOString() : null),
    placement: d.placement || 'footer',
    campaign_code: d.campaignCode || null,
    updated_by: session.userId,
    updated_at: new Date().toISOString(),
  };

  const query =
    !isCreate && d.id
      ? admin.from('social_links').update(payload).eq('id', d.id).select('*').single()
      : admin.from('social_links').insert(payload).select('*').single();

  const { data: saved, error } = await query;
  if (error || !saved) {
    return NextResponse.json({ error: error?.message || 'Unable to save link.' }, { status: 500 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: isCreate ? 'admin_social_link_created' : 'admin_social_link_updated',
    entityType: 'social_links',
    entityId: saved.id,
    metadata: {
      platform: saved.platform,
      isActive: saved.is_active,
      ownerApproved: saved.owner_approved,
      verifiedAt: saved.verified_at,
      placement: saved.placement,
      campaignCode: saved.campaign_code,
    },
    ip,
  });

  return NextResponse.json({ ok: true, link: saved });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const checkParsed = testSchema.safeParse(body);
  if (checkParsed.success) {
    const guard = await requireApiRole(['admin', 'content_manager']);
    if (!guard.ok) return guard.response;
    const { session } = guard;

    const admin = createSupabaseAdminClient();
    if (!admin) {
      return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
    }

    const { data: row } = await admin
      .from('social_links')
      .select('id, platform, url')
      .eq('id', checkParsed.data.id)
      .maybeSingle();

    if (!row) {
      return NextResponse.json({ error: 'Social link not found.' }, { status: 404 });
    }

    let checkStatus = 'error';
    if (isSafePublicHttpsUrl(row.url)) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(row.url, {
          method: 'HEAD',
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'User-Agent': '52LogisticsLinkChecker/1.0' },
        });
        checkStatus = res.status >= 200 && res.status < 406 ? 'ok' : `http_${res.status}`;
      } catch {
        checkStatus = 'unreachable';
      } finally {
        clearTimeout(timer);
      }
    }

    const checkedAt = new Date().toISOString();
    await admin
      .from('social_links')
      .update({ last_checked_at: checkedAt, last_check_status: checkStatus })
      .eq('id', row.id);

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_social_link_checked',
      entityType: 'social_links',
      entityId: row.id,
      metadata: { platform: row.platform, checkStatus },
      ip,
    });

    return NextResponse.json({ ok: true, checkStatus, checkedAt });
  }

  return saveSocialLink(body, request, true);
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }
  return saveSocialLink(body, request, false);
}

export async function DELETE(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid link id.' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const { error } = await admin.from('social_links').delete().eq('id', parsed.data.id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_social_link_deleted',
    entityType: 'social_links',
    entityId: parsed.data.id,
    ip,
  });

  return NextResponse.json({ ok: true });
}
