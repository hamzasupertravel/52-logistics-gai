import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { adminDriverUpdateSchema, findForbiddenLocationField } from '@/lib/admin/validation';
import { renderAndSendTemplateEmail } from '@/lib/email/mailer';
import { EMAIL_TEMPLATE_CATALOG } from '@/lib/email/templates';
import { getSiteUrl } from '@/lib/env';
import { resolveTerminalName, terminalApplies } from '@/lib/domain/terminals';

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

  const { data: driver } = await admin
    .from('drivers')
    .select(
      'id, employee_code, terminal_id, hire_date, disabled_at, terminals(name), profiles(email, full_name, role, account_status)'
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
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

  if (d.action === 'update_details') {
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

    return NextResponse.json({ ok: true });
  }

  if (d.action === 'disable_access') {
    if (!d.reason || d.reason.trim().length < 3) {
      return NextResponse.json(
        { error: 'Provide an audit reason before disabling a driver account.' },
        { status: 400 }
      );
    }

    const { error: banErr } = await admin.auth.admin.updateUserById(driver.id, {
      ban_duration: '876000h',
    });
    if (banErr) {
      return NextResponse.json(
        { error: `Failed to revoke driver authentication access: ${banErr.message}` },
        { status: 500 }
      );
    }

    const nowIso = new Date().toISOString();
    const [{ error: drvErr }, { error: profErr }] = await Promise.all([
      admin
        .from('drivers')
        .update({ disabled_at: nowIso, disabled_reason: d.reason.trim() })
        .eq('id', driver.id),
      admin
        .from('profiles')
        .update({ account_status: 'inactive_disabled' })
        .eq('id', driver.id),
    ]);

    if (drvErr || profErr) {
      return NextResponse.json(
        { error: drvErr?.message || profErr?.message || 'Unable to update disabled status.' },
        { status: 500 }
      );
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
