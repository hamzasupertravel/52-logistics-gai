import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import {
  canRelease,
  GATE_KEYS,
  mapReleaseGateRow,
  orderGateItems,
  REASON_CATEGORIES,
  type ReleaseGateItemRecord,
  type ReleaseGateRecord,
} from '@/lib/domain/release-gate';

const uuidSchema = z.string().uuid('Invalid driver ID.');

const releaseGateActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('verify_gate'),
    gateKey: z.enum(GATE_KEYS),
    evidenceReference: z
      .string()
      .trim()
      .max(200, 'Evidence reference must be 200 characters or less.')
      .optional()
      .default(''),
  }),
  z.object({
    action: z.literal('unverify_gate'),
    gateKey: z.enum(GATE_KEYS),
  }),
  z.object({
    action: z.literal('release'),
    releaseScope: z
      .string()
      .trim()
      .min(1, 'Release scope is required.')
      .max(500, 'Release scope must be 500 characters or less.'),
    limitations: z
      .string()
      .trim()
      .max(500, 'Limitations must be 500 characters or less.')
      .optional()
      .nullable(),
  }),
  z
    .object({
      action: z.literal('set_status'),
      status: z.enum([
        'restricted',
        'suspended',
        'pending_investigation',
        'not_released',
      ]),
      reasonCategory: z.enum(REASON_CATEGORIES).optional().nullable(),
    })
    .superRefine((val, ctx) => {
      if (
        (val.status === 'restricted' ||
          val.status === 'suspended' ||
          val.status === 'pending_investigation') &&
        !val.reasonCategory
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['reasonCategory'],
          message:
            'A reason category is required when setting status to restricted, suspended, or pending investigation.',
        });
      }
    }),
]);

type AdminClient = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

function isMissingReleaseStatusColumnError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = err.code ?? '';
  const msg = err.message ?? '';
  return (
    (code === '42703' || code === 'PGRST204' || msg.includes('release_status')) &&
    (msg.includes('Could not find the \'release_status\' column') ||
      msg.includes('column "release_status"') ||
      msg.includes('release_status does not exist'))
  );
}

async function upsertGateRecord(
  admin: AdminClient,
  driverId: string,
  fields: Record<string, unknown>
): Promise<{ data: Record<string, unknown> | null; error: { code?: string; message: string } | null }> {
  const payload = { driver_id: driverId, ...fields };
  const first = await admin
    .from('driver_release_gates')
    .upsert(payload, { onConflict: 'driver_id' })
    .select('*')
    .single();

  if (first.error && isMissingReleaseStatusColumnError(first.error) && 'release_status' in payload) {
    const { release_status, ...rest } = payload;
    const retry = await admin
      .from('driver_release_gates')
      .upsert({ ...rest, status: release_status }, { onConflict: 'driver_id' })
      .select('*')
      .single();
    return {
      data: (retry.data as Record<string, unknown> | null) ?? null,
      error: retry.error ? { code: retry.error.code, message: retry.error.message } : null,
    };
  }

  return {
    data: (first.data as Record<string, unknown> | null) ?? null,
    error: first.error ? { code: first.error.code, message: first.error.message } : null,
  };
}

