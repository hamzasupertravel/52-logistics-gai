import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { PDFDocument } from 'pdf-lib';
import type { SessionContext } from '@/lib/auth/guards';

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

const {
  getAcademyModuleDetail,
  getAcademyOverviewData,
  getAnnouncementsData,
  getSafetyCenterData,
  getSafetyMeetingsData,
  getSafetyResourceDetail,
  getSystemResourcesData,
} = await import('@/lib/portal/data');

const { POST: postModuleAction } = await import('./academy/[module]/action/route');
const { POST: postModuleQuiz } = await import('./academy/[module]/quiz/route');
const { POST: postSystemClick } = await import('./systems/[slug]/click/route');
const { POST: postSafetyAck } = await import('./safety/[id]/acknowledge/route');
const { POST: postMeetingAction } = await import('./meetings/[id]/route');
const { POST: postAnnouncementAck } = await import('./announcements/[id]/acknowledge/route');
const { GET: getAnnouncementAttachment } = await import('./announcements/[id]/attachment/route');

const T170_ID = 'aaaa1170-1111-4111-8111-111111111170';
const T176_ID = 'aaaa1176-1111-4111-8111-111111111176';

const DRIVER_T170_ID = '11110170-1111-4111-8111-111111111170';
const DRIVER_T176_ID = '11110176-1111-4111-8111-111111111176';
const ADMIN_ID = '11110001-1111-4111-8111-111111111111';
const CONTENT_MANAGER_ID = '11110002-1111-4111-8111-111111111111';

const MOD_170_ID = '22220170-2222-4222-8222-222222222170';
const MOD_ALL_ID = '22220000-2222-4222-8222-222222222000';
const VER_170_ID = '22221170-2222-4222-8222-222222222170';
const VER_ALL_ID = '22221000-2222-4222-8222-222222222000';

const SYS_170_ID = '33330170-3333-4333-8333-333333333170';
const SYS_ALL_ID = '33330000-3333-4333-8333-333333333000';

const SAFE_170_ID = '44440170-4444-4444-8444-444444444170';
const SAFE_ALL_ID = '44440000-4444-4444-8444-444444444000';

const MEET_170_ID = '55550170-5555-4555-8555-555555555170';
const MEET_ALL_ID = '55550000-5555-4555-8555-555555555000';

const ANN_170_ID = '66660170-6666-4666-8666-666666666170';
const ANN_ALL_ID = '66660000-6666-4666-8666-666666666000';

const FIXTURE_MODULES = [
  {
    id: MOD_170_ID,
    slug: 't170-linehaul',
    module_number: 1,
    title: 'Terminal 170 Linehaul Gate Brief',
    objective: 'Terminal 170 specific onboarding.',
    sort_order: 1,
    is_restricted: false,
    approval_state: 'approved',
    current_version_id: VER_170_ID,
    terminal_ids: [T170_ID],
  },
  {
    id: MOD_ALL_ID,
    slug: 'all-terminals-welcome',
    module_number: 2,
    title: 'Company Safety Culture',
    objective: 'Applies to all operating terminals.',
    sort_order: 2,
    is_restricted: false,
    approval_state: 'approved',
    current_version_id: VER_ALL_ID,
    terminal_ids: [],
  },
];

const FIXTURE_VERSIONS = [
  {
    id: VER_170_ID,
    module_id: MOD_170_ID,
    version_number: 1,
    title: 'Terminal 170 Linehaul Gate Brief v1',
    content_markdown: 'Terminal 170 yard instructions.',
    media_url: null,
    transcript_markdown: '',
    acknowledgement_statement: 'I confirm Terminal 170 review.',
    completion_rule: {},
    passing_score: 80,
    max_attempts: 5,
    prerequisite_module_id: null,
    due_days: 7,
    audience: 'all_drivers',
    approval_state: 'approved',
  },
  {
    id: VER_ALL_ID,
    module_id: MOD_ALL_ID,
    version_number: 1,
    title: 'Company Safety Culture v1',
    content_markdown: 'Safety expectations across all terminals.',
    media_url: null,
    transcript_markdown: '',
    acknowledgement_statement: 'I confirm company safety review.',
    completion_rule: {},
    passing_score: 80,
    max_attempts: 5,
    prerequisite_module_id: null,
    due_days: 7,
    audience: 'all_drivers',
    approval_state: 'approved',
  },
];

