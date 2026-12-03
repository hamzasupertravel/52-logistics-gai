'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  Lock,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import type { TerminalSummary } from '@/lib/domain/terminals';
import { TerminalIdsField } from '@/components/admin/TerminalAssignmentControls';
import { SafeProse } from '@/components/portal/SafeProse';
import {
  COMPLETION_EVIDENCE_LABELS,
  COMPLETION_EVIDENCE_TYPES,
  getSystemLessonApprovalUnmetRequirements,
  normalizeSystemLessonSourceValue,
  RESTRICTED_SYSTEM_BANNER_TEXT,
  shouldBumpSystemLessonVersion,
  SYSTEM_LESSON_SOURCE_LABELS,
  SYSTEM_LESSON_SOURCE_VALUES,
  type CompletionEvidenceType,
  type SystemLessonQuizQuestionInput,
  type SystemLessonSourceValue,
} from '@/lib/domain/system-lessons';

export interface StaffProfileOption {
  id: string;
  full_name: string | null;
  email: string;
  role: string;
}

export interface AdminSystemLessonData {
  id?: string;
  system_resource_id: string;
  version_number: number;
  audience: string;
  device_requirements: string;
  estimated_minutes: number | null;
  prerequisites: string;
  help_contact: string;
  privacy_notice: string;
  written_steps_markdown: string;
  visual_walkthrough_url: string | null;
  visual_transcript_markdown: string;
  troubleshooting_markdown: string;
  before_operate_markdown: string;
  parked_use_warning: string;
  source_label: SystemLessonSourceValue;
  source_title: string;
  source_url: string | null;
  source_publisher: string;
  source_checked_at: string | null;
  company_policy_overlay: string;
  owner_id: string | null;
  backup_owner_id: string | null;
  effective_date: string | null;
  change_summary: string;
  completion_evidence: CompletionEvidenceType;
  passing_score: number;
  max_attempts: number;
  due_days: number | null;
  renewal_days: number | null;
  is_restricted: boolean;
  terminal_ids: string[];
  approval_state: 'draft' | 'under_review' | 'approved' | 'retired';
}

export interface AdminSystemLessonSystemSummary {
  id: string;
  slug: string;
  name: string;
  resource_type: string;
  is_restricted: boolean;
  owner_approved: boolean;
}

function createBlankLesson(system: AdminSystemLessonSystemSummary): AdminSystemLessonData {
  return {
    system_resource_id: system.id,
    version_number: 1,
    audience: 'All assigned drivers',
    device_requirements: '',
    estimated_minutes: 10,
    prerequisites: '',
    help_contact: 'office@52logisticsinc.com',
    privacy_notice: 'Work operations use only. Do not share credentials or restricted procedures.',
    written_steps_markdown: '',
    visual_walkthrough_url: null,
    visual_transcript_markdown: '',
    troubleshooting_markdown: '',
    before_operate_markdown: '',
    parked_use_warning:
      'Do not use a phone, tablet or this portal while operating equipment. Complete this lesson only while parked or at a safe stop.',
    source_label: 'official_provider_instruction',
    source_title: '',
    source_url: null,
    source_publisher: '',
    source_checked_at: null,
    company_policy_overlay: '',
    owner_id: null,
    backup_owner_id: null,
    effective_date: null,
    change_summary: '',
    completion_evidence: 'quiz',
    passing_score: 80,
    max_attempts: 5,
    due_days: 7,
    renewal_days: null,
    is_restricted: system.is_restricted,
    terminal_ids: [],
    approval_state: 'draft',
  };
}

