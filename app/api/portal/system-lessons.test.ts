import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';

if (!('AsyncLocalStorage' in globalThis)) {
  (globalThis as unknown as { AsyncLocalStorage: typeof AsyncLocalStorage }).AsyncLocalStorage =
    AsyncLocalStorage;
}

const { NextRequest } = await import('next/server');
const { RequestCookies } = await import('next/dist/server/web/spec-extension/cookies');
const { workAsyncStorage } = await import(
  'next/dist/server/app-render/work-async-storage.external'
);
const { workUnitAsyncStorage } = await import(
  'next/dist/server/app-render/work-unit-async-storage.external'
);

const { GET: getLesson } = await import('./systems/[slug]/lesson/route');
const { POST: postEvent } = await import('./systems/[slug]/lesson/event/route');
const { POST: postQuiz } = await import('./systems/[slug]/lesson/quiz/route');

const T170_ID = 'aaaa1170-1111-4111-8111-111111111170';
const T176_ID = 'aaaa1176-1111-4111-8111-111111111176';
const DRIVER_170_ID = '11110170-1111-4111-8111-111111111170';
const DRIVER_176_ID = '11110176-1111-4111-8111-111111111176';
const ADMIN_ID = '11110001-1111-4111-8111-111111111111';
const CONTENT_MANAGER_ID = '11110002-1111-4111-8111-111111111111';

function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void>) {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) {
    prev[key] = process.env[key];
    if (vars[key] === undefined) delete process.env[key];
    else process.env[key] = vars[key];
  }
  return fn().finally(() => {
    for (const key of Object.keys(vars)) {
      if (prev[key] === undefined) delete process.env[key];
      else process.env[key] = prev[key];
    }
  });
}

function buildFakeSessionCookieValue(userId: string, email: string) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub: userId, email, aal: 'aal2', exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString('base64url');
  return 'base64-' + Buffer.from(
    JSON.stringify({
      access_token: `${header}.${payload}.sig`,
      refresh_token: 'refresh-tok',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: 'bearer',
      user: { id: userId, email },
    })
  ).toString('base64url');
}

