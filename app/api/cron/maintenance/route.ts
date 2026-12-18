import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { isSafePublicHttpsUrl } from '@/lib/admin/validation';
import { classifyHttpLinkOutcome } from '@/lib/domain/rules';
import { cleanupExpiredFadvPackages } from '@/lib/recruiting/fadv-package';
import { runDocumentExpiryEngine } from '@/lib/compliance/document-expiry';

function verifyCronAuthorization(request: NextRequest): boolean {
  const configuredSecret = process.env.CRON_SECRET || '';
  if (configuredSecret.length < 16) return false;

  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return false;

  const provided = authHeader.slice(7).trim();
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(configuredSecret, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function runMaintenance(request: NextRequest) {
  if (!verifyCronAuthorization(request)) {
    return NextResponse.json({ error: 'Unauthorized maintenance request.' }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const nowIso = new Date().toISOString();
  let expiredTempDevs = 0;
  let overdueMeetingsMarked = 0;
  let socialLinksChecked = 0;
  let socialLinksWarned = 0;
  let socialLinksFailed = 0;
  let expiredFadvPackagesRemoved = 0;

  // 1. Deactivate expired temporary developer accounts
  const { data: expiredProfiles } = await admin
    .from('profiles')
    .select('id')
    .eq('role', 'temp_developer')
    .eq('account_status', 'active')
    .not('expires_at', 'is', null)
    .lte('expires_at', nowIso);

  for (const prof of expiredProfiles ?? []) {
    const { error: profErr } = await admin
      .from('profiles')
      .update({ account_status: 'inactive_disabled' })
      .eq('id', prof.id);
    if (!profErr) {
      await admin.auth.admin.updateUserById(prof.id, { ban_duration: '876000h' });
      expiredTempDevs += 1;
    }
  }

  // 2. Flag overdue safety meeting assignments
  const { data: pastDueMeetings } = await admin
    .from('safety_meetings')
    .select('id')
    .eq('status', 'approved')
    .not('due_date', 'is', null)
    .lt('due_date', nowIso);

  const meetingIds = (pastDueMeetings ?? []).map((m) => m.id);
  if (meetingIds.length > 0) {
    const { data: updatedAtt } = await admin
      .from('meeting_attendance')
      .update({ state: 'overdue' })
      .in('meeting_id', meetingIds)
      .in('state', ['assigned', 'viewed'])
      .select('id');
    overdueMeetingsMarked = updatedAtt?.length ?? 0;
  }

  // 3. Health-check active social links cleanly (treat 401/403/429 as warning 'blocked', never failure or auto-verified 'ok')
  const { data: socialLinks } = await admin
    .from('social_links')
    .select('id, url')
    .eq('is_active', true);

  for (const link of socialLinks ?? []) {
    if (!isSafePublicHttpsUrl(link.url)) continue;
    let checkStatus = 'error';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch(link.url, {
        method: 'HEAD',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': '52LogisticsLinkChecker/1.0' },
      });
      const outcome = classifyHttpLinkOutcome(res.status);
      if (outcome === 'ok') {
        checkStatus = 'ok';
      } else if (outcome === 'blocked') {
        checkStatus = 'blocked';
        socialLinksWarned += 1;
      } else {
        checkStatus = `http_${res.status}`;
        socialLinksFailed += 1;
      }
    } catch {
      checkStatus = 'unreachable';
      socialLinksFailed += 1;
    } finally {
      clearTimeout(timer);
    }
    await admin
      .from('social_links')
      .update({ last_checked_at: nowIso, last_check_status: checkStatus })
      .eq('id', link.id);
    socialLinksChecked += 1;
  }

  // 4. Clean up temporary First Advantage packages older than 1 hour
  const fadvCleanup = await cleanupExpiredFadvPackages(admin);
  expiredFadvPackagesRemoved = fadvCleanup.removedCount;

  // 5. Mark complete system_lesson_progress rows past expires_at as expired
  const { data: expiredLessons } = await admin
    .from('system_lesson_progress')
    .update({ status: 'expired' })
    .eq('status', 'complete')
    .not('expires_at', 'is', null)
    .lt('expires_at', nowIso)
    .select('id');
  const expiredSystemLessonsMarked = expiredLessons?.length ?? 0;

  // 6. Document expiry reminders and mandatory-document restriction
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'cron';
  let remindersCreated = 0;
  let remindersSkipped = 0;
  let emailsSent = 0;
  let driversRestricted = 0;
  let documentExpiryErrors = 0;
  try {
    const expiryRes = await runDocumentExpiryEngine(admin, {
      now: new Date(nowIso),
      ip,
    });
    remindersCreated = expiryRes.remindersCreated;
    remindersSkipped = expiryRes.remindersSkipped;
    emailsSent = expiryRes.emailsSent;
    driversRestricted = expiryRes.driversRestricted;
    documentExpiryErrors = expiryRes.errors;
  } catch {
    documentExpiryErrors = 1;
    console.error('Document expiry maintenance step failed');
  }

  await recordAuditEvent({
    action: 'cron_maintenance_completed',
    entityType: 'system',
    metadata: {
      expiredTempDevs,
      overdueMeetingsMarked,
      socialLinksChecked,
      socialLinksWarned,
      socialLinksFailed,
      expiredFadvPackagesRemoved,
      expiredSystemLessonsMarked,
      remindersCreated,
      remindersSkipped,
      emailsSent,
      driversRestricted,
      documentExpiryErrors,
      ranAt: nowIso,
    },
    ip,
  });

  return NextResponse.json({
    ok: true,
    ranAt: nowIso,
    expiredTempDevs,
    overdueMeetingsMarked,
    socialLinksChecked,
    socialLinksWarned,
    socialLinksFailed,
    expiredFadvPackagesRemoved,
    expiredSystemLessonsMarked,
    remindersCreated,
    remindersSkipped,
    emailsSent,
    driversRestricted,
    documentExpiryErrors,
  });
}

export async function POST(request: NextRequest) {
  return runMaintenance(request);
}

export async function GET(request: NextRequest) {
  return runMaintenance(request);
}
