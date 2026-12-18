import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { adminSettingsUpdateSchema, findForbiddenLocationField } from '@/lib/admin/validation';

const retentionRunSchema = z.object({
  action: z.enum(['preview_retention_cleanup', 'execute_retention_cleanup']),
});

export async function PATCH(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = adminSettingsUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid settings update payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  if (
    (d.key === 'document_reminder_intervals' || d.key === 'document_reminder_email_enabled') &&
    (!session.authorizedManagement || session.accountStatus !== 'active')
  ) {
    return NextResponse.json(
      { error: 'Only active administrators marked as authorized management can change document reminder settings.' },
      { status: 403 }
    );
  }

  const forbidden = findForbiddenLocationField({
    settingsValue: JSON.stringify(d.value),
  });
  if (forbidden) {
    return NextResponse.json({ error: forbidden }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const { data: saved, error } = await admin
    .from('settings')
    .upsert(
      {
        key: d.key,
        value: d.value,
        verified: d.verified,
        updated_by: session.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    )
    .select('key, value, verified, updated_at')
    .single();

  if (error || !saved) {
    return NextResponse.json(
      { error: error?.message || 'Unable to save setting.' },
      { status: 500 }
    );
  }

  const auditMetadata: Record<string, unknown> = { verified: saved.verified };
  if (d.key === 'document_reminder_intervals') {
    auditMetadata.intervalCount = d.value.days.length;
    auditMetadata.days = d.value.days;
  } else if (d.key === 'document_reminder_email_enabled') {
    auditMetadata.enabled = d.value.enabled;
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_setting_updated',
    entityType: 'settings',
    entityId: saved.key,
    metadata: auditMetadata,
    ip,
  });

  return NextResponse.json({ ok: true, setting: saved });
}

export async function POST(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = retentionRunSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid retention cleanup action.' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const { data: retentionRow } = await admin
    .from('settings')
    .select('value')
    .eq('key', 'retention_policy')
    .maybeSingle();

  const val = (retentionRow?.value ?? {}) as Record<string, unknown>;
  const incompleteDays = Number(val.incomplete_application_days || 30);
  const rejectedDays = Number(val.rejected_application_retention_days || 1095);

  const incompleteCutoff = new Date(Date.now() - incompleteDays * 86_400_000).toISOString();
  const rejectedCutoff = new Date(Date.now() - rejectedDays * 86_400_000).toISOString();

  const [{ data: staleIncomplete }, { data: staleRejected }] = await Promise.all([
    admin
      .from('applications')
      .select('id, reference_number')
      .eq('status', 'incomplete')
      .is('anonymized_at', null)
      .lt('updated_at', incompleteCutoff),
    admin
      .from('applications')
      .select('id, reference_number')
      .in('status', ['rejected', 'archived'])
      .is('anonymized_at', null)
      .lt('updated_at', rejectedCutoff),
  ]);

  const incompleteCount = staleIncomplete?.length ?? 0;
  const rejectedCount = staleRejected?.length ?? 0;

  if (parsed.data.action === 'preview_retention_cleanup') {
    return NextResponse.json({
      ok: true,
      dryRun: true,
      incompleteEligible: incompleteCount,
      rejectedEligible: rejectedCount,
      incompleteCutoff,
      rejectedCutoff,
    });
  }

  const idsToAnonymize = [
    ...(staleIncomplete ?? []).map((r) => r.id),
    ...(staleRejected ?? []).map((r) => r.id),
  ];

  if (idsToAnonymize.length > 0) {
    await admin
      .from('applications')
      .update({
        applicant_name: 'Anonymized per Retention Policy',
        preferred_name: '',
        email: '',
        mobile_phone: '',
        answers: {},
        anonymized_at: new Date().toISOString(),
      })
      .in('id', idsToAnonymize);
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_retention_cleanup_executed',
    entityType: 'applications',
    metadata: { anonymizedCount: idsToAnonymize.length, incompleteCount, rejectedCount },
    ip,
  });

  return NextResponse.json({
    ok: true,
    dryRun: false,
    anonymizedCount: idsToAnonymize.length,
  });
}