function createHarnessState() {
  return {
    systems: [
      {
        id: '33330001-3333-4333-8333-333333333001',
        slug: 'motive',
        name: 'Motive ELD',
        resource_type: 'mobile_app',
        purpose: 'HOS and DVIR',
        account_creator: '52 Logistics',
        ios_url: 'https://apps.apple.com/motive',
        android_url: 'https://play.google.com/motive',
        web_url: null,
        phone_number: null,
        training_video_url: null,
        first_login_steps: 'Sign in with company email.',
        company_config: '',
        support_contact: 'office@52logisticsinc.com',
        privacy_warning: 'Work use only.',
        is_restricted: false,
        is_required: true,
        owner_approved: true,
        sort_order: 1,
        terminal_ids: [],
      },
      {
        id: '33330002-3333-4333-8333-333333333002',
        slug: 'gate-restricted',
        name: 'Terminal 170 Gate Access',
        resource_type: 'restricted_procedure',
        purpose: 'Yard access',
        account_creator: 'Terminal Manager',
        ios_url: null,
        android_url: null,
        web_url: null,
        phone_number: null,
        training_video_url: null,
        first_login_steps: 'Restricted instructions.',
        company_config: '',
        support_contact: 'office@52logisticsinc.com',
        privacy_warning: 'Confidential.',
        is_restricted: true,
        is_required: true,
        owner_approved: false,
        sort_order: 2,
        terminal_ids: [T170_ID],
      },
    ],
    lessons: [
      {
        id: '44440001-4444-4444-8444-444444444001',
        system_resource_id: '33330001-3333-4333-8333-333333333001',
        audience: 'All Drivers',
        device_requirements: 'iOS or Android',
        estimated_minutes: 15,
        prerequisites: 'None',
        help_contact: 'office@52logisticsinc.com',
        privacy_notice: 'Official use',
        written_steps_markdown: '1. Open Motive while parked.',
        visual_walkthrough_url: 'https://example.com/motive-video',
        visual_transcript_markdown: 'Transcript',
        troubleshooting_markdown: 'Call dispatch',
        before_operate_markdown: 'Check vehicle.',
        parked_use_warning: 'Only while parked.',
        source_label: 'official_provider',
        source_title: 'Motive Guide',
        source_url: 'https://gomotive.com',
        source_publisher: 'Motive',
        source_checked_at: '2026-04-01',
        company_policy_overlay: 'Follow DVIR policy',
        owner_id: ADMIN_ID,
        backup_owner_id: null,
        effective_date: '2026-04-01',
        change_summary: 'v1',
        completion_evidence: 'quiz',
        passing_score: 80,
        max_attempts: 2,
        due_days: 7,
        renewal_days: 365,
        is_restricted: false,
        terminal_ids: [],
        approval_state: 'approved',
        version_number: 1,
      },
      {
        id: '44440002-4444-4444-8444-444444444002',
        system_resource_id: '33330002-3333-4333-8333-333333333002',
        audience: 'Terminal 170 Drivers',
        device_requirements: 'Badge',
        estimated_minutes: 10,
        prerequisites: 'Hire complete',
        help_contact: 'office@52logisticsinc.com',
        privacy_notice: 'Restricted',
        written_steps_markdown: 'Restricted yard protocol.',
        visual_walkthrough_url: null,
        visual_transcript_markdown: '',
        troubleshooting_markdown: '',
        before_operate_markdown: '',
        parked_use_warning: 'Park safely.',
        source_label: 'fedex_restricted',
        source_title: 'Gate Protocol',
        source_url: null,
        source_publisher: '52 Logistics',
        source_checked_at: '2026-04-01',
        company_policy_overlay: '',
        owner_id: ADMIN_ID,
        backup_owner_id: null,
        effective_date: '2026-04-01',
        change_summary: 'Draft',
        completion_evidence: 'acknowledgement_and_practical',
        passing_score: 80,
        max_attempts: 3,
        due_days: 5,
        renewal_days: null,
        is_restricted: true,
        terminal_ids: [T170_ID],
        approval_state: 'draft',
        version_number: 1,
      },
    ],
    quizzes: [
      {
        id: '55550001-5555-4555-8555-555555555001',
        system_lesson_id: '44440001-4444-4444-8444-444444444001',
        title: 'Motive Quiz',
        passing_score: 80,
        questions: [
          {
            id: 'q1',
            prompt: 'When may you use Motive?',
            options: ['While driving', 'While safely parked'],
            correctIndex: 1,
          },
        ],
      },
    ],
    progress: [
      {
        id: '77770000-7777-4777-8777-000000000001',
        driver_id: DRIVER_170_ID,
        system_lesson_id: '44440001-4444-4444-8444-444444444001',
        lesson_version: 1,
        status: 'not_started',
        links_opened: [],
        due_at: '2026-04-08T12:00:00Z',
      },
    ] as Array<Record<string, unknown>>,
    quizAttempts: [] as Array<Record<string, unknown>>,
    auditLogs: [] as Array<Record<string, unknown>>,
    releaseGates: new Map<string, Record<string, unknown>>(),
  };
}

