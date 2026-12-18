import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { SessionContext } from '@/lib/auth/guards';
import {
  type AnnouncementCategory,
  type AnnouncementPriority,
  type ApprovalStatus,
  type MeetingDriverState,
  type Module3CompletionEvaluation,
  type Module3SystemChecklistItem,
  type ModuleProgressStatus,
  type QuizQuestionDriver,
  evaluateModule3Completion,
  evaluateModuleEligibility,
  sanitizeQuizForDriver,
} from '@/lib/portal/academy';
import {
  lessonVisibleToDriver,
  mapSystemLessonProgressRow,
  mapSystemLessonRow,
  resolveEffectiveLessonStatus,
  type SystemLessonProgressRecord,
} from '@/lib/domain/system-lessons';
import { resolveTerminalName, terminalApplies } from '@/lib/domain/terminals';
import {
  isAccessRestrictedStatus,
  normalizeReleaseStatus,
  type ReleaseStatus,
} from '@/lib/domain/release-gate';
import { getDriverDocumentsOverview } from '@/lib/compliance/documents-server';

export async function getDriverReleaseStatus(
  admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  driverId: string
): Promise<ReleaseStatus> {
  const { data, error } = await admin
    .from('driver_release_gates')
    .select('*')
    .eq('driver_id', driverId)
    .maybeSingle();

  if (error || !data) {
    return 'not_released';
  }
  const row = data as Record<string, unknown>;
  const rawStatus = typeof row.status === 'string' ? row.status : null;
  return normalizeReleaseStatus(rawStatus);
}

export interface DriverRecord {
  id: string;
  employee_code: string | null;
  terminal: string;
  terminal_id: string | null;
  terminalName: string;
  is_flex: boolean;
  hire_date: string | null;
  portal_invited_at: string | null;
  portal_activated_at: string | null;
  disabled_at: string | null;
  emergency_contact: {
    name?: string;
    relationship?: string;
    phone?: string;
  };
}

export interface PortalModuleOverview {
  id: string;
  slug: string;
  module_number: number;
  title: string;
  objective: string;
  sort_order: number;
  is_restricted: boolean;
  approval_state: ApprovalStatus;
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
    completion_rule: Record<string, unknown>;
    passing_score: number;
    max_attempts: number;
    prerequisite_module_id: string | null;
    due_days: number | null;
    audience: string;
    approval_state: ApprovalStatus;
  } | null;
  progress: {
    id: string;
    status: ModuleProgressStatus;
    started_at: string | null;
    links_opened: string[];
    content_reviewed_at: string | null;
    quiz_passed_at: string | null;
    driver_certified_at: string | null;
    management_verified_by: string | null;
    management_verified_at: string | null;
    reset_reason: string | null;
    updated_at: string;
  } | null;
  dueDate: string | null;
  eligibility: ReturnType<typeof evaluateModuleEligibility>;
  module3Checklist?: Module3SystemChecklistItem[];
  module3Evaluation?: Module3CompletionEvaluation | null;
}

export function isModuleEffectivelyCompleted(
  mod: Pick<PortalModuleOverview, 'module_number' | 'progress' | 'module3Evaluation'>
): boolean {
  if (mod.module_number === 3 && mod.module3Evaluation) {
    return mod.module3Evaluation.allComplete && !mod.module3Evaluation.hasExpired;
  }
  return mod.progress?.status === 'completed' || mod.progress?.status === 'verified';
}

export async function getModule3SystemLessonsChecklist(
  admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  driver: { id: string; terminal_id: string | null; disabled_at: string | null },
  accountStatus: string | null | undefined,
  now: Date = new Date(),
  releaseStatus?: ReleaseStatus | string | null
): Promise<{
  items: Module3SystemChecklistItem[];
  evaluation: Module3CompletionEvaluation;
}> {
  const resolvedReleaseStatus =
    releaseStatus !== undefined
      ? releaseStatus
      : await getDriverReleaseStatus(admin, driver.id);
  const { data: rawProgressRows } = await admin
    .from('system_lesson_progress')
    .select('*')
    .eq('driver_id', driver.id);

  const progressRows = (rawProgressRows ?? []).map((row) =>
    mapSystemLessonProgressRow(row as Record<string, unknown>)
  );

  if (progressRows.length === 0) {
    return { items: [], evaluation: evaluateModule3Completion([]) };
  }

  const assignedLessonIds = Array.from(new Set(progressRows.map((p) => p.system_lesson_id)));
  const { data: rawLessons } = await admin
    .from('system_lessons')
    .select('*')
    .in('id', assignedLessonIds);

  const lessons = (rawLessons ?? []).map((row) =>
    mapSystemLessonRow(row as Record<string, unknown>)
  );

  if (lessons.length === 0) {
    return { items: [], evaluation: evaluateModule3Completion([]) };
  }

  const systemIds = Array.from(new Set(lessons.map((l) => l.system_resource_id)));
  const { data: rawSystems } = await admin
    .from('system_resources')
    .select('id, slug, name, sort_order, is_restricted, owner_approved, terminal_ids')
    .in('id', systemIds);

  const systemById = new Map<
    string,
    Pick<
      PortalSystemResource,
      'id' | 'slug' | 'name' | 'sort_order' | 'is_restricted' | 'owner_approved' | 'terminal_ids'
    >
  >();
  for (const s of rawSystems ?? []) {
    systemById.set(
      String(s.id),
      s as Pick<
        PortalSystemResource,
        'id' | 'slug' | 'name' | 'sort_order' | 'is_restricted' | 'owner_approved' | 'terminal_ids'
      >
    );
  }

  const progressByLessonVersion = new Map<string, SystemLessonProgressRecord>();
  for (const p of progressRows) {
    progressByLessonVersion.set(`${p.system_lesson_id}:${p.lesson_version}`, p);
  }

  const paired: Array<{ sortOrder: number; item: Module3SystemChecklistItem }> = [];
  for (const lesson of lessons) {
    const sys = systemById.get(lesson.system_resource_id);
    if (!sys) continue;
    const visible = lessonVisibleToDriver(
      lesson,
      {
        id: driver.id,
        terminal_id: driver.terminal_id,
        disabled_at: driver.disabled_at,
        account_status: accountStatus ?? 'active',
        release_status: resolvedReleaseStatus,
      },
      sys
    );
    if (!visible) continue;

    const currentProg = progressByLessonVersion.get(`${lesson.id}:${lesson.version_number}`);
    const status = resolveEffectiveLessonStatus(currentProg, now);
    paired.push({
      sortOrder: sys.sort_order ?? 999,
      item: {
        systemResourceId: sys.id,
        slug: sys.slug,
        name: sys.name,
        lessonId: lesson.id,
        versionNumber: lesson.version_number,
        status,
        dueAt: currentProg?.due_at ?? null,
        expiresAt: currentProg?.expires_at ?? null,
      },
    });
  }

  paired.sort(
    (a, b) => a.sortOrder - b.sortOrder || a.item.name.localeCompare(b.item.name)
  );
  const items = paired.map((entry) => entry.item);
  return {
    items,
    evaluation: evaluateModule3Completion(items),
  };
}

