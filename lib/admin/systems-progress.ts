import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { escapeCsvCell } from '@/lib/admin/reports';
import { resolveTerminalName, type TerminalSummary } from '@/lib/domain/terminals';
import { listAllTerminalsForAdmin } from '@/lib/admin/terminals';
import {
  SYSTEM_LESSON_STATUS_LABELS,
  SYSTEM_LESSON_STATUSES,
  type SystemLessonStatus,
} from '@/lib/domain/system-lessons';
import { firstQueryErrorMessage, MISSING_SUPABASE_SECRET_ERROR } from '@/lib/supabase/admin-errors';

type AdminClient = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

export interface SystemsProgressBoardRow {
  progressId: string;
  driverId: string;
  driverName: string;
  terminalId: string | null;
  terminalName: string;
  systemResourceId: string;
  systemSlug: string;
  systemName: string;
  lessonId: string;
  lessonVersion: number;
  status: SystemLessonStatus;
  startedAt: string | null;
  quizPassedAt: string | null;
  practicalVerifiedBy: string | null;
  practicalVerifiedByName: string;
  practicalVerifiedAt: string | null;
  completedAt: string | null;
  dueAt: string | null;
  expiresAt: string | null;
  isOverdue: boolean;
}

export interface SystemsProgressFilter {
  terminalId?: string | null;
  systemSlug?: string | null;
  state?: string | null;
  overdueOnly?: boolean;
}

export const SYSTEMS_PROGRESS_CSV_COLUMNS = [
  'Driver',
  'Terminal',
  'System',
  'Lesson Version',
  'State',
  'Started',
  'Quiz Passed',
  'Practical Verified By',
  'Practical Verified At',
  'Completed',
  'Due',
  'Expires',
] as const;

export function filterSystemsProgressRows(
  rows: readonly SystemsProgressBoardRow[],
  filter: SystemsProgressFilter
): SystemsProgressBoardRow[] {
  const terminalId = filter.terminalId && filter.terminalId !== 'all' ? filter.terminalId : null;
  const systemSlug = filter.systemSlug && filter.systemSlug !== 'all' ? filter.systemSlug : null;
  const state =
    filter.state &&
    filter.state !== 'all' &&
    (SYSTEM_LESSON_STATUSES as readonly string[]).includes(filter.state)
      ? (filter.state as SystemLessonStatus)
      : null;

  return rows.filter((row) => {
    if (terminalId && row.terminalId !== terminalId) return false;
    if (systemSlug && row.systemSlug !== systemSlug && row.systemResourceId !== systemSlug) {
      return false;
    }
    if (state && row.status !== state) return false;
    if (filter.overdueOnly && !row.isOverdue) return false;
    return true;
  });
}

export function summarizeSystemsProgressRows(rows: readonly SystemsProgressBoardRow[]): {
  total: number;
  overdue: number;
  byStatus: Record<SystemLessonStatus, number>;
} {
  const byStatus: Record<SystemLessonStatus, number> = {
    not_started: 0,
    in_progress: 0,
    passed: 0,
    failed: 0,
    awaiting_practical: 0,
    complete: 0,
    expired: 0,
  };
  let overdue = 0;

  for (const row of rows) {
    byStatus[row.status] += 1;
    if (row.isOverdue) overdue += 1;
  }

  return {
    total: rows.length,
    overdue,
    byStatus,
  };
}

function formatCsvDate(iso: string | null): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

