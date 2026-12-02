import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { adminTerminalSchema, findForbiddenLocationField } from '@/lib/admin/validation';

export async function GET() {
  const guard = await requireApiRole(['admin', 'content_manager', 'recruiter']);
  if (!guard.ok) return guard.response;

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const { data, error } = await admin
    .from('terminals')
    .select(
      'id, code, name, street, city, state, zip, operation_types, is_active, address_verified, map_pin_enabled, sort_order, created_at, updated_at'
    )
    .order('sort_order', { ascending: true })
    .order('code', { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ terminals: data ?? [] });
}

async function saveTerminal(request: NextRequest, isCreate: boolean) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = adminTerminalSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid terminal payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const forbidden = findForbiddenLocationField({
    code: d.code,
    name: d.name,
    street: d.street,
    city: d.city,
    state: d.state,
    zip: d.zip,
    operationTypes: d.operationTypes,
  });
  if (forbidden) {
    return NextResponse.json({ error: forbidden }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const payload = {
    code: d.code,
    name: d.name,
    street: d.street,
    city: d.city,
    state: d.state,
    zip: d.zip,
    operation_types: d.operationTypes,
    is_active: d.isActive,
    address_verified: d.addressVerified,
    map_pin_enabled: d.mapPinEnabled,
    sort_order: d.sortOrder,
    updated_at: new Date().toISOString(),
  };

  const query =
    !isCreate && d.id
      ? admin.from('terminals').update(payload).eq('id', d.id).select('*').single()
      : admin.from('terminals').upsert(payload, { onConflict: 'code' }).select('*').single();

  const { data: saved, error } = await query;
  if (error || !saved) {
    return NextResponse.json({ error: error?.message || 'Unable to save terminal.' }, { status: 500 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: isCreate ? 'admin_terminal_created' : 'admin_terminal_updated',
    entityType: 'terminals',
    entityId: saved.id,
    metadata: {
      code: saved.code,
      city: saved.city,
      state: saved.state,
      isActive: saved.is_active,
      addressVerified: saved.address_verified,
      mapPinEnabled: saved.map_pin_enabled,
    },
    ip,
  });

  return NextResponse.json({ ok: true, terminal: saved });
}

export async function POST(request: NextRequest) {
  return saveTerminal(request, true);
}

export async function PATCH(request: NextRequest) {
  return saveTerminal(request, false);
}

export async function DELETE() {
  return NextResponse.json(
    {
      error:
        'Operating terminals cannot be deleted. Deactivate a terminal instead to preserve historical jobs, drivers, and applications.',
    },
    { status: 405 }
  );
}