export function SystemLessonEditorClient({
  system,
  initialLesson,
  lastChangeSummary: initialLastChangeSummary = '',
  initialQuizTitle,
  initialQuizQuestions,
  staffProfiles,
  terminals,
}: {
  system: AdminSystemLessonSystemSummary;
  initialLesson: AdminSystemLessonData | null;
  lastChangeSummary?: string;
  initialQuizTitle: string;
  initialQuizQuestions: SystemLessonQuizQuestionInput[];
  staffProfiles: StaffProfileOption[];
  terminals: TerminalSummary[];
}) {
  const router = useRouter();
  const [savedLessonSnapshot, setSavedLessonSnapshot] = useState<AdminSystemLessonData | null>(
    initialLesson
  );
  const [savedQuizSnapshot, setSavedQuizSnapshot] =
    useState<SystemLessonQuizQuestionInput[]>(initialQuizQuestions);
  const [lastChangeSummary, setLastChangeSummary] = useState<string>(initialLastChangeSummary);

  const [form, setForm] = useState<AdminSystemLessonData>(() =>
    initialLesson
      ? {
          ...initialLesson,
          change_summary: '',
          source_label: normalizeSystemLessonSourceValue(initialLesson.source_label),
          terminal_ids: initialLesson.terminal_ids ?? [],
        }
      : createBlankLesson(system)
  );
  const [quizTitle, setQuizTitle] = useState(initialQuizTitle || 'Knowledge Check');
  const [quizQuestions, setQuizQuestions] =
    useState<SystemLessonQuizQuestionInput[]>(initialQuizQuestions);
  const [showMarkdownPreview, setShowMarkdownPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const unmetRequirements = getSystemLessonApprovalUnmetRequirements(
    {
      owner_id: form.owner_id,
      backup_owner_id: form.backup_owner_id,
      source_url: form.source_url,
      source_title: form.source_title,
      effective_date: form.effective_date,
      written_steps_markdown: form.written_steps_markdown,
      completion_evidence: form.completion_evidence,
    },
    quizQuestions
  );

  const willBumpVersion = shouldBumpSystemLessonVersion({
    existingLesson: savedLessonSnapshot
      ? {
          approval_state: savedLessonSnapshot.approval_state,
          written_steps_markdown: savedLessonSnapshot.written_steps_markdown,
          troubleshooting_markdown: savedLessonSnapshot.troubleshooting_markdown,
          version_number: savedLessonSnapshot.version_number,
        }
      : null,
    incomingWrittenSteps: form.written_steps_markdown,
    incomingTroubleshooting: form.troubleshooting_markdown,
    existingQuizQuestions: savedQuizSnapshot,
    incomingQuizQuestions: quizQuestions,
  });

  const missingRequiredChangeSummary =
    willBumpVersion && form.change_summary.trim().length === 0;

  function addQuestion() {
    const nextIdx = quizQuestions.length + 1;
    setQuizQuestions((prev) => [
      ...prev,
      {
        id: `q_${Date.now()}_${nextIdx}`,
        prompt: '',
        options: ['', ''],
        correctIndex: 0,
      },
    ]);
  }

  function removeQuestion(index: number) {
    setQuizQuestions((prev) => prev.filter((_, i) => i !== index));
  }

  function updateQuestion(index: number, patch: Partial<SystemLessonQuizQuestionInput>) {
    setQuizQuestions((prev) =>
      prev.map((q, i) => (i === index ? { ...q, ...patch } : q))
    );
  }

  function addOption(qIndex: number) {
    setQuizQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex || q.options.length >= 6) return q;
        return { ...q, options: [...q.options, ''] };
      })
    );
  }

  function removeOption(qIndex: number, optIndex: number) {
    setQuizQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex || q.options.length <= 2) return q;
        const nextOpts = q.options.filter((_, oi) => oi !== optIndex);
        let nextCorrect = q.correctIndex;
        if (optIndex === q.correctIndex) {
          nextCorrect = 0;
        } else if (optIndex < q.correctIndex) {
          nextCorrect = q.correctIndex - 1;
        }
        return {
          ...q,
          options: nextOpts,
          correctIndex: Math.max(0, Math.min(nextOpts.length - 1, nextCorrect)),
        };
      })
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setServerError(null);
    setBusy(true);

    try {
      const res = await fetch(`/api/admin/systems/${encodeURIComponent(system.slug)}/lesson`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audience: form.audience,
          deviceRequirements: form.device_requirements,
          estimatedMinutes: form.estimated_minutes,
          prerequisites: form.prerequisites,
          helpContact: form.help_contact,
          privacyNotice: form.privacy_notice,
          writtenStepsMarkdown: form.written_steps_markdown,
          visualWalkthroughUrl: form.visual_walkthrough_url || null,
          visualTranscriptMarkdown: form.visual_transcript_markdown,
          troubleshootingMarkdown: form.troubleshooting_markdown,
          beforeOperateMarkdown: form.before_operate_markdown,
          parkedUseWarning: form.parked_use_warning,
          sourceLabel: form.source_label,
          sourceTitle: form.source_title,
          sourceUrl: form.source_url || null,
          sourcePublisher: form.source_publisher,
          sourceCheckedAt: form.source_checked_at || null,
          companyPolicyOverlay: form.company_policy_overlay,
          ownerId: form.owner_id || null,
          backupOwnerId: form.backup_owner_id || null,
          effectiveDate: form.effective_date || null,
          changeSummary: form.change_summary,
          completionEvidence: form.completion_evidence,
          passingScore: Number(form.passing_score || 80),
          maxAttempts: Number(form.max_attempts || 5),
          dueDays: form.due_days,
          renewalDays: form.renewal_days,
          isRestricted: form.is_restricted,
          terminalIds: form.terminal_ids ?? [],
          approvalState: form.approval_state,
          quizTitle,
          quizQuestions,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        const msg = json.error || 'Unable to save system lesson.';
        setServerError(msg);
        toast.error(msg);
        return;
      }

      const nextLesson = json.lesson as AdminSystemLessonData;
      const nextQuestions = (json.quiz?.questions ?? quizQuestions) as SystemLessonQuizQuestionInput[];
      const savedSummary = String(nextLesson.change_summary ?? '');
      setLastChangeSummary(savedSummary);
      setForm({
        ...nextLesson,
        change_summary: '',
        source_label: normalizeSystemLessonSourceValue(nextLesson.source_label),
        terminal_ids: nextLesson.terminal_ids ?? [],
      });
      setSavedLessonSnapshot({
        ...nextLesson,
        source_label: normalizeSystemLessonSourceValue(nextLesson.source_label),
        terminal_ids: nextLesson.terminal_ids ?? [],
      });
      setQuizQuestions(nextQuestions);
      setSavedQuizSnapshot(nextQuestions);
      toast.success(
        json.versionBumped
          ? `Saved ${system.name} lesson and bumped to Version ${nextLesson.version_number}.`
          : `Saved ${system.name} guided lesson (Version ${nextLesson.version_number}).`
      );
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Save failed.';
      setServerError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DDD9CF] pb-4">
        <div>
          <Link
            href="/admin/systems"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#200C78] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Apps &amp; Systems</span>
          </Link>
          <h1 className="font-display-italic mt-2 text-3xl uppercase text-[#200C78]">
            {system.name} — Guided Lesson &amp; Quiz
          </h1>
          <p className="mt-1 font-mono text-xs uppercase text-[#5C586E]">
            Slug: {system.slug} · Version {form.version_number} · Status: {form.approval_state}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/portal/systems/${encodeURIComponent(system.slug)}/lesson`}
            className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#DDD9CF] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold uppercase text-[#0E0B1F] hover:border-[#200C78]"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Staff Preview</span>
          </Link>
          <button
            type="button"
            onClick={() => setShowMarkdownPreview((prev) => !prev)}
            className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#DDD9CF] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold uppercase text-[#0E0B1F] hover:border-[#200C78]"
          >
            <span>{showMarkdownPreview ? 'Hide Rendered Preview' : 'Preview Sanitized Markdown'}</span>
          </button>
          <button
            type="submit"
            disabled={busy || missingRequiredChangeSummary}
            className="inline-flex min-h-[40px] items-center gap-1.5 bg-[#200C78] px-5 py-2 text-xs font-bold uppercase text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{busy ? 'Saving...' : 'Save Guided Lesson'}</span>
          </button>
        </div>
      </div>

      {(form.is_restricted || system.is_restricted) && (
        <div
          role="note"
          className="flex items-start gap-3 border border-[#B45309]/40 bg-[#FFFBEB] p-4 text-sm text-[#0E0B1F]"
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
          <p className="font-semibold">{RESTRICTED_SYSTEM_BANNER_TEXT}</p>
        </div>
      )}

      {serverError && (
        <div
          role="alert"
          className="border border-[#B91C1C]/40 bg-[#FEF2F2] p-4 text-sm font-medium text-[#991B1B]"
        >
          {serverError}
        </div>
      )}

      {/* Approval Gate & Version Bump Notice */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-4">
          <div className="flex items-center gap-2">
            {unmetRequirements.length === 0 ? (
              <CheckCircle2 className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-[#B45309]" aria-hidden="true" />
            )}
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#0E0B1F]">
              Approval Readiness ({unmetRequirements.length === 0 ? 'Ready' : `${unmetRequirements.length} unmet`})
            </h2>
          </div>
          {unmetRequirements.length === 0 ? (
            <p className="mt-2 text-xs text-[#15803D]">
              All approval requirements are satisfied. You may set Approval State to Approved.
            </p>
          ) : (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-[#991B1B]">
              {unmetRequirements.map((req) => (
                <li key={req}>{req}</li>
              ))}
            </ul>
          )}
        </section>

        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#0E0B1F]">
            Version Control (Current: v{form.version_number})
          </h2>
          {willBumpVersion ? (
            <p className="mt-2 text-xs text-[#B45309]">
              Content or quiz changes on an approved lesson will bump this lesson to{' '}
              <strong className="font-mono">v{form.version_number + 1}</strong>. A Change Summary is
              required below; prior driver progress rows stay intact.
            </p>
          ) : (
            <p className="mt-2 text-xs text-[#5C586E]">
              Changing written steps, troubleshooting, or the quiz on an already-approved lesson
              automatically creates a new version while preserving historical completions.
            </p>
          )}
        </section>
      </div>

      {/* Section 1: Before You Download / Access */}
      <section className="space-y-4 border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="border-b border-[#DDD9CF] pb-2 text-sm font-bold uppercase tracking-wider text-[#200C78]">
          1. Before You Download / Access
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Audience
            </label>
            <input
              type="text"
              value={form.audience}
              onChange={(e) => setForm({ ...form, audience: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Device Requirements
            </label>
            <input
              type="text"
              value={form.device_requirements}
              onChange={(e) => setForm({ ...form, device_requirements: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Estimated Minutes
            </label>
            <input
              type="number"
              min={1}
              max={600}
              value={form.estimated_minutes ?? ''}
              onChange={(e) =>
                setForm({
                  ...form,
                  estimated_minutes: e.target.value ? Number(e.target.value) : null,
                })
              }
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Prerequisites
            </label>
            <input
              type="text"
              value={form.prerequisites}
              onChange={(e) => setForm({ ...form, prerequisites: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Help Contact
            </label>
            <input
              type="text"
              value={form.help_contact}
              onChange={(e) => setForm({ ...form, help_contact: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Privacy Notice
            </label>
            <input
              type="text"
              value={form.privacy_notice}
              onChange={(e) => setForm({ ...form, privacy_notice: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
        </div>
      </section>

      {/* Section 2: Lesson Body & Visual Walkthrough */}
      <section className="space-y-4 border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="border-b border-[#DDD9CF] pb-2 text-sm font-bold uppercase tracking-wider text-[#200C78]">
          2. Guided Lesson Steps &amp; Troubleshooting
        </h2>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Written Steps (Markdown — cannot contain &quot;Content pending&quot; to approve)
          </label>
          <textarea
            rows={8}
            value={form.written_steps_markdown}
            onChange={(e) => setForm({ ...form, written_steps_markdown: e.target.value })}
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs"
          />
          {showMarkdownPreview && (
            <div className="mt-2 border border-[#DDD9CF] bg-[#F7F6F2] p-4">
              <p className="mb-2 font-mono text-[10px] uppercase text-[#5C586E]">
                Sanitized Written Steps Preview
              </p>
              <SafeProse markdown={form.written_steps_markdown} />
            </div>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Visual Walkthrough URL (Public HTTPS)
            </label>
            <input
              type="url"
              value={form.visual_walkthrough_url || ''}
              onChange={(e) =>
                setForm({ ...form, visual_walkthrough_url: e.target.value || null })
              }
              placeholder="https://..."
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Visual Walkthrough Transcript (Markdown)
          </label>
          <textarea
            rows={4}
            value={form.visual_transcript_markdown}
            onChange={(e) => setForm({ ...form, visual_transcript_markdown: e.target.value })}
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs"
          />
          {showMarkdownPreview && form.visual_transcript_markdown.trim() && (
            <div className="mt-2 border border-[#DDD9CF] bg-[#F7F6F2] p-4">
              <SafeProse markdown={form.visual_transcript_markdown} />
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Troubleshooting &amp; Escalation (Markdown)
          </label>
          <textarea
            rows={5}
            value={form.troubleshooting_markdown}
            onChange={(e) => setForm({ ...form, troubleshooting_markdown: e.target.value })}
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs"
          />
          {showMarkdownPreview && form.troubleshooting_markdown.trim() && (
            <div className="mt-2 border border-[#DDD9CF] bg-[#F7F6F2] p-4">
              <SafeProse markdown={form.troubleshooting_markdown} />
            </div>
          )}
        </div>
      </section>

      {/* Section 3: Before You Operate */}
      <section className="space-y-4 border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="border-b border-[#DDD9CF] pb-2 text-sm font-bold uppercase tracking-wider text-[#200C78]">
          3. Before You Operate &amp; Safety Warning
        </h2>
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Before You Operate Instructions (Markdown)
          </label>
          <textarea
            rows={4}
            value={form.before_operate_markdown}
            onChange={(e) => setForm({ ...form, before_operate_markdown: e.target.value })}
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs"
          />
          {showMarkdownPreview && form.before_operate_markdown.trim() && (
            <div className="mt-2 border border-[#DDD9CF] bg-[#F7F6F2] p-4">
              <SafeProse markdown={form.before_operate_markdown} />
            </div>
          )}
        </div>
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Parked-Use Safety Warning
          </label>
          <textarea
            rows={2}
            value={form.parked_use_warning}
            onChange={(e) => setForm({ ...form, parked_use_warning: e.target.value })}
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
          />
        </div>
      </section>

      {/* Section 4: Source Governance & Ownership */}
      <section className="space-y-4 border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="border-b border-[#DDD9CF] pb-2 text-sm font-bold uppercase tracking-wider text-[#200C78]">
          4. Source Attribution, Governance &amp; Ownership
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Source Label Kind
            </label>
            <select
              value={form.source_label}
              onChange={(e) =>
                setForm({ ...form, source_label: e.target.value as SystemLessonSourceValue })
              }
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            >
              {SYSTEM_LESSON_SOURCE_VALUES.map((val) => (
                <option key={val} value={val}>
                  {SYSTEM_LESSON_SOURCE_LABELS[val]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Source Title
            </label>
            <input
              type="text"
              value={form.source_title}
              onChange={(e) => setForm({ ...form, source_title: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Source URL (Public HTTPS)
            </label>
            <input
              type="url"
              value={form.source_url || ''}
              onChange={(e) => setForm({ ...form, source_url: e.target.value || null })}
              placeholder="https://..."
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Source Publisher
            </label>
            <input
              type="text"
              value={form.source_publisher}
              onChange={(e) => setForm({ ...form, source_publisher: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Source Date Checked
            </label>
            <input
              type="date"
              value={form.source_checked_at || ''}
              onChange={(e) => setForm({ ...form, source_checked_at: e.target.value || null })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Effective Date
            </label>
            <input
              type="date"
              value={form.effective_date || ''}
              onChange={(e) => setForm({ ...form, effective_date: e.target.value || null })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Lesson Owner
            </label>
            <select
              value={form.owner_id || ''}
              onChange={(e) => setForm({ ...form, owner_id: e.target.value || null })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            >
              <option value="">Select staff owner...</option>
              {staffProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name || p.email} ({p.role})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Backup Owner
            </label>
            <select
              value={form.backup_owner_id || ''}
              onChange={(e) => setForm({ ...form, backup_owner_id: e.target.value || null })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            >
              <option value="">Select backup owner...</option>
              {staffProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name || p.email} ({p.role})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Company Policy Overlay
          </label>
          <textarea
            rows={3}
            value={form.company_policy_overlay}
            onChange={(e) => setForm({ ...form, company_policy_overlay: e.target.value })}
            className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label
            htmlFor="lesson-change-summary"
            className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]"
          >
            Change Summary {willBumpVersion ? '(Required for version bump)' : ''}
          </label>
          <p className="mt-1 text-xs text-[#5C586E]">
            Previous version note:{' '}
            <span className="font-medium text-[#0E0B1F]">
              {lastChangeSummary.trim() ? lastChangeSummary : 'None'}
            </span>
          </p>
          <input
            id="lesson-change-summary"
            type="text"
            value={form.change_summary}
            onChange={(e) => setForm({ ...form, change_summary: e.target.value })}
            placeholder="Describe what changed in this revision..."
            className={`mt-1 min-h-[40px] w-full border px-3 py-2 text-sm ${
              missingRequiredChangeSummary
                ? 'border-[#B91C1C] bg-[#FEF2F2]'
                : 'border-[#DDD9CF] bg-[#F7F6F2]'
            }`}
          />
          {missingRequiredChangeSummary && (
            <p role="alert" className="mt-1 text-xs font-semibold text-[#991B1B]">
              Describe what changed (required)
            </p>
          )}
        </div>
      </section>

      {/* Section 5: Completion Evidence, Scheduling & Terminals */}
      <section className="space-y-4 border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="border-b border-[#DDD9CF] pb-2 text-sm font-bold uppercase tracking-wider text-[#200C78]">
          5. Completion Evidence, Renewal, Terminals &amp; Approval
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Completion Evidence
            </label>
            <select
              value={form.completion_evidence}
              onChange={(e) =>
                setForm({
                  ...form,
                  completion_evidence: e.target.value as CompletionEvidenceType,
                })
              }
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            >
              {COMPLETION_EVIDENCE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {COMPLETION_EVIDENCE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Passing Score (%)
            </label>
            <input
              type="number"
              min={1}
              max={100}
              value={form.passing_score}
              onChange={(e) =>
                setForm({ ...form, passing_score: Number(e.target.value || 80) })
              }
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Max Quiz Attempts
            </label>
            <input
              type="number"
              min={1}
              max={20}
              value={form.max_attempts}
              onChange={(e) =>
                setForm({ ...form, max_attempts: Number(e.target.value || 5) })
              }
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Due Days After Assignment
            </label>
            <input
              type="number"
              min={1}
              max={365}
              value={form.due_days ?? ''}
              onChange={(e) =>
                setForm({ ...form, due_days: e.target.value ? Number(e.target.value) : null })
              }
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Renewal Days After Completion
            </label>
            <input
              type="number"
              min={1}
              max={3650}
              value={form.renewal_days ?? ''}
              onChange={(e) =>
                setForm({
                  ...form,
                  renewal_days: e.target.value ? Number(e.target.value) : null,
                })
              }
              placeholder="No expiry if blank"
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
              Approval State
            </label>
            <select
              value={form.approval_state}
              onChange={(e) =>
                setForm({
                  ...form,
                  approval_state: e.target.value as AdminSystemLessonData['approval_state'],
                })
              }
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            >
              <option value="draft">Draft</option>
              <option value="under_review">Under Review</option>
              <option value="approved">Approved</option>
              <option value="retired">Retired</option>
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs font-semibold text-[#0E0B1F]">
          <input
            type="checkbox"
            checked={form.is_restricted}
            onChange={(e) => setForm({ ...form, is_restricted: e.target.checked })}
            className="h-4 w-4 accent-[#200C78]"
          />
          <span>Restricted Lesson (Driver-Only, excluded from search, emails, and downloads)</span>
        </label>

        <TerminalIdsField
          terminals={terminals}
          value={form.terminal_ids ?? []}
          onChange={(nextIds) => setForm({ ...form, terminal_ids: nextIds })}
        />
      </section>

      {/* Section 6: Knowledge Check Quiz Editor */}
      <section className="space-y-4 border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD9CF] pb-3">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wider text-[#200C78]">
              6. Knowledge Check Quiz ({quizQuestions.length} question{quizQuestions.length === 1 ? '' : 's'})
            </h2>
            <p className="mt-0.5 text-xs text-[#5C586E]">
              Correct answer indices remain strictly server-side and are never returned to drivers.
            </p>
          </div>
          <button
            type="button"
            onClick={addQuestion}
            className="inline-flex min-h-[38px] items-center gap-1.5 border border-[#200C78] px-3 py-1.5 text-xs font-bold uppercase text-[#200C78] hover:bg-[#F7F6F2]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add Question</span>
          </button>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
            Quiz Title
          </label>
          <input
            type="text"
            value={quizTitle}
            onChange={(e) => setQuizTitle(e.target.value)}
            className="mt-1 min-h-[40px] w-full max-w-md border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
          />
        </div>

        {quizQuestions.length === 0 ? (
          <p className="border border-dashed border-[#DDD9CF] bg-[#F7F6F2] p-4 text-xs text-[#5C586E]">
            No quiz questions configured yet. Click &quot;Add Question&quot; above if completion evidence requires a Knowledge Check.
          </p>
        ) : (
          <div className="space-y-4">
            {quizQuestions.map((q, qIndex) => (
              <div key={q.id} className="space-y-3 border border-[#DDD9CF] bg-[#F7F6F2] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                      Question {qIndex + 1} Prompt
                    </label>
                    <input
                      type="text"
                      value={q.prompt}
                      onChange={(e) => updateQuestion(qIndex, { prompt: e.target.value })}
                      placeholder="Enter question prompt..."
                      className="mt-1 min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-sm"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => removeQuestion(qIndex)}
                    aria-label={`Remove question ${qIndex + 1}`}
                    className="mt-5 inline-flex min-h-[38px] items-center gap-1 border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-semibold text-[#B91C1C] hover:border-[#B91C1C]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Remove</span>
                  </button>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                      Options (Select the single correct answer; 2–6 options)
                    </p>
                    {q.options.length < 6 && (
                      <button
                        type="button"
                        onClick={() => addOption(qIndex)}
                        className="text-xs font-semibold text-[#200C78] hover:underline"
                      >
                        + Add Option
                      </button>
                    )}
                  </div>
                  {q.options.map((opt, optIdx) => (
                    <div key={`${q.id}_opt_${optIdx}`} className="flex items-center gap-2">
                      <input
                        type="radio"
                        name={`correct_${q.id}`}
                        checked={q.correctIndex === optIdx}
                        onChange={() => updateQuestion(qIndex, { correctIndex: optIdx })}
                        aria-label={`Mark option ${optIdx + 1} as correct for question ${qIndex + 1}`}
                        className="h-4 w-4 accent-[#200C78]"
                      />
                      <input
                        type="text"
                        value={opt}
                        onChange={(e) => {
                          const nextOpts = q.options.map((item, idx) =>
                            idx === optIdx ? e.target.value : item
                          );
                          updateQuestion(qIndex, { options: nextOpts });
                        }}
                        placeholder={`Option ${optIdx + 1}`}
                        className="min-h-[36px] flex-1 border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1 text-sm"
                      />
                      {q.options.length > 2 && (
                        <button
                          type="button"
                          onClick={() => removeOption(qIndex, optIdx)}
                          className="border border-[#DDD9CF] bg-[#FFFFFF] px-2 py-1 text-xs text-[#5C586E] hover:text-[#B91C1C]"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </form>
  );
}