export interface PortalSystemResource {
  id: string;
  slug: string;
  name: string;
  resource_type: string;
  purpose: string;
  account_creator: string;
  ios_url: string | null;
  android_url: string | null;
  web_url: string | null;
  phone_number: string | null;
  training_video_url: string | null;
  first_login_steps: string;
  company_config: string;
  support_contact: string;
  privacy_warning: string;
  is_restricted: boolean;
  is_required: boolean;
  owner_approved: boolean;
  sort_order: number;
  terminal_ids?: string[];
}

export interface HandbookVersionRecord {
  id: string;
  version_label: string;
  title: string;
  effective_date: string | null;
  change_summary: string;
  content_markdown: string;
  pdf_storage_path: string | null;
  approval_state: ApprovalStatus;
  is_current: boolean;
  acknowledgement_statement: string;
  approved_at: string | null;
  created_at: string;
}

export interface SafetyResourceRecord {
  id: string;
  slug: string;
  topic: string;
  source_name: string;
  source_url: string | null;
  owner_name: string;
  summary_markdown: string;
  full_text_markdown: string;
  media_url: string | null;
  transcript_markdown: string;
  version_label: string;
  review_date: string | null;
  effective_date: string | null;
  audience: string;
  status: ApprovalStatus;
  is_restricted: boolean;
  requires_acknowledgement: boolean;
  acknowledgement_statement: string;
  sort_order: number;
  terminal_ids?: string[];
}

export interface SafetyMeetingItem {
  id: string;
  title: string;
  scheduled_at: string | null;
  audience: string;
  delivery_mode: 'in_person' | 'remote_review' | 'hybrid';
  agenda: string;
  materials_url: string | null;
  materials_markdown: string;
  attendance_method: string;
  acknowledgement_statement: string;
  due_date: string | null;
  status: ApprovalStatus;
  requires_quiz: boolean;
  terminal_ids?: string[];
  attendance: {
    id: string;
    state: MeetingDriverState;
    viewed_at: string | null;
    attended_at: string | null;
    acknowledged_at: string | null;
    excused_reason: string | null;
  } | null;
  quiz: {
    id: string;
    title: string;
    passingScore: number;
    questions: QuizQuestionDriver[];
    attemptsUsed: number;
    maxAttempts: number;
    passed: boolean;
    bestScore: number | null;
  } | null;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  category: AnnouncementCategory;
  priority: AnnouncementPriority;
  audience: string;
  source_attribution: string;
  source_date: string | null;
  summary: string;
  content_markdown: string;
  attachment_path: string | null;
  requires_acknowledgement: boolean;
  acknowledgement_statement: string;
  deadline_at: string | null;
  publish_at: string | null;
  expire_at: string | null;
  version: number;
  status: ApprovalStatus;
  acknowledgedAt: string | null;
  terminal_ids?: string[];
}

export interface AcknowledgementLedgerRow {
  id: string;
  user_id: string;
  object_type:
    | 'module_version'
    | 'handbook_version'
    | 'safety_resource'
    | 'safety_meeting'
    | 'announcement'
    | 'gate_access';
  object_id: string;
  object_version: string;
  exact_statement: string;
  signature_name: string;
  status: string;
  signed_at: string;
  objectTitle: string;
}

function mapDriverRow(row: Record<string, unknown>): DriverRecord {
  const terminalsRel = row.terminals as
    | { name?: string | null }
    | Array<{ name?: string | null }>
    | null
    | undefined;
  return {
    id: String(row.id),
    employee_code: (row.employee_code as string | null) ?? null,
    terminal: String(row.terminal || ''),
    terminal_id: (row.terminal_id as string | null) ?? null,
    terminalName: resolveTerminalName(terminalsRel),
    is_flex: Boolean(row.is_flex),
    hire_date: (row.hire_date as string | null) ?? null,
    portal_invited_at: (row.portal_invited_at as string | null) ?? null,
    portal_activated_at: (row.portal_activated_at as string | null) ?? null,
    disabled_at: (row.disabled_at as string | null) ?? null,
    emergency_contact: (row.emergency_contact as DriverRecord['emergency_contact']) ?? {},
  };
}

