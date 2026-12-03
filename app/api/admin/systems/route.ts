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
import { classifyHttpLinkOutcome, type LinkProbeOutcome } from '@/lib/domain/rules';
import { validateTerminalIdsExist } from '@/lib/admin/terminals';

const LINK_PROBE_TIMEOUT_MS = 8000;

const linkCheckSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('test_links'),
    id: z.string().uuid(),
  }),
  z.object({
    action: z.literal('test_all_links'),
  }),
]);

export interface LinkProbeResult {
  field: string;
  url: string;
  finalUrl?: string;
  ok: boolean;
  outcome: LinkProbeOutcome;
  status: number;
  method: 'HEAD' | 'GET' | 'BLOCKED';
  error?: string;
}

async function fetchWithTimeout(url: string, method: 'HEAD' | 'GET'): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LINK_PROBE_TIMEOUT_MS);
  try {
    return await fetch(url, {
      method,
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': '52LogisticsLinkChecker/1.0' },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function probeHttpsUrl(url: string, field = 'url'): Promise<LinkProbeResult> {
  if (!isSafePublicHttpsUrl(url)) {
    return {
      field,
      url,
      ok: false,
      outcome: 'failed',
      status: 400,
      method: 'BLOCKED',
      error: 'Blocked non-public or non-HTTPS URL.',
    };
  }

  let headStatus = 0;
  try {
    const headRes = await fetchWithTimeout(url, 'HEAD');
    headStatus = headRes.status;
    if (headRes.url && !isSafePublicHttpsUrl(headRes.url)) {
      return {
        field,
        url,
        finalUrl: headRes.url,
        ok: false,
        outcome: 'failed',
        status: headRes.status || 400,
        method: 'HEAD',
        error: 'Redirect target failed public HTTPS SSRF validation.',
      };
    }
    if (classifyHttpLinkOutcome(headRes.status) === 'ok') {
      return {
        field,
        url,
        finalUrl: headRes.url || url,
        ok: true,
        outcome: 'ok',
        status: headRes.status,
        method: 'HEAD',
      };
    }
  } catch {
    // Fall through to GET fallback
  }

  try {
    const getRes = await fetchWithTimeout(url, 'GET');
    await getRes.body?.cancel().catch(() => {});
    if (getRes.url && !isSafePublicHttpsUrl(getRes.url)) {
      return {
        field,
        url,
        finalUrl: getRes.url,
        ok: false,
        outcome: 'failed',
        status: getRes.status || 400,
        method: 'GET',
        error: 'Redirect target failed public HTTPS SSRF validation.',
      };
    }
    const outcome = classifyHttpLinkOutcome(getRes.status);
    const ok = outcome === 'ok';
    return {
      field,
      url,
      finalUrl: getRes.url || url,
      ok,
      outcome,
      status: getRes.status,
      method: 'GET',
      error: ok ? undefined : `HTTP ${getRes.status}`,
    };
  } catch (err) {
    return {
      field,
      url,
      ok: false,
      outcome: 'failed',
      status: headStatus,
      method: 'GET',
      error: err instanceof Error ? err.message : 'Request failed or timed out.',
    };
  }
}

function collectSystemUrls(
  sys: {
    ios_url?: string | null;
    android_url?: string | null;
    web_url?: string | null;
  },
  lesson?: {
    source_url?: string | null;
    visual_walkthrough_url?: string | null;
  } | null
): Array<{ field: string; url: string }> {
  const candidates: Array<{ field: string; url: string | null | undefined }> = [
    { field: 'ios_url', url: sys.ios_url },
    { field: 'android_url', url: sys.android_url },
    { field: 'web_url', url: sys.web_url },
    { field: 'source_url', url: lesson?.source_url },
    { field: 'visual_walkthrough_url', url: lesson?.visual_walkthrough_url },
  ];
  return candidates.filter((c): c is { field: string; url: string } => Boolean(c.url && c.url.trim()));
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

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const testedAt = new Date().toISOString();

    if (checkParsed.data.action === 'test_all_links') {
      const [{ data: allSystems, error: sysErr }, { data: allLessons, error: lessonErr }] =
        await Promise.all([
          admin
            .from('system_resources')
            .select('id, slug, name, ios_url, android_url, web_url')
            .order('sort_order', { ascending: true }),
          admin
            .from('system_lessons')
            .select('system_resource_id, source_url, visual_walkthrough_url'),
        ]);

      if (sysErr || lessonErr) {
        return NextResponse.json(
          { error: sysErr?.message || lessonErr?.message || 'Unable to load system links.' },
          { status: 500 }
        );
      }

      const lessonBySysId = new Map<
        string,
        { source_url?: string | null; visual_walkthrough_url?: string | null }
      >();
      for (const l of allLessons ?? []) {
        lessonBySysId.set(String(l.system_resource_id), {
          source_url: (l.source_url as string | null) ?? null,
          visual_walkthrough_url: (l.visual_walkthrough_url as string | null) ?? null,
        });
      }

      const resultsBySystem: Array<{
        systemId: string;
        slug: string;
        name: string;
        allOk: boolean;
        results: LinkProbeResult[];
        failedUrls: LinkProbeResult[];
        blockedUrls: LinkProbeResult[];
      }> = [];

      for (const sys of allSystems ?? []) {
        const urls = collectSystemUrls(sys, lessonBySysId.get(String(sys.id)));
        if (urls.length === 0) continue;

        const results = await Promise.all(urls.map((u) => probeHttpsUrl(u.url, u.field)));
        const failedUrls = results.filter((r) => r.outcome === 'failed');
        const blockedUrls = results.filter((r) => r.outcome === 'blocked');
        // Never auto-mark blocked links as verified: allOk is true only when every link returned 'ok'
        const allOk = results.every((r) => r.outcome === 'ok');

        await admin
          .from('system_resources')
          .update({
            last_link_test_at: testedAt,
            last_link_test_ok: allOk,
          })
          .eq('id', sys.id);

        resultsBySystem.push({
          systemId: String(sys.id),
          slug: String(sys.slug),
          name: String(sys.name),
          allOk,
          results,
          failedUrls,
          blockedUrls,
        });
      }

      const passedCount = resultsBySystem.filter((r) => r.allOk).length;
      const failedSystems = resultsBySystem.filter((r) => r.failedUrls.length > 0);
      const blockedSystems = resultsBySystem.filter((r) => r.blockedUrls.length > 0);

      await recordAuditEvent({
        actorId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'admin_system_all_links_tested',
        entityType: 'system_resources',
        entityId: resultsBySystem[0]?.systemId ?? null,
        metadata: {
          testedSystemsCount: resultsBySystem.length,
          passedCount,
          failedCount: failedSystems.length,
          blockedCount: blockedSystems.length,
          failedSlugs: failedSystems.map((f) => f.slug),
          blockedSlugs: blockedSystems.map((b) => b.slug),
        },
        ip,
      });

      return NextResponse.json({
        ok: true,
        allOk: resultsBySystem.every((r) => r.allOk),
        testedAt,
        testedSystemsCount: resultsBySystem.length,
        passedCount,
        failedSystemsCount: failedSystems.length,
        blockedSystemsCount: blockedSystems.length,
        resultsBySystem,
      });
    }

    const { data: sys } = await admin
      .from('system_resources')
      .select('id, slug, name, ios_url, android_url, web_url')
      .eq('id', checkParsed.data.id)
      .maybeSingle();

    if (!sys) {
      return NextResponse.json({ error: 'System resource not found.' }, { status: 404 });
    }

    const { data: lesson } = await admin
      .from('system_lessons')
      .select('source_url, visual_walkthrough_url')
      .eq('system_resource_id', sys.id)
      .maybeSingle();

    const urls = collectSystemUrls(sys, lesson);
    if (urls.length === 0) {
      return NextResponse.json(
        { error: 'No external HTTPS links are configured for this resource or its guided lesson yet.' },
        { status: 400 }
      );
    }

    const results = await Promise.all(urls.map((u) => probeHttpsUrl(u.url, u.field)));
    const failedUrls = results.filter((r) => r.outcome === 'failed');
    const blockedUrls = results.filter((r) => r.outcome === 'blocked');
    // Never auto-mark blocked links as verified: allOk is true only when every link returned 'ok'
    const allOk = results.every((r) => r.outcome === 'ok');

    await admin
      .from('system_resources')
      .update({
        last_link_test_at: testedAt,
        last_link_test_ok: allOk,
      })
      .eq('id', sys.id);

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_system_links_tested',
      entityType: 'system_resources',
      entityId: sys.id,
      metadata: {
        slug: sys.slug,
        allOk,
        resultsCount: results.length,
        failedCount: failedUrls.length,
        blockedCount: blockedUrls.length,
      },
      ip,
    });

    return NextResponse.json({
      ok: true,
      allOk,
      testedAt,
      tested: results.length,
      results,
      failedUrls,
      blockedUrls,
      failingUrls: failedUrls.map((f) => f.url),
    });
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
  session: {
    userId: string;
    email: string;
    role:
      | 'admin'
      | 'content_manager'
      | 'driver'
      | 'recruiter'
      | 'public'
      | 'applicant'
      | 'temp_developer';
  },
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
