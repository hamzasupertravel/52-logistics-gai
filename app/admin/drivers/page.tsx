import { requireRole } from '@/lib/auth/guards';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  firstQueryErrorMessage,
  MISSING_SUPABASE_SECRET_ERROR,
} from '@/lib/supabase/admin-errors';
import { DatabaseQueryErrorAlert } from '@/components/admin/DatabaseQueryErrorAlert';
import {
  DriversManagerClient,
  type AdminDriverRow,
  type AdminDriverTerminalOption,
} from '@/components/admin/DriversManagerClient';
import { resolveTerminalName } from '@/lib/domain/terminals';
import {
  lessonVisibleToDriver,
  mapSystemLessonProgressRow,
  mapSystemLessonRow,
  resolveEffectiveLessonStatus,
  type SystemLessonProgressRecord,
} from '@/lib/domain/system-lessons';
import {
  normalizeReleaseStatus,
  type ReleaseStatus,
} from '@/lib/domain/release-gate';

export const dynamic = 'force-dynamic';

export default async function AdminDriversPage({
  searchParams,
}: {
  searchParams: Promise<{ driverId?: string }>;
}) {
  const session = await requireRole(['admin'], { requireMfa: true });
  const sp = await searchParams;
  const initialDriverId = typeof sp.driverId === 'string' ? sp.driverId : '';
  const admin = createSupabaseAdminClient();

  let drivers: AdminDriverRow[] = [];
  let terminals: AdminDriverTerminalOption[] = [];
  let queryError: string | null = admin ? null : MISSING_SUPABASE_SECRET_ERROR;

  if (admin) {
    const [
      driversRes,
      modulesRes,
      progressRes,
      terminalsRes,
      sysRes,
      lessonsRes,
      lessonProgRes,
      releaseGatesRes,
    ] = await Promise.all([
      admin
        .from('drivers')
        .select(
          'id, employee_code, terminal_id, is_flex, hire_date, disabled_at, disabled_reason, terminals(name), profiles(email, full_name, account_status)'
        )
        .order('created_at', { ascending: false }),
      admin.from('modules').select('id'),
      admin.from('progress').select('driver_id, status'),
      admin
        .from('terminals')
        .select('id, code, name, city, state, is_active')
        .order('sort_order', { ascending: true }),
      admin
        .from('system_resources')
        .select('id, is_required, is_restricted, owner_approved, terminal_ids'),
      admin
        .from('system_lessons')
        .select('*')
        .eq('approval_state', 'approved'),
      admin
        .from('system_lesson_progress')
        .select('driver_id, system_lesson_id, lesson_version, status, expires_at'),
      admin.from('driver_release_gates').select('*'),
    ]);

    queryError = firstQueryErrorMessage(
      [
        driversRes.error,
        modulesRes.error,
        progressRes.error,
        terminalsRes.error,
      ],
      'Unable to load drivers roster'
    );

    terminals = (terminalsRes.data as AdminDriverTerminalOption[] | null) ?? [];

    const totalModulesCount = modulesRes.data?.length ?? 6;
    const completedByDriver = new Map<string, number>();
    for (const p of progressRes.data ?? []) {
      if (p.status === 'completed' || p.status === 'verified') {
        completedByDriver.set(p.driver_id, (completedByDriver.get(p.driver_id) ?? 0) + 1);
      }
    }

    const sysById = new Map<
      string,
      {
        id: string;
        is_required: boolean;
        is_restricted: boolean;
        owner_approved: boolean;
        terminal_ids: string[] | null;
      }
    >();
    for (const s of sysRes.data ?? []) {
      sysById.set(String(s.id), {
        id: String(s.id),
        is_required: Boolean(s.is_required),
        is_restricted: Boolean(s.is_restricted),
        owner_approved: Boolean(s.owner_approved),
        terminal_ids: (s.terminal_ids as string[] | null) ?? [],
      });
    }

    const approvedRequiredLessons = (lessonsRes.data ?? [])
      .map((row) => mapSystemLessonRow(row as Record<string, unknown>))
      .filter((lesson) => Boolean(sysById.get(lesson.system_resource_id)?.is_required));

    const lessonProgByKey = new Map<string, SystemLessonProgressRecord>();
    for (const row of lessonProgRes.data ?? []) {
      const mapped = mapSystemLessonProgressRow(row as Record<string, unknown>);
      lessonProgByKey.set(
        `${mapped.driver_id}:${mapped.system_lesson_id}:${mapped.lesson_version}`,
        mapped
      );
    }

    const releaseStatusByDriver = new Map<string, ReleaseStatus>();
    for (const row of releaseGatesRes.data ?? []) {
      const rec = row as Record<string, unknown>;
      const dId = String(rec.driver_id || '');
      const raw = typeof rec.status === 'string' ? rec.status : null;
      if (dId) {
        releaseStatusByDriver.set(dId, normalizeReleaseStatus(raw));
      }
    }

    const now = new Date();
    drivers = (driversRes.data ?? []).map((row) => {
      const pRaw = row.profiles as unknown as
        | { email?: string; full_name?: string; account_status?: string }
        | Array<{ email?: string; full_name?: string; account_status?: string }>
        | null;
      const prof = Array.isArray(pRaw) ? pRaw[0] : pRaw;
      const accountStatus = prof?.account_status || 'active';
      const releaseStatus = releaseStatusByDriver.get(row.id) ?? 'not_released';

      const applicableRequiredLessons = approvedRequiredLessons.filter((lesson) => {
        const sys = sysById.get(lesson.system_resource_id);
        if (!sys) return false;
        return lessonVisibleToDriver(
          lesson,
          {
            id: row.id,
            terminal_id: row.terminal_id ?? null,
            disabled_at: row.disabled_at,
            account_status: accountStatus,
            release_status: releaseStatus,
          },
          sys
        );
      });

      const completedSystemLessonsCount = applicableRequiredLessons.filter((lesson) => {
        const prog = lessonProgByKey.get(`${row.id}:${lesson.id}:${lesson.version_number}`);
        return resolveEffectiveLessonStatus(prog, now) === 'complete';
      }).length;

      return {
        id: row.id,
        employee_code: row.employee_code,
        terminalName: resolveTerminalName(
          row.terminals as unknown as { name?: string | null } | Array<{ name?: string | null }> | null
        ),
        terminal_id: row.terminal_id ?? null,
        is_flex: Boolean(row.is_flex),
        hire_date: row.hire_date,
        disabled_at: row.disabled_at,
        disabled_reason: row.disabled_reason,
        email: prof?.email || '',
        full_name: prof?.full_name || '',
        account_status: accountStatus,
        completedModulesCount: completedByDriver.get(row.id) ?? 0,
        totalModulesCount,
        completedSystemLessonsCount,
        totalRequiredSystemLessonsCount: applicableRequiredLessons.length,
        releaseStatus,
      };
    });
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <h1 className="font-display-italic text-3xl uppercase text-[#200C78]">
          Drivers Roster &amp; Portal Access
        </h1>
        <p className="mt-1 text-sm text-[#5C586E]">
          Manage driver roster metadata, terminal assignments, onboarding module assignments,
          release-to-service verification, and immediate portal access revocation.
        </p>
      </div>

      {queryError ? (
        <DatabaseQueryErrorAlert
          title="Unable to load drivers roster"
          message={queryError}
        />
      ) : (
        <DriversManagerClient
          drivers={drivers}
          terminals={terminals}
          currentUserId={session.userId}
          authorizedManagement={session.authorizedManagement}
          initialDriverId={initialDriverId}
        />
      )}
    </div>
  );
}