export async function ensureDriverRecord(session: SessionContext): Promise<DriverRecord | null> {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;

  const { data: existing } = await admin
    .from('drivers')
    .select(
      'id, employee_code, terminal, terminal_id, is_flex, terminals(id, code, name, is_active), hire_date, portal_invited_at, portal_activated_at, disabled_at, emergency_contact'
    )
    .eq('id', session.userId)
    .maybeSingle();

  if (existing) {
    return mapDriverRow(existing as unknown as Record<string, unknown>);
  }

  if (session.role !== 'driver') {
    return null;
  }

  const { data: inserted } = await admin
    .from('drivers')
    .upsert(
      {
        id: session.userId,
        terminal: 'Terminal not assigned yet',
        terminal_id: null,
        portal_activated_at: new Date().toISOString(),
        emergency_contact: {},
      },
      { onConflict: 'id' }
    )
    .select(
      'id, employee_code, terminal, terminal_id, is_flex, terminals(id, code, name, is_active), hire_date, portal_invited_at, portal_activated_at, disabled_at, emergency_contact'
    )
    .maybeSingle();

  return inserted ? mapDriverRow(inserted as unknown as Record<string, unknown>) : null;
}

export async function getDriverProfileData(session: SessionContext) {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;

  const driver = await ensureDriverRecord(session);
  const { data: profile } = await admin
    .from('profiles')
    .select('id, email, full_name, preferred_name, phone, role, account_status, last_login_at, created_at')
    .eq('id', session.userId)
    .maybeSingle();

  return {
    profile,
    driver,
  };
}

export async function getAcademyOverviewData(session: SessionContext): Promise<{
  driverRecord: DriverRecord | null;
  modules: PortalModuleOverview[];
}> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { driverRecord: null, modules: [] };

  const driverRecord = await ensureDriverRecord(session);

  const [{ data: rawModules }, { data: rawVersions }, { data: rawProgress }, { data: rawAssignments }] =
    await Promise.all([
      admin
        .from('modules')
        .select('id, slug, module_number, title, objective, sort_order, is_restricted, approval_state, current_version_id, terminal_ids')
        .order('sort_order', { ascending: true }),
      admin
        .from('module_versions')
        .select(
          'id, module_id, version_number, title, content_markdown, media_url, transcript_markdown, acknowledgement_statement, completion_rule, passing_score, max_attempts, prerequisite_module_id, due_days, audience, approval_state'
        ),
      driverRecord
        ? admin
            .from('progress')
            .select(
              'id, module_id, module_version_id, status, started_at, links_opened, content_reviewed_at, quiz_passed_at, driver_certified_at, management_verified_by, management_verified_at, reset_reason, updated_at'
            )
            .eq('driver_id', driverRecord.id)
        : Promise.resolve({ data: [] }),
      driverRecord
        ? admin
            .from('assignments')
            .select('object_id, due_date')
            .eq('driver_id', driverRecord.id)
            .eq('object_type', 'module')
        : Promise.resolve({ data: [] }),
    ]);

  const versionMap = new Map<string, PortalModuleOverview['currentVersion']>();
  for (const v of rawVersions ?? []) {
    versionMap.set(v.id, v as PortalModuleOverview['currentVersion']);
  }

  const progressMap = new Map<string, PortalModuleOverview['progress']>();
  for (const p of rawProgress ?? []) {
    progressMap.set(p.module_id, {
      ...(p as NonNullable<PortalModuleOverview['progress']>),
      links_opened: Array.isArray(p.links_opened)
        ? p.links_opened.map((x: unknown) => String(x))
        : [],
    });
  }

  const moduleTitleMap = new Map<string, string>();
  const moduleTerminalMap = new Map<string, string[] | null>();
  for (const m of rawModules ?? []) {
    moduleTitleMap.set(m.id, m.title);
    moduleTerminalMap.set(m.id, (m.terminal_ids as string[] | null) ?? null);
  }

  const dueDateMap = new Map<string, string | null>();
  for (const a of rawAssignments ?? []) {
    dueDateMap.set(a.object_id, a.due_date ?? null);
  }

  const isDriverViewer = session.role === 'driver';
  const visibleRawModules = (rawModules ?? []).filter((mod) =>
    isDriverViewer ? terminalApplies(mod.terminal_ids as string[] | null, driverRecord?.terminal_id) : true
  );

  const module3Row = visibleRawModules.find((m) => m.module_number === 3) ?? null;
  const driverReleaseStatus =
    isDriverViewer && driverRecord
      ? await getDriverReleaseStatus(admin, driverRecord.id)
      : 'not_released';
  const module3Data =
    isDriverViewer && driverRecord && module3Row
      ? await getModule3SystemLessonsChecklist(
          admin,
          driverRecord,
          session.accountStatus,
          new Date(),
          driverReleaseStatus
        )
      : null;

  const modules: PortalModuleOverview[] = visibleRawModules.map((mod) => {
    const currentVersion = mod.current_version_id
      ? versionMap.get(mod.current_version_id) ?? null
      : null;
    const progress = progressMap.get(mod.id) ?? null;
    const rawPrereqId = currentVersion?.prerequisite_module_id ?? null;
    const prereqApplies =
      !rawPrereqId ||
      !isDriverViewer ||
      terminalApplies(moduleTerminalMap.get(rawPrereqId), driverRecord?.terminal_id);
    const prereqId = prereqApplies ? rawPrereqId : null;
    const prereqProgress = prereqId ? progressMap.get(prereqId) ?? null : null;

    let effectivePrereqStatus: ModuleProgressStatus | null = prereqProgress?.status ?? null;
    if (prereqId && module3Row && prereqId === module3Row.id && module3Data) {
      effectivePrereqStatus =
        module3Data.evaluation.allComplete && !module3Data.evaluation.hasExpired
          ? 'completed'
          : 'in_progress';
    }

    const eligibility = evaluateModuleEligibility({
      moduleApprovalState: mod.approval_state,
      currentVersionId: mod.current_version_id,
      versionApprovalState: currentVersion?.approval_state ?? null,
      prerequisiteModuleId: prereqId,
      prerequisiteTitle: prereqId ? moduleTitleMap.get(prereqId) ?? null : null,
      prerequisiteStatus: effectivePrereqStatus,
      isDriverAccount: Boolean(driverRecord),
    });

    return {
      id: mod.id,
      slug: mod.slug,
      module_number: mod.module_number,
      title: mod.title,
      objective: mod.objective,
      sort_order: mod.sort_order,
      is_restricted: mod.is_restricted,
      approval_state: mod.approval_state as ApprovalStatus,
      current_version_id: mod.current_version_id,
      terminal_ids: Array.isArray(mod.terminal_ids) ? mod.terminal_ids : [],
      currentVersion,
      progress,
      dueDate: dueDateMap.get(mod.id) ?? null,
      eligibility,
      module3Checklist: mod.module_number === 3 ? (module3Data?.items ?? []) : undefined,
      module3Evaluation: mod.module_number === 3 ? (module3Data?.evaluation ?? null) : null,
    };
  });

  return { driverRecord, modules };
}

