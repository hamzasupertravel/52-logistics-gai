'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, RotateCcw, Save, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { TerminalSummary } from '@/lib/domain/terminals';
import {
  TerminalChips,
  TerminalFilterSelect,
  TerminalIdsField,
  matchesAdminTerminalFilter,
} from '@/components/admin/TerminalAssignmentControls';

export interface QuizQuestionEditable {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
}

export interface AdminModuleItem {
  id: string;
  slug: string;
  module_number: number;
  title: string;
  objective: string;
  is_restricted: boolean;
  approval_state: 'draft' | 'under_review' | 'approved' | 'retired';
  current_version_id: string | null;
  terminal_ids?: string[];
  currentVersion: {
    id: string;
    version_number: number;
    title: string;
    content_markdown: string;
    media_url: string | null;
    transcript_markdown: string;
    acknowledgement_statement: string;
    passing_score: number;
    max_attempts: number;
    prerequisite_module_id: string | null;
    due_days: number | null;
    audience: string;
    approval_state: 'draft' | 'under_review' | 'approved' | 'retired';
  } | null;
  quizTitle: string;
  quizQuestions: QuizQuestionEditable[];
}

export interface AdminDriverProgressRow {
  driverId: string;
  driverName: string;
  driverEmail: string;
  statusByModule: Record<string, string>;
}

interface AcademyManagerClientProps {
  modules: AdminModuleItem[];
  driverRoster: AdminDriverProgressRow[];
  terminals?: TerminalSummary[];
}

