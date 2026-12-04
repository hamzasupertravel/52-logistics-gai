import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { ensureDriverRecord, getDriverReleaseStatus } from '@/lib/portal/data';
import { isAccessRestrictedStatus } from '@/lib/domain/release-gate';
import { terminalApplies } from '@/lib/domain/terminals';
import { recordAuditEvent } from '@/lib/audit';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const guard = await requireApiRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { slug } = await context.params;

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
  }

  const { data: system } = await admin
    .from('system_resources')
    .select('id, slug, name, is_restricted, owner_approved, terminal_ids')
    .eq('slug', slug)
    .maybeSingle();

  if (!system) {
    return NextResponse.json({ error: 'System resource not found.' }, { status: 404 });
  }

  const [driverRecord, driverReleaseStatus] =
    session.role === 'driver'
      ? await Promise.all([
          ensureDriverRecord(session),
          getDriverReleaseStatus(admin, session.userId),
        ])
      : [null, 'not_released'];

  if (
    session.role === 'driver' &&
    (!terminalApplies(system.terminal_ids as string[] | null, driverRecord?.terminal_id) ||
      (Boolean(system.is_restricted) && isAccessRestrictedStatus(driverReleaseStatus)))
  ) {
    return NextResponse.json({ error: 'System resource not found.' }, { status: 404 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'portal_system_link_opened',
    entityType: 'system_resources',
    entityId: system.id,
    metadata: { slug: system.slug, ownerApproved: system.owner_approved },
    ip,
  });

  // Record link interaction on Module 3 progress if driver & Module 3 approved; NEVER marks module complete.
  if (session.role === 'driver') {
    const { data: mod3 } = await admin
      .from('modules')
      .select('id, approval_state, current_version_id, terminal_ids')
      .eq('module_number', 3)
      .maybeSingle();

    if (
      mod3?.approval_state === 'approved' &&
      mod3.current_version_id &&
      terminalApplies(mod3.terminal_ids as string[] | null, driverRecord?.terminal_id)
    ) {
      const { data: prog } = await admin
        .from('progress')
        .select('id, links_opened, started_at, status')
        .eq('driver_id', session.userId)
        .eq('module_id', mod3.id)
        .maybeSingle();

      const currentLinks = Array.isArray(prog?.links_opened)
        ? prog.links_opened.map((x: unknown) => String(x))
        : [];
      const nextLinks = currentLinks.includes(slug) ? currentLinks : [...currentLinks, slug];

      await admin.from('progress').upsert(
        {
          driver_id: session.userId,
          module_id: mod3.id,
          module_version_id: mod3.current_version_id,
          status:
            prog?.status === 'completed' || prog?.status === 'verified'
              ? prog.status
              : 'in_progress',
          started_at: prog?.started_at || new Date().toISOString(),
          links_opened: nextLinks,
        },
        { onConflict: 'driver_id,module_id' }
      );
    }
  }

  return NextResponse.json({ ok: true });
}