export async function getAcademyModuleDetail(session: SessionContext, slugOrNumber: string) {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;

  const { driverRecord, modules } = await getAcademyOverviewData(session);
  const target = modules.find(
    (m) => m.slug === slugOrNumber || String(m.module_number) === slugOrNumber
  );

  if (!target) return null;

  let quiz: {
    id: string;
    title: string;
    passingScore: number;
    questions: QuizQuestionDriver[];
    attemptsUsed: number;
    maxAttempts: number;
    bestScore: number | null;
    lastAttemptPassed: boolean;
  } | null = null;

  if (target.currentVersion) {
    const { data: quizRow } = await admin
      .from('quizzes')
      .select('id, title, passing_score, questions')
      .eq('module_version_id', target.currentVersion.id)
      .maybeSingle();

    if (quizRow) {
      const sanitizedQuestions = sanitizeQuizForDriver(quizRow.questions);
      if (sanitizedQuestions.length > 0) {
        const { data: attempts } = await admin
          .from('quiz_attempts')
          .select('score, passed')
          .eq('user_id', session.userId)
          .eq('quiz_id', quizRow.id)
          .order('attempt_number', { ascending: false });

        const attemptRows = attempts ?? [];
        const scores = attemptRows.map((a) => Number(a.score));
        quiz = {
          id: quizRow.id,
          title: quizRow.title,
          passingScore: Number(quizRow.passing_score || target.currentVersion.passing_score || 80),
          questions: sanitizedQuestions,
          attemptsUsed: attemptRows.length,
          maxAttempts: target.currentVersion.max_attempts || 5,
          bestScore: scores.length > 0 ? Math.max(...scores) : null,
          lastAttemptPassed: attemptRows.some((a) => Boolean(a.passed)),
        };
      }
    }
  }

  // Module 3 links to approved/seeded systems
  const { data: rawSystems } =
    target.module_number === 3
      ? await admin
          .from('system_resources')
          .select('id, slug, name, resource_type, ios_url, android_url, web_url, phone_number, is_restricted, owner_approved, terminal_ids')
          .order('sort_order', { ascending: true })
      : { data: [] };

  const driverReleaseStatus =
    session.role === 'driver' && target.module_number === 3
      ? await getDriverReleaseStatus(admin, session.userId)
      : 'not_released';

  const systems = (rawSystems ?? []).filter((s) => {
    if (session.role !== 'driver') return true;
    if (!terminalApplies(s.terminal_ids as string[] | null, driverRecord?.terminal_id)) return false;
    if (Boolean(s.is_restricted) && isAccessRestrictedStatus(driverReleaseStatus)) return false;
    return true;
  });

  // Module 6 management verification queue for authorized management or admin
  let verificationQueue: Array<{
    driverId: string;
    driverName: string;
    driverEmail: string;
    terminal: string;
    moduleStatus: ModuleProgressStatus;
    certifiedAt: string | null;
    verifiedAt: string | null;
    completedCount: number;
  }> = [];

  const isVerifier = session.role === 'admin' || session.authorizedManagement;
  if (target.module_number === 6 && isVerifier) {
    const [{ data: allDrivers }, { data: allProgress }] = await Promise.all([
      admin
        .from('drivers')
        .select('id, terminal_id, terminals(name), profiles!inner(full_name, email, account_status)')
        .order('created_at', { ascending: false }),
      admin.from('progress').select('driver_id, module_id, status, driver_certified_at, management_verified_at'),
    ]);

    const progressByDriver = new Map<
      string,
      Array<{ module_id: string; status: ModuleProgressStatus; driver_certified_at: string | null; management_verified_at: string | null }>
    >();

    for (const row of allProgress ?? []) {
      const list = progressByDriver.get(row.driver_id) ?? [];
      list.push(row as { module_id: string; status: ModuleProgressStatus; driver_certified_at: string | null; management_verified_at: string | null });
      progressByDriver.set(row.driver_id, list);
    }

    verificationQueue = (allDrivers ?? []).map((d) => {
      const profRaw = d.profiles as unknown as
        | { full_name?: string; email?: string; account_status?: string }
        | { full_name?: string; email?: string; account_status?: string }[]
        | null;
      const prof = Array.isArray(profRaw) ? profRaw[0] : profRaw;
      const terminalRaw = d.terminals as unknown as
        | { name?: string | null }
        | Array<{ name?: string | null }>
        | null;
      const entries = progressByDriver.get(d.id) ?? [];
      const mod6 = entries.find((e) => e.module_id === target.id);
      const completedCount = entries.filter(
        (e) => e.status === 'completed' || e.status === 'verified'
      ).length;

      return {
        driverId: d.id,
        driverName: prof?.full_name || prof?.email || 'Driver',
        driverEmail: prof?.email || '',
        terminal: resolveTerminalName(terminalRaw),
        moduleStatus: mod6?.status || 'not_started',
        certifiedAt: mod6?.driver_certified_at || null,
        verifiedAt: mod6?.management_verified_at || null,
        completedCount,
      };
    });
  }

  return {
    driverRecord,
    module: target,
    modules,
    quiz,
    systems: (systems ?? []) as PortalSystemResource[],
    isVerifier,
    verificationQueue,
  };
}

