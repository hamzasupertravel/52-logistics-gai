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

const { GET: getLessonAdmin, PUT: putLessonAdmin } = await import('./[slug]/lesson/route');
const { POST: postSystemsAdmin } = await import('./route');
const { POST: postDriversAdmin } = await import('../drivers/route');
const { GET: getExportProgress } = await import('./progress/export/route');

const T170_ID = 'aaaa1170-1111-4111-8111-111111111170';
const T176_ID = 'aaaa1176-1111-4111-8111-111111111176';
const DRIVER_170_ID = '11110170-1111-4111-8111-111111111170';
const DRIVER_176_ID = '11110176-1111-4111-8111-111111111176';
const ADMIN_ID = '11110001-1111-4111-8111-111111111111';
const CM_ID = '11110002-1111-4111-8111-111111111111';
const BACKUP_OWNER_ID = '11110003-1111-4111-8111-111111111111';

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
    terminals: [
      { id: T170_ID, code: '170', name: 'Terminal 170', is_active: true },
      { id: T176_ID, code: '176', name: 'Terminal 176', is_active: true },
    ],
    profiles: {
      [ADMIN_ID]: {
        id: ADMIN_ID,
        email: 'admin@52logisticsinc.com',
        full_name: 'Admin Lead',
        preferred_name: 'Admin',
        role: 'admin',
        account_status: 'active',
        authorized_management: true,
        expires_at: null,
        mfa_enrolled: true,
      },
      [CM_ID]: {
        id: CM_ID,
        email: 'cm@52logisticsinc.com',
        full_name: 'Content Manager',
        preferred_name: 'CM',
        role: 'content_manager',
        account_status: 'active',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: true,
      },
      [BACKUP_OWNER_ID]: {
        id: BACKUP_OWNER_ID,
        email: 'backup@52logisticsinc.com',
        full_name: 'Backup Owner',
        preferred_name: 'Backup',
        role: 'admin',
        account_status: 'active',
        authorized_management: true,
        expires_at: null,
        mfa_enrolled: true,
      },
      [DRIVER_170_ID]: {
        id: DRIVER_170_ID,
        email: 'd170@52logisticsinc.com',
        full_name: 'Driver 170',
        preferred_name: 'D170',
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
        preferred_name: 'D176',
        role: 'driver',
        account_status: 'active',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: false,
      },
    } as Record<string, Record<string, unknown>>,
    drivers: {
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
    } as Record<string, Record<string, unknown>>,
    systems: [
      {
        id: '33330001-3333-4333-8333-333333333001',
        slug: 'motive',
        name: 'Motive ELD',
        resource_type: 'mobile_app',
        purpose: 'HOS and DVIR',
        account_creator: '52 Logistics',
        ios_url: 'https://example.com/motive-ios',
        android_url: 'https://example.com/motive-android',
        web_url: 'https://example.com/motive-web',
        phone_number: null,
        training_video_url: null,
        first_login_steps: 'Sign in.',
        company_config: '',
        support_contact: 'office@52logisticsinc.com',
        privacy_warning: '',
        is_restricted: false,
        is_required: true,
        owner_approved: true,
        sort_order: 1,
        terminal_ids: [],
        last_link_test_at: null,
        last_link_test_ok: null,
      },
      {
        id: '33330002-3333-4333-8333-333333333002',
        slug: 't170-gate',
        name: 'Terminal 170 Gate Access',
        resource_type: 'restricted_procedure',
        purpose: 'Gate entry',
        account_creator: 'Terminal Manager',
        ios_url: null,
        android_url: null,
        web_url: null,
        phone_number: null,
        training_video_url: null,
        first_login_steps: 'Badge entry.',
        company_config: '',
        support_contact: 'office@52logisticsinc.com',
        privacy_warning: '',
        is_restricted: true,
        is_required: true,
        owner_approved: true,
        sort_order: 2,
        terminal_ids: [T170_ID],
        last_link_test_at: null,
        last_link_test_ok: null,
      },
    ] as Array<Record<string, unknown>>,
    lessons: [
      {
        id: '44440001-4444-4444-8444-444444444001',
        system_resource_id: '33330001-3333-4333-8333-333333333001',
        audience: 'All drivers',
        device_requirements: 'Smartphone',
        estimated_minutes: 15,
        prerequisites: 'Active profile',
        help_contact: 'office@52logisticsinc.com',
        privacy_notice: '',
        written_steps_markdown: '1. Open app while parked.',
        visual_walkthrough_url: 'https://example.com/walkthrough',
        visual_transcript_markdown: 'Transcript',
        troubleshooting_markdown: 'Call dispatch.',
        before_operate_markdown: 'Inspect tractor.',
        parked_use_warning: 'Parked only.',
        source_label: 'official_provider_instruction',
        source_title: 'Motive Guide',
        source_url: 'https://example.com/guide',
        source_publisher: 'Motive Inc',
        source_checked_at: '2026-04-01',
        company_policy_overlay: '',
        owner_id: ADMIN_ID,
        backup_owner_id: BACKUP_OWNER_ID,
        effective_date: '2026-04-01',
        change_summary: 'Initial release',
        completion_evidence: 'quiz',
        passing_score: 80,
        max_attempts: 3,
        due_days: 7,
        renewal_days: 365,
        is_restricted: false,
        terminal_ids: [],
        approval_state: 'approved',
        version_number: 1,
      },
    ] as Array<Record<string, unknown>>,
    quizzes: [
      {
        id: '55550001-5555-4555-8555-555555555001',
        system_lesson_id: '44440001-4444-4444-8444-444444444001',
        title: 'Motive Knowledge Check',
        passing_score: 80,
        questions: [
          {
            id: 'q1',
            prompt: 'Use while driving?',
            options: ['Yes', 'No, only while parked'],
            correctIndex: 1,
          },
        ],
      },
    ] as Array<Record<string, unknown>>,
    progress: [] as Array<Record<string, unknown>>,
    auditLogs: [] as Array<Record<string, unknown>>,
  };
}

