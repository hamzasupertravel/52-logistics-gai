import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { normalizeQuizQuestions } from '@/lib/portal/academy';
import {
  AcademyManagerClient,
  type AdminDriverProgressRow,
  type AdminModuleItem,
} from '@/components/admin/AcademyManagerClient';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';
import { listAllTerminalsForAdmin } from '@/lib/admin/terminals';
import type { TerminalSummary } from '@/lib/domain/terminals';

export const dynamic = 'force-dynamic';

export default async function AdminAcademyPage() {
  await requireRole(['admin', 'content_manager']);
  const admin = createSupabaseAdminClient();

  let modules: AdminModuleItem[] = [];
  let driverRoster: AdminDriverProgressRow[] = [];
  let terminals: TerminalSummary[] = [];
  let queryError: string | null = null;

  if (!admin) {
    queryError = MISSING_SUPABASE_SECRET_ERROR;
  } else {
    const [
      { data: modRows, error: modErr },
      { data: verRows, error: verErr },
      { data: quizRows, error: quizErr },
      { data: driverRows, error: driverErr },
      { data: progRows, error: progErr },
      terminalRows,
    ] = await Promise.all([
      admin
        .from('modules')
        .select(
          'id, slug, module_number, title, objective, is_restricted, approval_state, current_version_id, terminal_ids'
        )
        .order('sort_order', { ascending: true }),
      admin.from('module_versions').select('*'),
      admin
        .from('quizzes')
        .select('module_version_id, title, questions')
        .not('module_version_id', 'is', null),
      admin.from('drivers').select('id, profiles(full_name, email)').is('disabled_at', null),
      admin.from('progress').select('driver_id, module_id, status'),
      listAllTerminalsForAdmin(admin),
    ]);
    terminals = terminalRows as TerminalSummary[];

    queryError = firstQueryErrorMessage(
      [modErr, verErr, quizErr, driverErr, progErr],
      'Failed to load Driver Academy records'
    );

    if (!queryError) {
      const verMap = new Map<string, AdminModuleItem['currentVersion']>();
      for (const v of verRows ?? []) {
        verMap.set(v.id, v as AdminModuleItem['currentVersion']);
      }

      const quizMap = new Map<
        string,
        { title: string; questions: ReturnType<typeof normalizeQuizQuestions> }
      >();
      for (const q of quizRows ?? []) {
        if (q.module_version_id) {
          quizMap.set(q.module_version_id, {
            title: q.title,
            questions: normalizeQuizQuestions(q.questions),
          });
        }
      }

      modules = (modRows ?? []).map((m) => {
        const currentVersion = m.current_version_id
          ? verMap.get(m.current_version_id) ?? null
          : null;
        const quiz = currentVersion ? quizMap.get(currentVersion.id) : undefined;
        return {
          id: m.id,
          slug: m.slug,
          module_number: m.module_number,
          title: m.title,
          objective: m.objective,
          is_restricted: m.is_restricted,
          approval_state: m.approval_state,
          current_version_id: m.current_version_id,
          terminal_ids: (m.terminal_ids as string[] | null) ?? [],
          currentVersion,
          quizTitle: quiz?.title || 'Knowledge Check',
          quizQuestions: quiz?.questions || [],
        };
      });

      const progByDriver = new Map<string, Record<string, string>>();
      for (const p of progRows ?? []) {
        const existing = progByDriver.get(p.driver_id) ?? {};
        existing[p.module_id] = p.status;
        progByDriver.set(p.driver_id, existing);
      }

      driverRoster = (driverRows ?? []).map((dr) => {
        const pRaw = dr.profiles as unknown as
          | { full_name?: string; email?: string }
          | Array<{ full_name?: string; email?: string }>
          | null;
        const prof = Array.isArray(pRaw) ? pRaw[0] : pRaw;
        return {
          driverId: dr.id,
          driverName: prof?.full_name || prof?.email || dr.id,
          driverEmail: prof?.email || '',
          statusByModule: progByDriver.get(dr.id) ?? {},
        };
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Driver Academy Manager
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Author versioned content and Knowledge Check quizzes across all 6 Driver Academy modules,
          issue assignments, and audit module resets.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert title="Unable to load Driver Academy" message={queryError} />
      ) : (
        <AcademyManagerClient
          modules={modules}
          driverRoster={driverRoster}
          terminals={terminals}
        />
      )}
    </div>
  );
}
