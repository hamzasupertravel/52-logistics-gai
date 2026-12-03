import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { adminSystemLessonSchema, findForbiddenLocationField } from '@/lib/admin/validation';
import { listAllTerminalsForAdmin, validateTerminalIdsExist } from '@/lib/admin/terminals';
import { normalizeQuizQuestions } from '@/lib/portal/academy';
import {
  getSystemLessonApprovalUnmetRequirements,
  normalizeSystemLessonSourceValue,
  shouldBumpSystemLessonVersion,
  type CompletionEvidenceType,
} from '@/lib/domain/system-lessons';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const guard = await requireApiRole(['admin', 'content_manager']);
  if (!guard.ok) return guard.response;

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const { slug } = await context.params;
  const { data: system, error: sysErr } = await admin
    .from('system_resources')
    .select(
      'id, slug, name, resource_type, is_restricted, owner_approved, terminal_ids, ios_url, android_url, web_url'
    )
    .eq('slug', slug)
    .maybeSingle();

  if (sysErr) {
    return NextResponse.json({ error: sysErr.message }, { status: 500 });
  }
  if (!system) {
    return NextResponse.json({ error: 'System resource not found.' }, { status: 404 });
  }

  const [{ data: lesson }, { data: staffProfiles }, terminals] = await Promise.all([
    admin
      .from('system_lessons')
      .select('*')
      .eq('system_resource_id', system.id)
      .maybeSingle(),
    admin
      .from('profiles')
      .select('id, full_name, email, role, account_status')
      .in('role', ['admin', 'content_manager', 'recruiter'])
      .eq('account_status', 'active')
      .order('full_name', { ascending: true }),
    listAllTerminalsForAdmin(admin),
  ]);

  let quiz: { id: string; title: string; passing_score: number; questions: ReturnType<typeof normalizeQuizQuestions> } | null =
    null;

  if (lesson?.id) {
    const { data: quizRow } = await admin
      .from('quizzes')
      .select('id, title, passing_score, questions')
      .eq('system_lesson_id', lesson.id)
      .maybeSingle();
    if (quizRow) {
      quiz = {
        id: String(quizRow.id),
        title: String(quizRow.title || 'Knowledge Check'),
        passing_score: Number(quizRow.passing_score || 80),
        questions: normalizeQuizQuestions(quizRow.questions),
      };
    }
  }

  return NextResponse.json({
    ok: true,
    system,
    lesson: lesson
      ? {
          ...lesson,
          source_label: normalizeSystemLessonSourceValue(lesson.source_label as string | null),
        }
      : null,
    quiz,
    staffProfiles: staffProfiles ?? [],
    staffOptions: staffProfiles ?? [],
    terminals,
  });
}

