import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import nodemailer from 'nodemailer';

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

const publicIncidentRoute = await import('./route');
const adminIncidentsListRoute = await import('../admin/incidents/route');
const adminIncidentDetailRoute = await import('../admin/incidents/[id]/route');
const lessonsLearnedRoute = await import('../admin/lessons-learned/route');

const ADMIN_ID = '55550001-5555-4555-8555-555555555551';
const UNAUTH_ADMIN_ID = '55550002-5555-4555-8555-555555555552';
const RECRUITER_ID = '55550003-5555-4555-8555-555555555553';
const DRIVER_ID = '55550004-5555-4555-8555-555555555554';
const TEMP_DEV_ID = '55550005-5555-4555-8555-555555555555';
const DISABLED_DRIVER_ID = '55550006-5555-4555-8555-555555555556';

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

function buildFakeSessionCookieValue(userId: string, email: string, aal: 'aal1' | 'aal2') {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub: userId, email, aal, exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString('base64url');
  return (
    'base64-' +
    Buffer.from(
      JSON.stringify({
        access_token: `${header}.${payload}.sig`,
        refresh_token: 'refresh-tok',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        token_type: 'bearer',
        user: { id: userId, email },
      })
    ).toString('base64url')
  );
}

function createState() {
  const profiles = new Map<string, Record<string, unknown>>([
    [
      ADMIN_ID,
      {
        id: ADMIN_ID,
        email: 'admin@52logisticsinc.com',
        full_name: 'Mgmt Admin',
        preferred_name: 'Admin',
        role: 'admin',
        account_status: 'active',
        authorized_management: true,
        expires_at: null,
        mfa_enrolled: true,
      },
    ],
    [
      UNAUTH_ADMIN_ID,
      {
        id: UNAUTH_ADMIN_ID,
        email: 'unauth-admin@52logisticsinc.com',
        full_name: 'Regular Admin',
        preferred_name: 'Regular',
        role: 'admin',
        account_status: 'active',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: true,
      },
    ],
    [
      RECRUITER_ID,
      {
        id: RECRUITER_ID,
        email: 'recruiter@52logisticsinc.com',
        full_name: 'Recruiter',
        preferred_name: 'Recruiter',
        role: 'recruiter',
        account_status: 'active',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: true,
      },
    ],
    [
      DRIVER_ID,
      {
        id: DRIVER_ID,
        email: 'driver@52logisticsinc.com',
        full_name: 'Active Driver',
        preferred_name: 'Driver',
        role: 'driver',
        account_status: 'active',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: false,
      },
    ],
    [
      TEMP_DEV_ID,
      {
        id: TEMP_DEV_ID,
        email: 'tempdev@52logisticsinc.com',
        full_name: 'Temp Dev',
        preferred_name: 'Temp',
        role: 'temp_developer',
        account_status: 'active',
        authorized_management: false,
        expires_at: new Date(Date.now() + 86400_000).toISOString(),
        mfa_enrolled: true,
      },
    ],
    [
      DISABLED_DRIVER_ID,
      {
        id: DISABLED_DRIVER_ID,
        email: 'disabled@52logisticsinc.com',
        full_name: 'Disabled Driver',
        preferred_name: 'Disabled',
        role: 'driver',
        account_status: 'inactive_disabled',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: false,
      },
    ],
  ]);

  return {
    profiles,
    rateCounts: new Map<string, number>(),
    incidents: new Map<string, Record<string, unknown>>(),
    lessons: new Map<string, Record<string, unknown>>(),
    auditLogs: [] as Array<Record<string, unknown>>,
    notificationLogs: [] as Array<Record<string, unknown>>,
    sentEmails: [] as Array<{ to: string; subject: string; text: string }>,
    nextIncidentSeq: 1,
    nextLessonSeq: 1,
  };
}

