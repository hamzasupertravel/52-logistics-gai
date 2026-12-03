import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';
import { listAllTerminalsForAdmin } from '@/lib/admin/terminals';
import { normalizeQuizQuestions } from '@/lib/portal/academy';
import type { TerminalSummary } from '@/lib/domain/terminals';
import {
  COMPLETION_EVIDENCE_TYPES,
  normalizeSystemLessonSourceValue,
  type CompletionEvidenceType,
  type SystemLessonQuizQuestionInput,
} from '@/lib/domain/system-lessons';
import {
  SystemLessonEditorClient,
  type AdminSystemLessonData,
  type AdminSystemLessonSystemSummary,
  type StaffProfileOption,
} from '@/components/admin/SystemLessonEditorClient';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';

export const dynamic = 'force-dynamic';

const APPROVAL_STATES = ['draft', 'under_review', 'approved', 'retired'] as const;

function mapLessonRowToEditorData(
  row: Record<string, unknown>,
  systemId: string
): AdminSystemLessonData {
  const rawEvidence = String(row.completion_evidence ?? 'quiz');
  const completionEvidence: CompletionEvidenceType = (
    COMPLETION_EVIDENCE_TYPES as readonly string[]
  ).includes(rawEvidence)
    ? (rawEvidence as CompletionEvidenceType)
    : 'quiz';

  const rawApproval = String(row.approval_state ?? 'draft');
  const approvalState: AdminSystemLessonData['approval_state'] = (
    APPROVAL_STATES as readonly string[]
  ).includes(rawApproval)
    ? (rawApproval as AdminSystemLessonData['approval_state'])
    : 'draft';

  return {
    id: row.id ? String(row.id) : undefined,
    system_resource_id: String(row.system_resource_id ?? systemId),
    version_number: Number(row.version_number ?? 1) || 1,
    audience: String(row.audience ?? ''),
    device_requirements: String(row.device_requirements ?? ''),
    estimated_minutes:
      row.estimated_minutes !== null && row.estimated_minutes !== undefined
        ? Number(row.estimated_minutes)
        : null,
    prerequisites: String(row.prerequisites ?? ''),
    help_contact: String(row.help_contact ?? ''),
    privacy_notice: String(row.privacy_notice ?? ''),
    written_steps_markdown: String(row.written_steps_markdown ?? ''),
    visual_walkthrough_url: (row.visual_walkthrough_url as string | null) ?? null,
    visual_transcript_markdown: String(row.visual_transcript_markdown ?? ''),
    troubleshooting_markdown: String(row.troubleshooting_markdown ?? ''),
    before_operate_markdown: String(row.before_operate_markdown ?? ''),
    parked_use_warning: String(row.parked_use_warning ?? ''),
    source_label: normalizeSystemLessonSourceValue(row.source_label as string | null),
    source_title: String(row.source_title ?? ''),
    source_url: (row.source_url as string | null) ?? null,
    source_publisher: String(row.source_publisher ?? ''),
    source_checked_at: (row.source_checked_at as string | null) ?? null,
    company_policy_overlay: String(row.company_policy_overlay ?? ''),
    owner_id: (row.owner_id as string | null) ?? null,
    backup_owner_id: (row.backup_owner_id as string | null) ?? null,
    effective_date: (row.effective_date as string | null) ?? null,
    change_summary: '',
    completion_evidence: completionEvidence,
    passing_score: Number(row.passing_score ?? 80) || 80,
    max_attempts: Number(row.max_attempts ?? 5) || 5,
    due_days:
      row.due_days !== null && row.due_days !== undefined ? Number(row.due_days) : null,
    renewal_days:
      row.renewal_days !== null && row.renewal_days !== undefined ? Number(row.renewal_days) : null,
    is_restricted: Boolean(row.is_restricted),
    terminal_ids: Array.isArray(row.terminal_ids) ? row.terminal_ids.map(String) : [],
    approval_state: approvalState,
  };
}

