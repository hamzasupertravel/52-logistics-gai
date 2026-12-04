import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { disableUserAccess, isMissingColumnError, type AdminClient } from '@/lib/admin/user-access';
import { recordAuditEvent } from '@/lib/audit';
import {
  DEFAULT_OFFBOARDING_ITEMS,
  isOffboardingItemResolved,
  mapOffboardingCaseRow,
  mapOffboardingItemRow,
  OFFBOARDING_REASON_CATEGORIES,
} from '@/lib/domain/offboarding';

const startOffboardingSchema = z.object({
  userId: z.string().uuid('Valid userId is required.'),
  reasonCategory: z.enum(OFFBOARDING_REASON_CATEGORIES),
  effectiveAt: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => !val || !Number.isNaN(Date.parse(val)),
      'Effective date/time must be a valid timestamp.'
    ),
});

async function insertOffboardingCase(
  admin: AdminClient,
  params: {
    userId: string;
    reasonCategory: string;
    effectiveAt: string;
    startedBy: string;
  }
) {
  const base = {
    user_id: params.userId,
    reason_category: params.reasonCategory,
    effective_at: params.effectiveAt,
    status: 'open',
  };

  const first = await admin
    .from('offboarding_cases')
    .insert({ ...base, started_by: params.startedBy })
    .select('*')
    .single();

  if (first.error && isMissingColumnError(first.error, 'started_by')) {
    const retry = await admin
      .from('offboarding_cases')
      .insert({ ...base, initiated_by: params.startedBy })
      .select('*')
      .single();
    if (retry.error && isMissingColumnError(retry.error, 'initiated_by')) {
      return admin.from('offboarding_cases').insert(base).select('*').single();
    }
    return retry;
  }

  return first;
}

async function insertDefaultOffboardingItems(admin: AdminClient, caseId: string) {
  const primaryPayload = DEFAULT_OFFBOARDING_ITEMS.map((item, idx) => ({
    case_id: caseId,
    item_kind: item.item_kind,
    label: item.label,
    status: 'open',
    note: '',
    sort_order: idx,
  }));

  const first = await admin.from('offboarding_items').insert(primaryPayload).select('*');
  if (!first.error || !isMissingColumnError(first.error)) {
    return first;
  }

  const keyField = isMissingColumnError(first.error, 'item_kind')
    ? 'item_type'
    : 'item_kind';
  const labelField = isMissingColumnError(first.error, 'label') ? 'title' : 'label';
  const includeSortOrder = !isMissingColumnError(first.error, 'sort_order');

  const altPayload = DEFAULT_OFFBOARDING_ITEMS.map((item, idx) => ({
    case_id: caseId,
    [keyField]: item.item_kind,
    [labelField]: item.label,
    status: 'open',
    note: '',
    ...(includeSortOrder ? { sort_order: idx } : {}),
  }));

  const second = await admin.from('offboarding_items').insert(altPayload).select('*');
  if (second.error && isMissingColumnError(second.error, 'item_type')) {
    const thirdPayload = DEFAULT_OFFBOARDING_ITEMS.map((item, idx) => ({
      case_id: caseId,
      category: item.item_kind,
      [labelField]: item.label,
      status: 'open',
      note: '',
      ...(includeSortOrder ? { sort_order: idx } : {}),
    }));
    return admin.from('offboarding_items').insert(thirdPayload).select('*');
  }
  return second;
}

async function suspendDriverReleaseGateIfPresent(
  admin: AdminClient,
  userId: string,
  actorId: string,
  nowIso: string
): Promise<{ present: boolean; error?: string }> {
  const { data: existingGate, error: gateReadErr } = await admin
    .from('driver_release_gates')
    .select('*')
    .eq('driver_id', userId)
    .maybeSingle();

  if (gateReadErr) {
    return { present: false, error: gateReadErr.message };
  }
  if (!existingGate) {
    return { present: false };
  }

  const updateFields = {
    release_status: 'suspended',
    reason_category: 'administrative',
    status_changed_by: actorId,
    status_changed_at: nowIso,
  };

  const first = await admin
    .from('driver_release_gates')
    .update(updateFields)
    .eq('driver_id', userId)
    .select('*')
    .single();

  if (first.error && isMissingColumnError(first.error, 'release_status')) {
    const { error: retryErr } = await admin
      .from('driver_release_gates')
      .update({
        status: 'suspended',
        reason_category: 'administrative',
        status_changed_by: actorId,
        status_changed_at: nowIso,
      })
      .eq('driver_id', userId)
      .select('*')
      .single();
    if (retryErr) {
      return { present: true, error: retryErr.message };
    }
    return { present: true };
  }

  if (first.error) {
    return { present: true, error: first.error.message };
  }

  return { present: true };
}