async function saveSystemLesson(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const guard = await requireApiRole(['admin', 'content_manager']);
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = adminSystemLessonSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid system lesson payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;

  const forbiddenFields: Record<string, string | null | undefined> = {
    audience: d.audience,
    deviceRequirements: d.deviceRequirements,
    prerequisites: d.prerequisites,
    helpContact: d.helpContact,
    privacyNotice: d.privacyNotice,
    writtenStepsMarkdown: d.writtenStepsMarkdown,
    visualTranscriptMarkdown: d.visualTranscriptMarkdown,
    troubleshootingMarkdown: d.troubleshootingMarkdown,
    beforeOperateMarkdown: d.beforeOperateMarkdown,
    parkedUseWarning: d.parkedUseWarning,
    sourceTitle: d.sourceTitle,
    sourcePublisher: d.sourcePublisher,
    companyPolicyOverlay: d.companyPolicyOverlay,
    changeSummary: d.changeSummary,
    quizTitle: d.quizTitle,
  };
  d.quizQuestions.forEach((q, idx) => {
    forbiddenFields[`quizQuestion[${idx + 1}].prompt`] = q.prompt;
    q.options.forEach((opt, optIdx) => {
      forbiddenFields[`quizQuestion[${idx + 1}].option[${optIdx + 1}]`] = opt;
    });
  });

  const forbidden = findForbiddenLocationField(forbiddenFields);
  if (forbidden) {
    return NextResponse.json({ error: forbidden }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const { slug } = await context.params;
  const { data: system } = await admin
    .from('system_resources')
    .select('id, slug, name, is_restricted')
    .eq('slug', slug)
    .maybeSingle();

  if (!system) {
    return NextResponse.json({ error: 'System resource not found.' }, { status: 404 });
  }

  const termCheck = await validateTerminalIdsExist(admin, d.terminalIds);
  if (!termCheck.ok) {
    return NextResponse.json({ error: termCheck.error }, { status: 400 });
  }

  const staffIdsToCheck = Array.from(
    new Set([d.ownerId, d.backupOwnerId].filter((id): id is string => Boolean(id)))
  );
  if (staffIdsToCheck.length > 0) {
    const { data: matchingStaff, error: staffErr } = await admin
      .from('profiles')
      .select('id')
      .in('id', staffIdsToCheck);

    if (staffErr) {
      return NextResponse.json({ error: staffErr.message }, { status: 500 });
    }
    const foundIds = new Set((matchingStaff ?? []).map((p) => String(p.id)));
    for (const reqId of staffIdsToCheck) {
      if (!foundIds.has(reqId)) {
        return NextResponse.json(
          { error: 'Selected owner or backup owner profile was not found.' },
          { status: 400 }
        );
      }
    }
  }

  const { data: existingLesson } = await admin
    .from('system_lessons')
    .select('*')
    .eq('system_resource_id', system.id)
    .maybeSingle();

  const { data: existingQuiz } = existingLesson?.id
    ? await admin
        .from('quizzes')
        .select('id, title, passing_score, questions')
        .eq('system_lesson_id', existingLesson.id)
        .maybeSingle()
    : { data: null };

  const existingQuizQuestions = existingQuiz
    ? normalizeQuizQuestions(existingQuiz.questions)
    : [];

  if (d.approvalState === 'approved') {
    const unmetRequirements = getSystemLessonApprovalUnmetRequirements(
      {
        owner_id: d.ownerId ?? null,
        backup_owner_id: d.backupOwnerId ?? null,
        source_url: d.sourceUrl ?? null,
        source_title: d.sourceTitle,
        effective_date: d.effectiveDate ?? null,
        written_steps_markdown: d.writtenStepsMarkdown,
        completion_evidence: d.completionEvidence as CompletionEvidenceType,
      },
      d.quizQuestions
    );
    if (unmetRequirements.length > 0) {
      return NextResponse.json(
        {
          error: unmetRequirements.join(' '),
          unmetRequirements,
        },
        { status: 400 }
      );
    }
  }

  const versionBumped = shouldBumpSystemLessonVersion({
    existingLesson: existingLesson
      ? {
          approval_state: String(existingLesson.approval_state),
          written_steps_markdown: String(existingLesson.written_steps_markdown ?? ''),
          troubleshooting_markdown: String(existingLesson.troubleshooting_markdown ?? ''),
          version_number: Number(existingLesson.version_number ?? 1),
        }
      : null,
    incomingWrittenSteps: d.writtenStepsMarkdown,
    incomingTroubleshooting: d.troubleshootingMarkdown,
    existingQuizQuestions,
    incomingQuizQuestions: d.quizQuestions,
  });

  const trimmedSummary = d.changeSummary.trim();
  const previousSummary = String(existingLesson?.change_summary ?? '').trim();

  if (versionBumped && !trimmedSummary) {
    return NextResponse.json(
      {
        error:
          'A non-empty Change Summary is required when updating written steps, troubleshooting, or quiz questions on an approved lesson.',
      },
      { status: 400 }
    );
  }

  if (versionBumped && previousSummary && trimmedSummary === previousSummary) {
    return NextResponse.json(
      {
        error: 'Write a new Change Summary describing this edit.',
      },
      { status: 400 }
    );
  }

  const currentVersionNumber = Number(existingLesson?.version_number ?? 1) || 1;
  const nextVersionNumber = versionBumped ? currentVersionNumber + 1 : currentVersionNumber;
  const nowIso = new Date().toISOString();

  const lessonPayload = {
    system_resource_id: system.id,
    version_number: nextVersionNumber,
    audience: d.audience,
    device_requirements: d.deviceRequirements,
    estimated_minutes: d.estimatedMinutes ?? null,
    prerequisites: d.prerequisites,
    help_contact: d.helpContact,
    privacy_notice: d.privacyNotice,
    written_steps_markdown: d.writtenStepsMarkdown,
    visual_walkthrough_url: d.visualWalkthroughUrl ?? null,
    visual_transcript_markdown: d.visualTranscriptMarkdown,
    troubleshooting_markdown: d.troubleshootingMarkdown,
    before_operate_markdown: d.beforeOperateMarkdown,
    parked_use_warning: d.parkedUseWarning,
    source_label: d.sourceLabel,
    source_title: d.sourceTitle,
    source_url: d.sourceUrl ?? null,
    source_publisher: d.sourcePublisher,
    source_checked_at: d.sourceCheckedAt ?? null,
    company_policy_overlay: d.companyPolicyOverlay,
    owner_id: d.ownerId ?? null,
    backup_owner_id: d.backupOwnerId ?? null,
    effective_date: d.effectiveDate ?? null,
    change_summary: trimmedSummary || (!versionBumped ? previousSummary : ''),
    completion_evidence: d.completionEvidence,
    passing_score: d.passingScore,
    max_attempts: d.maxAttempts,
    due_days: d.dueDays ?? null,
    renewal_days: d.renewalDays ?? null,
    is_restricted: d.isRestricted,
    terminal_ids: termCheck.terminalIds,
    approval_state: d.approvalState,
    approved_by: d.approvalState === 'approved' ? session.userId : null,
    approved_at: d.approvalState === 'approved' ? nowIso : null,
  };

  const { data: savedLesson, error: saveErr } = existingLesson?.id
    ? await admin
        .from('system_lessons')
        .update(lessonPayload)
        .eq('id', existingLesson.id)
        .select('*')
        .single()
    : await admin.from('system_lessons').insert(lessonPayload).select('*').single();

  if (saveErr || !savedLesson) {
    return NextResponse.json(
      { error: saveErr?.message || 'Unable to save system lesson.' },
      { status: 500 }
    );
  }

  let savedQuiz: {
    id: string;
    title: string;
    passing_score: number;
    questions: ReturnType<typeof normalizeQuizQuestions>;
  } | null = null;

  if (existingQuiz?.id) {
    const { data: updatedQuiz, error: quizErr } = await admin
      .from('quizzes')
      .update({
        title: d.quizTitle || 'Knowledge Check',
        passing_score: d.passingScore,
        questions: d.quizQuestions,
      })
      .eq('id', existingQuiz.id)
      .select('id, title, passing_score, questions')
      .single();

    if (quizErr) {
      return NextResponse.json({ error: quizErr.message }, { status: 500 });
    }
    if (updatedQuiz) {
      savedQuiz = {
        id: String(updatedQuiz.id),
        title: String(updatedQuiz.title || 'Knowledge Check'),
        passing_score: Number(updatedQuiz.passing_score || d.passingScore),
        questions: normalizeQuizQuestions(updatedQuiz.questions),
      };
    }
  } else if (d.quizQuestions.length > 0) {
    const { data: insertedQuiz, error: quizErr } = await admin
      .from('quizzes')
      .insert({
        system_lesson_id: savedLesson.id,
        title: d.quizTitle || 'Knowledge Check',
        passing_score: d.passingScore,
        questions: d.quizQuestions,
      })
      .select('id, title, passing_score, questions')
      .single();

    if (quizErr) {
      return NextResponse.json({ error: quizErr.message }, { status: 500 });
    }
    if (insertedQuiz) {
      savedQuiz = {
        id: String(insertedQuiz.id),
        title: String(insertedQuiz.title || 'Knowledge Check'),
        passing_score: Number(insertedQuiz.passing_score || d.passingScore),
        questions: normalizeQuizQuestions(insertedQuiz.questions),
      };
    }
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_system_lesson_saved',
    entityType: 'system_lessons',
    entityId: String(savedLesson.id),
    reason: versionBumped ? trimmedSummary : null,
    // Never log lesson body, troubleshooting steps, restricted text, or quiz questions/answers in audit metadata.
    metadata: {
      slug: system.slug,
      systemLessonId: String(savedLesson.id),
      versionNumber: Number(savedLesson.version_number || nextVersionNumber),
      versionBumped,
      approvalState: String(savedLesson.approval_state),
      completionEvidence: String(savedLesson.completion_evidence),
      isRestricted: Boolean(savedLesson.is_restricted),
      terminalIds: termCheck.terminalIds,
      quizQuestionCount: d.quizQuestions.length,
      ...(versionBumped
        ? {
            previousVersionNumber: currentVersionNumber,
            previousChangeSummary: previousSummary || null,
            changeSummary: trimmedSummary,
          }
        : {}),
    },
    ip,
  });

  return NextResponse.json({
    ok: true,
    versionBumped,
    lesson: savedLesson,
    quiz: savedQuiz,
  });
}

export const PUT = saveSystemLesson;
export const POST = saveSystemLesson;
export const PATCH = saveSystemLesson;