const FIXTURE_SYSTEMS = [
  {
    id: SYS_170_ID,
    slug: 't170-dispatch-line',
    name: 'T170 Linehaul Dispatch',
    resource_type: 'web_portal',
    purpose: 'T170 linehaul dispatch scheduling.',
    account_creator: '52 Logistics Admin',
    ios_url: null,
    android_url: null,
    web_url: 'https://portal.example.com/t170',
    phone_number: null,
    training_video_url: null,
    first_login_steps: 'Use dispatch credentials.',
    company_config: '',
    support_contact: 'office@52logisticsinc.com',
    privacy_warning: '',
    is_restricted: false,
    is_required: true,
    owner_approved: true,
    sort_order: 1,
    terminal_ids: [T170_ID],
  },
  {
    id: SYS_ALL_ID,
    slug: 'motive-eld',
    name: 'Motive Driver ELD',
    resource_type: 'mobile_app',
    purpose: 'ELD logging across all terminals.',
    account_creator: '52 Logistics Admin',
    ios_url: 'https://apps.apple.com/motive',
    android_url: null,
    web_url: null,
    phone_number: null,
    training_video_url: null,
    first_login_steps: 'Sign in with company fleet ID.',
    company_config: '',
    support_contact: 'office@52logisticsinc.com',
    privacy_warning: '',
    is_restricted: false,
    is_required: true,
    owner_approved: true,
    sort_order: 2,
    terminal_ids: [],
  },
];

const FIXTURE_SAFETY = [
  {
    id: SAFE_170_ID,
    slug: 't170-doubles-yard',
    topic: 'T170 Yard Converter Dolly Rules',
    source_name: '52 Logistics',
    source_url: null,
    owner_name: 'Safety Officer',
    summary_markdown: 'T170 linehaul yard coupling procedures.',
    full_text_markdown: 'Always chock rear dolly wheels.',
    media_url: null,
    transcript_markdown: '',
    version_label: '1.0',
    review_date: null,
    effective_date: null,
    audience: 'linehaul',
    status: 'approved',
    is_restricted: false,
    requires_acknowledgement: true,
    acknowledgement_statement: 'I understand T170 yard converter dolly rules.',
    sort_order: 1,
    terminal_ids: [T170_ID],
  },
  {
    id: SAFE_ALL_ID,
    slug: 'hos-compliance',
    topic: 'Federal Hours of Service',
    source_name: 'FMCSA',
    source_url: null,
    owner_name: 'Safety Officer',
    summary_markdown: 'Applies to all 52 Logistics drivers.',
    full_text_markdown: 'Observe 11/14/60-70 limits.',
    media_url: null,
    transcript_markdown: '',
    version_label: '1.0',
    review_date: null,
    effective_date: null,
    audience: 'all_drivers',
    status: 'approved',
    is_restricted: false,
    requires_acknowledgement: true,
    acknowledgement_statement: 'I understand FMCSA HOS rules.',
    sort_order: 2,
    terminal_ids: [],
  },
];

