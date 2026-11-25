'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  SignaturePadField,
  type ElectronicSignaturePayload,
} from '@/components/portal/SignaturePadField';
import type { QuizQuestionDriver } from '@/lib/portal/academy';

interface SafetyAckClientProps {
  resourceId: string;
  status: string;
  requiresAcknowledgement: boolean;
  acknowledgementStatement: string;
  signedAcknowledgement: {
    id: string;
    signature_name: string;
    signed_at: string;
  } | null;
  quiz: {
    id: string;
    title: string;
    passingScore: number;
    questions: QuizQuestionDriver[];
    attemptsUsed: number;
    passed: boolean;
  } | null;
  isDriverAccount: boolean;
  defaultSignerName: string;
}

export function SafetyAckClient({
  resourceId,
  status,
  requiresAcknowledgement,
  acknowledgementStatement,
  signedAcknowledgement,
  quiz,
  isDriverAccount,
  defaultSignerName,
}: SafetyAckClientProps) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [submittingQuiz, setSubmittingQuiz] = useState(false);
  const [quizPassedLocal, setQuizPassedLocal] = useState(Boolean(quiz?.passed));

  const isApproved = status === 'approved';
  const hasQuiz = Boolean(quiz && quiz.questions.length > 0);
  const quizPassed = Boolean(quiz?.passed || quizPassedLocal);

  async function handleQuizSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!quiz) return;
    setSubmittingQuiz(true);
    try {
      const res = await fetch(`/api/portal/safety/${resourceId}/acknowledge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'submit_quiz', answers }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Quiz submission failed.');
      }
      if (json.passed) {
        setQuizPassedLocal(true);
        toast.success(`Safety check passed (${json.score}%).`);
      } else {
        toast.error(`Scored ${json.score}%. ${json.passingScore}% required.`);
      }
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to grade quiz.');
    } finally {
      setSubmittingQuiz(false);
    }
  }

  async function handleSign(sig: ElectronicSignaturePayload) {
    const res = await fetch(`/api/portal/safety/${resourceId}/acknowledge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'acknowledge',
        ...sig,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Unable to record safety acknowledgement.');
    }
    toast.success('Safety acknowledgement recorded.');
    router.refresh();
  }

  if (!isApproved) {
    return (
      <div className="border border-[#B45309]/40 bg-[#FFFBEB] p-5">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" aria-hidden="true" />
          <div>
            <p className="text-sm font-bold text-[#0E0B1F]">Draft — Pending Approval</p>
            <p className="mt-1 text-sm text-[#5C586E]">
              This safety topic is currently in draft status awaiting owner/safety approval and cannot be formally signed as final company policy yet.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {hasQuiz && quiz && (
        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
          <div className="flex items-baseline justify-between gap-4 border-b border-[#DDD9CF] pb-3">
            <h2 className="text-base font-bold text-[#0E0B1F]">{quiz.title}</h2>
            <span className="font-mono text-xs text-[#5C586E] tabular-nums">
              Passing: {quiz.passingScore}% · Attempts: {quiz.attemptsUsed}/5
            </span>
          </div>

          <form onSubmit={handleQuizSubmit} className="mt-4 space-y-5">
            {quiz.questions.map((q, idx) => (
              <fieldset key={q.id} className="space-y-2">
                <legend className="text-sm font-semibold text-[#0E0B1F]">
                  {idx + 1}. {q.prompt}
                </legend>
                <div className="space-y-2">
                  {q.options.map((opt, optIdx) => {
                    const id = `${q.id}_${optIdx}`;
                    return (
                      <label
                        key={id}
                        htmlFor={id}
                        className="flex min-h-[44px] cursor-pointer items-center gap-3 border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm text-[#0E0B1F]"
                      >
                        <input
                          id={id}
                          type="radio"
                          name={q.id}
                          checked={answers[q.id] === optIdx}
                          onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                          disabled={!isDriverAccount || submittingQuiz}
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
              disabled={!isDriverAccount || submittingQuiz || Object.keys(answers).length < quiz.questions.length}
              className="inline-flex min-h-[44px] items-center justify-center bg-[#200C78] px-5 py-2.5 text-sm font-semibold text-[#F7F6F2] hover:bg-[#2C1299] disabled:opacity-50"
            >
              {submittingQuiz ? 'Grading...' : 'Submit Safety Check'}
            </button>
          </form>
        </section>
      )}

      {requiresAcknowledgement && (
        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
          <h2 className="text-base font-bold text-[#0E0B1F]">Safety Acknowledgement</h2>
          {signedAcknowledgement ? (
            <div className="mt-4 border border-[#15803D]/30 bg-[#F0FDF4] p-4">
              <p className="flex items-center gap-2 text-sm font-bold text-[#15803D]">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>Acknowledged by {signedAcknowledgement.signature_name}</span>
              </p>
              <p className="mt-1 font-mono text-xs text-[#5C586E] tabular-nums">
                Recorded {new Date(signedAcknowledgement.signed_at).toLocaleString()}
              </p>
            </div>
          ) : !isDriverAccount ? (
            <p className="mt-3 text-sm text-[#5C586E]">
              Staff Preview Mode: Active driver accounts record safety acknowledgements here.
            </p>
          ) : (
            <div className="mt-4">
              <SignaturePadField
                statement={acknowledgementStatement}
                defaultName={defaultSignerName}
                submitLabel="Acknowledge Safety Topic"
                disabled={hasQuiz && !quizPassed}
                onSubmit={handleSign}
              />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