function installMocks(state: ReturnType<typeof createState>) {
  const origFetch = globalThis.fetch;
  const origCreateTransport = nodemailer.createTransport;

  (nodemailer as unknown as { createTransport: typeof nodemailer.createTransport }).createTransport =
    (() => ({
      sendMail: async (mail: { to?: string; subject?: string; text?: string }) => {
        state.sentEmails.push({
          to: String(mail.to ?? ''),
          subject: String(mail.subject ?? ''),
          text: String(mail.text ?? ''),
        });
        return { messageId: 'mock-msg-id' };
      },
    })) as unknown as typeof nodemailer.createTransport;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    );
    const method = (init?.method || 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const accept = headers.get('accept') || '';
    const wantsSingle = accept.includes('vnd.pgrst.object+json');
    const authHeader = headers.get('authorization') || '';

    let actorId = ADMIN_ID;
    if (authHeader.startsWith('Bearer ')) {
      const parts = authHeader.slice(7).trim().split('.');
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
      const p = state.profiles.get(actorId);
      return new Response(
        JSON.stringify({ id: actorId, email: p?.email, aud: 'authenticated', role: 'authenticated' }),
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
      let rows = Array.from(state.profiles.values());
      const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
      const eqRole = url.searchParams.get('role')?.replace(/^eq\./, '');
      const eqStatus = url.searchParams.get('account_status')?.replace(/^eq\./, '');
      if (eqId) rows = rows.filter((r) => r.id === eqId);
      if (eqRole) rows = rows.filter((r) => r.role === eqRole);
      if (eqStatus) rows = rows.filter((r) => r.account_status === eqStatus);
      return new Response(JSON.stringify(wantsSingle ? (rows[0] ?? null) : rows), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/rpc/check_rate_limit' && method === 'POST') {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      const key = String(body.p_key ?? '');
      const max = Number(body.p_max ?? 5);
      const nextCount = (state.rateCounts.get(key) ?? 0) + 1;
      state.rateCounts.set(key, nextCount);
      return new Response(JSON.stringify(nextCount <= max), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/data_incidents') {
      if (method === 'GET') {
        let rows = Array.from(state.incidents.values());
        const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
        const eqStatus = url.searchParams.get('status')?.replace(/^eq\./, '');
        if (eqId) rows = rows.filter((r) => r.id === eqId);
        if (eqStatus) rows = rows.filter((r) => r.status === eqStatus);
        return new Response(JSON.stringify(wantsSingle ? (rows[0] ?? null) : rows), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (method === 'POST') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const seq = String(state.nextIncidentSeq++).padStart(4, '0');
        const id = `66660000-0000-4000-8000-00000000${seq}`;
        const row = {
          id,
          created_at: '2026-12-04T12:00:00.000Z',
          updated_at: '2026-12-04T12:00:00.000Z',
          management_notes: '',
          management_notified_at: null,
          management_notified_by: null,
          closed_by: null,
          closed_at: null,
          ...body,
        };
        state.incidents.set(id, row);
        return new Response(JSON.stringify(wantsSingle ? row : [row]), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (method === 'PATCH') {
        const eqId = url.searchParams.get('id')?.replace(/^eq\./, '') || '';
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const prev = state.incidents.get(eqId);
        if (!prev) {
          return new Response(JSON.stringify(null), {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        const next = { ...prev, ...body, updated_at: '2026-12-04T12:15:00.000Z' };
        state.incidents.set(eqId, next);
        return new Response(JSON.stringify(wantsSingle ? next : [next]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    if (url.pathname === '/rest/v1/lessons_learned') {
      if (method === 'GET') {
        const rows = Array.from(state.lessons.values());
        return new Response(JSON.stringify(wantsSingle ? (rows[0] ?? null) : rows), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (method === 'POST') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const seq = String(state.nextLessonSeq++).padStart(4, '0');
        const id = `77770000-0000-4000-8000-00000000${seq}`;
        const row = {
          id,
          created_at: '2026-12-04T12:00:00.000Z',
          updated_at: '2026-12-04T12:00:00.000Z',
          ...body,
        };
        state.lessons.set(id, row);
        return new Response(JSON.stringify(wantsSingle ? row : [row]), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (method === 'PATCH') {
        const eqId = url.searchParams.get('id')?.replace(/^eq\./, '') || '';
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const prev = state.lessons.get(eqId);
        if (!prev) {
          return new Response(JSON.stringify(null), {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        const next = { ...prev, ...body, updated_at: '2026-12-04T12:20:00.000Z' };
        state.lessons.set(eqId, next);
        return new Response(JSON.stringify(wantsSingle ? next : [next]), {
          status: 200,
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

    if (url.pathname === '/rest/v1/notification_log' && method === 'POST') {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      state.notificationLogs.push(body);
      return new Response(JSON.stringify({ id: `notif-${state.notificationLogs.length}` }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    throw new Error(`Unexpected fetch in incidents.test.ts: ${method} ${url.toString()}`);
  }) as typeof fetch;

  return () => {
    globalThis.fetch = origFetch;
    (nodemailer as unknown as { createTransport: typeof nodemailer.createTransport }).createTransport =
      origCreateTransport;
  };
}

async function runWithCookies<T>(
  actorId: string | null,
  actorEmail: string,
  aal: 'aal1' | 'aal2',
  url: string,
  method: string,
  body: unknown,
  handler: (req: InstanceType<typeof NextRequest>) => Promise<T>
): Promise<T> {
  let out!: T;
  await withEnv(
    {
      NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
      SUPABASE_SECRET_KEY: 'sb_secret_test_key_1234567890',
      NEXT_PUBLIC_SITE_URL: 'https://staging.52logistics.test',
      APP_ENV: 'staging',
      SMTP_HOST: 'smtp.test.local',
      SMTP_PORT: '587',
      SMTP_USER: 'mailer',
      SMTP_PASS: 'secret',
      SMTP_FROM: 'noreply@52logisticsinc.com',
    },
    async () => {
      const headers = new Headers();
      if (actorId) {
        headers.set(
          'cookie',
          `sb-projref-auth-token=${buildFakeSessionCookieValue(actorId, actorEmail, aal)}`
        );
      }
      if (body !== undefined) headers.set('content-type', 'application/json');
      const requestCookies = new RequestCookies(headers);
      const request = new NextRequest(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });

      const workStore = {
        route: '/api/incidents',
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

      out = await workAsyncStorage.run(workStore, () =>
        workUnitAsyncStorage.run(workUnitStore, () => handler(request))
      );
    }
  );
  return out;
}

test('POST /api/incidents enforces role & rate limit, suppresses description everywhere, and has no GET handler', async () => {
  assert.equal('GET' in publicIncidentRoute, false);

  const state = createState();
  const restore = installMocks(state);
  try {
    // 1. Unauthenticated -> 401
    const unauth = await runWithCookies(
      null,
      '',
      'aal1',
      'https://staging.52logistics.test/api/incidents',
      'POST',
      {
        discoveredAt: '2026-12-04T10:00',
        category: 'phone_or_device',
        description: 'Lost scanner device on terminal dock.',
      },
      (req) => publicIncidentRoute.POST(req)
    );
    assert.equal(unauth.status, 401);

    // 2. temp_developer -> 403
    const tempDev = await runWithCookies(
      TEMP_DEV_ID,
      'tempdev@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/incidents',
      'POST',
      {
        discoveredAt: '2026-12-04T10:00',
        category: 'portal_account',
        description: 'Suspicious login attempt spotted.',
      },
      (req) => publicIncidentRoute.POST(req)
    );
    assert.equal(tempDev.status, 403);

    // 3. Disabled driver -> 403
    const disabledRes = await runWithCookies(
      DISABLED_DRIVER_ID,
      'disabled@52logisticsinc.com',
      'aal1',
      'https://staging.52logistics.test/api/incidents',
      'POST',
      {
        discoveredAt: '2026-12-04T10:00',
        category: 'portal_account',
        description: 'Suspicious login attempt spotted.',
      },
      (req) => publicIncidentRoute.POST(req)
    );
    assert.equal(disabledRes.status, 403);

    // 4. Recruiter & Driver allowed; reject strict extra fields (e.g. reporterId spoofing)
    const spoofed = await runWithCookies(
      DRIVER_ID,
      'driver@52logisticsinc.com',
      'aal1',
      'https://staging.52logistics.test/api/incidents',
      'POST',
      {
        discoveredAt: '2026-12-04T10:00',
        category: 'motive',
        description: 'Unexpected prompt displayed on tablet screen.',
        reporterId: ADMIN_ID,
      },
      (req) => publicIncidentRoute.POST(req)
    );
    assert.equal(spoofed.status, 400);

    const secretDesc = 'SECRET_INCIDENT_DESC_DO_NOT_LEAK_DEVICE_LOST';
    const secretContainment = 'SECRET_CONTAINMENT_LOCKED_DEVICE';

    const okRecruiter = await runWithCookies(
      RECRUITER_ID,
      'recruiter@52logisticsinc.com',
      'aal1',
      'https://staging.52logistics.test/api/incidents',
      'POST',
      {
        discoveredAt: '2026-12-04T10:00',
        category: 'email_or_message',
        description: secretDesc,
        containmentAction: secretContainment,
      },
      (req) => publicIncidentRoute.POST(req)
    );
    assert.equal(okRecruiter.status, 201);
    const okJson = await okRecruiter.json();
    assert.equal(okJson.ok, true);
    assert.match(okJson.referenceNumber, /^INC-[0-9A-F]{8}$/);
    assert.equal('description' in okJson, false);
    assert.equal(JSON.stringify(okJson).includes(secretDesc), false);

    // Check stored row has session reporter_id
    const storedIncident = Array.from(state.incidents.values())[0];
    assert.equal(storedIncident.reporter_id, RECRUITER_ID);

    // Check email sent ONLY to active admins and NEVER includes description or containment
    assert.equal(state.sentEmails.length, 2);
    for (const email of state.sentEmails) {
      assert.equal(email.subject, 'A new incident report was filed');
      assert.ok(email.text.includes('A new incident report was filed'));
      assert.ok(email.text.includes('/admin/incidents'));
      assert.equal(email.text.includes(secretDesc), false);
      assert.equal(email.text.includes(secretContainment), false);
    }

    // Check audit metadata and notification_log never contain description or containment
    const auditDump = JSON.stringify(state.auditLogs);
    const notifDump = JSON.stringify(state.notificationLogs);
    assert.equal(auditDump.includes(secretDesc), false);
    assert.equal(auditDump.includes(secretContainment), false);
    assert.equal(notifDump.includes(secretDesc), false);
    assert.ok(state.auditLogs.some((a) => a.action === 'incident_reported'));

    // 5. Rate limit: 5 per hour per driver, 6th returns 429
    for (let i = 1; i <= 5; i += 1) {
      const r = await runWithCookies(
        DRIVER_ID,
        'driver@52logisticsinc.com',
        'aal1',
        'https://staging.52logistics.test/api/incidents',
        'POST',
        {
          discoveredAt: '2026-12-04T10:00',
          category: 'other',
          description: `Driver incident submission #${i} details.`,
        },
        (req) => publicIncidentRoute.POST(req)
      );
      assert.equal(r.status, 201);
    }
    const sixth = await runWithCookies(
      DRIVER_ID,
      'driver@52logisticsinc.com',
      'aal1',
      'https://staging.52logistics.test/api/incidents',
      'POST',
      {
        discoveredAt: '2026-12-04T10:00',
        category: 'other',
        description: 'Sixth incident in same hour should rate limit.',
      },
      (req) => publicIncidentRoute.POST(req)
    );
    assert.equal(sixth.status, 429);
  } finally {
    restore();
  }
});

test('admin incidents and lessons learned APIs enforce role/MFA/authorizedManagement and keep free text out of audit', async () => {
  const state = createState();
  const restore = installMocks(state);
  try {
    // Seed an incident via POST /api/incidents
    const created = await runWithCookies(
      DRIVER_ID,
      'driver@52logisticsinc.com',
      'aal1',
      'https://staging.52logistics.test/api/incidents',
      'POST',
      {
        discoveredAt: '2026-12-04T10:00',
        category: 'whip_around',
        description: 'Driver noticed shared tablet remained logged in.',
      },
      (req) => publicIncidentRoute.POST(req)
    );
    assert.equal(created.status, 201);
    const incidentId = Array.from(state.incidents.keys())[0];

    // Admin list/detail reject non-authorized_management and AAL1
    const unauthAdminList = await runWithCookies(
      UNAUTH_ADMIN_ID,
      'unauth-admin@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/incidents',
      'GET',
      undefined,
      (req) => adminIncidentsListRoute.GET(req)
    );
    assert.equal(unauthAdminList.status, 403);

    const noMfaPatch = await runWithCookies(
      ADMIN_ID,
      'admin@52logisticsinc.com',
      'aal1',
      `https://staging.52logistics.test/api/admin/incidents/${incidentId}`,
      'PATCH',
      { status: 'under_review' },
      (req) => adminIncidentDetailRoute.PATCH(req, { params: Promise.resolve({ id: incidentId }) })
    );
    assert.equal(noMfaPatch.status, 403);

    // Authorized admin updates notes, marks management notified, and closes incident
    const secretMgmtNote = 'SECRET_MANAGEMENT_REVIEW_NOTE';
    const patchRes = await runWithCookies(
      ADMIN_ID,
      'admin@52logisticsinc.com',
      'aal2',
      `https://staging.52logistics.test/api/admin/incidents/${incidentId}`,
      'PATCH',
      {
        status: 'closed',
        managementNotes: secretMgmtNote,
        markManagementNotified: true,
        closed_by: UNAUTH_ADMIN_ID,
      },
      (req) => adminIncidentDetailRoute.PATCH(req, { params: Promise.resolve({ id: incidentId }) })
    );
    assert.equal(patchRes.status, 200);
    const savedIncident = state.incidents.get(incidentId)!;
    assert.equal(savedIncident.status, 'closed');
    assert.equal(savedIncident.closed_by, ADMIN_ID);
    assert.equal(savedIncident.management_notified_by, ADMIN_ID);

    // Lessons learned rejects non-admin and AAL1
    const recLesson = await runWithCookies(
      RECRUITER_ID,
      'recruiter@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/lessons-learned',
      'GET',
      undefined,
      () => lessonsLearnedRoute.GET()
    );
    assert.equal(recLesson.status, 403);

    const secretHappened = 'SECRET_WHAT_HAPPENED_DETAIL';
    const secretChanged = 'SECRET_WHAT_CHANGED_CONTROL';
    const postLesson = await runWithCookies(
      ADMIN_ID,
      'admin@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/lessons-learned',
      'POST',
      {
        title: 'Shared tablet logout policy update',
        category: 'technology',
        whatHappened: secretHappened,
        whatChanged: secretChanged,
        ownerId: ADMIN_ID,
        status: 'open',
        incidentId,
      },
      (req) => lessonsLearnedRoute.POST(req)
    );
    assert.equal(postLesson.status, 400);

    const postLessonOk = await runWithCookies(
      ADMIN_ID,
      'admin@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/lessons-learned',
      'POST',
      {
        title: 'Shared tablet logout policy update',
        category: 'integration',
        whatHappened: secretHappened,
        whatChanged: secretChanged,
        ownerId: ADMIN_ID,
        status: 'open',
        incidentId,
      },
      (req) => lessonsLearnedRoute.POST(req)
    );
    assert.equal(postLessonOk.status, 201);
    const lessonJson = await postLessonOk.json();

    const closeLesson = await runWithCookies(
      ADMIN_ID,
      'admin@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/lessons-learned',
      'PATCH',
      {
        id: lessonJson.entry.id,
        title: 'Shared tablet logout policy update',
        category: 'integration',
        whatHappened: secretHappened,
        whatChanged: secretChanged,
        ownerId: ADMIN_ID,
        status: 'closed',
        incidentId,
      },
      (req) => lessonsLearnedRoute.PATCH(req)
    );
    assert.equal(closeLesson.status, 200);
    assert.equal(state.lessons.get(lessonJson.entry.id)?.status, 'closed');

    const auditDump = JSON.stringify(state.auditLogs);
    assert.equal(auditDump.includes(secretMgmtNote), false);
    assert.equal(auditDump.includes(secretHappened), false);
    assert.equal(auditDump.includes(secretChanged), false);
    assert.ok(state.auditLogs.some((a) => a.action === 'admin_incident_updated'));
    assert.ok(state.auditLogs.some((a) => a.action === 'admin_lesson_learned_saved'));
  } finally {
    restore();
  }
});