const FIXTURE_MEETINGS = [
  {
    id: MEET_170_ID,
    title: 'Terminal 170 Winter Linehaul Briefing',
    scheduled_at: '2026-11-20T14:00:00Z',
    audience: 'linehaul',
    delivery_mode: 'remote_review',
    agenda: 'Linehaul winter chain rules.',
    materials_url: null,
    materials_markdown: 'Review winter linehaul dispatch plan.',
    attendance_method: 'electronic_ack',
    acknowledgement_statement: 'I reviewed the T170 winter briefing.',
    due_date: null,
    status: 'approved',
    requires_quiz: false,
    terminal_ids: [T170_ID],
  },
  {
    id: MEET_ALL_ID,
    title: 'All-Fleet Q4 Safety Stand-Down',
    scheduled_at: '2026-11-25T14:00:00Z',
    audience: 'all_drivers',
    delivery_mode: 'hybrid',
    agenda: 'Quarterly safety review.',
    materials_url: null,
    materials_markdown: 'Quarterly safety highlights.',
    attendance_method: 'electronic_ack',
    acknowledgement_statement: 'I reviewed the Q4 safety stand-down.',
    due_date: null,
    status: 'approved',
    requires_quiz: false,
    terminal_ids: [],
  },
];

const FIXTURE_ANNOUNCEMENTS = [
  {
    id: ANN_170_ID,
    title: 'Terminal 170 South Gate Detour',
    category: 'terminal_fedex_communication',
    priority: 'high',
    audience: 'all_drivers',
    source_attribution: 'FedEx Ground Terminal 170',
    source_date: '2026-12-01',
    summary: 'South gate repaving starts Friday.',
    content_markdown: 'Use east linehaul entrance.',
    attachment_path: 'announcements/t170-detour.pdf',
    requires_acknowledgement: true,
    acknowledgement_statement: 'I acknowledge the T170 gate detour.',
    deadline_at: null,
    publish_at: null,
    expire_at: null,
    version: 1,
    status: 'approved',
    terminal_ids: [T170_ID],
  },
  {
    id: ANN_ALL_ID,
    title: 'Holiday Payroll Cutoff Notice',
    category: 'company',
    priority: 'normal',
    audience: 'all_drivers',
    source_attribution: '52 Logistics Office',
    source_date: '2026-12-02',
    summary: 'Submit DVIRs before 10 AM Wednesday.',
    content_markdown: 'Payroll schedules for all terminals.',
    attachment_path: 'announcements/holiday-cutoff.pdf',
    requires_acknowledgement: true,
    acknowledgement_statement: 'I acknowledge the payroll cutoff notice.',
    deadline_at: null,
    publish_at: null,
    expire_at: null,
    version: 1,
    status: 'approved',
    terminal_ids: [],
  },
];

function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void> | void) {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) {
    prev[key] = process.env[key];
    if (vars[key] === undefined) delete process.env[key];
    else process.env[key] = vars[key];
  }
  const restore = () => {
    for (const key of Object.keys(vars)) {
      if (prev[key] === undefined) delete process.env[key];
      else process.env[key] = prev[key];
    }
  };
  try {
    const res = fn();
    if (res && typeof (res as Promise<void>).then === 'function') {
      return (res as Promise<void>).finally(restore);
    }
    restore();
    return res;
  } catch (err) {
    restore();
    throw err;
  }
}

function buildFakeSessionCookieValue(userId: string, email: string) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      aal: 'aal2',
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
  ).toString('base64url');
  return (
    'base64-' +
    Buffer.from(
      JSON.stringify({
        access_token: `${header}.${payload}.fakesig`,
        refresh_token: 'refresh-token',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        token_type: 'bearer',
        user: { id: userId, email },
      }),
      'utf8'
    ).toString('base64url')
  );
}