export async function getSystemResourcesData(
  session?: SessionContext
): Promise<PortalSystemResource[]> {
  const admin = createSupabaseAdminClient();
  if (!admin) return [];

  const [driverRecord, driverReleaseStatus] =
    session?.role === 'driver'
      ? await Promise.all([
          ensureDriverRecord(session),
          getDriverReleaseStatus(admin, session.userId),
        ])
      : [null, 'not_released' as ReleaseStatus];

  const { data } = await admin
    .from('system_resources')
    .select(
      'id, slug, name, resource_type, purpose, account_creator, ios_url, android_url, web_url, phone_number, training_video_url, first_login_steps, company_config, support_contact, privacy_warning, is_restricted, is_required, owner_approved, sort_order, terminal_ids'
    )
    .order('sort_order', { ascending: true });

  return ((data ?? []) as PortalSystemResource[]).filter((sys) => {
    if (session?.role !== 'driver') return true;
    if (!terminalApplies(sys.terminal_ids, driverRecord?.terminal_id)) return false;
    if (sys.is_restricted && isAccessRestrictedStatus(driverReleaseStatus)) return false;
    return true;
  });
}

export async function getHandbookData(session: SessionContext): Promise<{
  currentVersion: HandbookVersionRecord | null;
  allVersions: HandbookVersionRecord[];
  signedAcknowledgement: {
    id: string;
    signature_name: string;
    signed_at: string;
    object_version: string;
  } | null;
}> {
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return { currentVersion: null, allVersions: [], signedAcknowledgement: null };
  }

  const { data: versions } = await admin
    .from('handbook_versions')
    .select(
      'id, version_label, title, effective_date, change_summary, content_markdown, pdf_storage_path, approval_state, is_current, acknowledgement_statement, approved_at, created_at'
    )
    .order('created_at', { ascending: false });

  const allVersions = (versions ?? []) as HandbookVersionRecord[];
  const currentVersion =
    allVersions.find((v) => v.is_current && v.approval_state === 'approved') ??
    allVersions.find((v) => v.is_current) ??
    allVersions[0] ??
    null;

  let signedAcknowledgement: {
    id: string;
    signature_name: string;
    signed_at: string;
    object_version: string;
  } | null = null;

  if (currentVersion) {
    const { data: ack } = await admin
      .from('acknowledgements')
      .select('id, signature_name, signed_at, object_version')
      .eq('user_id', session.userId)
      .eq('object_type', 'handbook_version')
      .eq('object_id', currentVersion.id)
      .order('signed_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    signedAcknowledgement = ack ?? null;
  }

  return { currentVersion, allVersions, signedAcknowledgement };
}

export async function getSafetyCenterData(session: SessionContext): Promise<{
  driverRecord: DriverRecord | null;
  topics: Array<SafetyResourceRecord & { acknowledgedAt: string | null }>;
}> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { driverRecord: null, topics: [] };

  const [driverRecord, driverReleaseStatus] =
    session.role === 'driver'
      ? await Promise.all([
          ensureDriverRecord(session),
          getDriverReleaseStatus(admin, session.userId),
        ])
      : [null, 'not_released' as ReleaseStatus];

  const [{ data: resources }, { data: acks }] = await Promise.all([
    admin
      .from('safety_resources')
      .select(
        'id, slug, topic, source_name, source_url, owner_name, summary_markdown, full_text_markdown, media_url, transcript_markdown, version_label, review_date, effective_date, audience, status, is_restricted, requires_acknowledgement, acknowledgement_statement, sort_order, terminal_ids'
      )
      .order('sort_order', { ascending: true }),
    admin
      .from('acknowledgements')
      .select('object_id, signed_at')
      .eq('user_id', session.userId)
      .eq('object_type', 'safety_resource'),
  ]);

  const ackMap = new Map<string, string>();
  for (const a of acks ?? []) {
    if (!ackMap.has(a.object_id)) ackMap.set(a.object_id, a.signed_at);
  }

  const visibleResources = ((resources ?? []) as SafetyResourceRecord[]).filter((r) => {
    if (session.role !== 'driver') return true;
    if (!terminalApplies(r.terminal_ids, driverRecord?.terminal_id)) return false;
    if (r.is_restricted && isAccessRestrictedStatus(driverReleaseStatus)) return false;
    return true;
  });

  return {
    driverRecord,
    topics: visibleResources.map((r) => ({
      ...r,
      acknowledgedAt: ackMap.get(r.id) ?? null,
    })),
  };
}