async function ensureGateAndItems(
  admin: AdminClient,
  driverId: string
): Promise<{
  gate: ReleaseGateRecord;
  items: ReleaseGateItemRecord[];
  error?: string;
}> {
  const { data: existingGate, error: gateReadErr } = await admin
    .from('driver_release_gates')
    .select('*')
    .eq('driver_id', driverId)
    .maybeSingle();

  if (gateReadErr) {
    return {
      gate: mapReleaseGateRow(driverId, null),
      items: orderGateItems(driverId, []),
      error: gateReadErr.message,
    };
  }

  let gateRow = existingGate as Record<string, unknown> | null;
  if (!gateRow) {
    const created = await upsertGateRecord(admin, driverId, {});
    if (created.error) {
      return {
        gate: mapReleaseGateRow(driverId, null),
        items: orderGateItems(driverId, []),
        error: created.error.message,
      };
    }
    gateRow = created.data;
  }

  const { data: existingItems, error: itemsReadErr } = await admin
    .from('driver_release_gate_items')
    .select('*')
    .eq('driver_id', driverId);

  if (itemsReadErr) {
    return {
      gate: mapReleaseGateRow(driverId, gateRow),
      items: orderGateItems(driverId, []),
      error: itemsReadErr.message,
    };
  }

  const currentItems = (existingItems ?? []) as Array<Record<string, unknown>>;
  const existingKeys = new Set(currentItems.map((row) => String(row.gate_key ?? '')));
  const missingKeys = GATE_KEYS.filter((k) => !existingKeys.has(k));

  let allItemRows = currentItems;
  if (missingKeys.length > 0) {
    const missingPayloads = missingKeys.map((gateKey) => ({
      driver_id: driverId,
      gate_key: gateKey,
      verified: false,
      evidence_reference: '',
      verified_by: null,
      verified_at: null,
    }));
    const { data: insertedItems, error: insertErr } = await admin
      .from('driver_release_gate_items')
      .upsert(missingPayloads, { onConflict: 'driver_id,gate_key' })
      .select('*');

    if (insertErr) {
      return {
        gate: mapReleaseGateRow(driverId, gateRow),
        items: orderGateItems(driverId, currentItems),
        error: insertErr.message,
      };
    }
    allItemRows = [
      ...currentItems,
      ...((insertedItems ?? []) as Array<Record<string, unknown>>),
    ];
  }

  return {
    gate: mapReleaseGateRow(driverId, gateRow),
    items: orderGateItems(driverId, allItemRows),
  };
}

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
  const idCheck = uuidSchema.safeParse(id);
  if (!idCheck.success) {
    return NextResponse.json({ error: 'Invalid driver ID.' }, { status: 400 });
  }

  if (id === session.userId) {
    return NextResponse.json(
      { error: 'Self-approval and self-status changes are prohibited.' },
      { status: 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const { data: driver, error: driverErr } = await admin
    .from('drivers')
    .select('id')
    .eq('id', id)
    .maybeSingle();

  if (driverErr) {
    return NextResponse.json({ error: driverErr.message }, { status: 500 });
  }
  if (!driver) {
    return NextResponse.json({ error: 'Driver record not found.' }, { status: 404 });
  }

  const loaded = await ensureGateAndItems(admin, id);
  if (loaded.error) {
    return NextResponse.json({ error: loaded.error }, { status: 400 });
  }

  return NextResponse.json({
    ok: true,
    gate: loaded.gate,
    items: loaded.items,
  });
}

export async function POST(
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
  const idCheck = uuidSchema.safeParse(id);
  if (!idCheck.success) {
    return NextResponse.json({ error: 'Invalid driver ID.' }, { status: 400 });
  }

  if (id === session.userId) {
    return NextResponse.json(
      { error: 'Self-approval and self-status changes are prohibited.' },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = releaseGateActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid release-gate request.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const { data: driver, error: driverErr } = await admin
    .from('drivers')
    .select('id')
    .eq('id', id)
    .maybeSingle();

  if (driverErr) {
    return NextResponse.json({ error: driverErr.message }, { status: 500 });
  }
  if (!driver) {
    return NextResponse.json({ error: 'Driver record not found.' }, { status: 404 });
  }

  const initial = await ensureGateAndItems(admin, id);
  if (initial.error) {
    return NextResponse.json({ error: initial.error }, { status: 400 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const nowIso = new Date().toISOString();
  const payload = parsed.data;

  if (payload.action === 'verify_gate') {
    const { error: itemErr } = await admin
      .from('driver_release_gate_items')
      .upsert(
        {
          driver_id: id,
          gate_key: payload.gateKey,
          verified: true,
          evidence_reference: payload.evidenceReference,
          verified_by: session.userId,
          verified_at: nowIso,
        },
        { onConflict: 'driver_id,gate_key' }
      )
      .select('*')
      .single();

    if (itemErr) {
      return NextResponse.json({ error: itemErr.message }, { status: 400 });
    }

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_release_gate_verified',
      entityType: 'driver_release_gate_items',
      entityId: id,
      metadata: {
        driverId: id,
        gateKey: payload.gateKey,
        status: initial.gate.release_status,
      },
      ip,
    });
  } else if (payload.action === 'unverify_gate') {
    const { error: itemErr } = await admin
      .from('driver_release_gate_items')
      .update({
        verified: false,
        verified_by: null,
        verified_at: null,
      })
      .eq('driver_id', id)
      .eq('gate_key', payload.gateKey)
      .select('*')
      .single();

    if (itemErr) {
      return NextResponse.json({ error: itemErr.message }, { status: 400 });
    }

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_release_gate_unverified',
      entityType: 'driver_release_gate_items',
      entityId: id,
      metadata: {
        driverId: id,
        gateKey: payload.gateKey,
        status: initial.gate.release_status,
      },
      ip,
    });
  } else if (payload.action === 'release') {
    if (!canRelease(initial.items)) {
      return NextResponse.json(
        { error: 'All six release gates must be verified before releasing a driver to service.' },
        { status: 400 }
      );
    }

    const updated = await upsertGateRecord(admin, id, {
      release_status: 'released',
      release_scope: payload.releaseScope,
      limitations: payload.limitations?.trim() ?? '',
      reason_category: null,
      released_by: session.userId,
      released_at: nowIso,
      status_changed_by: session.userId,
      status_changed_at: nowIso,
    });

    if (updated.error) {
      return NextResponse.json({ error: updated.error.message }, { status: 400 });
    }

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_driver_released',
      entityType: 'driver_release_gates',
      entityId: id,
      metadata: {
        driverId: id,
        status: 'released',
      },
      ip,
    });
  } else if (payload.action === 'set_status') {
    const updated = await upsertGateRecord(admin, id, {
      release_status: payload.status,
      reason_category: payload.reasonCategory ?? null,
      status_changed_by: session.userId,
      status_changed_at: nowIso,
    });

    if (updated.error) {
      return NextResponse.json({ error: updated.error.message }, { status: 400 });
    }

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_driver_status_changed',
      entityType: 'driver_release_gates',
      entityId: id,
      metadata: {
        driverId: id,
        status: payload.status,
        reasonCategory: payload.reasonCategory ?? null,
      },
      ip,
    });
  }

  const [{ data: finalGateRow }, { data: finalItemRows }] = await Promise.all([
    admin.from('driver_release_gates').select('*').eq('driver_id', id).maybeSingle(),
    admin.from('driver_release_gate_items').select('*').eq('driver_id', id),
  ]);

  return NextResponse.json({
    ok: true,
    gate: mapReleaseGateRow(id, finalGateRow as Record<string, unknown> | null),
    items: orderGateItems(id, (finalItemRows ?? []) as Array<Record<string, unknown>>),
  });
}
