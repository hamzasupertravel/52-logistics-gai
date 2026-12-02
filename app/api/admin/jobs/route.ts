import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { adminJobMutationSchema, findForbiddenLocationField } from '@/lib/admin/validation';

async function saveJob(request: NextRequest, isCreate: boolean) {
  const guard = await requireApiRole(['admin', 'content_manager']);
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = adminJobMutationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid job payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const forbidden = findForbiddenLocationField({
    title: d.title,
    terminalLocation: d.terminalLocation,
    standardCopy: d.standardCopy,
    summary: d.summary,
    paySummary: d.paySummary,
    benefitsSummary: d.benefitsSummary,
    qualificationsSummary: d.qualificationsSummary,
  });
  if (forbidden) {
    return NextResponse.json({ error: forbidden }, { status: 400 });
  }

  // Only admin may mark job pay/benefits/qualifications details as owner-approved
  if (d.detailsOwnerApproved && session.role !== 'admin') {
    const adminCheck = createSupabaseAdminClient();
    const existingApproved =
      d.id && adminCheck
        ? (
            await adminCheck
              .from('jobs')
              .select('details_owner_approved')
              .eq('id', d.id)
              .maybeSingle()
          ).data?.details_owner_approved
        : false;
    if (!existingApproved) {
      return NextResponse.json(
        { error: 'Only an Administrator may mark job pay, benefits, and qualification details owner-approved.' },
        { status: 403 }
      );
    }
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  let resolvedTerminalId: string | null = d.terminalId ?? null;
  let resolvedTerminalLocation = d.terminalLocation;
  if (resolvedTerminalId) {
    const { data: termRow, error: termErr } = await admin
      .from('terminals')
      .select('id, name, street, city, state, zip, is_active')
      .eq('id', resolvedTerminalId)
      .maybeSingle();
    if (termErr || !termRow) {
      return NextResponse.json({ error: 'Selected terminal was not found.' }, { status: 400 });
    }
    if (!termRow.is_active) {
      let keepingExisting = false;
      if (!isCreate && d.id) {
        const { data: existingJob } = await admin
          .from('jobs')
          .select('terminal_id')
          .eq('id', d.id)
          .maybeSingle();
        keepingExisting = existingJob?.terminal_id === resolvedTerminalId;
      }
      if (!keepingExisting) {
        return NextResponse.json(
          { error: 'Deactivated terminals cannot be assigned to new or updated openings.' },
          { status: 400 }
        );
      }
    }
    if (!resolvedTerminalLocation || resolvedTerminalLocation === 'Terminal 170 — Lewisberry, PA') {
      resolvedTerminalLocation = `${termRow.name} — ${termRow.street}, ${termRow.city}, ${termRow.state} ${termRow.zip}`;
    }
  }

  const payload = {
    slug: d.slug,
    title: d.title,
    position_type: d.positionType,
    days_schedule: d.daysSchedule,
    hours_schedule: d.hoursSchedule,
    terminal_id: resolvedTerminalId,
    terminal_location: resolvedTerminalLocation,
    standard_copy: d.standardCopy,
    summary: d.summary,
    pay_summary: d.paySummary || null,
    benefits_summary: d.benefitsSummary || null,
    qualifications_summary: d.qualificationsSummary || null,
    details_owner_approved: d.detailsOwnerApproved,
    status: d.status,
    sort_order: d.sortOrder,
  };

  const query =
    !isCreate && d.id
      ? admin.from('jobs').update(payload).eq('id', d.id).select('*').single()
      : admin.from('jobs').upsert(payload, { onConflict: 'slug' }).select('*').single();

  const { data: saved, error } = await query;
  if (error || !saved) {
    return NextResponse.json({ error: error?.message || 'Unable to save opening.' }, { status: 500 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: isCreate ? 'admin_job_created' : 'admin_job_updated',
    entityType: 'jobs',
    entityId: saved.id,
    metadata: {
      slug: saved.slug,
      status: saved.status,
      detailsOwnerApproved: saved.details_owner_approved,
    },
    ip,
  });

  return NextResponse.json({ ok: true, job: saved });
}

export async function POST(request: NextRequest) {
  return saveJob(request, true);
}

export async function PATCH(request: NextRequest) {
  return saveJob(request, false);
}