export function buildSystemsProgressCsv(rows: readonly SystemsProgressBoardRow[]): string {
  const header = SYSTEMS_PROGRESS_CSV_COLUMNS.map(escapeCsvCell).join(',');
  const lines = rows.map((row) =>
    [
      row.driverName,
      row.terminalName,
      row.systemName,
      `v${row.lessonVersion}`,
      SYSTEM_LESSON_STATUS_LABELS[row.status] || row.status,
      formatCsvDate(row.startedAt),
      formatCsvDate(row.quizPassedAt),
      row.practicalVerifiedByName,
      formatCsvDate(row.practicalVerifiedAt),
      formatCsvDate(row.completedAt),
      formatCsvDate(row.dueAt),
      formatCsvDate(row.expiresAt),
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [header, ...lines].join('\r\n');
}

export async function loadSystemsProgressBoardData(
  adminClient?: AdminClient | null,
  nowMs: number = Date.now()
): Promise<{
  rows: SystemsProgressBoardRow[];
  systems: Array<{ id: string; slug: string; name: string }>;
  terminals: TerminalSummary[];
  queryError: string | null;
}> {
  const admin = adminClient ?? createSupabaseAdminClient();
  if (!admin) {
    return {
      rows: [],
      systems: [],
      terminals: [],
      queryError: MISSING_SUPABASE_SECRET_ERROR,
    };
  }

  const [
    { data: progRows, error: progErr },
    { data: lessonRows, error: lessonErr },
    { data: systemRows, error: sysErr },
    { data: driverRows, error: driverErr },
    { data: verifierProfiles, error: profErr },
    terminals,
  ] = await Promise.all([
    admin.from('system_lesson_progress').select(
      'id, driver_id, system_lesson_id, lesson_version, status, started_at, content_reviewed_at, quiz_passed_at, practical_verified_by, practical_verified_at, completed_at, due_at, expires_at'
    ),
    admin.from('system_lessons').select('id, system_resource_id'),
    admin.from('system_resources').select('id, slug, name').order('sort_order', { ascending: true }),
    admin.from('drivers').select('id, terminal_id, terminals(name), profiles!inner(full_name, email)'),
    admin
      .from('profiles')
      .select('id, full_name, email')
      .in('role', ['admin', 'content_manager', 'recruiter']),
    listAllTerminalsForAdmin(admin),
  ]);

  const queryError = firstQueryErrorMessage(
    [progErr, lessonErr, sysErr, driverErr, profErr],
    'Failed to load systems orientation progress records'
  );

  if (queryError) {
    return {
      rows: [],
      systems: [],
      terminals,
      queryError,
    };
  }

  const lessonToSystem = new Map<string, string>();
  for (const l of lessonRows ?? []) {
    lessonToSystem.set(String(l.id), String(l.system_resource_id));
  }

  const systemById = new Map<string, { id: string; slug: string; name: string }>();
  const systems: Array<{ id: string; slug: string; name: string }> = [];
  for (const s of systemRows ?? []) {
    const item = { id: String(s.id), slug: String(s.slug), name: String(s.name) };
    systemById.set(item.id, item);
    systems.push(item);
  }

  const driverMap = new Map<
    string,
    { name: string; terminalId: string | null; terminalName: string }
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
    driverMap.set(String(d.id), {
      name: prof?.full_name || prof?.email || 'Driver',
      terminalId: (d.terminal_id as string | null) ?? null,
      terminalName: resolveTerminalName(termRaw),
    });
  }

  const verifierNameMap = new Map<string, string>();
  for (const vp of verifierProfiles ?? []) {
    verifierNameMap.set(
      String(vp.id),
      String(vp.full_name || vp.email || vp.id)
    );
  }

  const rows: SystemsProgressBoardRow[] = (progRows ?? []).map((p) => {
    const lessonId = String(p.system_lesson_id);
    const sysId = lessonToSystem.get(lessonId) || '';
    const sys = systemById.get(sysId);
    const driver = driverMap.get(String(p.driver_id));

    const statusRaw = String(p.status || 'not_started');
    const status: SystemLessonStatus = (SYSTEM_LESSON_STATUSES as readonly string[]).includes(
      statusRaw
    )
      ? (statusRaw as SystemLessonStatus)
      : 'not_started';

    const dueAt = (p.due_at as string | null) ?? null;
    const isOverdue = Boolean(
      dueAt && status !== 'complete' && new Date(dueAt).getTime() < nowMs
    );

    const verifiedBy = (p.practical_verified_by as string | null) ?? null;

    return {
      progressId: String(p.id),
      driverId: String(p.driver_id),
      driverName: driver?.name || 'Driver',
      terminalId: driver?.terminalId ?? null,
      terminalName: driver?.terminalName || 'Terminal not assigned yet',
      systemResourceId: sysId,
      systemSlug: sys?.slug || '',
      systemName: sys?.name || 'System Lesson',
      lessonId,
      lessonVersion: Number(p.lesson_version || 1) || 1,
      status,
      startedAt:
        (p.started_at as string | null) ?? (p.content_reviewed_at as string | null) ?? null,
      quizPassedAt: (p.quiz_passed_at as string | null) ?? null,
      practicalVerifiedBy: verifiedBy,
      practicalVerifiedByName: verifiedBy ? verifierNameMap.get(verifiedBy) || verifiedBy : '',
      practicalVerifiedAt: (p.practical_verified_at as string | null) ?? null,
      completedAt: (p.completed_at as string | null) ?? null,
      dueAt,
      expiresAt: (p.expires_at as string | null) ?? null,
      isOverdue,
    };
  });

  rows.sort((a, b) => {
    const driverCmp = a.driverName.localeCompare(b.driverName);
    if (driverCmp !== 0) return driverCmp;
    const sysCmp = a.systemName.localeCompare(b.systemName);
    if (sysCmp !== 0) return sysCmp;
    return b.lessonVersion - a.lessonVersion;
  });

  return { rows, systems, terminals, queryError: null };
}
