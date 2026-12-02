import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import {
  adminSystemResourceSchema,
  findForbiddenLocationField,
  isSafePublicHttpsUrl,
} from '@/lib/admin/validation';
import { validateTerminalIdsExist } from '@/lib/admin/terminals';

const linkCheckSchema = z.object({
  action: z.literal('test_links'),
  id: z.string().uuid(),
});

async function probeHttpsUrl(url: string): Promise<{ url: string; ok: boolean; status: number }> {
  if (!isSafePublicHttpsUrl(url)) {
    return { url, ok: false, status: 400 };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'manual',
      signal: controller.signal,
      headers: { 'User-Agent': '52LogisticsLinkChecker/1.0' },
    });
    // Consider 2xx, 3xx, and 403/405 (common for App Store / Google Play HEAD blocks) reachable
    const reachable = res.status >= 200 && res.status < 406;
    return { url, ok: reachable, status: res.status };
  } catch {
    return { url, ok: false, status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireApiRole(['admin', 'content_manager']);
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const checkParsed = linkCheckSchema.safeParse(body);
  if (checkParsed.success) {
    const admin = createSupabaseAdminClient();
    if (!admin) {
      return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
    }

    const { data: sys } = await admin
      .from('system_resources')
      .select('id, slug, name, ios_url, android_url, web_url, training_video_url')
      .eq('id', checkParsed.data.id)
      .maybeSingle();

    if (!sys) {
      return NextResponse.json({ error: 'System resource not found.' }, { status: 404 });
    }

    const urls = [sys.ios_url, sys.android_url, sys.web_url, sys.training_video_url].filter(
      (u): u is string => Boolean(u && u.trim())
    );

    if (urls.length === 0) {
      return NextResponse.json(
        { error: 'No external HTTPS links are configured for this resource yet.' },
        { status: 400 }
      );
    }

    const results = await Promise.all(urls.map(probeHttpsUrl));
    const allOk = results.every((r) => r.ok);
    const testedAt = new Date().toISOString();

    await admin
      .from('system_resources')
      .update({
        last_link_test_at: testedAt,
        last_link_test_ok: allOk,
      })
      .eq('id', sys.id);

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_system_links_tested',
      entityType: 'system_resources',
      entityId: sys.id,
      metadata: { slug: sys.slug, allOk, resultsCount: results.length },
      ip,
    });

    return NextResponse.json({ ok: true, allOk, testedAt, results });
  }

  return upsertSystemResource(body, request, session, true);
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

  return upsertSystemResource(body, request, session, false);
}

async function upsertSystemResource(
  body: unknown,
  request: NextRequest,
  session: { userId: string; email: string; role: 'admin' | 'content_manager' | 'driver' | 'recruiter' | 'public' | 'applicant' | 'temp_developer' },
  isCreate: boolean
) {
  const parsed = adminSystemResourceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid system resource payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const forbidden = findForbiddenLocationField({
    name: d.name,
    purpose: d.purpose,
    firstLoginSteps: d.firstLoginSteps,
    companyConfig: d.companyConfig,
    privacyWarning: d.privacyWarning,
  });
  if (forbidden) {
    return NextResponse.json({ error: forbidden }, { status: 400 });
  }

  if (d.ownerApproved && session.role !== 'admin') {
    return NextResponse.json(
      { error: 'Only an Administrator may mark required system entries owner-approved.' },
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

  const payload = {
    slug: d.slug,
    name: d.name,
    resource_type: d.resourceType,
    purpose: d.purpose,
    account_creator: d.accountCreator,
    ios_url: d.iosUrl ?? null,
    android_url: d.androidUrl ?? null,
    web_url: d.webUrl ?? null,
    phone_number: d.phoneNumber ?? null,
    training_video_url: d.trainingVideoUrl ?? null,
    first_login_steps: d.firstLoginSteps,
    company_config: d.companyConfig,
    support_contact: d.supportContact,
    privacy_warning: d.privacyWarning,
    is_restricted: d.isRestricted,
    is_required: d.isRequired,
    owner_approved: d.ownerApproved,
    last_reviewed_at: new Date().toISOString(),
    sort_order: d.sortOrder,
    terminal_ids: termCheck.terminalIds,
  };

  const query =
    !isCreate && d.id
      ? admin.from('system_resources').update(payload).eq('id', d.id).select('*').single()
      : admin.from('system_resources').upsert(payload, { onConflict: 'slug' }).select('*').single();

  const { data: saved, error } = await query;
  if (error || !saved) {
    return NextResponse.json(
      { error: error?.message || 'Unable to save system resource.' },
      { status: 500 }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: isCreate ? 'admin_system_created' : 'admin_system_updated',
    entityType: 'system_resources',
    entityId: saved.id,
    // Never log restricted gate/AVR body steps in audit metadata!
    metadata: {
      slug: saved.slug,
      isRestricted: saved.is_restricted,
      ownerApproved: saved.owner_approved,
      terminalIds: termCheck.terminalIds,
    },
    ip,
  });

  return NextResponse.json({ ok: true, resource: saved });
}