export async function getSafetyResourceDetail(session: SessionContext, slugOrId: string) {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slugOrId);
  const query = admin
    .from('safety_resources')
    .select(
      'id, slug, topic, source_name, source_url, owner_name, summary_markdown, full_text_markdown, media_url, transcript_markdown, version_label, review_date, effective_date, audience, status, is_restricted, requires_acknowledgement, acknowledgement_statement, sort_order, terminal_ids'
    );

  const { data: resource } = isUuid
    ? await query.eq('id', slugOrId).maybeSingle()
    : await query.eq('slug', slugOrId).maybeSingle();

  if (!resource) return null;

  if (session.role === 'driver') {
    const [driverRecord, driverReleaseStatus] = await Promise.all([
      ensureDriverRecord(session),
      getDriverReleaseStatus(admin, session.userId),
    ]);
    if (!terminalApplies(resource.terminal_ids as string[] | null, driverRecord?.terminal_id)) {
      return null;
    }
    if (Boolean(resource.is_restricted) && isAccessRestrictedStatus(driverReleaseStatus)) {
      return null;
    }
  }

  const [{ data: ack }, { data: quizRow }] = await Promise.all([
    admin
      .from('acknowledgements')
      .select('id, signature_name, signed_at')
      .eq('user_id', session.userId)
      .eq('object_type', 'safety_resource')
      .eq('object_id', resource.id)
      .order('signed_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from('quizzes')
      .select('id, title, passing_score, questions')
      .eq('safety_resource_id', resource.id)
      .maybeSingle(),
  ]);

  let quiz: {
    id: string;
    title: string;
    passingScore: number;
    questions: QuizQuestionDriver[];
    attemptsUsed: number;
    passed: boolean;
  } | null = null;

  if (quizRow) {
    const sanitized = sanitizeQuizForDriver(quizRow.questions);
    if (sanitized.length > 0) {
      const { data: attempts } = await admin
        .from('quiz_attempts')
        .select('passed')
        .eq('user_id', session.userId)
        .eq('quiz_id', quizRow.id);

      quiz = {
        id: quizRow.id,
        title: quizRow.title,
        passingScore: Number(quizRow.passing_score || 80),
        questions: sanitized,
        attemptsUsed: attempts?.length ?? 0,
        passed: Boolean(attempts?.some((a) => a.passed)),
      };
    }
  }

  return {
    resource: resource as SafetyResourceRecord,
    signedAcknowledgement: ack ?? null,
    quiz,
  };
}

export async function getSafetyMeetingsData(session: SessionContext): Promise<{
  driverRecord: DriverRecord | null;
  meetings: SafetyMeetingItem[];
  isRosterManager: boolean;
  rosterDrivers: Array<{ id: string; name: string; email: string }>;
}> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { driverRecord: null, meetings: [], isRosterManager: false, rosterDrivers: [] };

  const driverRecord = await ensureDriverRecord(session);
  const isRosterManager = session.role === 'admin' || session.authorizedManagement;

  const [{ data: rawMeetings }, { data: rawAttendance }, { data: rawQuizzes }, { data: rawAttempts }] =
    await Promise.all([
      admin
        .from('safety_meetings')
        .select(
          'id, title, scheduled_at, audience, delivery_mode, agenda, materials_url, materials_markdown, attendance_method, acknowledgement_statement, due_date, status, requires_quiz, terminal_ids'
        )
        .order('scheduled_at', { ascending: false, nullsFirst: false }),
      driverRecord
        ? admin
            .from('meeting_attendance')
            .select('id, meeting_id, state, viewed_at, attended_at, acknowledged_at, excused_reason')
            .eq('driver_id', driverRecord.id)
        : Promise.resolve({ data: [] }),
      admin
        .from('quizzes')
        .select('id, safety_meeting_id, title, passing_score, questions')
        .not('safety_meeting_id', 'is', null),
      admin
        .from('quiz_attempts')
        .select('quiz_id, score, passed')
        .eq('user_id', session.userId),
    ]);

  const attendanceMap = new Map<string, SafetyMeetingItem['attendance']>();
  for (const row of rawAttendance ?? []) {
    attendanceMap.set(row.meeting_id, row as SafetyMeetingItem['attendance']);
  }

  const attemptsByQuiz = new Map<string, Array<{ score: number; passed: boolean }>>();
  for (const attempt of rawAttempts ?? []) {
    const list = attemptsByQuiz.get(attempt.quiz_id) ?? [];
    list.push({ score: Number(attempt.score), passed: Boolean(attempt.passed) });
    attemptsByQuiz.set(attempt.quiz_id, list);
  }

  const quizByMeeting = new Map<string, SafetyMeetingItem['quiz']>();
  for (const q of rawQuizzes ?? []) {
    if (!q.safety_meeting_id) continue;
    const sanitized = sanitizeQuizForDriver(q.questions);
    if (sanitized.length === 0) continue;
    const attempts = attemptsByQuiz.get(q.id) ?? [];
    const scores = attempts.map((a) => a.score);
    quizByMeeting.set(q.safety_meeting_id, {
      id: q.id,
      title: q.title,
      passingScore: Number(q.passing_score || 80),
      questions: sanitized,
      attemptsUsed: attempts.length,
      maxAttempts: 5,
      passed: attempts.some((a) => a.passed),
      bestScore: scores.length > 0 ? Math.max(...scores) : null,
    });
  }

  const visibleMeetings = (rawMeetings ?? []).filter((m) => {
    if (!isRosterManager && m.status !== 'approved') return false;
    if (session.role === 'driver') {
      return terminalApplies(m.terminal_ids as string[] | null, driverRecord?.terminal_id);
    }
    return true;
  });

  let rosterDrivers: Array<{ id: string; name: string; email: string }> = [];
  if (isRosterManager) {
    const { data: driversList } = await admin
      .from('drivers')
      .select('id, profiles!inner(full_name, email, account_status)');
    rosterDrivers = (driversList ?? []).map((d) => {
      const pRaw = d.profiles as unknown as
        | { full_name?: string; email?: string; account_status?: string }
        | { full_name?: string; email?: string; account_status?: string }[]
        | null;
      const p = Array.isArray(pRaw) ? pRaw[0] : pRaw;
      return {
        id: d.id,
        name: p?.full_name || p?.email || 'Driver',
        email: p?.email || '',
      };
    });
  }

  const meetings: SafetyMeetingItem[] = visibleMeetings.map((m) => ({
    id: m.id,
    title: m.title,
    scheduled_at: m.scheduled_at,
    audience: m.audience,
    delivery_mode: m.delivery_mode,
    agenda: m.agenda,
    materials_url: m.materials_url,
    materials_markdown: m.materials_markdown,
    attendance_method: m.attendance_method,
    acknowledgement_statement: m.acknowledgement_statement,
    due_date: m.due_date,
    status: m.status,
    requires_quiz: m.requires_quiz,
    terminal_ids: Array.isArray(m.terminal_ids) ? m.terminal_ids : [],
    attendance: attendanceMap.get(m.id) ?? null,
    quiz: quizByMeeting.get(m.id) ?? null,
  }));

  return { driverRecord, meetings, isRosterManager, rosterDrivers };
}