export default async function AdminSystemLessonPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await requireRole(['admin', 'content_manager']);
  const { slug } = await params;

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return (
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD9CF] pb-3">
          <Link
            href="/admin/systems"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#200C78] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Systems</span>
          </Link>
          <span className="font-mono text-xs uppercase text-[#5C586E]">{slug}</span>
        </header>
        <DatabaseQueryErrorAlert
          title="Unable to load Systems Lesson Editor"
          message={MISSING_SUPABASE_SECRET_ERROR}
        />
      </div>
    );
  }

  const { data: systemRow, error: sysErr } = await admin
    .from('system_resources')
    .select('id, slug, name, resource_type, is_restricted, owner_approved')
    .eq('slug', slug)
    .maybeSingle();

  if (sysErr) {
    return (
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD9CF] pb-3">
          <Link
            href="/admin/systems"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#200C78] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Systems</span>
          </Link>
          <span className="font-mono text-xs uppercase text-[#5C586E]">{slug}</span>
        </header>
        <DatabaseQueryErrorAlert
          title="Unable to load system resource"
          message={`Failed to load system resource: ${sysErr.message}`}
        />
      </div>
    );
  }

  if (!systemRow) {
    notFound();
  }

  const system: AdminSystemLessonSystemSummary = {
    id: String(systemRow.id),
    slug: String(systemRow.slug),
    name: String(systemRow.name),
    resource_type: String(systemRow.resource_type),
    is_restricted: Boolean(systemRow.is_restricted),
    owner_approved: Boolean(systemRow.owner_approved),
  };

  const [
    { data: lessonRow, error: lessonErr },
    { data: staffRows, error: staffErr },
    terminalRows,
  ] = await Promise.all([
    admin
      .from('system_lessons')
      .select('*')
      .eq('system_resource_id', system.id)
      .maybeSingle(),
    admin
      .from('profiles')
      .select('id, full_name, email, role')
      .in('role', ['admin', 'recruiter', 'content_manager'])
      .eq('account_status', 'active')
      .order('full_name', { ascending: true }),
    listAllTerminalsForAdmin(admin),
  ]);

  let quizRow: { title: string | null; questions: unknown } | null = null;
  let quizErr: { message?: string } | null = null;
  if (lessonRow?.id) {
    const quizRes = await admin
      .from('quizzes')
      .select('title, questions')
      .eq('system_lesson_id', lessonRow.id)
      .maybeSingle();
    quizRow = (quizRes.data as { title: string | null; questions: unknown } | null) ?? null;
    quizErr = quizRes.error;
  }

  const queryError = firstQueryErrorMessage(
    [lessonErr, staffErr, quizErr],
    'Failed to load system lesson data'
  );

  if (queryError) {
    return (
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD9CF] pb-3">
          <Link
            href="/admin/systems"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#200C78] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Systems</span>
          </Link>
          <span className="font-mono text-xs font-semibold uppercase text-[#200C78]">
            {system.name}
          </span>
        </header>
        <DatabaseQueryErrorAlert
          title={`Unable to load ${system.name} lesson`}
          message={queryError}
        />
      </div>
    );
  }

  const initialLesson: AdminSystemLessonData | null = lessonRow
    ? mapLessonRowToEditorData(lessonRow as Record<string, unknown>, system.id)
    : null;
  const lastChangeSummary =
    lessonRow && typeof (lessonRow as Record<string, unknown>).change_summary === 'string'
      ? String((lessonRow as Record<string, unknown>).change_summary)
      : '';
  const initialQuizTitle = quizRow?.title ? String(quizRow.title) : 'Knowledge Check';
  const initialQuizQuestions: SystemLessonQuizQuestionInput[] = quizRow
    ? normalizeQuizQuestions(quizRow.questions)
    : [];

  const staffProfiles: StaffProfileOption[] = (staffRows ?? []).map((p) => ({
    id: String(p.id),
    full_name: (p.full_name as string | null) ?? null,
    email: String(p.email ?? ''),
    role: String(p.role ?? ''),
  }));

  const terminals = (terminalRows ?? []) as TerminalSummary[];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD9CF] pb-3">
        <Link
          href="/admin/systems"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#200C78] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Admin / Systems</span>
        </Link>
        <span className="font-mono text-xs font-semibold uppercase text-[#200C78]">
          {system.name}
        </span>
      </header>

      <SystemLessonEditorClient
        system={system}
        initialLesson={initialLesson}
        lastChangeSummary={lastChangeSummary}
        initialQuizTitle={initialQuizTitle}
        initialQuizQuestions={initialQuizQuestions}
        staffProfiles={staffProfiles}
        terminals={terminals}
      />
    </div>
  );
}
