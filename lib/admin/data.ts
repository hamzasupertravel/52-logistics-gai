import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  hasSmtpConfig,
  hasSupabaseAdminConfig,
  hasSupabaseConfig,
  isStaging,
} from '@/lib/env';
import { evaluateAllLaunchGates } from '@/lib/admin/launch-gates';
import { hasDocumentUploadSecret } from '@/lib/compliance/documents-server';
import type { AdminReportResult, AdminReportType } from '@/lib/admin/reports';
import {
  firstQueryErrorMessage,
  MISSING_SUPABASE_SECRET_ERROR,
} from '@/lib/supabase/admin-errors';
import {
  APPLICATION_STATUS_LABELS,
  isManagementOnlyStatus,
  type ApplicationStatus,
} from '@/lib/domain/rules';
import { resolveTerminalName } from '@/lib/domain/terminals';
import { isValidApplicationStatus } from '@/lib/recruiting/validation';

export async function getLaunchChecklistEvaluation() {
  const admin = createSupabaseAdminClient();
  const environment: 'staging' | 'production' = isStaging() ? 'staging' : 'production';
  let queryError: string | null = admin ? null : MISSING_SUPABASE_SECRET_ERROR;

  const settingsMap: Record<string, { verified: boolean; value: Record<string, unknown> }> = {};

  let publishedJobs = 0;
  let ownerApprovedJobs = 0;
  let approvedPages = 0;
  let totalPages = 0;
  let legalDraftPagesPending = 0;
  let approvedLogos = 0;
  let approvedPhotos = 0;
  let heldMediaRemaining = 0;
  let publishedHeldMediaViolation = false;
  let approvedModules = 0;
  let totalModules = 0;
  let hasApprovedCurrentHandbook = false;
  let approvedSafetyTopics = 0;
  let totalSafetyTopics = 0;
  let requiredSystemsCount = 0;
  let requiredSystemsApprovedAndTested = 0;
  let approvedSystemsWithLinksCount = 0;
  let approvedSystemsTestedWithin30Days = 0;
  let tripBuddyApproved = false;
  let avrApproved = false;
  let gateAccessApproved = false;
  let activeSocialLinksCount = 0;
  let verifiedSocialLinksCount = 0;
  let activeApprovedEmailTemplatesCount = 0;
  let totalEmailTemplatesCount = 0;

  if (admin) {
    const [
      settingsRes,
      jobsRes,
      pagesRes,
      mediaRes,
      modulesRes,
      handbooksRes,
      safetyRes,
      systemsRes,
      systemLessonsRes,
      socialsRes,
      emailTplsRes,
    ] = await Promise.all([
      admin.from('settings').select('key, verified, value'),
      admin.from('jobs').select('status, details_owner_approved'),
      admin.from('pages').select('approval_state, legal_draft_notice'),
      admin.from('media_assets').select('original_filename, asset_set, approval_state, restrictions'),
      admin.from('modules').select('approval_state'),
      admin.from('handbook_versions').select('is_current, approval_state'),
      admin.from('safety_resources').select('status'),
      admin
        .from('system_resources')
        .select(
          'id, slug, is_required, owner_approved, last_link_test_at, last_link_test_ok, web_url, ios_url, android_url'
        ),
      admin
        .from('system_lessons')
        .select('system_resource_id, approval_state, source_url, visual_walkthrough_url'),
      admin.from('social_links').select('is_active, owner_approved, last_check_status'),
      admin.from('email_templates').select('is_active, owner_approved'),
    ]);

    queryError = firstQueryErrorMessage(
      [
        settingsRes.error,
        jobsRes.error,
        pagesRes.error,
        mediaRes.error,
        modulesRes.error,
        handbooksRes.error,
        safetyRes.error,
        systemsRes.error,
        systemLessonsRes.error,
        socialsRes.error,
        emailTplsRes.error,
      ],
      'Unable to evaluate launch checklist database records'
    );

    const settings = settingsRes.data;
    const jobs = jobsRes.data;
    const pages = pagesRes.data;
    const media = mediaRes.data;
    const modules = modulesRes.data;
    const handbooks = handbooksRes.data;
    const safety = safetyRes.data;
    const systems = systemsRes.data;
    const systemLessons = systemLessonsRes.data;
    const socials = socialsRes.data;
    const emailTpls = emailTplsRes.data;

    for (const s of settings ?? []) {
      settingsMap[s.key] = {
        verified: Boolean(s.verified),
        value: (s.value as Record<string, unknown>) || {},
      };
    }

    for (const j of jobs ?? []) {
      if (j.status === 'published') {
        publishedJobs += 1;
        if (j.details_owner_approved) ownerApprovedJobs += 1;
      }
    }

    totalPages = pages?.length ?? 0;
    for (const p of pages ?? []) {
      if (p.approval_state === 'approved') approvedPages += 1;
      if (p.legal_draft_notice) legalDraftPagesPending += 1;
    }

    for (const m of media ?? []) {
      if (m.asset_set === 'Logo' && m.approval_state === 'approved') approvedLogos += 1;
      if (m.asset_set !== 'Logo' && m.approval_state === 'approved') approvedPhotos += 1;
      if (m.approval_state === 'hold_owner_confirmation') heldMediaRemaining += 1;
      if (
        ['06-1000272908.jpg', '08-1000272902.jpg', '09-1000272903.jpg'].includes(m.original_filename) &&
        m.approval_state === 'approved' &&
        !String(m.restrictions || '').includes('OWNER OVERRIDE CONFIRMED')
      ) {
        publishedHeldMediaViolation = true;
      }
    }

    totalModules = modules?.length ?? 0;
    approvedModules = (modules ?? []).filter((m) => m.approval_state === 'approved').length;

    hasApprovedCurrentHandbook = (handbooks ?? []).some(
      (h) => h.is_current && h.approval_state === 'approved'
    );

    totalSafetyTopics = safety?.length ?? 0;
    approvedSafetyTopics = (safety ?? []).filter((s) => s.status === 'approved').length;

    const lessonBySysId = new Map<
      string,
      { approval_state?: string | null; source_url?: string | null; visual_walkthrough_url?: string | null }
    >();
    for (const l of systemLessons ?? []) {
      lessonBySysId.set(String(l.system_resource_id), l);
    }

    const thirtyDaysAgoMs = Date.now() - 30 * 24 * 60 * 60 * 1000;

    for (const sys of systems ?? []) {
      const lesson = sys.id ? lessonBySysId.get(String(sys.id)) : undefined;
      const hasAnyUrl = Boolean(sys.web_url || sys.ios_url || sys.android_url);
      const hasAnySysOrLessonUrl = Boolean(
        hasAnyUrl || lesson?.source_url || lesson?.visual_walkthrough_url
      );

      if (sys.is_required) {
        requiredSystemsCount += 1;
        if (sys.owner_approved && (!hasAnyUrl || sys.last_link_test_ok === true)) {
          requiredSystemsApprovedAndTested += 1;
        }
      }

      const isSystemApproved =
        Boolean(sys.owner_approved) || lesson?.approval_state === 'approved';
      if (isSystemApproved && hasAnySysOrLessonUrl) {
        approvedSystemsWithLinksCount += 1;
        const testedMs = sys.last_link_test_at ? new Date(sys.last_link_test_at).getTime() : NaN;
        if (sys.last_link_test_ok === true && Number.isFinite(testedMs) && testedMs >= thirtyDaysAgoMs) {
          approvedSystemsTestedWithin30Days += 1;
        }
      }

      if (sys.slug === 'trip-buddy') tripBuddyApproved = Boolean(sys.owner_approved);
      if (sys.slug === 'fedex-avr') avrApproved = Boolean(sys.owner_approved);
      if (sys.slug === 'gate-access') gateAccessApproved = Boolean(sys.owner_approved);
    }

    for (const soc of socials ?? []) {
      if (soc.is_active) {
        activeSocialLinksCount += 1;
        if (soc.owner_approved && soc.last_check_status === 'ok') {
          verifiedSocialLinksCount += 1;
        }
      }
    }

    totalEmailTemplatesCount = emailTpls?.length ?? 0;
    activeApprovedEmailTemplatesCount = (emailTpls ?? []).filter(
      (t) => t.is_active && t.owner_approved
    ).length;
  }

  const evaluation = evaluateAllLaunchGates({
    environment,
    smtpConfigured: hasSmtpConfig(),
    supabasePublicConfigured: hasSupabaseConfig(),
    supabaseAdminConfigured: hasSupabaseAdminConfig(),
    cronSecretConfigured: Boolean(process.env.CRON_SECRET && process.env.CRON_SECRET.length >= 16),
    documentUploadSecretConfigured: hasDocumentUploadSecret(),
    settingsMap,
    counts: {
      publishedJobs,
      ownerApprovedJobs,
      approvedPages,
      totalPages,
      legalDraftPagesPending,
      approvedLogos,
      approvedPhotos,
      heldMediaRemaining,
      publishedHeldMediaViolation,
      approvedModules,
      totalModules,
      hasApprovedCurrentHandbook,
      approvedSafetyTopics,
      totalSafetyTopics,
      requiredSystemsCount,
      requiredSystemsApprovedAndTested,
      approvedSystemsWithLinksCount,
      approvedSystemsTestedWithin30Days,
      tripBuddyApproved,
      avrApproved,
      gateAccessApproved,
      activeSocialLinksCount,
      verifiedSocialLinksCount,
      activeApprovedEmailTemplatesCount,
      totalEmailTemplatesCount,
    },
  });

  return {
    environment,
    smtpConfigured: hasSmtpConfig(),
    evaluation,
    queryError,
  };
}