export async function GET(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!session.authorizedManagement) {
    return NextResponse.json(
      { error: 'Authorized management approval is required.' },
      { status: 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const statusFilter = request.nextUrl.searchParams.get('status');
  let casesQuery = admin
    .from('offboarding_cases')
    .select('*')
    .order('created_at', { ascending: false });

  if (statusFilter === 'open' || statusFilter === 'closed') {
    casesQuery = casesQuery.eq('status', statusFilter);
  }

  const [{ data: rawCases, error: casesErr }, { data: rawItems, error: itemsErr }, { data: rawProfiles }] =
    await Promise.all([
      casesQuery,
      admin.from('offboarding_items').select('*'),
      admin.from('profiles').select('id, email, full_name, role, account_status'),
    ]);

  if (casesErr || itemsErr) {
    return NextResponse.json(
      { error: casesErr?.message || itemsErr?.message || 'Unable to load offboarding cases.' },
      { status: 500 }
    );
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

  const itemsByCase = new Map<string, ReturnType<typeof mapOffboardingItemRow>[]>();
  (rawItems ?? []).forEach((row, idx) => {
    const item = mapOffboardingItemRow(row as Record<string, unknown>, idx);
    const list = itemsByCase.get(item.case_id) ?? [];
    list.push(item);
    itemsByCase.set(item.case_id, list);
  });

  const cases = (rawCases ?? []).map((row) => {
    const c = mapOffboardingCaseRow(row as Record<string, unknown>);
    const items = (itemsByCase.get(c.id) ?? []).sort((a, b) => a.sort_order - b.sort_order);
    const resolvedCount = items.filter((i) => isOffboardingItemResolved(i.status)).length;
    const openCount = items.length - resolvedCount;
    return {
      ...c,
      subject: profileMap.get(c.user_id) ?? null,
      startedByProfile: c.started_by ? profileMap.get(c.started_by) ?? null : null,
      closedByProfile: c.closed_by ? profileMap.get(c.closed_by) ?? null : null,
      totalItems: items.length,
      resolvedItems: resolvedCount,
      openItems: openCount,
    };
  });

  return NextResponse.json({ ok: true, cases });
}

export async function POST(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!session.authorizedManagement) {
    return NextResponse.json(
      { error: 'Authorized management approval is required.' },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = startOffboardingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid offboarding request.' },
      { status: 400 }
    );
  }

  const { userId, reasonCategory } = parsed.data;
  if (userId === session.userId) {
    return NextResponse.json(
      { error: 'Administrators cannot start offboarding on their own account.' },
      { status: 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const { data: targetProfile, error: targetErr } = await admin
    .from('profiles')
    .select('id, email, full_name, role, account_status')
    .eq('id', userId)
    .maybeSingle();

  if (targetErr) {
    return NextResponse.json({ error: targetErr.message }, { status: 500 });
  }
  if (!targetProfile) {
    return NextResponse.json({ error: 'User profile not found.' }, { status: 404 });
  }

  if (targetProfile.role === 'admin' && targetProfile.account_status === 'active') {
    const { data: otherActiveAdmins, error: adminCheckErr } = await admin
      .from('profiles')
      .select('id')
      .eq('role', 'admin')
      .eq('account_status', 'active')
      .neq('id', userId);

    if (adminCheckErr) {
      return NextResponse.json({ error: adminCheckErr.message }, { status: 500 });
    }

    if ((otherActiveAdmins ?? []).length === 0) {
      return NextResponse.json(
        { error: 'Cannot offboard the last active administrator.' },
        { status: 400 }
      );
    }
  }

  const { data: existingOpenCases, error: openCaseErr } = await admin
    .from('offboarding_cases')
    .select('id, status')
    .eq('user_id', userId)
    .eq('status', 'open');

  if (openCaseErr) {
    return NextResponse.json({ error: openCaseErr.message }, { status: 500 });
  }
  if ((existingOpenCases ?? []).length > 0) {
    return NextResponse.json(
      { error: 'This user already has an open offboarding case.' },
      { status: 409 }
    );
  }

  const nowIso = new Date().toISOString();
  const effectiveAtIso = parsed.data.effectiveAt
    ? new Date(parsed.data.effectiveAt).toISOString()
    : nowIso;

  const { data: insertedCase, error: caseInsertErr } = await insertOffboardingCase(admin, {
    userId,
    reasonCategory,
    effectiveAt: effectiveAtIso,
    startedBy: session.userId,
  });

  if (caseInsertErr || !insertedCase) {
    return NextResponse.json(
      { error: caseInsertErr?.message || 'Unable to create offboarding case.' },
      { status: 400 }
    );
  }

  const caseRecord = mapOffboardingCaseRow(insertedCase as Record<string, unknown>);
  const { data: insertedItems, error: itemsInsertErr } = await insertDefaultOffboardingItems(
    admin,
    caseRecord.id
  );

  if (itemsInsertErr) {
    return NextResponse.json(
      { error: itemsInsertErr.message || 'Unable to create default offboarding items.' },
      { status: 400 }
    );
  }

  const accessRes = await disableUserAccess(admin, {
    userId,
    disabledReason: reasonCategory,
    nowIso,
  });

  if (!accessRes.ok) {
    return NextResponse.json({ error: accessRes.error }, { status: accessRes.status });
  }

  const gateRes = await suspendDriverReleaseGateIfPresent(
    admin,
    userId,
    session.userId,
    nowIso
  );
  if (gateRes.error) {
    return NextResponse.json({ error: gateRes.error }, { status: 400 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_offboarding_started',
    entityType: 'offboarding_cases',
    entityId: caseRecord.id,
    metadata: {
      caseId: caseRecord.id,
      userId,
      reasonCategory,
      effectiveAt: effectiveAtIso,
      status: 'open',
      itemCount: (insertedItems ?? []).length,
      releaseGateSuspended: gateRes.present,
    },
    ip,
  });

  const mappedItems = ((insertedItems ?? []) as Array<Record<string, unknown>>).map((r, idx) =>
    mapOffboardingItemRow(r, idx)
  );

  return NextResponse.json(
    {
      ok: true,
      case: caseRecord,
      items: mappedItems,
    },
    { status: 201 }
  );
}
