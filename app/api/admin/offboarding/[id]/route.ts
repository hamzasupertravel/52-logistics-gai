import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isMissingColumnError } from '@/lib/admin/user-access';
import { recordAuditEvent } from '@/lib/audit';
import {
  canCloseOffboardingCase,
  mapOffboardingCaseRow,
  mapOffboardingItemRow,
  OFFBOARDING_ITEM_STATUSES,
} from '@/lib/domain/offboarding';

const uuidSchema = z.string().uuid('Invalid case ID.');

const patchItemSchema = z.object({
  itemId: z.string().uuid('Valid itemId is required.'),
  status: z.enum(OFFBOARDING_ITEM_STATUSES),
  note: z
    .string()
    .trim()
    .max(300, 'Note must be 300 characters or less.')
    .optional()
    .default(''),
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
    return NextResponse.json({ error: 'Invalid case ID.' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const [{ data: rawCase, error: caseErr }, { data: rawItems, error: itemsErr }, { data: rawProfiles }] =
    await Promise.all([
      admin.from('offboarding_cases').select('*').eq('id', id).maybeSingle(),
      admin.from('offboarding_items').select('*').eq('case_id', id),
      admin.from('profiles').select('id, email, full_name, role, account_status'),
    ]);

  if (caseErr || itemsErr) {
    return NextResponse.json(
      { error: caseErr?.message || itemsErr?.message || 'Unable to load offboarding case.' },
      { status: 500 }
    );
  }

  if (!rawCase) {
    return NextResponse.json({ error: 'Offboarding case not found.' }, { status: 404 });
  }

  const profileMap = new Map<
    string,
    { id: string; email: string; full_name: string; role: string; account_status: string }
  >();
  for (const p of (rawProfiles ?? []) as Array<Record<string, unknown>>) {
    profileMap.set(String(p.id), {
      id: String(p.id),
      email: String(p.email ?? ''),
      full_name: String(p.full_name ?? ''),
      role: String(p.role ?? ''),
      account_status: String(p.account_status ?? ''),
    });
  }

  const c = mapOffboardingCaseRow(rawCase as Record<string, unknown>);
  const items = ((rawItems ?? []) as Array<Record<string, unknown>>)
    .map((r, idx) => {
      const mapped = mapOffboardingItemRow(r, idx);
      return {
        ...mapped,
        resolvedByProfile: mapped.resolved_by ? profileMap.get(mapped.resolved_by) ?? null : null,
      };
    })
    .sort((a, b) => a.sort_order - b.sort_order);

  return NextResponse.json({
    ok: true,
    case: {
      ...c,
      subject: profileMap.get(c.user_id) ?? null,
      startedByProfile: c.started_by ? profileMap.get(c.started_by) ?? null : null,
      closedByProfile: c.closed_by ? profileMap.get(c.closed_by) ?? null : null,
    },
    items,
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
    return NextResponse.json({ error: 'Invalid case ID.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = patchItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid offboarding item update.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const { data: rawCase, error: caseErr } = await admin
    .from('offboarding_cases')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (caseErr) {
    return NextResponse.json({ error: caseErr.message }, { status: 500 });
  }
  if (!rawCase) {
    return NextResponse.json({ error: 'Offboarding case not found.' }, { status: 404 });
  }

  const caseRecord = mapOffboardingCaseRow(rawCase as Record<string, unknown>);
  if (caseRecord.user_id === session.userId) {
    return NextResponse.json(
      { error: 'You cannot resolve items on your own offboarding case.' },
      { status: 403 }
    );
  }

  if (caseRecord.status === 'closed') {
    return NextResponse.json(
      { error: 'Closed offboarding cases cannot be edited.' },
      { status: 400 }
    );
  }

  const { itemId, status, note } = parsed.data;
  const nowIso = new Date().toISOString();
  const isOpen = status === 'open';
  const patchPayload = {
    status,
    note,
    resolved_by: isOpen ? null : session.userId,
    resolved_at: isOpen ? null : nowIso,
  };

  let updateRes = await admin
    .from('offboarding_items')
    .update(patchPayload)
    .eq('id', itemId)
    .eq('case_id', id)
    .select('*')
    .maybeSingle();

  if (updateRes.error && isMissingColumnError(updateRes.error, 'note')) {
    updateRes = await admin
      .from('offboarding_items')
      .update({
        status,
        notes: note,
        resolved_by: isOpen ? null : session.userId,
        resolved_at: isOpen ? null : nowIso,
      })
      .eq('id', itemId)
      .eq('case_id', id)
      .select('*')
      .maybeSingle();
  }

  if (updateRes.error) {
    return NextResponse.json({ error: updateRes.error.message }, { status: 400 });
  }
  if (!updateRes.data) {
    return NextResponse.json({ error: 'Offboarding item not found.' }, { status: 404 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_offboarding_item_resolved',
    entityType: 'offboarding_items',
    entityId: itemId,
    metadata: {
      caseId: id,
      itemId,
      status,
    },
    ip,
  });

  return NextResponse.json({
    ok: true,
    item: mapOffboardingItemRow(updateRes.data as Record<string, unknown>),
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
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid case ID.' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const [{ data: rawCase, error: caseErr }, { data: rawItems, error: itemsErr }] =
    await Promise.all([
      admin.from('offboarding_cases').select('*').eq('id', id).maybeSingle(),
      admin.from('offboarding_items').select('*').eq('case_id', id),
    ]);

  if (caseErr || itemsErr) {
    return NextResponse.json(
      { error: caseErr?.message || itemsErr?.message || 'Unable to load offboarding case.' },
      { status: 500 }
    );
  }
  if (!rawCase) {
    return NextResponse.json({ error: 'Offboarding case not found.' }, { status: 404 });
  }

  const caseRecord = mapOffboardingCaseRow(rawCase as Record<string, unknown>);
  if (caseRecord.user_id === session.userId) {
    return NextResponse.json(
      { error: 'You cannot close your own offboarding case.' },
      { status: 403 }
    );
  }

  if (caseRecord.status === 'closed') {
    return NextResponse.json({ error: 'Offboarding case is already closed.' }, { status: 400 });
  }

  const items = ((rawItems ?? []) as Array<Record<string, unknown>>).map((r, idx) =>
    mapOffboardingItemRow(r, idx)
  );
  if (!canCloseOffboardingCase(items)) {
    return NextResponse.json(
      { error: 'All offboarding checklist items must be resolved before closing the case.' },
      { status: 400 }
    );
  }

  const nowIso = new Date().toISOString();
  const { data: closedRow, error: closeErr } = await admin
    .from('offboarding_cases')
    .update({
      status: 'closed',
      closed_by: session.userId,
      closed_at: nowIso,
    })
    .eq('id', id)
    .select('*')
    .single();

  if (closeErr || !closedRow) {
    return NextResponse.json(
      { error: closeErr?.message || 'Unable to close offboarding case.' },
      { status: 400 }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_offboarding_closed',
    entityType: 'offboarding_cases',
    entityId: id,
    metadata: {
      caseId: id,
      userId: caseRecord.user_id,
      status: 'closed',
    },
    ip,
  });

  return NextResponse.json({
    ok: true,
    case: mapOffboardingCaseRow(closedRow as Record<string, unknown>),
  });
}