export async function getAnnouncementsData(session: SessionContext): Promise<AnnouncementItem[]> {
  const admin = createSupabaseAdminClient();
  if (!admin) return [];

  const driverRecord =
    session.role === 'driver' ? await ensureDriverRecord(session) : null;

  const nowIso = new Date().toISOString();
  const [{ data: rawAnnouncements }, { data: rawAcks }] = await Promise.all([
    admin
      .from('announcements')
      .select(
        'id, title, category, priority, audience, source_attribution, source_date, summary, content_markdown, attachment_path, requires_acknowledgement, acknowledgement_statement, deadline_at, publish_at, expire_at, version, status, terminal_ids'
      )
      .eq('status', 'approved')
      .order('source_date', { ascending: false, nullsFirst: false }),
    admin
      .from('acknowledgements')
      .select('object_id, object_version, signed_at')
      .eq('user_id', session.userId)
      .eq('object_type', 'announcement'),
  ]);

  const ackMap = new Map<string, string>();
  for (const a of rawAcks ?? []) {
    ackMap.set(`${a.object_id}:${a.object_version}`, a.signed_at);
  }

  const priorityOrder: Record<AnnouncementPriority, number> = {
    critical: 0,
    high: 1,
    normal: 2,
  };

  return (rawAnnouncements ?? [])
    .filter((a) => {
      if (a.publish_at && a.publish_at > nowIso) return false;
      if (a.expire_at && a.expire_at <= nowIso) return false;
      if (
        session.role === 'driver' &&
        !terminalApplies(a.terminal_ids as string[] | null, driverRecord?.terminal_id)
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      const pDiff =
        (priorityOrder[a.priority as AnnouncementPriority] ?? 2) -
        (priorityOrder[b.priority as AnnouncementPriority] ?? 2);
      if (pDiff !== 0) return pDiff;
      return String(b.source_date || '').localeCompare(String(a.source_date || ''));
    })
    .map((a) => ({
      ...(a as Omit<AnnouncementItem, 'acknowledgedAt'>),
      acknowledgedAt: ackMap.get(`${a.id}:${a.version}`) ?? null,
    }));
}

export async function getAcknowledgementsLedgerData(
  session: SessionContext
): Promise<AcknowledgementLedgerRow[]> {
  const admin = createSupabaseAdminClient();
  if (!admin) return [];

  const { data: acks } = await admin
    .from('acknowledgements')
    .select('id, user_id, object_type, object_id, object_version, exact_statement, signature_name, status, signed_at')
    .eq('user_id', session.userId)
    .order('signed_at', { ascending: false });

  const rows = acks ?? [];
  if (rows.length === 0) return [];

  const [{ data: versions }, { data: handbooks }, { data: safety }, { data: meetings }, { data: announcements }] =
    await Promise.all([
      admin.from('module_versions').select('id, title'),
      admin.from('handbook_versions').select('id, title, version_label'),
      admin.from('safety_resources').select('id, topic'),
      admin.from('safety_meetings').select('id, title'),
      admin.from('announcements').select('id, title'),
    ]);

  const titleLookup = new Map<string, string>();
  for (const v of versions ?? []) titleLookup.set(`module_version:${v.id}`, v.title);
  for (const h of handbooks ?? []) titleLookup.set(`handbook_version:${h.id}`, `${h.title} (${h.version_label})`);
  for (const s of safety ?? []) titleLookup.set(`safety_resource:${s.id}`, s.topic);
  for (const m of meetings ?? []) titleLookup.set(`safety_meeting:${m.id}`, m.title);
  for (const a of announcements ?? []) titleLookup.set(`announcement:${a.id}`, a.title);

  return rows.map((row) => ({
    ...row,
    objectTitle:
      titleLookup.get(`${row.object_type}:${row.object_id}`) ||
      (row.object_type === 'gate_access'
        ? 'Terminal Gate Access Policy'
        : '52 Logistics Policy Record'),
  })) as AcknowledgementLedgerRow[];
}

export async function getPortalContactsData() {
  const admin = createSupabaseAdminClient();
  const fallback = {
    recruitingEmail: 'recruiting@52logisticsinc.com',
    officeEmail: 'office@52logisticsinc.com',
    terminal: 'Terminal 170 (Lewisberry, PA) & Terminal 176 (Middletown, PA)',
    street: '510 Industrial Dr. (Terminal 170) & 111 Fulling Mill Rd. (Terminal 176)',
    city: 'Lewisberry & Middletown',
    state: 'PA',
    zip: '17339 / 17057',
    addressVerified: false,
    avrPhone: '(888) 867-1142',
    terminals: [
      {
        code: '170',
        name: 'Terminal 170',
        street: '510 Industrial Dr.',
        city: 'Lewisberry',
        state: 'PA',
        zip: '17339',
        operation_types: 'Linehaul URR',
        address_verified: false,
        map_pin_enabled: false,
      },
      {
        code: '176',
        name: 'Terminal 176',
        street: '111 Fulling Mill Rd.',
        city: 'Middletown',
        state: 'PA',
        zip: '17057',
        operation_types: 'Hybrid and P&D URR',
        address_verified: false,
        map_pin_enabled: false,
      },
    ],
  };

  if (!admin) return fallback;

  const [{ data: settings }, { data: terminalRows, error: terminalRowsErr }] = await Promise.all([
    admin
      .from('settings')
      .select('key, value, verified')
      .in('key', ['contact_emails', 'company_address']),
    admin
      .from('terminals')
      .select('code, name, street, city, state, zip, operation_types, address_verified, map_pin_enabled, is_active')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('code', { ascending: true }),
  ]);

  if (!terminalRowsErr && terminalRows) {
    fallback.terminals = terminalRows.map((t) => ({
      code: t.code,
      name: t.name,
      street: t.street,
      city: t.city,
      state: t.state,
      zip: t.zip,
      operation_types: t.operation_types,
      address_verified: Boolean(t.address_verified),
      map_pin_enabled: Boolean(t.map_pin_enabled),
    }));
    fallback.terminal =
      terminalRows.length > 0
        ? terminalRows.map((t) => `${t.name} (${t.city}, ${t.state})`).join(' & ')
        : 'Operating terminals pending confirmation';
    fallback.addressVerified = terminalRows.some((t) => Boolean(t.address_verified));
  }

  for (const row of settings ?? []) {
    const val = (row.value || {}) as Record<string, unknown>;
    if (row.key === 'contact_emails') {
      if (typeof val.recruiting === 'string') fallback.recruitingEmail = val.recruiting;
      if (typeof val.office === 'string') fallback.officeEmail = val.office;
    }
    if (row.key === 'company_address') {
      if (typeof val.street === 'string') fallback.street = val.street;
      if (typeof val.city === 'string') fallback.city = val.city;
      if (typeof val.state === 'string') fallback.state = val.state;
      if (typeof val.zip === 'string') fallback.zip = val.zip;
      if (typeof val.terminal === 'string' && (!terminalRows || terminalRows.length === 0)) {
        fallback.terminal = val.terminal;
      }
      if (!terminalRows || terminalRows.length === 0) {
        fallback.addressVerified = Boolean(row.verified);
      }
    }
  }

  return fallback;
}

export async function getPortalDashboardData(session: SessionContext) {
  const admin = createSupabaseAdminClient();
  const [
    profileData,
    academy,
    handbook,
    safety,
    meetingsData,
    announcements,
    acknowledgements,
    contacts,
    driverReleaseStatus,
  ] = await Promise.all([
    getDriverProfileData(session),
    getAcademyOverviewData(session),
    getHandbookData(session),
    getSafetyCenterData(session),
    getSafetyMeetingsData(session),
    getAnnouncementsData(session),
    getAcknowledgementsLedgerData(session),
    getPortalContactsData(),
    session.role === 'driver' && admin
      ? getDriverReleaseStatus(admin, session.userId)
      : Promise.resolve<ReleaseStatus>('released'),
  ]);

  const approvedModules = academy.modules.filter((m) => m.approval_state === 'approved');
  const completedModules = academy.modules.filter((m) => isModuleEffectivelyCompleted(m));
  const verifiedModules = academy.modules.filter((m) => m.progress?.status === 'verified');

  const pendingHandbookAction =
    handbook.currentVersion?.approval_state === 'approved' && !handbook.signedAcknowledgement;

  const pendingMeetings = meetingsData.meetings.filter(
    (m) =>
      m.status === 'approved' &&
      (!m.attendance || m.attendance.state === 'assigned' || m.attendance.state === 'viewed' || m.attendance.state === 'overdue')
  );

  const pendingAnnouncements = announcements.filter(
    (a) => a.requires_acknowledgement && !a.acknowledgedAt
  );

  const pendingSafetyAcks = safety.topics.filter(
    (t) => t.status === 'approved' && t.requires_acknowledgement && !t.acknowledgedAt
  );

  const documentsOverview =
    session.role === 'driver' && admin && profileData?.driver
      ? await getDriverDocumentsOverview(admin, {
          id: profileData.driver.id,
          terminal_id: profileData.driver.terminal_id,
          is_flex: profileData.driver.is_flex,
        })
      : { actionNeededCount: 0, items: [], today: '', largestIntervalDays: 90 };

  const outstandingTasksCount =
    Math.max(0, approvedModules.length - completedModules.length) +
    (pendingHandbookAction ? 1 : 0) +
    pendingMeetings.length +
    pendingAnnouncements.length +
    pendingSafetyAcks.length +
    documentsOverview.actionNeededCount;

  return {
    profileData,
    academy,
    handbook,
    safety,
    meetingsData,
    announcements,
    acknowledgements,
    contacts,
    driverReleaseStatus,
    summary: {
      totalModules: academy.modules.length,
      approvedModulesCount: approvedModules.length,
      completedModulesCount: completedModules.length,
      verifiedModulesCount: verifiedModules.length,
      pendingHandbookAction,
      pendingMeetingsCount: pendingMeetings.length,
      pendingAnnouncementsCount: pendingAnnouncements.length,
      pendingSafetyAcksCount: pendingSafetyAcks.length,
      documentActionsCount: documentsOverview.actionNeededCount,
      outstandingTasksCount,
      acknowledgementsCount: acknowledgements.length,
    },
  };
}
