import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { disableUserAccess } from '@/lib/admin/user-access';
import { recordAuditEvent } from '@/lib/audit';
import { adminDriverUpdateSchema, findForbiddenLocationField } from '@/lib/admin/validation';
import { renderAndSendTemplateEmail } from '@/lib/email/mailer';
import { EMAIL_TEMPLATE_CATALOG } from '@/lib/email/templates';
import { getSiteUrl } from '@/lib/env';
import { resolveTerminalName, terminalApplies } from '@/lib/domain/terminals';
import {
  calculateDueAt,
  lessonVisibleToDriver,
  type DriverVisibilityContext,
} from '@/lib/domain/system-lessons';
import { normalizeReleaseStatus, type ReleaseStatus } from '@/lib/domain/release-gate';

type AdminClient = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

async function assignApprovedSystemLessonsToDrivers(
  admin: AdminClient,
  targetDrivers: Array<{
    id: string;
    terminal_id: string | null;
    disabled_at: string | null;
    account_status?: string | null;
  }>
): Promise<{
  assignedRowsCount: number;
  createdCount: number;
  skippedExistingCount: number;
  preservedCount: number;
  eligibleDriversCount: number;
  approvedLessonsCount: number;
  error?: string;
}> {
  if (targetDrivers.length === 0) {
    return {
      assignedRowsCount: 0,
      createdCount: 0,
      skippedExistingCount: 0,
      preservedCount: 0,
      eligibleDriversCount: 0,
      approvedLessonsCount: 0,
    };
  }

  const [{ data: approvedLessons, error: lessonsErr }, { data: sysResources, error: sysErr }] =
    await Promise.all([
      admin
        .from('system_lessons')
        .select(
          'id, system_resource_id, version_number, due_days, is_restricted, terminal_ids, approval_state'
        )
        .eq('approval_state', 'approved'),
      admin
        .from('system_resources')
        .select('id, is_restricted, owner_approved, terminal_ids'),
    ]);

  if (lessonsErr || sysErr) {
    return {
      assignedRowsCount: 0,
      createdCount: 0,
      skippedExistingCount: 0,
      preservedCount: 0,
      eligibleDriversCount: targetDrivers.length,
      approvedLessonsCount: 0,
      error: lessonsErr?.message || sysErr?.message || 'Unable to load system lessons.',
    };
  }

  const lessons = approvedLessons ?? [];
  if (lessons.length === 0) {
    return {
      assignedRowsCount: 0,
      createdCount: 0,
      skippedExistingCount: 0,
      preservedCount: 0,
      eligibleDriversCount: targetDrivers.length,
      approvedLessonsCount: 0,
    };
  }

  const sysById = new Map<
    string,
    { id: string; is_restricted: boolean; owner_approved: boolean; terminal_ids: string[] | null }
  >();
  for (const s of sysResources ?? []) {
    sysById.set(String(s.id), {
      id: String(s.id),
      is_restricted: Boolean(s.is_restricted),
      owner_approved: Boolean(s.owner_approved),
      terminal_ids: (s.terminal_ids as string[] | null) ?? [],
    });
  }

  const driverIds = targetDrivers.map((d) => d.id);
  const lessonIds = lessons.map((l) => String(l.id));
  const [{ data: existingProg, error: existingErr }, { data: releaseGateRows }] = await Promise.all([
    admin
      .from('system_lesson_progress')
      .select('driver_id, system_lesson_id, lesson_version')
      .in('driver_id', driverIds)
      .in('system_lesson_id', lessonIds),
    admin.from('driver_release_gates').select('*').in('driver_id', driverIds),
  ]);

  if (existingErr) {
    return {
      assignedRowsCount: 0,
      createdCount: 0,
      skippedExistingCount: 0,
      preservedCount: 0,
      eligibleDriversCount: targetDrivers.length,
      approvedLessonsCount: lessons.length,
      error: existingErr.message,
    };
  }

  const releaseStatusByDriver = new Map<string, ReleaseStatus>();
  for (const row of releaseGateRows ?? []) {
    const rec = row as Record<string, unknown>;
    const dId = String(rec.driver_id || '');
    const raw = typeof rec.status === 'string' ? rec.status : null;
    if (dId) {
      releaseStatusByDriver.set(dId, normalizeReleaseStatus(raw));
    }
  }

  const existingKeys = new Set<string>();
  for (const row of existingProg ?? []) {
    existingKeys.add(
      `${String(row.driver_id)}:${String(row.system_lesson_id)}:${Number(row.lesson_version || 1)}`
    );
  }

  const now = new Date();
  const rowsToInsert: Array<Record<string, unknown>> = [];
  let skippedExistingCount = 0;

  for (const driver of targetDrivers) {
    const driverCtx: DriverVisibilityContext = {
      id: driver.id,
      terminal_id: driver.terminal_id,
      disabled_at: driver.disabled_at,
      account_status: driver.account_status ?? 'active',
      release_status: releaseStatusByDriver.get(driver.id) ?? 'not_released',
    };

    for (const lesson of lessons) {
      const sys = sysById.get(String(lesson.system_resource_id));
      if (!sys) continue;
      if (
        !lessonVisibleToDriver(
          {
            approval_state: String(lesson.approval_state),
            terminal_ids: (lesson.terminal_ids as string[] | null) ?? [],
            is_restricted: Boolean(lesson.is_restricted),
          },
          driverCtx,
          sys
        )
      ) {
        continue;
      }

      const versionNumber = Number(lesson.version_number ?? 1) || 1;
      const key = `${driver.id}:${String(lesson.id)}:${versionNumber}`;
      if (existingKeys.has(key)) {
        skippedExistingCount += 1;
        continue;
      }
      existingKeys.add(key);

      rowsToInsert.push({
        driver_id: driver.id,
        system_lesson_id: String(lesson.id),
        lesson_version: versionNumber,
        status: 'not_started',
        links_opened: [],
        due_at: calculateDueAt(
          typeof lesson.due_days === 'number' ? lesson.due_days : null,
          now
        ),
      });
    }
  }

  if (rowsToInsert.length > 0) {
    const { error: insertErr } = await admin.from('system_lesson_progress').insert(rowsToInsert);
    if (insertErr) {
      return {
        assignedRowsCount: 0,
        createdCount: 0,
        skippedExistingCount,
        preservedCount: skippedExistingCount,
        eligibleDriversCount: targetDrivers.length,
        approvedLessonsCount: lessons.length,
        error: insertErr.message,
      };
    }
  }

  return {
    assignedRowsCount: rowsToInsert.length,
    createdCount: rowsToInsert.length,
    skippedExistingCount,
    preservedCount: skippedExistingCount,
    eligibleDriversCount: targetDrivers.length,
    approvedLessonsCount: lessons.length,
  };
}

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

  const parsed = adminDriverUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid driver update payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const forbidden = findForbiddenLocationField({ terminal: d.terminal, reason: d.reason });
  if (forbidden) {
    return NextResponse.json({ error: forbidden }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

  if (d.action === 'bulk_assign_systems_orientation') {
    if (d.terminalId) {
      const { data: termRow } = await admin
        .from('terminals')
        .select('id')
        .eq('id', d.terminalId)
        .maybeSingle();
      if (!termRow) {
        return NextResponse.json({ error: 'Selected terminal was not found.' }, { status: 400 });
      }
    }

    let driversQuery = admin
      .from('drivers')
      .select('id, terminal_id, disabled_at, profiles(account_status)')
      .is('disabled_at', null);

    if (d.terminalId) {
      driversQuery = driversQuery.eq('terminal_id', d.terminalId);
    }

    const { data: driverRows, error: driversErr } = await driversQuery;
    if (driversErr) {
      return NextResponse.json({ error: driversErr.message }, { status: 500 });
    }

    const activeDrivers = (driverRows ?? [])
      .map((row) => {
        const pRaw = row.profiles as unknown as
          | { account_status?: string }
          | Array<{ account_status?: string }>
          | null;
        const p = Array.isArray(pRaw) ? pRaw[0] : pRaw;
        return {
          id: String(row.id),
          terminal_id: (row.terminal_id as string | null) ?? null,
          disabled_at: (row.disabled_at as string | null) ?? null,
          account_status: p?.account_status ?? 'active',
        };
      })
      .filter((dr) => !dr.disabled_at && dr.account_status === 'active');

    const result = await assignApprovedSystemLessonsToDrivers(admin, activeDrivers);
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 500 });
    }

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_bulk_systems_orientation_assigned',
      entityType: 'system_lesson_progress',
      entityId: d.terminalId || 'all_terminals',
      metadata: {
        terminalId: d.terminalId || 'all',
        eligibleDriversCount: result.eligibleDriversCount,
        assignedRowsCount: result.assignedRowsCount,
        skippedExistingCount: result.skippedExistingCount,
      },
      ip,
    });

    return NextResponse.json({
      ok: true,
      ...result,
    });
  }

  if (!d.driverId) {
    return NextResponse.json({ error: 'Driver ID is required for this action.' }, { status: 400 });
  }

  const { data: driver } = await admin
    .from('drivers')
    .select(
      'id, employee_code, terminal_id, is_flex, hire_date, disabled_at, terminals(name), profiles(email, full_name, role, account_status)'
    )
    .eq('id', d.driverId)
    .maybeSingle();

  if (!driver) {
    return NextResponse.json({ error: 'Driver record not found.' }, { status: 404 });
  }

  const pRaw = driver.profiles as unknown as
    | { email?: string; full_name?: string; role?: string; account_status?: string }
    | Array<{ email?: string; full_name?: string; role?: string; account_status?: string }>
    | null;
  const prof = Array.isArray(pRaw) ? pRaw[0] : pRaw;

  if (d.action === 'assign_systems_orientation') {
    if (driver.disabled_at || prof?.account_status === 'inactive_disabled') {
      return NextResponse.json(
        { error: 'Disabled drivers cannot be assigned systems orientation.' },
        { status: 400 }
      );
    }

    const result = await assignApprovedSystemLessonsToDrivers(admin, [
      {
        id: driver.id,
        terminal_id: driver.terminal_id ?? null,
        disabled_at: driver.disabled_at ?? null,
        account_status: prof?.account_status ?? 'active',
      },
    ]);
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 500 });
    }

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_driver_systems_orientation_assigned',
      entityType: 'drivers',
      entityId: driver.id,
      metadata: {
        assignedRowsCount: result.assignedRowsCount,
        skippedExistingCount: result.skippedExistingCount,
      },
      ip,
    });

    return NextResponse.json({
      ok: true,
      ...result,
    });
  }

  if (d.action === 'update_details') {
    const currentIsFlex = Boolean(driver.is_flex);
    const flexChanged = d.isFlex !== undefined && d.isFlex !== currentIsFlex;

    if (flexChanged && (!session.authorizedManagement || session.accountStatus !== 'active')) {
      return NextResponse.json(
        { error: 'Only active administrators with authorized management permission may change the Flex driver setting.' },
        { status: 403 }
      );
    }

    let resolvedTerminalId = driver.terminal_id ?? null;
    let resolvedTerminalName = resolveTerminalName(
      driver.terminals as unknown as { name?: string | null } | Array<{ name?: string | null }> | null
    );

    if (d.terminalId !== undefined) {
      if (d.terminalId === null) {
        resolvedTerminalId = null;
        resolvedTerminalName = 'Terminal not assigned yet';
      } else {
        const { data: termRow, error: termErr } = await admin
          .from('terminals')
          .select('id, name, is_active')
          .eq('id', d.terminalId)
          .maybeSingle();
        if (termErr || !termRow) {
          return NextResponse.json({ error: 'Selected terminal was not found.' }, { status: 400 });
        }
        if (!termRow.is_active && termRow.id !== driver.terminal_id) {
          return NextResponse.json(
            { error: 'Deactivated terminals cannot be assigned to drivers.' },
            { status: 400 }
          );
        }
        resolvedTerminalId = termRow.id;
        resolvedTerminalName = termRow.name;
      }
    }

    const { error } = await admin
      .from('drivers')
      .update({
        employee_code: d.employeeCode ?? null,
        hire_date: d.hireDate ?? null,
        terminal_id: resolvedTerminalId,
        terminal: resolvedTerminalName,
        ...(flexChanged ? { is_flex: d.isFlex } : {}),
      })
      .eq('id', driver.id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_driver_details_updated',
      entityType: 'drivers',
      entityId: driver.id,
      metadata: {
        employeeCode: d.employeeCode ?? null,
        hireDate: d.hireDate ?? null,
        terminalId: resolvedTerminalId,
        terminalName: resolvedTerminalName,
      },
      ip,
    });

    if (flexChanged) {
      await recordAuditEvent({
        actorId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'driver_flex_flag_changed',
        entityType: 'drivers',
        entityId: driver.id,
        metadata: {
          driverId: driver.id,
          isFlex: Boolean(d.isFlex),
        },
        ip,
      });
    }

    return NextResponse.json({ ok: true });
  }

  if (d.action === 'disable_access') {
    if (!d.reason || d.reason.trim().length < 3) {
      return NextResponse.json(
        { error: 'Provide an audit reason before disabling a driver account.' },
        { status: 400 }
      );
    }

    const disabledRes = await disableUserAccess(admin, {
      userId: driver.id,
      disabledReason: d.reason.trim(),
    });
    if (!disabledRes.ok) {
      return NextResponse.json({ error: disabledRes.error }, { status: disabledRes.status });
    }

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_driver_access_disabled',
      entityType: 'drivers',
      entityId: driver.id,
      reason: d.reason.trim(),
      ip,
    });

    return NextResponse.json({ ok: true });
  }

  if (d.action === 'reactivate_access') {
    const { error: unbanErr } = await admin.auth.admin.updateUserById(driver.id, {
      ban_duration: 'none',
    });
    if (unbanErr) {
      return NextResponse.json(
        { error: `Failed to restore driver authentication access: ${unbanErr.message}` },
        { status: 500 }
      );
    }

    const [{ error: drvErr }, { error: profErr }] = await Promise.all([
      admin
        .from('drivers')
        .update({ disabled_at: null, disabled_reason: null })
        .eq('id', driver.id),
      admin
        .from('profiles')
        .update({ account_status: 'active' })
        .eq('id', driver.id),
    ]);

    if (drvErr || profErr) {
      return NextResponse.json(
        { error: drvErr?.message || profErr?.message || 'Unable to restore active status.' },
        { status: 500 }
      );
    }

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_driver_access_reactivated',
      entityType: 'drivers',
      entityId: driver.id,
      reason: d.reason || 'Reactivated by administrator',
      ip,
    });

    return NextResponse.json({ ok: true });
  }

  // assign_onboarding: assign terminal-applicable Driver Academy modules + trigger onboarding_assigned notification
  const { data: modules } = await admin
    .from('modules')
    .select('id, title, terminal_ids')
    .order('sort_order', { ascending: true });

  const dueDate = new Date(Date.now() + 14 * 86_400_000).toISOString();
  const applicableModules = (modules ?? []).filter((m) =>
    terminalApplies((m.terminal_ids as string[] | null) ?? [], driver.terminal_id)
  );
  const rows = applicableModules.map((m) => ({
    driver_id: driver.id,
    object_type: 'module',
    object_id: m.id,
    due_date: dueDate,
    assigned_by: session.userId,
  }));

  if (rows.length > 0) {
    await admin
      .from('assignments')
      .upsert(rows, { onConflict: 'driver_id,object_type,object_id' });
  }

  const tpl = EMAIL_TEMPLATE_CATALOG.find((t) => t.event_key === 'onboarding_assigned')!;
  const mailRes = prof?.email
    ? await renderAndSendTemplateEmail({
        eventKey: 'onboarding_assigned',
        to: prof.email,
        recipientRef: driver.id,
        fallbackSubject: tpl.defaultSubject,
        fallbackBody: tpl.defaultBody,
        variables: {
          items_summary: `${rows.length} Driver Academy modules assigned`,
          due_date: dueDate.slice(0, 10),
          portal_url: `${getSiteUrl()}/portal/academy`,
        },
      })
    : null;

  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_driver_onboarding_assigned',
    entityType: 'drivers',
    entityId: driver.id,
    metadata: { modulesAssigned: rows.length },
    ip,
  });

  return NextResponse.json({
    ok: true,
    modulesAssigned: rows.length,
    emailDelivered: mailRes?.ok ?? false,
    emailNotice: mailRes?.error ?? null,
  });
}

export const POST = PATCH;