function installPortalFetchMock(
  releaseGates: Map<string, Record<string, unknown>> = new Map()
) {
  const origFetch = globalThis.fetch;

  const profiles = new Map([
    [
      DRIVER_T170_ID,
      {
        id: DRIVER_T170_ID,
        email: 'd170@52logisticsinc.com',
        full_name: 'Driver 170',
        preferred_name: 'D170',
        role: 'driver',
        account_status: 'active',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: false,
      },
    ],
    [
      DRIVER_T176_ID,
      {
        id: DRIVER_T176_ID,
        email: 'd176@52logisticsinc.com',
        full_name: 'Driver 176',
        preferred_name: 'D176',
        role: 'driver',
        account_status: 'active',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: false,
      },
    ],
    [
      ADMIN_ID,
      {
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
    ],
    [
      CONTENT_MANAGER_ID,
      {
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
    ],
  ]);

  const drivers = new Map([
    [
      DRIVER_T170_ID,
      {
        id: DRIVER_T170_ID,
        employee_code: 'D-170',
        terminal: 'Terminal 170',
        terminal_id: T170_ID,
        terminals: { id: T170_ID, code: '170', name: 'Terminal 170', is_active: true },
        hire_date: '2026-01-01',
        portal_invited_at: null,
        portal_activated_at: '2026-01-02T00:00:00Z',
        emergency_contact: {},
      },
    ],
    [
      DRIVER_T176_ID,
      {
        id: DRIVER_T176_ID,
        employee_code: 'D-176',
        terminal: 'Terminal 176',
        terminal_id: T176_ID,
        terminals: { id: T176_ID, code: '176', name: 'Terminal 176', is_active: true },
        hire_date: '2026-01-01',
        portal_invited_at: null,
        portal_activated_at: '2026-01-02T00:00:00Z',
        emergency_contact: {},
      },
    ],
  ]);

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method || 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const accept = headers.get('accept') || '';
    const wantsSingle = accept.includes('vnd.pgrst.object+json');

    if (url.pathname === '/auth/v1/user') {
      const authHeader = headers.get('authorization') || '';
      const token = authHeader.replace(/^Bearer\s+/i, '');
      const payloadJson = JSON.parse(Buffer.from(token.split('.')[1] || '', 'base64url').toString('utf8'));
      const prof = profiles.get(payloadJson.sub);
      return new Response(JSON.stringify({ id: prof?.id, email: prof?.email }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/profiles' && method === 'GET') {
      const id = url.searchParams.get('id')?.replace(/^eq\./, '') || '';
      const prof = profiles.get(id) ?? null;
      return new Response(JSON.stringify(wantsSingle ? prof : prof ? [prof] : []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/drivers' && method === 'GET') {
      const id = url.searchParams.get('id')?.replace(/^eq\./, '') || '';
      const drv = drivers.get(id) ?? null;
      return new Response(JSON.stringify(wantsSingle ? drv : drv ? [drv] : []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/modules' && method === 'GET') {
      const slug = url.searchParams.get('slug')?.replace(/^eq\./, '');
      const modNum = url.searchParams.get('module_number')?.replace(/^eq\./, '');
      let rows = FIXTURE_MODULES;
      if (slug) rows = rows.filter((m) => m.slug === slug);
      if (modNum) rows = rows.filter((m) => String(m.module_number) === modNum);
      return new Response(JSON.stringify(wantsSingle ? (rows[0] ?? null) : rows), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/module_versions' && method === 'GET') {
      const id = url.searchParams.get('id')?.replace(/^eq\./, '');
      const rows = id ? FIXTURE_VERSIONS.filter((v) => v.id === id) : FIXTURE_VERSIONS;
      return new Response(JSON.stringify(wantsSingle ? (rows[0] ?? null) : rows), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/system_resources' && method === 'GET') {
      const slug = url.searchParams.get('slug')?.replace(/^eq\./, '');
      const rows = slug ? FIXTURE_SYSTEMS.filter((s) => s.slug === slug) : FIXTURE_SYSTEMS;
      return new Response(JSON.stringify(wantsSingle ? (rows[0] ?? null) : rows), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/safety_resources' && method === 'GET') {
      const id = url.searchParams.get('id')?.replace(/^eq\./, '');
      const slug = url.searchParams.get('slug')?.replace(/^eq\./, '');
      let rows = FIXTURE_SAFETY;
      if (id) rows = rows.filter((r) => r.id === id);
      if (slug) rows = rows.filter((r) => r.slug === slug);
      return new Response(JSON.stringify(wantsSingle ? (rows[0] ?? null) : rows), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/safety_meetings' && method === 'GET') {
      const id = url.searchParams.get('id')?.replace(/^eq\./, '');
      const rows = id ? FIXTURE_MEETINGS.filter((m) => m.id === id) : FIXTURE_MEETINGS;
      return new Response(JSON.stringify(wantsSingle ? (rows[0] ?? null) : rows), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/announcements' && method === 'GET') {
      const id = url.searchParams.get('id')?.replace(/^eq\./, '');
      const rows = id ? FIXTURE_ANNOUNCEMENTS.filter((a) => a.id === id) : FIXTURE_ANNOUNCEMENTS;
      return new Response(JSON.stringify(wantsSingle ? (rows[0] ?? null) : rows), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (
      url.pathname === '/rest/v1/quizzes' ||
      url.pathname === '/rest/v1/quiz_attempts' ||
      url.pathname === '/rest/v1/progress' ||
      url.pathname === '/rest/v1/assignments' ||
      url.pathname === '/rest/v1/acknowledgements' ||
      url.pathname === '/rest/v1/meeting_attendance'
    ) {
      if (method === 'GET') {
        if (url.pathname === '/rest/v1/quizzes' && url.searchParams.get('module_version_id') === `eq.${VER_170_ID}`) {
          const quiz = {
            id: '77770170-7777-4777-8777-777777777170',
            passing_score: 80,
            questions: [
              { id: 'q1', prompt: 'Check wheel chocks?', options: ['Yes', 'No'], correctIndex: 0 },
            ],
          };
          return new Response(JSON.stringify(wantsSingle ? quiz : [quiz]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify(wantsSingle ? null : []), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (method === 'POST') {
        const created = { id: '88880001-8888-4888-8888-888888888888', signed_at: new Date().toISOString() };
        return new Response(JSON.stringify(wantsSingle ? created : [created]), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    if (url.pathname === '/rest/v1/driver_release_gates' && method === 'GET') {
      const driverId = url.searchParams.get('driver_id')?.replace(/^eq\./, '') || '';
      const row = releaseGates.get(driverId) ?? null;
      return new Response(JSON.stringify(wantsSingle ? row : row ? [row] : []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/audit_log' && method === 'POST') {
      return new Response(JSON.stringify({ id: '99990001-9999-4999-8999-999999999999' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname.startsWith('/storage/v1/object/portal-documents/')) {
      const pdfDoc = await PDFDocument.create();
      pdfDoc.addPage([612, 792]);
      const pdfBytes = await pdfDoc.save();
      return new Response(Buffer.from(pdfBytes), {
        status: 200,
        headers: { 'Content-Type': 'application/pdf' },
      });
    }

    throw new Error(`Unexpected fetch: ${method} ${url.toString()}`);
  }) as typeof fetch;

  return () => {
    globalThis.fetch = origFetch;
  };
}

function makeSession(role: SessionContext['role'], userId: string, email: string): SessionContext {
  return {
    configured: true,
    userId,
    email,
    fullName: email,
    preferredName: email,
    role,
    accountStatus: 'active',
    authorizedManagement: role === 'admin',
    expiresAt: null,
    mfaEnrolled: role === 'admin',
    aal: 'aal2',
    nextLevel: 'aal2',
  };
}

async function runPortalApi(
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
      if (body !== undefined) {
        headers.set('content-type', 'application/json');
      }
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

test('portal data loaders enforce terminalApplies for drivers while admin and content_manager preview see everything', async () => {
  const restoreFetch = installPortalFetchMock();
  try {
    await withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
        SUPABASE_SECRET_KEY: 'sb_secret_test_key_1234567890',
      },
      async () => {
        const d170 = makeSession('driver', DRIVER_T170_ID, 'd170@52logisticsinc.com');
        const d176 = makeSession('driver', DRIVER_T176_ID, 'd176@52logisticsinc.com');
        const admin = makeSession('admin', ADMIN_ID, 'admin@52logisticsinc.com');
        const cm = makeSession('content_manager', CONTENT_MANAGER_ID, 'cm@52logisticsinc.com');

        // Academy overview & detail
        const ac170 = await getAcademyOverviewData(d170);
        const ac176 = await getAcademyOverviewData(d176);
        const acAdmin = await getAcademyOverviewData(admin);
        const acCm = await getAcademyOverviewData(cm);
        assert.equal(ac170.modules.length, 2);
        assert.equal(ac176.modules.length, 1);
        assert.equal(ac176.modules[0].slug, 'all-terminals-welcome');
        assert.equal(acAdmin.modules.length, 2);
        assert.equal(acCm.modules.length, 2);

        assert.equal(await getAcademyModuleDetail(d176, 't170-linehaul'), null);
        assert.ok(await getAcademyModuleDetail(d170, 't170-linehaul'));
        assert.ok(await getAcademyModuleDetail(cm, 't170-linehaul'));

        // Systems
        assert.equal((await getSystemResourcesData(d170)).length, 2);
        assert.deepEqual(
          (await getSystemResourcesData(d176)).map((s) => s.slug),
          ['motive-eld']
        );
        assert.equal((await getSystemResourcesData(cm)).length, 2);

        // Safety resources & detail
        assert.equal((await getSafetyCenterData(d170)).topics.length, 2);
        assert.deepEqual(
          (await getSafetyCenterData(d176)).topics.map((t) => t.slug),
          ['hos-compliance']
        );
        assert.equal(await getSafetyResourceDetail(d176, 't170-doubles-yard'), null);
        assert.ok(await getSafetyResourceDetail(d170, 't170-doubles-yard'));
        assert.ok(await getSafetyResourceDetail(cm, 't170-doubles-yard'));

        // Safety meetings
        assert.equal((await getSafetyMeetingsData(d170)).meetings.length, 2);
        assert.deepEqual(
          (await getSafetyMeetingsData(d176)).meetings.map((m) => m.id),
          [MEET_ALL_ID]
        );
        assert.equal((await getSafetyMeetingsData(cm)).meetings.length, 2);

        // Announcements
        assert.equal((await getAnnouncementsData(d170)).length, 2);
        assert.deepEqual(
          (await getAnnouncementsData(d176)).map((a) => a.id),
          [ANN_ALL_ID]
        );
        assert.equal((await getAnnouncementsData(admin)).length, 2);
      }
    );
  } finally {
    restoreFetch();
  }
});

test('portal API endpoints return 404 to T176 driver for T170-only resources and allow T170 driver and all-terminal items', async () => {
  const restoreFetch = installPortalFetchMock();
  try {
    // 1. Academy action: T176 driver on T170 module -> 404; T170 driver -> 200
    const act176 = await runPortalApi(
      '/api/portal/academy/[module]/action',
      'POST',
      'https://staging.52logistics.test/api/portal/academy/t170-linehaul/action',
      DRIVER_T176_ID,
      'd176@52logisticsinc.com',
      { action: 'mark_reviewed' },
      (req) => postModuleAction(req, { params: Promise.resolve({ module: 't170-linehaul' }) })
    );
    assert.equal(act176.status, 404);

    const act170 = await runPortalApi(
      '/api/portal/academy/[module]/action',
      'POST',
      'https://staging.52logistics.test/api/portal/academy/t170-linehaul/action',
      DRIVER_T170_ID,
      'd170@52logisticsinc.com',
      { action: 'mark_reviewed' },
      (req) => postModuleAction(req, { params: Promise.resolve({ module: 't170-linehaul' }) })
    );
    assert.equal(act170.status, 200);

    // 2. Academy quiz: T176 driver on T170 module -> 404; T170 driver -> 200
    const quiz176 = await runPortalApi(
      '/api/portal/academy/[module]/quiz',
      'POST',
      'https://staging.52logistics.test/api/portal/academy/t170-linehaul/quiz',
      DRIVER_T176_ID,
      'd176@52logisticsinc.com',
      { answers: { q1: 0 } },
      (req) => postModuleQuiz(req, { params: Promise.resolve({ module: 't170-linehaul' }) })
    );
    assert.equal(quiz176.status, 404);

    const quiz170 = await runPortalApi(
      '/api/portal/academy/[module]/quiz',
      'POST',
      'https://staging.52logistics.test/api/portal/academy/t170-linehaul/quiz',
      DRIVER_T170_ID,
      'd170@52logisticsinc.com',
      { answers: { q1: 0 } },
      (req) => postModuleQuiz(req, { params: Promise.resolve({ module: 't170-linehaul' }) })
    );
    assert.equal(quiz170.status, 200);

    // 3. System click: T176 driver on T170 system -> 404; all-terminal system -> 200
    const sys176Denied = await runPortalApi(
      '/api/portal/systems/[slug]/click',
      'POST',
      'https://staging.52logistics.test/api/portal/systems/t170-dispatch-line/click',
      DRIVER_T176_ID,
      'd176@52logisticsinc.com',
      undefined,
      (req) => postSystemClick(req, { params: Promise.resolve({ slug: 't170-dispatch-line' }) })
    );
    assert.equal(sys176Denied.status, 404);

    const sys176All = await runPortalApi(
      '/api/portal/systems/[slug]/click',
      'POST',
      'https://staging.52logistics.test/api/portal/systems/motive-eld/click',
      DRIVER_T176_ID,
      'd176@52logisticsinc.com',
      undefined,
      (req) => postSystemClick(req, { params: Promise.resolve({ slug: 'motive-eld' }) })
    );
    assert.equal(sys176All.status, 200);

    // 4. Safety acknowledge: T176 driver on T170 safety topic -> 404; T170 driver -> 200
    const safe176 = await runPortalApi(
      '/api/portal/safety/[id]/acknowledge',
      'POST',
      `https://staging.52logistics.test/api/portal/safety/${SAFE_170_ID}/acknowledge`,
      DRIVER_T176_ID,
      'd176@52logisticsinc.com',
      { action: 'acknowledge', signatureName: 'Driver 176', confirmedStatement: true },
      (req) => postSafetyAck(req, { params: Promise.resolve({ id: SAFE_170_ID }) })
    );
    assert.equal(safe176.status, 404);

    const safe170 = await runPortalApi(
      '/api/portal/safety/[id]/acknowledge',
      'POST',
      `https://staging.52logistics.test/api/portal/safety/${SAFE_170_ID}/acknowledge`,
      DRIVER_T170_ID,
      'd170@52logisticsinc.com',
      { action: 'acknowledge', signatureName: 'Driver 170', confirmedStatement: true },
      (req) => postSafetyAck(req, { params: Promise.resolve({ id: SAFE_170_ID }) })
    );
    assert.equal(safe170.status, 200);

    // 5. Safety meeting action: T176 driver on T170 meeting -> 404; all-terminal meeting -> 200
    const meet176Denied = await runPortalApi(
      '/api/portal/meetings/[id]',
      'POST',
      `https://staging.52logistics.test/api/portal/meetings/${MEET_170_ID}`,
      DRIVER_T176_ID,
      'd176@52logisticsinc.com',
      { action: 'view' },
      (req) => postMeetingAction(req, { params: Promise.resolve({ id: MEET_170_ID }) })
    );
    assert.equal(meet176Denied.status, 404);

    const meet176All = await runPortalApi(
      '/api/portal/meetings/[id]',
      'POST',
      `https://staging.52logistics.test/api/portal/meetings/${MEET_ALL_ID}`,
      DRIVER_T176_ID,
      'd176@52logisticsinc.com',
      { action: 'view' },
      (req) => postMeetingAction(req, { params: Promise.resolve({ id: MEET_ALL_ID }) })
    );
    assert.equal(meet176All.status, 200);

    // 6. Announcement acknowledge & attachment download: T176 driver on T170 -> 404; all-terminal & admin preview -> 200
    const ann176Ack = await runPortalApi(
      '/api/portal/announcements/[id]/acknowledge',
      'POST',
      `https://staging.52logistics.test/api/portal/announcements/${ANN_170_ID}/acknowledge`,
      DRIVER_T176_ID,
      'd176@52logisticsinc.com',
      { signatureName: 'Driver 176', confirmedStatement: true },
      (req) => postAnnouncementAck(req, { params: Promise.resolve({ id: ANN_170_ID }) })
    );
    assert.equal(ann176Ack.status, 404);

    const ann176Att = await runPortalApi(
      '/api/portal/announcements/[id]/attachment',
      'GET',
      `https://staging.52logistics.test/api/portal/announcements/${ANN_170_ID}/attachment`,
      DRIVER_T176_ID,
      'd176@52logisticsinc.com',
      undefined,
      (req) => getAnnouncementAttachment(req, { params: Promise.resolve({ id: ANN_170_ID }) })
    );
    assert.equal(ann176Att.status, 404);

    const annAdminAtt = await runPortalApi(
      '/api/portal/announcements/[id]/attachment',
      'GET',
      `https://staging.52logistics.test/api/portal/announcements/${ANN_170_ID}/attachment`,
      ADMIN_ID,
      'admin@52logisticsinc.com',
      undefined,
      (req) => getAnnouncementAttachment(req, { params: Promise.resolve({ id: ANN_170_ID }) })
    );
    assert.equal(annAdminAtt.status, 200);
  } finally {
    restoreFetch();
  }
});

test('access-restricted release status hides restricted safety_resources and system_resources from drivers without touching normal training', async () => {
  const releaseGates = new Map<string, Record<string, unknown>>([
    [DRIVER_T170_ID, { driver_id: DRIVER_T170_ID, status: 'restricted' }],
  ]);
  const origSafeRestricted = FIXTURE_SAFETY[0].is_restricted;
  const origSysRestricted = FIXTURE_SYSTEMS[0].is_restricted;
  FIXTURE_SAFETY[0].is_restricted = true;
  FIXTURE_SYSTEMS[0].is_restricted = true;

  const restoreFetch = installPortalFetchMock(releaseGates);
  try {
    await withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
        SUPABASE_SECRET_KEY: 'sb_secret_test_key_1234567890',
      },
      async () => {
        const d170 = makeSession('driver', DRIVER_T170_ID, 'd170@52logisticsinc.com');
        assert.deepEqual(
          (await getSafetyCenterData(d170)).topics.map((t) => t.slug),
          ['hos-compliance']
        );
        assert.equal(await getSafetyResourceDetail(d170, 't170-doubles-yard'), null);
        assert.deepEqual(
          (await getSystemResourcesData(d170)).map((s) => s.slug),
          ['motive-eld']
        );
      }
    );

    const blockedClick = await runPortalApi(
      '/api/portal/systems/[slug]/click',
      'POST',
      'https://staging.52logistics.test/api/portal/systems/t170-dispatch-line/click',
      DRIVER_T170_ID,
      'd170@52logisticsinc.com',
      undefined,
      (req) => postSystemClick(req, { params: Promise.resolve({ slug: 't170-dispatch-line' }) })
    );
    assert.equal(blockedClick.status, 404);

    const blockedSafetyAck = await runPortalApi(
      '/api/portal/safety/[id]/acknowledge',
      'POST',
      `https://staging.52logistics.test/api/portal/safety/${SAFE_170_ID}/acknowledge`,
      DRIVER_T170_ID,
      'd170@52logisticsinc.com',
      { action: 'acknowledge', signatureName: 'Driver 170', confirmedStatement: true },
      (req) => postSafetyAck(req, { params: Promise.resolve({ id: SAFE_170_ID }) })
    );
    assert.equal(blockedSafetyAck.status, 404);
  } finally {
    FIXTURE_SAFETY[0].is_restricted = origSafeRestricted;
    FIXTURE_SYSTEMS[0].is_restricted = origSysRestricted;
    restoreFetch();
  }
});
