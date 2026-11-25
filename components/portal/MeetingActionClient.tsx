'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Calendar, CheckCircle2, ExternalLink, Users } from 'lucide-react';
import { toast } from 'sonner';
import { SafeProse } from '@/components/portal/SafeProse';
import {
  SignaturePadField,
  type ElectronicSignaturePayload,
} from '@/components/portal/SignaturePadField';
import { MEETING_STATE_LABELS, type MeetingDriverState } from '@/lib/portal/academy';
import type { SafetyMeetingItem } from '@/lib/portal/data';

interface MeetingActionClientProps {
  meetings: SafetyMeetingItem[];
  isDriverAccount: boolean;
  isRosterManager: boolean;
  rosterDrivers: Array<{ id: string; name: string; email: string }>;
  defaultSignerName: string;
}

export function MeetingActionClient({
  meetings,
  isDriverAccount,
  isRosterManager,
  rosterDrivers,
  defaultSignerName,
}: MeetingActionClientProps) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [quizAnswersByMeeting, setQuizAnswersByMeeting] = useState<
    Record<string, Record<string, number>>
  >({});

  // Roster state for management
  const [rosterDriverId, setRosterDriverId] = useState<string>(rosterDrivers[0]?.id || '');
  const [rosterState, setRosterState] = useState<MeetingDriverState>('attended');
  const [rosterReason, setRosterReason] = useState('');

  async function handleMarkViewed(meetingId: string) {
    setBusyId(`view:${meetingId}`);
    try {
      const res = await fetch(`/api/portal/meetings/${meetingId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'view' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to record view.');
      toast.success('Meeting materials marked as viewed.');
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to record view.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleMeetingQuizSubmit(meetingId: string, e: React.FormEvent) {
    e.preventDefault();
    const answers = quizAnswersByMeeting[meetingId] ?? {};
    setBusyId(`quiz:${meetingId}`);
    try {
      const res = await fetch(`/api/portal/meetings/${meetingId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'submit_quiz', answers }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Quiz failed.');
      if (json.passed) {
        toast.success(`Meeting quiz passed (${json.score}%).`);
      } else {
        toast.error(`Scored ${json.score}%. ${json.passingScore}% required.`);
      }
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to grade quiz.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleAcknowledge(meetingId: string, sig: ElectronicSignaturePayload) {
    const res = await fetch(`/api/portal/meetings/${meetingId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'acknowledge', ...sig }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Unable to acknowledge meeting.');
    toast.success('Safety meeting acknowledgement recorded.');
    router.refresh();
  }

  async function handleRosterUpdate(meetingId: string) {
    if (!rosterDriverId) {
      toast.error('Select a driver first.');
      return;
    }
    setBusyId(`roster:${meetingId}`);
    try {
      const res = await fetch(`/api/portal/meetings/${meetingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          driverId: rosterDriverId,
          state: rosterState,
          excusedReason: rosterReason,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to update roster.');
      toast.success('Roster attendance updated.');
      setRosterReason('');
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update attendance.');
    } finally {
      setBusyId(null);
    }
  }

  if (meetings.length === 0) {
    return (
      <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="text-base font-bold text-[#0E0B1F]">No Active Safety Meetings</h2>
        <p className="mt-2 text-sm text-[#5C586E]">
          There are no published safety meetings assigned right now. When 52 Logistics schedules an in-person session or remote safety briefing, it will appear here with separate tracking for Viewed, Attended, and Acknowledged records.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {meetings.map((meeting) => {
        const currentState: MeetingDriverState = meeting.attendance?.state ?? 'assigned';
        const isAcknowledged = currentState === 'acknowledged';
        const isAttended = currentState === 'attended';
        const needsQuiz = Boolean(
          meeting.requires_quiz && meeting.quiz && meeting.quiz.questions.length > 0
        );
        const quizPassed = Boolean(meeting.quiz?.passed);
        const selectedAnswers = quizAnswersByMeeting[meeting.id] ?? {};

        return (
          <article key={meeting.id} className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
            <div className="flex flex-col gap-3 border-b border-[#DDD9CF] pb-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="font-mono text-xs uppercase text-[#5C586E] tabular-nums">
                  {meeting.delivery_mode.replace('_', ' ')} ·{' '}
                  {meeting.scheduled_at
                    ? new Date(meeting.scheduled_at).toLocaleString()
                    : 'Schedule Pending'}
                  {meeting.due_date ? ` · Due ${new Date(meeting.due_date).toLocaleDateString()}` : ''}
                </p>
                <h2 className="mt-1 text-lg font-bold text-[#0E0B1F]">{meeting.title}</h2>
              </div>

              <div className="text-left sm:text-right">
                <p className="font-mono text-xs font-bold uppercase text-[#200C78]">
                  {MEETING_STATE_LABELS[currentState]}
                </p>
                {meeting.attendance?.attended_at && (
                  <p className="font-mono text-[11px] text-[#15803D] tabular-nums">
                    Attended {new Date(meeting.attendance.attended_at).toLocaleDateString()}
                  </p>
                )}
              </div>
            </div>

            {meeting.agenda && (
              <div className="mt-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#5C586E]">Agenda</p>
                <p className="mt-1 text-sm leading-relaxed text-[#0E0B1F]">{meeting.agenda}</p>
              </div>
            )}

            {meeting.materials_markdown && (
              <div className="mt-4 border-t border-[#DDD9CF] pt-4">
                <SafeProse markdown={meeting.materials_markdown} />
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-3">
              {meeting.materials_url && (
                <a
                  href={meeting.materials_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#DDD9CF] bg-[#F7F6F2] px-3.5 py-2 text-xs font-semibold text-[#0E0B1F] hover:border-[#200C78]"
                >
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Open Meeting Material Link</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}

              {isDriverAccount && meeting.status === 'approved' && !meeting.attendance?.viewed_at && (
                <button
                  type="button"
                  onClick={() => handleMarkViewed(meeting.id)}
                  disabled={busyId === `view:${meeting.id}`}
                  className="inline-flex min-h-[40px] items-center bg-[#200C78] px-4 py-2 text-xs font-semibold text-[#F7F6F2] hover:bg-[#2C1299] disabled:opacity-50"
                >
                  {busyId === `view:${meeting.id}` ? 'Saving...' : 'Mark Materials Viewed'}
                </button>
              )}
            </div>

            {/* Optional Quiz for remote meetings */}
            {needsQuiz && meeting.quiz && isDriverAccount && !isAcknowledged && (
              <form
                onSubmit={(e) => handleMeetingQuizSubmit(meeting.id, e)}
                className="mt-5 space-y-4 border-t border-[#DDD9CF] pt-5"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#0E0B1F]">{meeting.quiz.title}</h3>
                  <span className="font-mono text-xs text-[#5C586E] tabular-nums">
                    Passing: {meeting.quiz.passingScore}% · {quizPassed ? 'Passed' : `${meeting.quiz.attemptsUsed}/5 attempts`}
                  </span>
                </div>

                {meeting.quiz.questions.map((q, idx) => (
                  <fieldset key={q.id} className="space-y-2">
                    <legend className="text-sm font-medium text-[#0E0B1F]">
                      {idx + 1}. {q.prompt}
                    </legend>
                    <div className="space-y-1.5">
                      {q.options.map((opt, optIdx) => {
                        const optId = `${meeting.id}_${q.id}_${optIdx}`;
                        return (
                          <label
                            key={optId}
                            htmlFor={optId}
                            className="flex min-h-[42px] cursor-pointer items-center gap-3 border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-1.5 text-sm text-[#0E0B1F]"
                          >
                            <input
                              id={optId}
                              type="radio"
                              name={`${meeting.id}_${q.id}`}
                              checked={selectedAnswers[q.id] === optIdx}
                              onChange={() =>
                                setQuizAnswersByMeeting((prev) => ({
                                  ...prev,
                                  [meeting.id]: {
                                    ...(prev[meeting.id] ?? {}),
                                    [q.id]: optIdx,
                                  },
                                }))
                              }
                              className="h-4 w-4 accent-[#200C78]"
                            />
                            <span>{opt}</span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                ))}

                <button
                  type="submit"
                  disabled={
                    busyId === `quiz:${meeting.id}` ||
                    Object.keys(selectedAnswers).length < meeting.quiz.questions.length
                  }
                  className="inline-flex min-h-[42px] items-center bg-[#200C78] px-4 py-2 text-xs font-semibold text-[#F7F6F2] disabled:opacity-50"
                >
                  {busyId === `quiz:${meeting.id}` ? 'Grading...' : 'Submit Meeting Quiz'}
                </button>
              </form>
            )}

            {/* Driver Electronic Acknowledgement */}
            {isDriverAccount && meeting.status === 'approved' && (
              <div className="mt-5">
                {isAcknowledged ? (
                  <div className="border border-[#15803D]/30 bg-[#F0FDF4] p-4 text-sm text-[#15803D]">
                    <p className="flex items-center gap-2 font-bold">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>Meeting Materials Acknowledged</span>
                    </p>
                    {meeting.attendance?.acknowledged_at && (
                      <p className="mt-1 font-mono text-xs text-[#5C586E] tabular-nums">
                        Recorded {new Date(meeting.attendance.acknowledged_at).toLocaleString()}
                      </p>
                    )}
                  </div>
                ) : isAttended ? (
                  <p className="border-t border-[#DDD9CF] pt-4 text-xs text-[#5C586E]">
                    Management marked you as Attended. If remote written acknowledgement is also needed, sign below.
                  </p>
                ) : null}

                {!isAcknowledged && (
                  <SignaturePadField
                    statement={
                      meeting.acknowledgement_statement?.trim() ||
                      `I confirm that I have reviewed the safety meeting materials for: ${meeting.title}.`
                    }
                    defaultName={defaultSignerName}
                    submitLabel="Acknowledge Meeting Review"
                    disabled={needsQuiz && !quizPassed}
                    onSubmit={(sig) => handleAcknowledge(meeting.id, sig)}
                  />
                )}
              </div>
            )}

            {/* Authorized Management Roster Control */}
            {isRosterManager && rosterDrivers.length > 0 && (
              <div className="mt-6 border-t border-[#DDD9CF] bg-[#F7F6F2] p-4">
                <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#0E0B1F]">
                  <Users className="h-4 w-4 text-[#200C78]" aria-hidden="true" />
                  <span>Management Attendance Roster Control</span>
                </p>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <select
                    aria-label={`Select driver for ${meeting.title}`}
                    value={rosterDriverId}
                    onChange={(e) => setRosterDriverId(e.target.value)}
                    className="min-h-[40px] border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#0E0B1F]"
                  >
                    {rosterDrivers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.email})
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Attendance state"
                    value={rosterState}
                    onChange={(e) => setRosterState(e.target.value as MeetingDriverState)}
                    className="min-h-[40px] border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#0E0B1F]"
                  >
                    <option value="attended">Attended (In-Person)</option>
                    <option value="excused">Excused</option>
                    <option value="overdue">Overdue</option>
                    <option value="not_applicable">Not Applicable</option>
                    <option value="assigned">Assigned</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => handleRosterUpdate(meeting.id)}
                    disabled={busyId === `roster:${meeting.id}`}
                    className="inline-flex min-h-[40px] items-center justify-center bg-[#200C78] px-4 py-1.5 text-xs font-semibold text-[#F7F6F2] hover:bg-[#2C1299] disabled:opacity-50"
                  >
                    {busyId === `roster:${meeting.id}` ? 'Updating...' : 'Record Roster State'}
                  </button>
                </div>
                {rosterState === 'excused' && (
                  <input
                    type="text"
                    value={rosterReason}
                    onChange={(e) => setRosterReason(e.target.value)}
                    placeholder="Reason for excused status..."
                    className="mt-2 w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#0E0B1F]"
                  />
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
