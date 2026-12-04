import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isMissingColumnError } from '@/lib/admin/user-access';
import { recordAuditEvent } from '@/lib/audit';
import { INCIDENT_STATUSES, mapDataIncidentRow } from '@/lib/domain/incidents';

const uuidSchema = z.string().uuid('Invalid incident ID.');

const updateIncidentSchema = z.object({
  status: z.enum(INCIDENT_STATUSES).optional(),
  managementNotes: z
    .string()
    .trim()
    .max(1500, 'Management notes must be 1500 characters or less.')
    .optional(),
  markManagementNotified: z.boolean().optional(),
});

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!session.authorizedManagement) {
    return NextResponse.json(
      { error: 'Authorized management approval is required.' },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid incident ID.' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const [{ data: row, error }, { data: profiles }] = await Promise.all([
    admin.from('data_incidents').select('*').eq('id', id).maybeSingle(),
    admin.from('profiles').select('id, email, full_name, role'),
  ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!row) {
    return NextResponse.json({ error: 'Incident report not found.' }, { status: 404 });
  }

  const profileMap = new Map<string, { id: string; email: string; full_name: string; role: string }>();
  for (const p of (profiles ?? []) as Array<Record<string, unknown>>) {
    profileMap.set(String(p.id), {
      id: String(p.id),
      email: String(p.email ?? ''),
      full_name: String(p.full_name ?? ''),
      role: String(p.role ?? ''),
    });
  }

  const mapped = mapDataIncidentRow(row as Record<string, unknown>);
  return NextResponse.json({
    ok: true,
    incident: {
      ...mapped,
      reporterProfile: mapped.reporter_id ? profileMap.get(mapped.reporter_id) ?? null : null,
      notifiedByProfile: mapped.management_notified_by
        ? profileMap.get(mapped.management_notified_by) ?? null
        : null,
      closedByProfile: mapped.closed_by ? profileMap.get(mapped.closed_by) ?? null : null,
    },
  });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!session.authorizedManagement) {
    return NextResponse.json(
      { error: 'Authorized management approval is required.' },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid incident ID.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = updateIncidentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid incident update.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const { data: existingRow, error: readErr } = await admin
    .from('data_incidents')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (readErr) {
    return NextResponse.json({ error: readErr.message }, { status: 500 });
  }
  if (!existingRow) {
    return NextResponse.json({ error: 'Incident report not found.' }, { status: 404 });
  }

  const existing = mapDataIncidentRow(existingRow as Record<string, unknown>);
  const nowIso = new Date().toISOString();
  const nextStatus = parsed.data.status ?? existing.status;

  const patch: Record<string, unknown> = {};
  if (parsed.data.managementNotes !== undefined) {
    patch.management_notes = parsed.data.managementNotes;
  }
  if (parsed.data.markManagementNotified === true) {
    patch.management_notified_at = nowIso;
    patch.management_notified_by = session.userId;
  }
  if (parsed.data.status !== undefined) {
    patch.status = nextStatus;
    if (nextStatus === 'closed') {
      patch.closed_by = session.userId;
      patch.closed_at = nowIso;
    } else if (existing.status === 'closed') {
      patch.closed_by = null;
      patch.closed_at = null;
    }
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: 'No incident update fields provided.' }, { status: 400 });
  }

  let updateRes = await admin
    .from('data_incidents')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single();

  if (updateRes.error && isMissingColumnError(updateRes.error, 'management_notes') && 'management_notes' in patch) {
    const { management_notes, ...rest } = patch;
    updateRes = await admin
      .from('data_incidents')
      .update({ ...rest, notes: management_notes })
      .eq('id', id)
      .select('*')
      .single();
  }

  if (updateRes.error || !updateRes.data) {
    return NextResponse.json(
      { error: updateRes.error?.message || 'Unable to update incident report.' },
      { status: 400 }
    );
  }

  const updated = mapDataIncidentRow(updateRes.data as Record<string, unknown>);
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_incident_updated',
    entityType: 'data_incidents',
    entityId: id,
    metadata: {
      incidentId: id,
      status: updated.status,
    },
    ip,
  });

  return NextResponse.json({ ok: true, incident: updated });
}