export function AcademyManagerClient({
  modules,
  driverRoster,
  terminals = [],
}: AcademyManagerClientProps) {
  const router = useRouter();
  const [terminalFilter, setTerminalFilter] = useState('all');
  const [selectedId, setSelectedId] = useState(modules[0]?.id || '');
  const selected = modules.find((m) => m.id === selectedId) || modules[0];
  const filteredModules = modules.filter((m) =>
    matchesAdminTerminalFilter(m.terminal_ids, terminalFilter)
  );

  const [moduleTitle, setModuleTitle] = useState(selected?.title || '');
  const [objective, setObjective] = useState(selected?.objective || '');
  const [isRestricted, setIsRestricted] = useState(Boolean(selected?.is_restricted));
  const [moduleApprovalState, setModuleApprovalState] = useState(
    selected?.approval_state || 'draft'
  );
  const [versionTitle, setVersionTitle] = useState(
    selected?.currentVersion?.title || selected?.title || ''
  );
  const [contentMarkdown, setContentMarkdown] = useState(
    selected?.currentVersion?.content_markdown || ''
  );
  const [mediaUrl, setMediaUrl] = useState(selected?.currentVersion?.media_url || '');
  const [transcriptMarkdown, setTranscriptMarkdown] = useState(
    selected?.currentVersion?.transcript_markdown || ''
  );
  const [ackStatement, setAckStatement] = useState(
    selected?.currentVersion?.acknowledgement_statement ||
      'I certify that I reviewed the official 52 Logistics Driver Academy module materials and will follow these standards.'
  );
  const [passingScore, setPassingScore] = useState(selected?.currentVersion?.passing_score || 80);
  const [maxAttempts, setMaxAttempts] = useState(selected?.currentVersion?.max_attempts || 5);
  const [prereqId, setPrereqId] = useState(selected?.currentVersion?.prerequisite_module_id || '');
  const [dueDays, setDueDays] = useState(
    selected?.currentVersion?.due_days ? String(selected.currentVersion.due_days) : ''
  );
  const [versionApprovalState, setVersionApprovalState] = useState(
    selected?.currentVersion?.approval_state || 'draft'
  );
  const [quizTitle, setQuizTitle] = useState(selected?.quizTitle || 'Knowledge Check');
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestionEditable[]>(
    selected?.quizQuestions || []
  );
  const [terminalIds, setTerminalIds] = useState<string[]>(selected?.terminal_ids ?? []);

  const [resetDriverId, setResetDriverId] = useState(driverRoster[0]?.driverId || '');
  const [resetReason, setResetReason] = useState('');
  const [saving, setSaving] = useState(false);

  function selectModule(m: AdminModuleItem) {
    setSelectedId(m.id);
    setModuleTitle(m.title);
    setObjective(m.objective);
    setIsRestricted(m.is_restricted);
    setModuleApprovalState(m.approval_state);
    setVersionTitle(m.currentVersion?.title || m.title);
    setContentMarkdown(m.currentVersion?.content_markdown || '');
    setMediaUrl(m.currentVersion?.media_url || '');
    setTranscriptMarkdown(m.currentVersion?.transcript_markdown || '');
    setAckStatement(
      m.currentVersion?.acknowledgement_statement ||
        'I certify that I reviewed the official 52 Logistics Driver Academy module materials and will follow these standards.'
    );
    setPassingScore(m.currentVersion?.passing_score || 80);
    setMaxAttempts(m.currentVersion?.max_attempts || 5);
    setPrereqId(m.currentVersion?.prerequisite_module_id || '');
    setDueDays(m.currentVersion?.due_days ? String(m.currentVersion.due_days) : '');
    setVersionApprovalState(m.currentVersion?.approval_state || 'draft');
    setQuizTitle(m.quizTitle || 'Knowledge Check');
    setQuizQuestions(m.quizQuestions || []);
    setTerminalIds(m.terminal_ids ?? []);
  }

  function addQuestion() {
    setQuizQuestions((prev) => [
      ...prev,
      {
        id: `q_${prev.length + 1}`,
        prompt: '',
        options: ['', '', ''],
        correctIndex: 0,
      },
    ]);
  }

  async function handleSaveVersion(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    try {
      const cleanedQuestions = quizQuestions
        .filter((q) => q.prompt.trim() && q.options.filter((o) => o.trim()).length >= 2)
        .map((q) => ({
          ...q,
          options: q.options.map((o) => o.trim()).filter(Boolean),
        }));

      const res = await fetch('/api/admin/academy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_module_version',
          moduleId: selected.id,
          moduleTitle,
          objective,
          isRestricted,
          moduleApprovalState,
          versionTitle,
          contentMarkdown,
          mediaUrl: mediaUrl || null,
          transcriptMarkdown,
          acknowledgementStatement: ackStatement,
          passingScore: Number(passingScore),
          maxAttempts: Number(maxAttempts),
          prerequisiteModuleId: prereqId || null,
          dueDays: dueDays ? Number(dueDays) : null,
          audience: 'all_drivers',
          versionApprovalState,
          quizTitle,
          quizQuestions: cleanedQuestions,
          terminalIds,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to save module version.');
      toast.success(
        `Saved ${moduleTitle} (Version v${json.version?.version_number ?? 'updated'}).`
      );
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  }

  async function handleAssignAll() {
    if (!selected) return;
    setSaving(true);
    try {
      const res = await fetch('/api/admin/academy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'assign_module',
          moduleId: selected.id,
          assignAllActive: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Assignment failed.');
      toast.success(`Assigned module to ${json.assignedCount} active driver(s).`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Assignment failed.');
    } finally {
      setSaving(false);
    }
  }

  async function handleResetDriver() {
    if (!selected || !resetDriverId) return;
    if (resetReason.trim().length < 5) {
      toast.error('Provide an audit reason (at least 5 characters) to reset module progress.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/admin/academy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reset_driver_progress',
          moduleId: selected.id,
          driverId: resetDriverId,
          reason: resetReason,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Reset failed.');
      toast.success('Driver module progress reset and audited.');
      setResetReason('');
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="lg:col-span-4 border border-[#DDD9CF] bg-[#FFFFFF]">
        <div className="space-y-2 border-b border-[#DDD9CF] bg-[#F7F6F2] px-4 py-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#200C78]">
            {filteredModules.length} of {modules.length} Academy Modules
          </h2>
          <TerminalFilterSelect
            id="academyTerminalFilter"
            terminals={terminals}
            value={terminalFilter}
            onChange={setTerminalFilter}
          />
        </div>
        <div className="divide-y divide-[#DDD9CF]">
          {filteredModules.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => selectModule(m)}
              className={`w-full px-4 py-3 text-left transition-colors ${
                selected?.id === m.id ? 'bg-[#200C78] text-[#F7F6F2]' : 'hover:bg-[#F7F6F2]'
              }`}
            >
              <p className="text-sm font-bold">{m.title}</p>
              <p
                className={`mt-1 font-mono text-[11px] uppercase ${
                  selected?.id === m.id ? 'text-[#F4640C]' : 'text-[#5C586E]'
                }`}
              >
                {m.approval_state.replace('_', ' ')}
                {m.currentVersion ? ` · v${m.currentVersion.version_number}` : ' · No Version'}
              </p>
              <TerminalChips terminalIds={m.terminal_ids} terminals={terminals} />
            </button>
          ))}
        </div>
      </div>

      {selected && (
        <div className="lg:col-span-8 space-y-6">
          <form
            onSubmit={handleSaveVersion}
            className="space-y-4 border border-[#DDD9CF] bg-[#FFFFFF] p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD9CF] pb-4">
              <div>
                <p className="font-mono text-xs uppercase text-[#5C586E]">
                  Module {selected.module_number}
                </p>
                <h2 className="text-lg font-bold text-[#0E0B1F]">
                  Edit Content, Quiz &amp; Approval Status
                </h2>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleAssignAll}
                  className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#200C78] px-3 py-2 text-xs font-bold uppercase text-[#200C78] hover:bg-[#F7F6F2]"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Assign Active Drivers</span>
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex min-h-[40px] items-center gap-1.5 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2] hover:bg-[#160755] disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{saving ? 'Saving...' : 'Publish New Version'}</span>
                </button>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                  Module Title
                </label>
                <input
                  type="text"
                  required
                  value={moduleTitle}
                  onChange={(e) => setModuleTitle(e.target.value)}
                  className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                  Module Approval State
                </label>
                <select
                  value={moduleApprovalState}
                  onChange={(e) =>
                    setModuleApprovalState(e.target.value as AdminModuleItem['approval_state'])
                  }
                  className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
                >
                  <option value="draft">Draft</option>
                  <option value="under_review">Under Review</option>
                  <option value="approved">Approved</option>
                  <option value="retired">Retired</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                  Version Title
                </label>
                <input
                  type="text"
                  required
                  value={versionTitle}
                  onChange={(e) => setVersionTitle(e.target.value)}
                  className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                  Version Approval State
                </label>
                <select
                  value={versionApprovalState}
                  onChange={(e) =>
                    setVersionApprovalState(e.target.value as AdminModuleItem['approval_state'])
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

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                Objective
              </label>
              <textarea
                rows={2}
                required
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                Module Content (Markdown)
              </label>
              <textarea
                rows={6}
                value={contentMarkdown}
                onChange={(e) => setContentMarkdown(e.target.value)}
                className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-xs"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                  Passing Score (%)
                </label>
                <input
                  type="number"
                  min={50}
                  max={100}
                  value={passingScore}
                  onChange={(e) => setPassingScore(Number(e.target.value))}
                  className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                  Max Attempts
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={maxAttempts}
                  onChange={(e) => setMaxAttempts(Number(e.target.value))}
                  className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                  Due Window (Days)
                </label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={dueDays}
                  onChange={(e) => setDueDays(e.target.value)}
                  className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                  Prerequisite Module
                </label>
                <select
                  value={prereqId}
                  onChange={(e) => setPrereqId(e.target.value)}
                  className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
                >
                  <option value="">None</option>
                  {modules
                    .filter((m) => m.id !== selected.id)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.title}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                  Optional HTTPS Video / Training Link
                </label>
                <input
                  type="url"
                  value={mediaUrl}
                  onChange={(e) => setMediaUrl(e.target.value)}
                  placeholder="https://..."
                  className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                Transcript / Text Alternative (Accessibility)
              </label>
              <textarea
                rows={2}
                value={transcriptMarkdown}
                onChange={(e) => setTranscriptMarkdown(e.target.value)}
                className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C586E]">
                Electronic Certification Statement
              </label>
              <textarea
                rows={2}
                required
                value={ackStatement}
                onChange={(e) => setAckStatement(e.target.value)}
                className="mt-1 w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
              />
            </div>

            <TerminalIdsField
              terminals={terminals}
              value={terminalIds}
              onChange={setTerminalIds}
            />

            <label className="flex items-center gap-2 text-xs font-medium text-[#0E0B1F]">
              <input
                type="checkbox"
                checked={isRestricted}
                onChange={(e) => setIsRestricted(e.target.checked)}
                className="h-4 w-4 accent-[#200C78]"
              />
              <span>Restricted Driver-Only Content (Hidden from public site preview)</span>
            </label>

            {/* Quiz Builder */}
            <div className="border-t border-[#DDD9CF] pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#0E0B1F]">
                  Knowledge Check Quiz ({quizQuestions.length} Questions)
                </h3>
                <button
                  type="button"
                  onClick={addQuestion}
                  className="inline-flex items-center gap-1 border border-[#200C78] px-3 py-1.5 text-xs font-semibold text-[#200C78]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add Question</span>
                </button>
              </div>

              {quizQuestions.map((q, qIdx) => (
                <div key={q.id} className="border border-[#DDD9CF] bg-[#F7F6F2] p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-[#200C78]">
                      Question #{qIdx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setQuizQuestions((prev) => prev.filter((_, idx) => idx !== qIdx))
                      }
                      className="text-xs text-[#B91C1C] hover:underline inline-flex items-center gap-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Remove</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    value={q.prompt}
                    onChange={(e) =>
                      setQuizQuestions((prev) =>
                        prev.map((row, idx) =>
                          idx === qIdx ? { ...row, prompt: e.target.value } : row
                        )
                      )
                    }
                    placeholder="Question prompt..."
                    className="min-h-[38px] w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-sm"
                  />
                  <div className="grid gap-2 sm:grid-cols-2">
                    {q.options.map((opt, optIdx) => (
                      <div key={optIdx} className="flex items-center gap-2">
                        <input
                          type="radio"
                          name={`correct_${q.id}`}
                          checked={q.correctIndex === optIdx}
                          onChange={() =>
                            setQuizQuestions((prev) =>
                              prev.map((row, idx) =>
                                idx === qIdx ? { ...row, correctIndex: optIdx } : row
                              )
                            )
                          }
                          aria-label={`Mark option ${optIdx + 1} as correct`}
                        />
                        <input
                          type="text"
                          value={opt}
                          onChange={(e) =>
                            setQuizQuestions((prev) =>
                              prev.map((row, idx) => {
                                if (idx !== qIdx) return row;
                                const nextOpts = [...row.options];
                                nextOpts[optIdx] = e.target.value;
                                return { ...row, options: nextOpts };
                              })
                            )
                          }
                          placeholder={`Option ${optIdx + 1}`}
                          className="min-h-[36px] flex-1 border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1 text-xs"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </form>

          {/* Driver Progress Reset Tool */}
          {driverRoster.length > 0 && (
            <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-3">
              <h3 className="text-sm font-bold text-[#0E0B1F]">
                Reset Driver Progress for {selected.title}
              </h3>
              <div className="grid gap-3 sm:grid-cols-3">
                <select
                  value={resetDriverId}
                  onChange={(e) => setResetDriverId(e.target.value)}
                  className="min-h-[40px] border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs"
                >
                  {driverRoster.map((dr) => (
                    <option key={dr.driverId} value={dr.driverId}>
                      {dr.driverName} ({dr.statusByModule[selected.id] || 'not_started'})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={resetReason}
                  onChange={(e) => setResetReason(e.target.value)}
                  placeholder="Required audit reason for reset..."
                  className="sm:col-span-2 min-h-[40px] border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs"
                />
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={handleResetDriver}
                className="inline-flex min-h-[38px] items-center gap-1.5 border border-[#B91C1C]/40 px-3 py-1.5 text-xs font-bold text-[#B91C1C] hover:bg-[#FEE2E2]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset Driver Progress</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