function installFetchMock(state: ReturnType<typeof createHarnessState>) {
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    );
    const method = (init?.method || 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const authHeader = headers.get('authorization') || '';
    let actorId = ADMIN_ID;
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

    if (url.origin === 'https://example.com') {
      if (url.pathname.includes('fail')) {
        return new Response('Not found', { status: 404 });
      }
      if (url.pathname.includes('gone-410')) {
        return new Response('Gone', { status: 410 });
      }
      if (url.pathname.includes('error-500')) {
        return new Response('Server error', { status: 500 });
      }
      if (url.pathname.includes('blocked-401')) {
        return new Response('Unauthorized', { status: 401 });
      }
      if (url.pathname.includes('blocked-403')) {
        return new Response('Forbidden', { status: 403 });
      }
      if (url.pathname.includes('blocked-429')) {
        return new Response('Too Many Requests', { status: 429 });
      }
      if (url.pathname.includes('dns-error')) {
        throw new Error('getaddrinfo ENOTFOUND example.com');
      }
      return new Response('OK', { status: 200 });
    }

    if (url.pathname === '/auth/v1/user') {
      const p = state.profiles[actorId] || state.profiles[ADMIN_ID];
      return new Response(
        JSON.stringify({ id: p.id, email: p.email, aud: 'authenticated', role: 'authenticated' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/auth/v1/factors') {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/profiles') {
      const accept = headers.get('accept') || '';
      const rawId = url.searchParams.get('id');
      if (rawId && rawId.startsWith('in.')) {
        const ids = rawId.slice(3).replace(/[()]/g, '').split(',');
        const rows = ids.map((id) => state.profiles[id]).filter(Boolean);
        return new Response(JSON.stringify(rows), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const eqId = rawId?.replace(/^eq\./, '');
      const inRole = url.searchParams.get('role');
      if (eqId) {
        const row = state.profiles[eqId] ?? null;
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(row) : JSON.stringify(row ? [row] : []),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      let rows = Object.values(state.profiles);
      if (inRole && inRole.startsWith('in.')) {
        const roles = inRole.slice(3).replace(/[()]/g, '').split(',');
        rows = rows.filter((p) => roles.includes(String(p.role)));
      }
      return new Response(JSON.stringify(rows), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/terminals') {
      return new Response(JSON.stringify(state.terminals), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/drivers') {
      if (method === 'GET') {
        const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
        const accept = headers.get('accept') || '';
        if (eqId) {
          const row = state.drivers[eqId] ?? null;
          return new Response(
            accept.includes('vnd.pgrst.object') ? JSON.stringify(row) : JSON.stringify(row ? [row] : []),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        const rows = Object.values(state.drivers).map((d) => ({
          ...d,
          profiles: state.profiles[String(d.id)],
          terminals: state.terminals.find((t) => t.id === d.terminal_id) ?? null,
        }));
        return new Response(JSON.stringify(rows), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    if (url.pathname === '/rest/v1/system_resources') {
      if (method === 'GET') {
        const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
        const eqSlug = url.searchParams.get('slug')?.replace(/^eq\./, '');
        const accept = headers.get('accept') || '';
        if (eqId) {
          const row = state.systems.find((s) => s.id === eqId) ?? null;
          return new Response(
            accept.includes('vnd.pgrst.object') ? JSON.stringify(row) : JSON.stringify(row ? [row] : []),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (eqSlug) {
          const row = state.systems.find((s) => s.slug === eqSlug) ?? null;
          return new Response(
            accept.includes('vnd.pgrst.object') ? JSON.stringify(row) : JSON.stringify(row ? [row] : []),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify(state.systems), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (method === 'PATCH') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
        const row = state.systems.find((s) => s.id === eqId);
        if (row) Object.assign(row, body);
        return new Response(JSON.stringify([row]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    if (url.pathname === '/rest/v1/system_lessons') {
      if (method === 'GET') {
        const eqSysId = url.searchParams.get('system_resource_id')?.replace(/^eq\./, '');
        const accept = headers.get('accept') || '';
        if (eqSysId) {
          const match = state.lessons.find((l) => l.system_resource_id === eqSysId) ?? null;
          return new Response(
            accept.includes('vnd.pgrst.object') ? JSON.stringify(match) : JSON.stringify(match ? [match] : []),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify(state.lessons), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (method === 'PATCH') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
        const row = state.lessons.find((l) => l.id === eqId);
        if (row) Object.assign(row, body);
        const accept = headers.get('accept') || '';
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(row) : JSON.stringify(row ? [row] : []),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (method === 'POST') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const items = Array.isArray(body) ? body : [body];
        const inserted: Record<string, unknown>[] = [];
        for (const item of items) {
          const existing = state.lessons.find((l) => l.system_resource_id === item.system_resource_id);
          if (existing && item.version_number && existing.version_number === item.version_number) {
            Object.assign(existing, item);
            inserted.push(existing);
          } else {
            const created = {
              id: `44440000-4444-4444-8444-${String(state.lessons.length + 1).padStart(12, '0')}`,
              ...item,
            };
            state.lessons.push(created);
            inserted.push(created);
          }
        }
        const accept = headers.get('accept') || '';
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(inserted[0]) : JSON.stringify(inserted),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    if (url.pathname === '/rest/v1/quizzes') {
      if (method === 'GET') {
        const eqLessonId = url.searchParams.get('system_lesson_id')?.replace(/^eq\./, '');
        const accept = headers.get('accept') || '';
        const match = state.quizzes.find((q) => q.system_lesson_id === eqLessonId) ?? null;
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(match) : JSON.stringify(match ? [match] : []),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (method === 'POST') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const items = Array.isArray(body) ? body : [body];
        for (const item of items) {
          const existing = state.quizzes.find((q) => q.system_lesson_id === item.system_lesson_id);
          if (existing) Object.assign(existing, item);
          else state.quizzes.push({ id: `quiz-${state.quizzes.length + 1}`, ...item });
        }
        return new Response(JSON.stringify(items), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (method === 'PATCH') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
        const row = state.quizzes.find((q) => q.id === eqId);
        if (row) Object.assign(row, body);
        const accept = headers.get('accept') || '';
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(row) : JSON.stringify(row ? [row] : []),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    if (url.pathname === '/rest/v1/system_lesson_progress') {
      if (method === 'GET') {
        return new Response(JSON.stringify(state.progress), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (method === 'POST') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const items = Array.isArray(body) ? body : [body];
        for (const item of items) {
          state.progress.push({
            id: `prog-${state.progress.length + 1}`,
            status: 'not_started',
            ...item,
          });
        }
        return new Response(JSON.stringify(items), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    if (url.pathname === '/rest/v1/audit_log' && method === 'POST') {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      state.auditLogs.push(body);
      return new Response(JSON.stringify({ id: `audit-${state.auditLogs.length}` }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    throw new Error(`Unexpected fetch in lesson-admin.test.ts: ${method} ${url.toString()}`);
  }) as typeof fetch;

  return () => {
    globalThis.fetch = origFetch;
  };
}

async function runAdminApi(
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

test('admin lesson GET returns full lesson and quiz questions with correctIndex for staff, 403 for driver', async () => {
  const state = createHarnessState();
  const restore = installFetchMock(state);
  try {
    const adminRes = await runAdminApi(
      '/api/admin/systems/[slug]/lesson',
      'GET',
      'https://staging.52logistics.test/api/admin/systems/motive/lesson',
      ADMIN_ID,
      'admin@52logisticsinc.com',
      undefined,
      (req) => getLessonAdmin(req, { params: Promise.resolve({ slug: 'motive' }) })
    );
    assert.equal(adminRes.status, 200);
    const adminJson = await adminRes.json();
    assert.equal(adminJson.lesson.version_number, 1);
    assert.equal(adminJson.quiz.questions[0].correctIndex, 1);
    assert.ok(adminJson.staffOptions.length >= 2);

    const driverRes = await runAdminApi(
      '/api/admin/systems/[slug]/lesson',
      'GET',
      'https://staging.52logistics.test/api/admin/systems/motive/lesson',
      DRIVER_170_ID,
      'd170@52logisticsinc.com',
      undefined,
      (req) => getLessonAdmin(req, { params: Promise.resolve({ slug: 'motive' }) })
    );
    assert.equal(driverRes.status, 403);
  } finally {
    restore();
  }
});

test('admin lesson PUT rejects approval when unmet, enforces version bump changeSummary, and audits safely', async () => {
  const state = createHarnessState();
  const restore = installFetchMock(state);
  try {
    // 1. Rejects approval when missing backup owner and source
    const failApprovalRes = await runAdminApi(
      '/api/admin/systems/[slug]/lesson',
      'PUT',
      'https://staging.52logistics.test/api/admin/systems/motive/lesson',
      ADMIN_ID,
      'admin@52logisticsinc.com',
      {
        writtenStepsMarkdown: '1. Step one.',
        troubleshootingMarkdown: 'Call dispatch.',
        ownerId: ADMIN_ID,
        backupOwnerId: null,
        sourceUrl: null,
        sourceTitle: '',
        effectiveDate: null,
        completionEvidence: 'quiz',
        approvalState: 'approved',
        quizQuestions: [],
      },
      (req) => putLessonAdmin(req, { params: Promise.resolve({ slug: 'motive' }) })
    );
    assert.equal(failApprovalRes.status, 400);
    const failJson = await failApprovalRes.json();
    assert.ok(failJson.unmetRequirements.length >= 3);

    // 2. Modifying approved lesson steps without changeSummary is rejected
    const bumpWithoutSummaryRes = await runAdminApi(
      '/api/admin/systems/[slug]/lesson',
      'PUT',
      'https://staging.52logistics.test/api/admin/systems/motive/lesson',
      ADMIN_ID,
      'admin@52logisticsinc.com',
      {
        writtenStepsMarkdown: '1. New updated step sequence.',
        troubleshootingMarkdown: 'Call dispatch.',
        ownerId: ADMIN_ID,
        backupOwnerId: BACKUP_OWNER_ID,
        sourceUrl: 'https://example.com/guide',
        sourceTitle: 'Guide',
        effectiveDate: '2026-05-01',
        changeSummary: '',
        completionEvidence: 'quiz',
        approvalState: 'approved',
        quizQuestions: [
          { id: 'q1', prompt: 'Prompt', options: ['A', 'B'], correctIndex: 1 },
        ],
      },
      (req) => putLessonAdmin(req, { params: Promise.resolve({ slug: 'motive' }) })
    );
    assert.equal(bumpWithoutSummaryRes.status, 400);
    const bumpWithoutSummaryJson = await bumpWithoutSummaryRes.json();
    assert.ok(
      String(bumpWithoutSummaryJson.error || '')
        .toLowerCase()
        .includes('change summary is required')
    );

    // 2b. Modifying approved lesson steps with identical changeSummary as previous version is rejected
    const bumpWithIdenticalSummaryRes = await runAdminApi(
      '/api/admin/systems/[slug]/lesson',
      'PUT',
      'https://staging.52logistics.test/api/admin/systems/motive/lesson',
      ADMIN_ID,
      'admin@52logisticsinc.com',
      {
        writtenStepsMarkdown: '1. New updated step sequence.',
        troubleshootingMarkdown: 'Call dispatch.',
        ownerId: ADMIN_ID,
        backupOwnerId: BACKUP_OWNER_ID,
        sourceUrl: 'https://example.com/guide',
        sourceTitle: 'Guide',
        effectiveDate: '2026-05-01',
        changeSummary: 'Initial release',
        completionEvidence: 'quiz',
        approvalState: 'approved',
        quizQuestions: [
          { id: 'q1', prompt: 'Prompt', options: ['A', 'B'], correctIndex: 1 },
        ],
      },
      (req) => putLessonAdmin(req, { params: Promise.resolve({ slug: 'motive' }) })
    );
    assert.equal(bumpWithIdenticalSummaryRes.status, 400);
    const identicalSummaryJson = await bumpWithIdenticalSummaryRes.json();
    assert.equal(identicalSummaryJson.error, 'Write a new Change Summary describing this edit.');

    // 3. Modifying with valid new changeSummary bumps version to 2 and logs audit with summary history
    const successBumpRes = await runAdminApi(
      '/api/admin/systems/[slug]/lesson',
      'PUT',
      'https://staging.52logistics.test/api/admin/systems/motive/lesson',
      ADMIN_ID,
      'admin@52logisticsinc.com',
      {
        writtenStepsMarkdown: '1. New updated step sequence.',
        troubleshootingMarkdown: 'Call dispatch.',
        ownerId: ADMIN_ID,
        backupOwnerId: BACKUP_OWNER_ID,
        sourceUrl: 'https://example.com/guide',
        sourceTitle: 'Guide',
        effectiveDate: '2026-05-01',
        changeSummary: 'Updated step sequence for v2 rollout',
        completionEvidence: 'quiz',
        approvalState: 'approved',
        quizQuestions: [
          { id: 'q1', prompt: 'Prompt', options: ['A', 'B'], correctIndex: 1 },
        ],
      },
      (req) => putLessonAdmin(req, { params: Promise.resolve({ slug: 'motive' }) })
    );
    assert.equal(successBumpRes.status, 200);
    const successJson = await successBumpRes.json();
    assert.equal(successJson.lesson.version_number, 2);

    const auditEntry = state.auditLogs.find((a) =>
      String(a.action || '').includes('system_lesson_saved')
    );
    assert.ok(auditEntry);
    assert.equal(auditEntry.reason, 'Updated step sequence for v2 rollout');
    const meta = (auditEntry.metadata || {}) as Record<string, unknown>;
    assert.equal(meta.versionNumber, 2);
    assert.equal(meta.previousVersionNumber, 1);
    assert.equal(meta.previousChangeSummary, 'Initial release');
    assert.equal(meta.changeSummary, 'Updated step sequence for v2 rollout');
    // Never leaks lesson content or quiz questions in audit metadata
    assert.equal(meta.writtenStepsMarkdown, undefined);
    assert.equal(meta.quizQuestions, undefined);
  } finally {
    restore();
  }
});

test('admin systems link tests update last_link_test_at, last_link_test_ok, and report failing URLs', async () => {
  const state = createHarnessState();
  const restore = installFetchMock(state);
  try {
    const testOneRes = await runAdminApi(
      '/api/admin/systems',
      'POST',
      'https://staging.52logistics.test/api/admin/systems',
      ADMIN_ID,
      'admin@52logisticsinc.com',
      {
        action: 'test_links',
        id: '33330001-3333-4333-8333-333333333001',
      },
      (req) => postSystemsAdmin(req)
    );
    assert.equal(testOneRes.status, 200);
    const testOneJson = await testOneRes.json();
    assert.ok(testOneJson.tested >= 1);
    assert.equal(testOneJson.allOk, true);

    const motiveSys = state.systems.find((s) => s.slug === 'motive');
    assert.ok(motiveSys?.last_link_test_at);
    assert.equal(motiveSys?.last_link_test_ok, true);

    // Test failing link reports outcome='failed' and failingUrls
    motiveSys.web_url = 'https://example.com/fail';
    const testFailRes = await runAdminApi(
      '/api/admin/systems',
      'POST',
      'https://staging.52logistics.test/api/admin/systems',
      ADMIN_ID,
      'admin@52logisticsinc.com',
      {
        action: 'test_links',
        id: '33330001-3333-4333-8333-333333333001',
      },
      (req) => postSystemsAdmin(req)
    );
    assert.equal(testFailRes.status, 200);
    const testFailJson = await testFailRes.json();
    assert.equal(testFailJson.allOk, false);
    assert.ok(testFailJson.failingUrls.some((u: string) => u.includes('fail')));
    const failEntry = testFailJson.results.find((r: { url: string }) => r.url.includes('fail'));
    assert.equal(failEntry?.outcome, 'failed');
    assert.equal(failEntry?.ok, false);
    assert.equal(motiveSys.last_link_test_ok, false);

    // Test blocked links (401/403/429) return outcome='blocked', ok=false, and do NOT auto-mark verified
    motiveSys.web_url = 'https://example.com/blocked-403';
    motiveSys.ios_url = 'https://example.com/blocked-429';
    motiveSys.android_url = 'https://example.com/blocked-401';
    const testBlockedRes = await runAdminApi(
      '/api/admin/systems',
      'POST',
      'https://staging.52logistics.test/api/admin/systems',
      ADMIN_ID,
      'admin@52logisticsinc.com',
      {
        action: 'test_links',
        id: '33330001-3333-4333-8333-333333333001',
      },
      (req) => postSystemsAdmin(req)
    );
    assert.equal(testBlockedRes.status, 200);
    const testBlockedJson = await testBlockedRes.json();
    assert.equal(testBlockedJson.allOk, false);
    assert.equal(testBlockedJson.failedUrls.length, 0);
    assert.equal(testBlockedJson.blockedUrls.length, 3);
    for (const blockedItem of testBlockedJson.blockedUrls) {
      assert.equal(blockedItem.outcome, 'blocked');
      assert.equal(blockedItem.ok, false);
    }
    assert.equal(motiveSys.last_link_test_ok, false);

    // Test 410, 500, DNS error, and unsafe URL are classified as failed, and bulk test_all_links aggregates counts
    motiveSys.web_url = 'https://example.com/gone-410';
    motiveSys.ios_url = 'https://example.com/error-500';
    motiveSys.android_url = 'http://127.0.0.1/unsafe';
    state.systems.push({
      id: '33330002-3333-4333-8333-333333333002',
      slug: 'whip-around',
      name: 'Whip Around',
      ios_url: null,
      android_url: null,
      web_url: 'https://example.com/blocked-403',
      last_link_test_at: null,
      last_link_test_ok: null,
    });

    const bulkRes = await runAdminApi(
      '/api/admin/systems',
      'POST',
      'https://staging.52logistics.test/api/admin/systems',
      ADMIN_ID,
      'admin@52logisticsinc.com',
      { action: 'test_all_links' },
      (req) => postSystemsAdmin(req)
    );
    assert.equal(bulkRes.status, 200);
    const bulkJson = await bulkRes.json();
    assert.equal(bulkJson.allOk, false);
    assert.equal(bulkJson.testedSystemsCount, 2);
    assert.equal(bulkJson.failedSystemsCount, 1);
    assert.equal(bulkJson.blockedSystemsCount, 1);
    const whipEntry = bulkJson.resultsBySystem.find((r: { slug: string }) => r.slug === 'whip-around');
    assert.equal(whipEntry.allOk, false);
    assert.equal(whipEntry.failedUrls.length, 0);
    assert.equal(whipEntry.blockedUrls.length, 1);
    assert.equal(whipEntry.blockedUrls[0].outcome, 'blocked');
    assert.equal(whipEntry.blockedUrls[0].ok, false);
  } finally {
    restore();
  }
});

test('admin driver assignment actions assign applicable approved lessons and never overwrite existing progress', async () => {
  const state = createHarnessState();
  // Pre-seed an in_progress row for DRIVER_170
  state.progress.push({
    id: 'prog-existing',
    driver_id: DRIVER_170_ID,
    system_lesson_id: state.lessons[0].id,
    lesson_version: 1,
    status: 'in_progress',
    due_at: '2026-04-10T00:00:00Z',
  });

  const restore = installFetchMock(state);
  try {
    const singleAssignRes = await runAdminApi(
      '/api/admin/drivers',
      'POST',
      'https://staging.52logistics.test/api/admin/drivers',
      ADMIN_ID,
      'admin@52logisticsinc.com',
      {
        action: 'assign_systems_orientation',
        driverId: DRIVER_170_ID,
      },
      (req) => postDriversAdmin(req)
    );
    assert.equal(singleAssignRes.status, 200);
    const singleJson = await singleAssignRes.json();
    assert.equal(singleJson.createdCount, 0); // existing row preserved
    assert.equal(singleJson.preservedCount, 1);

    // Bulk assign across all terminals creates row for DRIVER_176
    const bulkAssignRes = await runAdminApi(
      '/api/admin/drivers',
      'POST',
      'https://staging.52logistics.test/api/admin/drivers',
      ADMIN_ID,
      'admin@52logisticsinc.com',
      {
        action: 'bulk_assign_systems_orientation',
      },
      (req) => postDriversAdmin(req)
    );
    assert.equal(bulkAssignRes.status, 200);
    const bulkJson = await bulkAssignRes.json();
    assert.equal(bulkJson.createdCount, 1);
    assert.ok(
      state.progress.some((p) => p.driver_id === DRIVER_176_ID && p.system_lesson_id === state.lessons[0].id)
    );
  } finally {
    restore();
  }
});

test('admin tracking CSV export formats RFC 4180 with escaped cells and never leaks quiz answers or notes', async () => {
  const state = createHarnessState();
  state.progress.push({
    id: 'prog-1',
    driver_id: DRIVER_170_ID,
    system_lesson_id: state.lessons[0].id,
    lesson_version: 1,
    status: 'complete',
    practical_notes: 'Private observation note: =CMD("calc")',
    completed_at: '2026-04-05T12:00:00Z',
    due_at: '2026-04-12T12:00:00Z',
    expires_at: '2027-04-05T12:00:00Z',
  });

  const restore = installFetchMock(state);
  try {
    const exportRes = await runAdminApi(
      '/api/admin/systems/progress/export',
      'GET',
      'https://staging.52logistics.test/api/admin/systems/progress/export',
      ADMIN_ID,
      'admin@52logisticsinc.com',
      undefined,
      (req) => getExportProgress(req)
    );
    assert.equal(exportRes.status, 200);
    assert.equal(exportRes.headers.get('Content-Type'), 'text/csv; charset=utf-8');
    const csv = await exportRes.text();
    assert.ok(csv.includes('Driver,Terminal,System,Lesson Version,State'));
    assert.ok(csv.includes('Driver 170'));
    assert.ok(csv.includes('Motive ELD'));
    // Never leaks personal notes or quiz answers in CSV
    assert.equal(csv.includes('Private observation note'), false);
    assert.equal(csv.includes('correctIndex'), false);
    assert.ok(state.auditLogs.some((a) => String(a.action).includes('systems_progress_exported')));
  } finally {
    restore();
  }
});

test('Admin Systems Lesson Editor page module exports a default Server Component function', async () => {
  const pageModule = await import('../../../admin/systems/[slug]/lesson/page');
  assert.equal(typeof pageModule.default, 'function');
  assert.equal(pageModule.dynamic, 'force-dynamic');
});