export async function generateAdminReport(
  type: AdminReportType,
  terminalId?: string | null,
  statusFilter?: string | null
): Promise<AdminReportResult> {
  const admin = createSupabaseAdminClient();
  const generatedAt = new Date().toISOString();
  const normalizedTerminalId = terminalId && terminalId !== 'all' ? terminalId : null;
  const normalizedStatus =
    statusFilter && statusFilter !== 'all' && statusFilter.trim() !== ''
      ? statusFilter.trim()
      : null;

  if (!admin) {
    return {
      type,
      title: 'Database Unavailable',
      description: MISSING_SUPABASE_SECRET_ERROR,
      generatedAt,
      columns: ['Status'],
      rows: [['Unavailable']],
      highlights: [],
      error: MISSING_SUPABASE_SECRET_ERROR,
    };
  }

  let terminalFilterLabel = 'All Terminals';
  if (normalizedTerminalId) {
    const { data: termRow, error: termErr } = await admin
      .from('terminals')
      .select('code, name, city')
      .eq('id', normalizedTerminalId)
      .maybeSingle();
    if (termErr) {
      return {
        type,
        title: 'Report Query Failed',
        description: `Unable to load terminal scope: ${termErr.message}`,
        generatedAt,
        columns: ['Status'],
        rows: [['Error']],
        highlights: [],
        error: `Unable to load terminal scope: ${termErr.message}`,
      };
    }
    if (termRow) {
      terminalFilterLabel = `${termRow.name} (${termRow.city})`;
    }
  }

  const validAppStatus =
    normalizedStatus && isValidApplicationStatus(normalizedStatus)
      ? (normalizedStatus as ApplicationStatus)
      : null;

  if (type === 'applications') {
    let query = admin
      .from('applications')
      .select(
        'reference_number, applicant_name, status, source, submitted_at, created_at, terminal_id, answers, qualification_flags, jobs(title), terminals(name, code)'
      )
      .order('created_at', { ascending: false })
      .limit(500);
    if (normalizedTerminalId) {
      query = query.eq('terminal_id', normalizedTerminalId);
    }
    if (validAppStatus) {
      query = query.eq('status', validAppStatus);
    }
    const { data: apps, error: appsErr } = await query;
    if (appsErr) {
      return {
        type,
        title: 'Completed Applications Report',
        description: `Unable to load applications report: ${appsErr.message}`,
        generatedAt,
        columns: ['Status'],
        rows: [['Error']],
        highlights: [],
        error: `Unable to load applications report: ${appsErr.message}`,
      };
    }

    const list = apps ?? [];
    const submittedCount = list.filter((a) => Boolean(a.submitted_at)).length;
    const hiredCount = list.filter((a) => a.status === 'hired').length;
    const statusScopeLabel = validAppStatus
      ? `${terminalFilterLabel} · ${APPLICATION_STATUS_LABELS[validAppStatus]}`
      : terminalFilterLabel;

    return {
      type,
      title: 'Completed Applications Report',
      description: `Applications submitted across website and mobile recruiting workflows (${statusScopeLabel}).`,
      generatedAt,
      columns: [
        'Reference #',
        'Applicant',
        'Position',
        'Terminal',
        'Source',
        'Exp (T/3/10/D/T)',
        'Review Flags',
        'Status',
        'Submitted At',
      ],
      rows: list.map((a) => {
        const jobRaw = a.jobs as unknown as { title?: string } | { title?: string }[] | null;
        const job = Array.isArray(jobRaw) ? jobRaw[0] : jobRaw;
        const termRaw = a.terminals as unknown as { name?: string; code?: string } | { name?: string; code?: string }[] | null;
        const term = Array.isArray(termRaw) ? termRaw[0] : termRaw;
        const ans = ((a as { answers?: Record<string, unknown> | null }).answers ?? {}) as Record<
          string,
          unknown
        >;
        const expCell =
          ans.totalTractorTrailerYears !== undefined &&
          String(ans.totalTractorTrailerYears).trim() !== ''
            ? `${String(ans.totalTractorTrailerYears)}/${String(ans.tractorTrailerYearsLast3 ?? '-')}/${String(ans.tractorTrailerYearsLast10 ?? '-')}/${String(ans.doublesTriplesYears ?? '-')}/${ans.doublesTriplesEndorsement === 'yes' ? 'Yes' : ans.doublesTriplesEndorsement === 'no' ? 'No' : '-'}`
            : ans.tractorTrailer2of3 || ans.tractorTrailer5of10
              ? `2/3:${String(ans.tractorTrailer2of3 || '-')},5/10:${String(ans.tractorTrailer5of10 || '-')}`
              : 'Not provided';
        const rawFlags = (a as { qualification_flags?: unknown }).qualification_flags;
        const flagCodes = Array.isArray(rawFlags)
          ? rawFlags
              .map((f) => String((f as Record<string, unknown>)?.code || '').trim())
              .filter(Boolean)
          : [];
        const flagsCell = flagCodes.length > 0 ? flagCodes.join('; ') : 'None';

        return [
          a.reference_number,
          a.applicant_name || 'Draft / Anonymous',
          job?.title || 'General Opening',
          term?.name || 'Multi / Unassigned',
          a.source || 'website',
          expCell,
          flagsCell,
          APPLICATION_STATUS_LABELS[a.status as ApplicationStatus] || a.status,
          a.submitted_at ? new Date(a.submitted_at).toISOString().slice(0, 10) : 'Not Submitted',
        ];
      }),
      highlights: [
        { label: 'Scope', value: statusScopeLabel },
        { label: 'Total Records', value: String(list.length) },
        { label: 'Completed Submissions', value: String(submittedCount) },
        { label: APPLICATION_STATUS_LABELS.hired, value: String(hiredCount) },
      ],
    };
  }

  if (type === 'recruiter_processing') {
    let appQuery = admin
      .from('applications')
      .select('id, reference_number, applicant_name, status, submitted_at, updated_at, terminal_id')
      .not('submitted_at', 'is', null)
      .order('submitted_at', { ascending: false })
      .limit(500);
    if (normalizedTerminalId) {
      appQuery = appQuery.eq('terminal_id', normalizedTerminalId);
    }
    if (validAppStatus) {
      appQuery = appQuery.eq('status', validAppStatus);
    }

    const [appsRes, historyRes] = await Promise.all([
      appQuery,
      admin
        .from('status_history')
        .select('application_id, to_status, created_at')
        .order('created_at', { ascending: true }),
    ]);
    const procErr = firstQueryErrorMessage(
      [appsRes.error, historyRes.error],
      'Unable to load recruiter processing report'
    );
    if (procErr) {
      return {
        type,
        title: 'Recruiter Processing Time Report',
        description: procErr,
        generatedAt,
        columns: ['Status'],
        rows: [['Error']],
        highlights: [],
        error: procErr,
      };
    }
    const apps = appsRes.data;
    const history = historyRes.data;

    const firstReviewByApp = new Map<string, string>();
    const decisionByApp = new Map<string, string>();
    for (const h of history ?? []) {
      if (!firstReviewByApp.has(h.application_id) && h.to_status !== 'new' && h.to_status !== 'incomplete') {
        firstReviewByApp.set(h.application_id, h.created_at);
      }
      if (isManagementOnlyStatus(h.to_status as ApplicationStatus)) {
        decisionByApp.set(h.application_id, h.created_at);
      }
    }

    const rows: Array<Array<string | number>> = [];
    let totalFirstActionDays = 0;
    let firstActionCount = 0;

    for (const app of apps ?? []) {
      const submittedMs = app.submitted_at ? new Date(app.submitted_at).getTime() : 0;
      const firstRev = firstReviewByApp.get(app.id);
      const decision = decisionByApp.get(app.id);
      const firstDays =
        submittedMs && firstRev
          ? Math.max(0, Math.round(((new Date(firstRev).getTime() - submittedMs) / 86_400_000) * 10) / 10)
          : '';
      const decisionDays =
        submittedMs && decision
          ? Math.max(0, Math.round(((new Date(decision).getTime() - submittedMs) / 86_400_000) * 10) / 10)
          : '';

      if (typeof firstDays === 'number') {
        totalFirstActionDays += firstDays;
        firstActionCount += 1;
      }

      rows.push([
        app.reference_number,
        app.applicant_name || 'Applicant',
        APPLICATION_STATUS_LABELS[app.status as ApplicationStatus] || app.status,
        app.submitted_at ? new Date(app.submitted_at).toISOString().slice(0, 10) : '',
        firstDays === '' ? 'Pending' : `${firstDays} d`,
        decisionDays === '' ? 'Open' : `${decisionDays} d`,
      ]);
    }

    const avgFirstAction =
      firstActionCount > 0 ? `${(totalFirstActionDays / firstActionCount).toFixed(1)} days` : 'N/A';

    return {
      type,
      title: 'Recruiter Processing Time Report',
      description: 'Time elapsed from application submission to first recruiter review/handoff and final decision.',
      generatedAt,
      columns: ['Reference #', 'Applicant', 'Current Status', 'Submitted Date', 'Days to First Action', 'Days to Decision'],
      rows,
      highlights: [
        { label: 'Submitted Applications', value: String(rows.length) },
        { label: 'Avg Days to First Action', value: avgFirstAction },
      ],
    };
  }

  if (type === 'fadv_handoffs') {
    const { data: handoffs, error: handoffErr } = await admin
      .from('fadv_handoffs')
      .select(
        'handoff_status, invited_at, external_case_id, last_check_at, next_check_date, checklist, applications(reference_number, applicant_name, status, terminal_id)'
      )
      .order('updated_at', { ascending: false })
      .limit(500);
    if (handoffErr) {
      return {
        type,
        title: 'First Advantage Handoff & Check Cadence Report',
        description: `Unable to load First Advantage handoffs report: ${handoffErr.message}`,
        generatedAt,
        columns: ['Status'],
        rows: [['Error']],
        highlights: [],
        error: `Unable to load First Advantage handoffs report: ${handoffErr.message}`,
      };
    }

    const nowDate = new Date().toISOString().slice(0, 10);
    const list = (handoffs ?? []).filter((h) => {
      const appRaw = h.applications as unknown as
        | { terminal_id?: string | null; status?: string | null }
        | Array<{ terminal_id?: string | null; status?: string | null }>
        | null;
      const app = Array.isArray(appRaw) ? appRaw[0] : appRaw;
      if (normalizedTerminalId && app?.terminal_id !== normalizedTerminalId) return false;
      if (validAppStatus && app?.status !== validAppStatus) return false;
      if (normalizedStatus && !validAppStatus && h.handoff_status !== normalizedStatus) return false;
      return true;
    });
    const overdueChecks = list.filter(
      (h) => h.next_check_date && h.next_check_date < nowDate && h.handoff_status !== 'closed'
    ).length;

    return {
      type,
      title: 'First Advantage Handoff & Check Cadence Report',
      description: 'Tracks manual First Advantage invitation, external case ID recording, and follow-up cadence.',
      generatedAt,
      columns: ['Reference #', 'Applicant', 'Handoff Status', 'Invited Date', 'External Case ID', 'Last Check', 'Next Check'],
      rows: list.map((h) => {
        const appRaw = h.applications as unknown as
          | { reference_number?: string; applicant_name?: string; status?: string }
          | Array<{ reference_number?: string; applicant_name?: string; status?: string }>
          | null;
        const app = Array.isArray(appRaw) ? appRaw[0] : appRaw;
        return [
          app?.reference_number || 'N/A',
          app?.applicant_name || 'Applicant',
          h.handoff_status,
          h.invited_at ? new Date(h.invited_at).toISOString().slice(0, 10) : 'Not Invited',
          h.external_case_id || 'Pending',
          h.last_check_at ? new Date(h.last_check_at).toISOString().slice(0, 10) : 'None',
          h.next_check_date || 'Not Set',
        ];
      }),
      highlights: [
        { label: 'Tracked Handoffs', value: String(list.length) },
        { label: 'Overdue Follow-Up Checks', value: String(overdueChecks) },
      ],
    };
  }

  if (type === 'academy_completion') {
    let driversQuery = admin
      .from('drivers')
      .select('id, employee_code, terminal_id, terminals(name), profiles(full_name, email, account_status)');
    if (normalizedTerminalId) {
      driversQuery = driversQuery.eq('terminal_id', normalizedTerminalId);
    }

    const [driversRes, modulesRes, progressRes] = await Promise.all([
      driversQuery,
      admin.from('modules').select('id, module_number, title, approval_state').order('sort_order', { ascending: true }),
      admin.from('progress').select('driver_id, module_id, status'),
    ]);
    const academyErr = firstQueryErrorMessage(
      [driversRes.error, modulesRes.error, progressRes.error],
      'Unable to load Driver Academy completion report'
    );
    if (academyErr) {
      return {
        type,
        title: 'Driver Academy Completion Rates Report',
        description: academyErr,
        generatedAt,
        columns: ['Status'],
        rows: [['Error']],
        highlights: [],
        error: academyErr,
      };
    }
    const drivers = driversRes.data;
    const modules = modulesRes.data;
    const progress = progressRes.data;

    const progressMap = new Map<string, string>();
    for (const p of progress ?? []) {
      progressMap.set(`${p.driver_id}:${p.module_id}`, p.status);
    }

    const accountStatusFilter =
      normalizedStatus === 'active' ||
      normalizedStatus === 'invited' ||
      normalizedStatus === 'inactive_disabled'
        ? normalizedStatus
        : null;

    const filteredDrivers = (drivers ?? []).filter((d) => {
      if (!accountStatusFilter) return true;
      const pRaw = d.profiles as unknown as
        | { account_status?: string }
        | Array<{ account_status?: string }>
        | null;
      const prof = Array.isArray(pRaw) ? pRaw[0] : pRaw;
      return (prof?.account_status || 'active') === accountStatusFilter;
    });

    const totalMods = (modules ?? []).length;
    let totalCompletedPairs = 0;

    const rows = filteredDrivers.map((d) => {
      const pRaw = d.profiles as unknown as
        | { full_name?: string; email?: string; account_status?: string }
        | Array<{ full_name?: string; email?: string; account_status?: string }>
        | null;
      const prof = Array.isArray(pRaw) ? pRaw[0] : pRaw;
      const terminalRaw = d.terminals as unknown as
        | { name?: string | null }
        | Array<{ name?: string | null }>
        | null;
      let completed = 0;
      let verified = 0;
      for (const m of modules ?? []) {
        const st = progressMap.get(`${d.id}:${m.id}`);
        if (st === 'completed' || st === 'verified') completed += 1;
        if (st === 'verified') verified += 1;
      }
      totalCompletedPairs += completed;
      const pct = totalMods > 0 ? Math.round((completed / totalMods) * 100) : 0;

      return [
        prof?.full_name || prof?.email || 'Driver',
        prof?.email || '',
        d.employee_code || 'Unassigned',
        resolveTerminalName(terminalRaw),
        prof?.account_status || 'active',
        `${completed}/${totalMods}`,
        `${verified}/${totalMods}`,
        `${pct}%`,
      ];
    });

    const possiblePairs = filteredDrivers.length * Math.max(1, totalMods);
    const overallPct = possiblePairs > 0 ? Math.round((totalCompletedPairs / possiblePairs) * 100) : 0;

    return {
      type,
      title: 'Driver Academy Completion Rates Report',
      description: `Per-driver progress and management verification across all 6 Driver Academy modules (${terminalFilterLabel}).`,
      generatedAt,
      columns: ['Driver Name', 'Email', 'Employee Code', 'Terminal', 'Account Status', 'Completed', 'Verified', 'Completion %'],
      rows,
      highlights: [
        { label: 'Scope', value: terminalFilterLabel },
        { label: 'Roster Drivers', value: String(rows.length) },
        { label: 'Overall Completion Rate', value: `${overallPct}%` },
      ],
    };
  }

  // overdue_compliance
  const nowIso = new Date().toISOString();
  let complianceDriversQuery = admin
    .from('drivers')
    .select('id, disabled_at, terminal_id, profiles(full_name, email, account_status)');
  if (normalizedTerminalId) {
    complianceDriversQuery = complianceDriversQuery.eq('terminal_id', normalizedTerminalId);
  }

  const [
    driversRes,
    currentHandbookRes,
    announcementsRes,
    acksRes,
    attendanceRes,
  ] = await Promise.all([
    complianceDriversQuery,
    admin
      .from('handbook_versions')
      .select('id, version_label, title')
      .eq('is_current', true)
      .eq('approval_state', 'approved')
      .maybeSingle(),
    admin
      .from('announcements')
      .select('id, title, version, deadline_at')
      .eq('status', 'approved')
      .eq('requires_acknowledgement', true),
    admin.from('acknowledgements').select('user_id, object_type, object_id, object_version'),
    admin
      .from('meeting_attendance')
      .select('driver_id, state, safety_meetings(title, due_date)')
      .in('state', ['assigned', 'viewed', 'overdue']),
  ]);
  const complianceErr = firstQueryErrorMessage(
    [
      driversRes.error,
      currentHandbookRes.error,
      announcementsRes.error,
      acksRes.error,
      attendanceRes.error,
    ],
    'Unable to load overdue compliance report'
  );
  if (complianceErr) {
    return {
      type,
      title: 'Overdue Acknowledgements & Safety Meetings Report',
      description: complianceErr,
      generatedAt,
      columns: ['Status'],
      rows: [['Error']],
      highlights: [],
      error: complianceErr,
    };
  }
  const drivers = driversRes.data;
  const currentHandbook = currentHandbookRes.data;
  const announcements = announcementsRes.data;
  const acks = acksRes.data;
  const attendance = attendanceRes.data;

  const driverIdSet = new Set((drivers ?? []).map((d) => d.id));

  const ackSet = new Set<string>();
  for (const a of acks ?? []) {
    ackSet.add(`${a.user_id}:${a.object_type}:${a.object_id}:${a.object_version}`);
    ackSet.add(`${a.user_id}:${a.object_type}:${a.object_id}`);
  }

  const rows: Array<Array<string | number>> = [];
  for (const d of drivers ?? []) {
    const pRaw = d.profiles as unknown as
      | { full_name?: string; email?: string; account_status?: string }
      | Array<{ full_name?: string; email?: string; account_status?: string }>
      | null;
    const prof = Array.isArray(pRaw) ? pRaw[0] : pRaw;
    if (d.disabled_at || prof?.account_status === 'inactive_disabled') continue;
    const driverLabel = prof?.full_name || prof?.email || d.id;

    if (currentHandbook && !ackSet.has(`${d.id}:handbook_version:${currentHandbook.id}`)) {
      rows.push([
        driverLabel,
        prof?.email || '',
        'Handbook Acknowledgement',
        `${currentHandbook.title} (${currentHandbook.version_label})`,
        'Pending Signature',
      ]);
    }

    for (const ann of announcements ?? []) {
      if (
        ann.deadline_at &&
        ann.deadline_at < nowIso &&
        !ackSet.has(`${d.id}:announcement:${ann.id}:${ann.version}`)
      ) {
        rows.push([
          driverLabel,
          prof?.email || '',
          'Overdue Announcement',
          `${ann.title} (v${ann.version})`,
          `Due ${new Date(ann.deadline_at).toISOString().slice(0, 10)}`,
        ]);
      }
    }
  }

  for (const att of attendance ?? []) {
    if (normalizedTerminalId && !driverIdSet.has(att.driver_id)) continue;
    const mRaw = att.safety_meetings as unknown as
      | { title?: string; due_date?: string | null }
      | Array<{ title?: string; due_date?: string | null }>
      | null;
    const meeting = Array.isArray(mRaw) ? mRaw[0] : mRaw;
    const isPastDue = Boolean(meeting?.due_date && meeting.due_date < nowIso);
    if (att.state === 'overdue' || isPastDue) {
      const driverEntry = (drivers ?? []).find((dr) => dr.id === att.driver_id);
      const pRaw = driverEntry?.profiles as unknown as
        | { full_name?: string; email?: string }
        | Array<{ full_name?: string; email?: string }>
        | null;
      const prof = Array.isArray(pRaw) ? pRaw[0] : pRaw;
      rows.push([
        prof?.full_name || prof?.email || att.driver_id,
        prof?.email || '',
        'Overdue Safety Meeting',
        meeting?.title || 'Safety Meeting',
        meeting?.due_date ? `Due ${new Date(meeting.due_date).toISOString().slice(0, 10)}` : att.state,
      ]);
    }
  }

  return {
    type: 'overdue_compliance',
    title: 'Overdue Acknowledgements & Safety Meetings Report',
    description: 'Outstanding handbook signatures, past-due announcement acknowledgements, and overdue safety meetings.',
    generatedAt,
    columns: ['Driver Name', 'Email', 'Compliance Category', 'Item / Version', 'Deadline / State'],
    rows,
    highlights: [
      { label: 'Outstanding / Overdue Items', value: String(rows.length) },
    ],
  };
}
