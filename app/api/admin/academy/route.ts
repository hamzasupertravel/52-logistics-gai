import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { adminAcademyMutationSchema, findForbiddenLocationField } from '@/lib/admin/validation';

export async function POST(request: NextRequest) {
  const guard = await requireApiRole(['admin', 'content_manager']);
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = adminAcademyMutationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid Academy update payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

  if (d.action === 'save_module_version') {
    const forbidden = findForbiddenLocationField({
      moduleTitle: d.moduleTitle,
      objective: d.objective,
      versionTitle: d.versionTitle,
      contentMarkdown: d.contentMarkdown,
      transcriptMarkdown: d.transcriptMarkdown,
      acknowledgementStatement: d.acknowledgementStatement,
    });
    if (forbidden) {
      return NextResponse.json({ error: forbidden }, { status: 400 });
    }

    const { data: existingModule } = await admin
      .from('modules')
      .select('id, current_version_id')
      .eq('id', d.moduleId)
      .maybeSingle();

    if (!existingModule) {
      return NextResponse.json({ error: 'Module not found.' }, { status: 404 });
    }

    const { data: maxVerRow } = await admin
      .from('module_versions')
      .select('version_number')
      .eq('module_id', d.moduleId)
      .order('version_number', { ascending: false })
      .limit(1)
      .maybeSingle();

    const nextVerNumber = Number(maxVerRow?.version_number || 0) + 1;
    const isApprovedVersion = d.versionApprovalState === 'approved';

    const { data: insertedVersion, error: verErr } = await admin
      .from('module_versions')
      .insert({
        module_id: d.moduleId,
        version_number: nextVerNumber,
        title: d.versionTitle,
        content_markdown: d.contentMarkdown,
        media_url: d.mediaUrl ?? null,
        transcript_markdown: d.transcriptMarkdown,
        acknowledgement_statement: d.acknowledgementStatement,
        passing_score: d.passingScore,
        max_attempts: d.maxAttempts,
        prerequisite_module_id: d.prerequisiteModuleId ?? null,
        due_days: d.dueDays ?? null,
        audience: d.audience,
        approval_state: d.versionApprovalState,
        approved_by: isApprovedVersion ? session.userId : null,
        approved_at: isApprovedVersion ? new Date().toISOString() : null,
      })
      .select('id, version_number, approval_state')
      .single();

    if (verErr || !insertedVersion) {
      return NextResponse.json(
        { error: verErr?.message || 'Unable to save module version.' },
        { status: 500 }
      );
    }

    if (d.quizQuestions && d.quizQuestions.length > 0) {
      const { error: quizErr } = await admin.from('quizzes').insert({
        module_version_id: insertedVersion.id,
        title: d.quizTitle || 'Knowledge Check',
        passing_score: d.passingScore,
        questions: d.quizQuestions,
      });
      if (quizErr) {
        return NextResponse.json({ error: quizErr.message }, { status: 500 });
      }
    }

    const { error: modErr } = await admin
      .from('modules')
      .update({
        title: d.moduleTitle,
        objective: d.objective,
        is_restricted: d.isRestricted,
        approval_state: d.moduleApprovalState,
        current_version_id: insertedVersion.id,
      })
      .eq('id', d.moduleId);

    if (modErr) {
      return NextResponse.json({ error: modErr.message }, { status: 500 });
    }

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_academy_version_saved',
      entityType: 'module_versions',
      entityId: insertedVersion.id,
      metadata: {
        moduleId: d.moduleId,
        versionNumber: insertedVersion.version_number,
        moduleApprovalState: d.moduleApprovalState,
        versionApprovalState: d.versionApprovalState,
        quizCount: d.quizQuestions?.length ?? 0,
      },
      ip,
    });

    return NextResponse.json({ ok: true, version: insertedVersion });
  }

  if (d.action === 'assign_module') {
    let targetIds = d.driverIds ?? [];
    if (d.assignAllActive || targetIds.length === 0) {
      const { data: activeDrivers } = await admin
        .from('drivers')
        .select('id')
        .is('disabled_at', null);
      targetIds = (activeDrivers ?? []).map((dr) => dr.id);
    }

    const rows = targetIds.map((driverId) => ({
      driver_id: driverId,
      object_type: 'module',
      object_id: d.moduleId,
      due_date: d.dueDate || null,
      assigned_by: session.userId,
    }));

    if (rows.length > 0) {
      const { error } = await admin
        .from('assignments')
        .upsert(rows, { onConflict: 'driver_id,object_type,object_id' });
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
    }

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_academy_module_assigned',
      entityType: 'modules',
      entityId: d.moduleId,
      metadata: { assignedDriversCount: rows.length, dueDate: d.dueDate || null },
      ip,
    });

    return NextResponse.json({ ok: true, assignedCount: rows.length });
  }

  // reset_driver_progress
  const { data: modRow } = await admin
    .from('modules')
    .select('current_version_id')
    .eq('id', d.moduleId)
    .maybeSingle();

  if (!modRow?.current_version_id) {
    return NextResponse.json(
      { error: 'This module does not have a current version to reset.' },
      { status: 400 }
    );
  }

  const { error: resetErr } = await admin.from('progress').upsert(
    {
      driver_id: d.driverId,
      module_id: d.moduleId,
      module_version_id: modRow.current_version_id,
      status: 'reset',
      content_reviewed_at: null,
      quiz_passed_at: null,
      driver_certified_at: null,
      management_verified_by: null,
      management_verified_at: null,
      reset_reason: d.reason,
    },
    { onConflict: 'driver_id,module_id' }
  );

  if (resetErr) {
    return NextResponse.json({ error: resetErr.message }, { status: 500 });
  }

  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_academy_progress_reset',
    entityType: 'progress',
    entityId: d.driverId,
    reason: d.reason,
    metadata: { moduleId: d.moduleId },
    ip,
  });

  return NextResponse.json({ ok: true });
}