function installFetchMock(state: ReturnType<typeof createHarnessState>) {
  const profiles: Record<string, Record<string, unknown>> = {
    [DRIVER_170_ID]: {
      id: DRIVER_170_ID,
      email: 'd170@52logisticsinc.com',
      full_name: 'Driver 170',
      preferred_name: 'Driver 170',
      role: 'driver',
      account_status: 'active',
      authorized_management: false,
      expires_at: null,
      mfa_enrolled: false,
    },
    [DRIVER_176_ID]: {
      id: DRIVER_176_ID,
      email: 'd176@52logisticsinc.com',
      full_name: 'Driver 176',
      preferred_name: 'Driver 176',
      role: 'driver',
      account_status: 'active',
      authorized_management: false,
      expires_at: null,
      mfa_enrolled: false,
    },
    [ADMIN_ID]: {
      id: ADMIN_ID,
      email: 'admin@52logisticsinc.com',
      full_name: 'Admin User',
      preferred_name: 'Admin',
      role: 'admin',
      account_status: 'active',
      authorized_management: true,
      expires_at: null,
      mfa_enrolled: true,
    },
    [CONTENT_MANAGER_ID]: {
      id: CONTENT_MANAGER_ID,
      email: 'cm@52logisticsinc.com',
      full_name: 'Content Manager',
      preferred_name: 'CM',
      role: 'content_manager',
      account_status: 'active',
      authorized_management: false,
      expires_at: null,
      mfa_enrolled: false,
    },
  };

  const drivers: Record<string, Record<string, unknown>> = {
    [DRIVER_170_ID]: {
      id: DRIVER_170_ID,
      employee_code: 'D170',
      terminal: 'Terminal 170',
      terminal_id: T170_ID,
      terminals: { id: T170_ID, code: '170', name: 'Terminal 170', is_active: true },
      hire_date: null,
      portal_invited_at: null,
      portal_activated_at: null,
      disabled_at: null,
      emergency_contact: {},
    },
    [DRIVER_176_ID]: {
      id: DRIVER_176_ID,
      employee_code: 'D176',
      terminal: 'Terminal 176',
      terminal_id: T176_ID,
      terminals: { id: T176_ID, code: '176', name: 'Terminal 176', is_active: true },
      hire_date: null,
      portal_invited_at: null,
      portal_activated_at: null,
      disabled_at: null,
      emergency_contact: {},
    },
  };

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    );
    const method = (init?.method || 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const authHeader = headers.get('authorization') || '';
    let actorId = DRIVER_170_ID;
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      const parts = token.split('.');
      if (parts.length === 3) {
        try {
          const decoded = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
          if (decoded.sub) actorId = decoded.sub;
        } catch {
          // ignore
        }
      }
    }

    if (url.pathname === '/auth/v1/user') {
      const p = profiles[actorId];
      return new Response(
        JSON.stringify({ id: actorId, email: p.email, aud: 'authenticated', role: 'authenticated' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/auth/v1/factors') {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/profiles' && method === 'GET') {
      const eqId = url.searchParams.get('id')?.replace(/^eq\./, '') || actorId;
      const accept = headers.get('accept') || '';
      const row = profiles[eqId] ?? null;
      return new Response(
        accept.includes('vnd.pgrst.object') ? JSON.stringify(row) : JSON.stringify(row ? [row] : []),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/drivers' && method === 'GET') {
      const eqId = url.searchParams.get('id')?.replace(/^eq\./, '') || '';
      const row = drivers[eqId] ?? null;
      const accept = headers.get('accept') || '';
      return new Response(
        accept.includes('vnd.pgrst.object') ? JSON.stringify(row) : JSON.stringify(row ? [row] : []),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/system_resources' && method === 'GET') {
      const eqSlug = url.searchParams.get('slug')?.replace(/^eq\./, '');
      const match = state.systems.find((s) => s.slug === eqSlug) ?? null;
      const accept = headers.get('accept') || '';
      return new Response(
        accept.includes('vnd.pgrst.object')
          ? JSON.stringify(match)
          : JSON.stringify(match ? [match] : []),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/system_lessons' && method === 'GET') {
      const eqSysId = url.searchParams.get('system_resource_id')?.replace(/^eq\./, '');
      const match = state.lessons.find((l) => l.system_resource_id === eqSysId) ?? null;
      const accept = headers.get('accept') || '';
      return new Response(
        accept.includes('vnd.pgrst.object')
          ? JSON.stringify(match)
          : JSON.stringify(match ? [match] : []),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/quizzes' && method === 'GET') {
      const eqLessonId = url.searchParams.get('system_lesson_id')?.replace(/^eq\./, '');
      const match = state.quizzes.find((q) => q.system_lesson_id === eqLessonId) ?? null;
      const accept = headers.get('accept') || '';
      return new Response(
        accept.includes('vnd.pgrst.object')
          ? JSON.stringify(match)
          : JSON.stringify(match ? [match] : []),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/system_lesson_progress') {
      if (method === 'GET') {
        const driverId = url.searchParams.get('driver_id')?.replace(/^eq\./, '');
        const lessonId = url.searchParams.get('system_lesson_id')?.replace(/^eq\./, '');
        const ver = url.searchParams.get('lesson_version')?.replace(/^eq\./, '');
        const rows = state.progress.filter(
          (p) =>
            (!driverId || p.driver_id === driverId) &&
            (!lessonId || p.system_lesson_id === lessonId) &&
            (!ver || String(p.lesson_version) === ver)
        );
        const accept = headers.get('accept') || '';
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(rows[0] ?? null) : JSON.stringify(rows),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (method === 'POST') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const items = Array.isArray(body) ? body : [body];
        const inserted: Record<string, unknown>[] = [];
        for (const item of items) {
          const existing = state.progress.find(
            (p) =>
              p.driver_id === item.driver_id &&
              p.system_lesson_id === item.system_lesson_id &&
              p.lesson_version === item.lesson_version
          );
          if (existing) {
            Object.assign(existing, item);
            inserted.push(existing);
          } else {
            const created = {
              id: `77770000-7777-4777-8777-${String(state.progress.length + 1).padStart(12, '0')}`,
              content_reviewed_at: null,
              driver_confirmed_access_at: null,
              quiz_attempts_used: 0,
              quiz_passed_at: null,
              vendor_evidence_confirmed_at: null,
              practical_verified_by: null,
              practical_verified_at: null,
              practical_notes: null,
              completed_at: null,
              expires_at: null,
              reset_reason: null,
              ...item,
            };
            state.progress.push(created);
            inserted.push(created);
          }
        }
        const accept = headers.get('accept') || '';
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(inserted[0]) : JSON.stringify(inserted),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (method === 'PATCH') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const driverId = url.searchParams.get('driver_id')?.replace(/^eq\./, '');
        const lessonId = url.searchParams.get('system_lesson_id')?.replace(/^eq\./, '');
        const ver = url.searchParams.get('lesson_version')?.replace(/^eq\./, '');
        const match = state.progress.find(
          (p) =>
            (!driverId || p.driver_id === driverId) &&
            (!lessonId || p.system_lesson_id === lessonId) &&
            (!ver || String(p.lesson_version) === ver)
        );
        if (match) {
          Object.assign(match, body);
        }
        const accept = headers.get('accept') || '';
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(match ?? null) : JSON.stringify(match ? [match] : []),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    if (url.pathname === '/rest/v1/quiz_attempts' && method === 'POST') {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      state.quizAttempts.push(body);
      return new Response(JSON.stringify([{ id: 'attempt-1', ...body }]), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/driver_release_gates' && method === 'GET') {
      const driverId = url.searchParams.get('driver_id')?.replace(/^eq\./, '') || '';
      const row = state.releaseGates.get(driverId) ?? null;
      const accept = headers.get('accept') || '';
      return new Response(
        accept.includes('vnd.pgrst.object') ? JSON.stringify(row) : JSON.stringify(row ? [row] : []),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/audit_log' && method === 'POST') {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      state.auditLogs.push(body);
      return new Response(JSON.stringify({ id: `audit-${state.auditLogs.length}` }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    throw new Error(`Unexpected fetch in lesson.test.ts: ${method} ${url.toString()}`);
  }) as typeof fetch;

  return () => {
    globalThis.fetch = origFetch;
  };
}

async function runApi(
  routePath: string,
  method: string,
  urlStr: string,
  userId: string,
  email: string,
  body: unknown,
  handler: (req: InstanceType<typeof NextRequest>) => Promise<Response>
) {
  let response!: Response;
  await withEnv(
    {
      NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
      SUPABASE_SECRET_KEY: 'sb_secret_test_key_1234567890',
      APP_ENV: 'staging',
    },
    async () => {
      const headers = new Headers({
        cookie: `sb-projref-auth-token=${buildFakeSessionCookieValue(userId, email)}`,
      });
      if (body !== undefined) headers.set('content-type', 'application/json');
      const requestCookies = new RequestCookies(headers);
      const request = new NextRequest(urlStr, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });

      const workStore = {
        route: routePath,
        isStaticGeneration: false,
        forceStatic: false,
        dynamicShouldError: false,
      } as unknown as Parameters<typeof workAsyncStorage.run>[0];

      const workUnitStore = {
        type: 'request',
        phase: 'action',
        cookies: requestCookies,
        userspaceMutableCookies: requestCookies,
        headers,
      } as unknown as Parameters<typeof workUnitAsyncStorage.run>[0];

      response = await workAsyncStorage.run(workStore, () =>
        workUnitAsyncStorage.run(workUnitStore, () => handler(request))
      );
    }
  );
  return response;
}

test('quiz unlock rules, attempt limits, and no-answer-leak enforcement', async () => {
  const state = createHarnessState();
  const restore = installFetchMock(state);
  try {
    // 1. Quiz rejected until BOTH content_reviewed and driver_confirmed_access
    const earlyQuizRes = await runApi(
      '/api/portal/systems/[slug]/lesson/quiz',
      'POST',
      'https://staging.52logistics.test/api/portal/systems/motive/lesson/quiz',
      DRIVER_170_ID,
      'd170@52logisticsinc.com',
      { answers: { q1: 1 } },
      (req) => postQuiz(req, { params: Promise.resolve({ slug: 'motive' }) })
    );
    assert.equal(earlyQuizRes.status, 409);

    // 2. Mark content reviewed, still locked until driver_confirmed_access
    const reviewRes = await runApi(
      '/api/portal/systems/[slug]/lesson/event',
      'POST',
      'https://staging.52logistics.test/api/portal/systems/motive/lesson/event',
      DRIVER_170_ID,
      'd170@52logisticsinc.com',
      { event: 'content_reviewed' },
      (req) => postEvent(req, { params: Promise.resolve({ slug: 'motive' }) })
    );
    assert.equal(reviewRes.status, 200);

    const stillLockedQuizRes = await runApi(
      '/api/portal/systems/[slug]/lesson/quiz',
      'POST',
      'https://staging.52logistics.test/api/portal/systems/motive/lesson/quiz',
      DRIVER_170_ID,
      'd170@52logisticsinc.com',
      { answers: { q1: 1 } },
      (req) => postQuiz(req, { params: Promise.resolve({ slug: 'motive' }) })
    );
    assert.equal(stillLockedQuizRes.status, 409);

    // 3. Confirm access unlocks quiz
    const confirmRes = await runApi(
      '/api/portal/systems/[slug]/lesson/event',
      'POST',
      'https://staging.52logistics.test/api/portal/systems/motive/lesson/event',
      DRIVER_170_ID,
      'd170@52logisticsinc.com',
      { event: 'driver_confirmed_access' },
      (req) => postEvent(req, { params: Promise.resolve({ slug: 'motive' }) })
    );
    assert.equal(confirmRes.status, 200);

    // 4. GET lesson returns sanitized quiz (never exposes correctIndex)
    const getRes = await runApi(
      '/api/portal/systems/[slug]/lesson',
      'GET',
      'https://staging.52logistics.test/api/portal/systems/motive/lesson',
      DRIVER_170_ID,
      'd170@52logisticsinc.com',
      undefined,
      (req) => getLesson(req, { params: Promise.resolve({ slug: 'motive' }) })
    );
    assert.equal(getRes.status, 200);
    const getJson = await getRes.json();
    assert.equal(getJson.quiz.questions[0].correctIndex, undefined);
    assert.equal(getRes.headers.get('X-Robots-Tag'), 'noindex, nofollow, noarchive');

    // 5. Two failed quiz attempts hit max_attempts=2, blocking a 3rd attempt
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const failRes = await runApi(
        '/api/portal/systems/[slug]/lesson/quiz',
        'POST',
        'https://staging.52logistics.test/api/portal/systems/motive/lesson/quiz',
        DRIVER_170_ID,
        'd170@52logisticsinc.com',
        { answers: { q1: 0 } },
        (req) => postQuiz(req, { params: Promise.resolve({ slug: 'motive' }) })
      );
      assert.equal(failRes.status, 200);
      const failJson = await failRes.json();
      assert.equal(failJson.passed, false);
      assert.equal(failJson.status, 'failed');
      assert.equal(failJson.attemptNumber, attempt);
    }

    const blockedAttempt = await runApi(
      '/api/portal/systems/[slug]/lesson/quiz',
      'POST',
      'https://staging.52logistics.test/api/portal/systems/motive/lesson/quiz',
      DRIVER_170_ID,
      'd170@52logisticsinc.com',
      { answers: { q1: 1 } },
      (req) => postQuiz(req, { params: Promise.resolve({ slug: 'motive' }) })
    );
    assert.equal(blockedAttempt.status, 409);

    // Audit log never contains quiz answer payload
    const quizAudit = state.auditLogs.find((a) => a.action === 'system_lesson_quiz_submitted');
    assert.ok(quizAudit);
    assert.equal((quizAudit.metadata as Record<string, unknown>).answers, undefined);
  } finally {
    restore();
  }
});

test('version bump creates new not_started row while keeping old progress row intact', async () => {
  const state = createHarnessState();
  state.progress = [
    {
      id: '77770000-7777-4777-8777-000000000001',
      driver_id: DRIVER_170_ID,
      system_lesson_id: state.lessons[0].id,
      lesson_version: 1,
      status: 'complete',
    links_opened: ['ios'],
    content_reviewed_at: '2026-04-01T10:00:00Z',
    driver_confirmed_access_at: '2026-04-01T10:05:00Z',
    quiz_attempts_used: 1,
    quiz_passed_at: '2026-04-01T10:10:00Z',
    vendor_evidence_confirmed_at: null,
    practical_verified_by: null,
    practical_verified_at: null,
    practical_notes: null,
    completed_at: '2026-04-01T10:10:00Z',
    due_at: '2026-04-08T10:10:00Z',
    expires_at: null,
    reset_reason: null,
  }];
  // Bump lesson version to 2
  state.lessons[0].version_number = 2;

  const restore = installFetchMock(state);
  try {
    const res = await runApi(
      '/api/portal/systems/[slug]/lesson',
      'GET',
      'https://staging.52logistics.test/api/portal/systems/motive/lesson',
      DRIVER_170_ID,
      'd170@52logisticsinc.com',
      undefined,
      (req) => getLesson(req, { params: Promise.resolve({ slug: 'motive' }) })
    );
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.progress.lesson_version, 2);
    assert.equal(json.progress.status, 'not_started');
    assert.ok(json.progress.due_at);

    // Old v1 progress row remains intact alongside new v2 row
    assert.equal(state.progress.length, 2);
    assert.equal(state.progress[0].lesson_version, 1);
    assert.equal(state.progress[0].status, 'complete');
    assert.equal(state.progress[1].lesson_version, 2);
    assert.equal(state.progress[1].status, 'not_started');
  } finally {
    restore();
  }
});

test('draft/restricted visibility returns 404 for drivers, while admin/content_manager preview audits restricted_lesson_viewed', async () => {
  const state = createHarnessState();
  const restore = installFetchMock(state);
  try {
    // Draft + restricted + not owner_approved returns 404 for driver
    const driverRes = await runApi(
      '/api/portal/systems/[slug]/lesson',
      'GET',
      'https://staging.52logistics.test/api/portal/systems/gate-restricted/lesson',
      DRIVER_170_ID,
      'd170@52logisticsinc.com',
      undefined,
      (req) => getLesson(req, { params: Promise.resolve({ slug: 'gate-restricted' }) })
    );
    assert.equal(driverRes.status, 404);

    // Content manager can preview and generates restricted_lesson_viewed audit event
    const cmRes = await runApi(
      '/api/portal/systems/[slug]/lesson',
      'GET',
      'https://staging.52logistics.test/api/portal/systems/gate-restricted/lesson',
      CONTENT_MANAGER_ID,
      'cm@52logisticsinc.com',
      undefined,
      (req) => getLesson(req, { params: Promise.resolve({ slug: 'gate-restricted' }) })
    );
    assert.equal(cmRes.status, 200);
    const cmJson = await cmRes.json();
    assert.equal(cmJson.isStaffPreview, true);
    assert.ok(
      state.auditLogs.some(
        (a) => a.action === 'restricted_lesson_viewed' && a.actor_id === CONTENT_MANAGER_ID
      )
    );

    // Staff preview cannot mutate driver progress
    const staffMutate = await runApi(
      '/api/portal/systems/[slug]/lesson/event',
      'POST',
      'https://staging.52logistics.test/api/portal/systems/motive/lesson/event',
      ADMIN_ID,
      'admin@52logisticsinc.com',
      { event: 'content_reviewed' },
      (req) => postEvent(req, { params: Promise.resolve({ slug: 'motive' }) })
    );
    assert.equal(staffMutate.status, 403);

    // Other-terminal driver gets 404 even if approved & owner_approved
    state.lessons[1].approval_state = 'approved';
    state.systems[1].owner_approved = true;
    const d176Res = await runApi(
      '/api/portal/systems/[slug]/lesson',
      'GET',
      'https://staging.52logistics.test/api/portal/systems/gate-restricted/lesson',
      DRIVER_176_ID,
      'd176@52logisticsinc.com',
      undefined,
      (req) => getLesson(req, { params: Promise.resolve({ slug: 'gate-restricted' }) })
    );
    assert.equal(d176Res.status, 404);
  } finally {
    restore();
  }
});

test('unassigned driver receives 404 on lesson detail, event, and quiz until assigned', async () => {
  const state = createHarnessState();
  const restore = installFetchMock(state);
  try {
    // DRIVER_176_ID is an active driver but has no assignment row for Motive
    const detailRes = await runApi(
      '/api/portal/systems/[slug]/lesson',
      'GET',
      'https://staging.52logistics.test/api/portal/systems/motive/lesson',
      DRIVER_176_ID,
      'd176@52logisticsinc.com',
      undefined,
      (req) => getLesson(req, { params: Promise.resolve({ slug: 'motive' }) })
    );
    assert.equal(detailRes.status, 404);

    const eventRes = await runApi(
      '/api/portal/systems/[slug]/lesson/event',
      'POST',
      'https://staging.52logistics.test/api/portal/systems/motive/lesson/event',
      DRIVER_176_ID,
      'd176@52logisticsinc.com',
      { event: 'opened' },
      (req) => postEvent(req, { params: Promise.resolve({ slug: 'motive' }) })
    );
    assert.equal(eventRes.status, 404);

    const quizRes = await runApi(
      '/api/portal/systems/[slug]/lesson/quiz',
      'POST',
      'https://staging.52logistics.test/api/portal/systems/motive/lesson/quiz',
      DRIVER_176_ID,
      'd176@52logisticsinc.com',
      { answers: { q1: 1 } },
      (req) => postQuiz(req, { params: Promise.resolve({ slug: 'motive' }) })
    );
    assert.equal(quizRes.status, 404);
  } finally {
    restore();
  }
});

test('access-restricted release statuses cut off restricted system lesson routes while preserving non-restricted lessons', async () => {
  const state = createHarnessState();
  state.lessons[1].approval_state = 'approved';
  state.systems[1].owner_approved = true;
  state.progress.push({
    id: '77770000-7777-4777-8777-000000000002',
    driver_id: DRIVER_170_ID,
    system_lesson_id: state.lessons[1].id,
    lesson_version: 1,
    status: 'not_started',
    links_opened: [],
    due_at: '2026-04-08T12:00:00Z',
  });

  const restore = installFetchMock(state);
  try {
    // Normal (not_released) driver can access assigned restricted lesson
    const normalRes = await runApi(
      '/api/portal/systems/[slug]/lesson',
      'GET',
      'https://staging.52logistics.test/api/portal/systems/gate-restricted/lesson',
      DRIVER_170_ID,
      'd170@52logisticsinc.com',
      undefined,
      (req) => getLesson(req, { params: Promise.resolve({ slug: 'gate-restricted' }) })
    );
    assert.equal(normalRes.status, 200);
    const driverRestrictedAudit = state.auditLogs.find(
      (a) => a.action === 'restricted_lesson_viewed' && a.actor_id === DRIVER_170_ID
    );
    assert.ok(driverRestrictedAudit, 'driver restricted lesson view must be audited');
    assert.equal(
      (driverRestrictedAudit?.metadata as Record<string, unknown>)?.slug,
      'gate-restricted'
    );
    assert.equal(
      (driverRestrictedAudit?.metadata as Record<string, unknown>)?.written_steps_markdown,
      undefined
    );

    // Suspended driver loses restricted lesson access, keeps non-restricted lesson access
    state.releaseGates.set(DRIVER_170_ID, {
      driver_id: DRIVER_170_ID,
      status: 'suspended',
    });

    const blockedRestricted = await runApi(
      '/api/portal/systems/[slug]/lesson',
      'GET',
      'https://staging.52logistics.test/api/portal/systems/gate-restricted/lesson',
      DRIVER_170_ID,
      'd170@52logisticsinc.com',
      undefined,
      (req) => getLesson(req, { params: Promise.resolve({ slug: 'gate-restricted' }) })
    );
    assert.equal(blockedRestricted.status, 404);

    const allowedNormal = await runApi(
      '/api/portal/systems/[slug]/lesson',
      'GET',
      'https://staging.52logistics.test/api/portal/systems/motive/lesson',
      DRIVER_170_ID,
      'd170@52logisticsinc.com',
      undefined,
      (req) => getLesson(req, { params: Promise.resolve({ slug: 'motive' }) })
    );
    assert.equal(allowedNormal.status, 200);
  } finally {
    restore();
  }
});
