import { redirect } from 'next/navigation';
import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { canMakeHiringDecision } from '@/lib/domain/rules';
import { resolveTerminalName } from '@/lib/domain/terminals';
import {
  COMPLETION_EVIDENCE_TYPES,
  SYSTEM_LESSON_STATUSES,
  type CompletionEvidenceType,
  type SystemLessonStatus,
} from '@/lib/domain/system-lessons';
import {
  SystemsVerificationClient,
  type AdminSystemVerificationRow,
} from '@/components/admin/SystemsVerificationClient';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';

export const dynamic = 'force-dynamic';

export default async function AdminSystemsVerificationPage() {
  const session = await requireRole(['admin']);
  if (
    !canMakeHiringDecision({
      role: session.role,
      accountStatus: session.accountStatus,
      authorizedManagement: session.authorizedManagement,
      expiresAt: session.expiresAt,
    })
  ) {
    redirect('/forbidden');
  }

  const admin = createSupabaseAdminClient();
  let rows: AdminSystemVerificationRow[] = [];
  let queryError: string | null = null;

  if (!admin) {
    queryError = MISSING_SUPABASE_SECRET_ERROR;
  } else {
    const [
      { data: progRows, error: progErr },
      { data: lessonRows, error: lessonErr },
      { data: systemRows, error: sysErr },
      { data: driverRows, error: driverErr },
    ] = await Promise.all([
      admin.from('system_lesson_progress').select('*'),
      admin
        .from('system_lessons')
        .select('id, system_resource_id, completion_evidence, max_attempts'),
      admin.from('system_resources').select('id, slug, name'),
      admin
        .from('drivers')
        .select('id, terminals(name), profiles!inner(full_name, email)'),
    ]);

    queryError = firstQueryErrorMessage(
      [progErr, lessonErr, sysErr, driverErr],
      'Failed to load system verification queue'
    );

    if (!queryError) {
      const lessonMap = new Map<
        string,
        { system_resource_id: string; completion_evidence: string; max_attempts: number }
      >();
      for (const l of lessonRows ?? []) {
        lessonMap.set(l.id, l);
      }

      const systemMap = new Map<string, { slug: string; name: string }>();
      for (const s of systemRows ?? []) {
        systemMap.set(s.id, { slug: s.slug, name: s.name });
      }

      const driverMap = new Map<
        string,
        { name: string; email: string; terminalName: string }
      >();
      for (const d of driverRows ?? []) {
        const profRaw = d.profiles as unknown as
          | { full_name?: string; email?: string }
          | Array<{ full_name?: string; email?: string }>
          | null;
        const prof = Array.isArray(profRaw) ? profRaw[0] : profRaw;
        const termRaw = d.terminals as unknown as
          | { name?: string | null }
          | Array<{ name?: string | null }>
          | null;
        driverMap.set(d.id, {
          name: prof?.full_name || prof?.email || 'Driver',
          email: prof?.email || '',
          terminalName: resolveTerminalName(termRaw),
        });
      }

      rows = (progRows ?? []).map((p) => {
        const lesson = lessonMap.get(p.system_lesson_id);
        const sys = lesson ? systemMap.get(lesson.system_resource_id) : undefined;
        const driver = driverMap.get(p.driver_id);
        const statusRaw = String(p.status || 'not_started');
        const status: SystemLessonStatus = (
          SYSTEM_LESSON_STATUSES as readonly string[]
        ).includes(statusRaw)
          ? (statusRaw as SystemLessonStatus)
          : 'not_started';
        const evidenceRaw = String(lesson?.completion_evidence || 'quiz');
        const completionEvidence: CompletionEvidenceType = (
          COMPLETION_EVIDENCE_TYPES as readonly string[]
        ).includes(evidenceRaw)
          ? (evidenceRaw as CompletionEvidenceType)
          : 'quiz';

        return {
          progressId: String(p.id),
          driverId: String(p.driver_id),
          driverName: driver?.name || 'Driver',
          driverEmail: driver?.email || '',
          terminalName: driver?.terminalName || 'Terminal not assigned yet',
          systemName: sys?.name || 'System Lesson',
          systemSlug: sys?.slug || '',
          lessonVersion: Number(p.lesson_version || 1),
          completionEvidence,
          status,
          quizAttemptsUsed: Number(p.quiz_attempts_used || 0),
          maxAttempts: Number(lesson?.max_attempts || 5),
          practicalNotes: (p.practical_notes as string | null) ?? null,
          resetReason: (p.reset_reason as string | null) ?? null,
          dueAt: (p.due_at as string | null) ?? null,
          expiresAt: (p.expires_at as string | null) ?? null,
          activityDate:
            (p.quiz_passed_at as string | null) ??
            (p.driver_confirmed_access_at as string | null) ??
            (p.content_reviewed_at as string | null) ??
            (p.updated_at as string | null) ??
            null,
        };
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Systems Practical Verification &amp; Resets
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Review drivers awaiting practical inspection or vendor completion confirmation, verify with a short note, return to In Progress if more practice is needed, or reset exhausted/expired lessons.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert
          title="Unable to load Systems Verification queue"
          message={queryError}
        />
      ) : (
        <SystemsVerificationClient rows={rows} />
      )}
    </div>
  );
}
