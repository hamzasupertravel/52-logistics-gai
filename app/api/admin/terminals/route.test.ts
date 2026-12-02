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

const { DELETE: deleteTerminal, PATCH: patchTerminal, POST: postTerminal } = await import('./route');
const { PATCH: patchJob, POST: postJob } = await import('../jobs/route');
const { PATCH: patchDriver } = await import('../drivers/route');
const { POST: postSaveApplication } = await import('../../applications/save/route');

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const TERMINAL_170_ID = 'aaaa1170-1111-4111-8111-111111111170';
const TERMINAL_176_ID = 'aaaa1176-1111-4111-8111-111111111176';
const JOB_HISTORICAL_ID = 'bbbb0001-1111-4111-8111-111111111111';
const DRIVER_HISTORICAL_ID = 'cccc0001-1111-4111-8111-111111111111';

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
  const jwt = `${header}.${payload}.fakesig`;
  return (
    'base64-' +
    Buffer.from(
      JSON.stringify({
        access_token: jwt,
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

async function runRouteWithRequest(
  routePath: string,
  method: string,
  urlStr: string,
  body: unknown,
  handler: (req: InstanceType<typeof NextRequest>) => Promise<Response>,
  withAdminCookie = true
) {
  let response!: Response;
  await withEnv(
    {
      NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
      SUPABASE_SECRET_KEY: 'sb_secret_test_key_1234567890',
      APP_ENV: 'staging',
      SMTP_HOST: undefined,
    },
    async () => {
      const headers = new Headers({ 'content-type': 'application/json' });
      if (withAdminCookie) {
        headers.set(
          'cookie',
          `sb-projref-auth-token=${buildFakeSessionCookieValue(ADMIN_ID, 'admin@52logisticsinc.com')}`
        );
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

test('DELETE /api/admin/terminals is blocked with 405 explaining deactivation', async () => {
  const res = await deleteTerminal();
  assert.equal(res.status, 405);
  const body = await res.json();
  assert.match(body.error, /cannot be deleted/i);
  assert.match(body.error, /Deactivate/i);
});

test('POST and PATCH /api/admin/terminals create and deactivate terminals with audit events', async () => {
  const terminalWrites: Array<{ method: string; body: Record<string, unknown> }> = [];
  const auditEvents: Record<string, unknown>[] = [];
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method || 'GET').toUpperCase();
    const rawBody = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const accept = new Headers(init?.headers).get('accept') || '';
    const wantsSingle = accept.includes('vnd.pgrst.object+json');

    if (url.pathname === '/auth/v1/user') {
      return new Response(JSON.stringify({ id: ADMIN_ID, email: 'admin@52logisticsinc.com' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.pathname === '/rest/v1/profiles' && method === 'GET') {
      return new Response(
        JSON.stringify({
          id: ADMIN_ID,
          email: 'admin@52logisticsinc.com',
          full_name: 'Owner Admin',
          preferred_name: 'Owner',
          role: 'admin',
          account_status: 'active',
          authorized_management: true,
          expires_at: null,
          mfa_enrolled: true,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.pathname === '/rest/v1/terminals' && (method === 'POST' || method === 'PATCH')) {
      terminalWrites.push({ method, body: rawBody });
      const saved = {
        id: rawBody.code === '180' ? 'aaaa1180-1111-4111-8111-111111111180' : TERMINAL_176_ID,
        ...rawBody,
      };
      return new Response(JSON.stringify(wantsSingle ? saved : [saved]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.pathname === '/rest/v1/audit_log' && method === 'POST') {
      auditEvents.push(rawBody);
      return new Response(JSON.stringify({ id: 'dddd0001-1111-4111-8111-111111111111' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch: ${method} ${url.toString()}`);
  }) as typeof fetch;

  try {
    const createRes = await runRouteWithRequest(
      '/api/admin/terminals',
      'POST',
      'https://staging.52logistics.test/api/admin/terminals',
      {
        code: '180',
        name: 'Terminal 180',
        street: '200 Freight Way',
        city: 'York',
        state: 'PA',
        zip: '17402',
        operationTypes: 'Linehaul URR',
        isActive: true,
        addressVerified: false,
        mapPinEnabled: false,
        sortOrder: 3,
      },
      (req) => postTerminal(req)
    );
    assert.equal(createRes.status, 200);
    const createJson = await createRes.json();
    assert.equal(createJson.ok, true);
    assert.equal(createJson.terminal.code, '180');

    const deactivateRes = await runRouteWithRequest(
      '/api/admin/terminals',
      'PATCH',
      'https://staging.52logistics.test/api/admin/terminals',
      {
        id: TERMINAL_176_ID,
        code: '176',
        name: 'Terminal 176',
        street: '111 Fulling Mill Rd.',
        city: 'Middletown',
        state: 'PA',
        zip: '17057',
        operationTypes: 'Hybrid and P&D URR',
        isActive: false,
        addressVerified: false,
        mapPinEnabled: false,
        sortOrder: 2,
      },
      (req) => patchTerminal(req)
    );
    assert.equal(deactivateRes.status, 200);
    const deactivateJson = await deactivateRes.json();
    assert.equal(deactivateJson.terminal.is_active, false);

    assert.equal(terminalWrites.length, 2);
    assert.equal(auditEvents.length, 2);
    assert.equal(auditEvents[0].action, 'admin_terminal_created');
    assert.equal(auditEvents[1].action, 'admin_terminal_updated');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('deactivated terminals are blocked for new jobs, driver reassignment, and Flex save while preserving existing references', async () => {
  const terminalsById = new Map([
    [
      TERMINAL_170_ID,
      {
        id: TERMINAL_170_ID,
        code: '170',
        name: 'Terminal 170',
        street: '510 Industrial Dr.',
        city: 'Lewisberry',
        state: 'PA',
        zip: '17339',
        is_active: true,
      },
    ],
    [
      TERMINAL_176_ID,
      {
        id: TERMINAL_176_ID,
        code: '176',
        name: 'Terminal 176',
        street: '111 Fulling Mill Rd.',
        city: 'Middletown',
        state: 'PA',
        zip: '17057',
        is_active: false,
      },
    ],
  ]);

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method || 'GET').toUpperCase();
    const rawBody = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const accept = new Headers(init?.headers).get('accept') || '';
    const wantsSingle = accept.includes('vnd.pgrst.object+json');

    if (url.pathname === '/auth/v1/user') {
      return new Response(JSON.stringify({ id: ADMIN_ID, email: 'admin@52logisticsinc.com' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.pathname === '/rest/v1/profiles' && method === 'GET') {
      return new Response(
        JSON.stringify({
          id: ADMIN_ID,
          email: 'admin@52logisticsinc.com',
          full_name: 'Owner Admin',
          preferred_name: 'Owner',
          role: 'admin',
          account_status: 'active',
          authorized_management: true,
          expires_at: null,
          mfa_enrolled: true,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.pathname === '/rest/v1/terminals' && method === 'GET') {
      const idFilter = url.searchParams.get('id');
      const codeFilter = url.searchParams.get('code');
      let match = null;
      if (idFilter?.startsWith('eq.')) {
        match = terminalsById.get(idFilter.slice(3)) ?? null;
      } else if (codeFilter?.startsWith('eq.')) {
        const code = codeFilter.slice(3);
        match = [...terminalsById.values()].find((t) => t.code === code) ?? null;
      }
      return new Response(JSON.stringify(wantsSingle ? match : match ? [match] : []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.pathname === '/rest/v1/jobs' && method === 'GET') {
      const slugFilter = url.searchParams.get('slug');
      if (slugFilter === 'eq.flex-driver-program') {
        return new Response(
          JSON.stringify({
            id: 'bbbb0002-1111-4111-8111-111111111111',
            slug: 'flex-driver-program',
            title: 'Flex Driver Program',
            status: 'published',
            terminal_id: null,
            terminals: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          id: JOB_HISTORICAL_ID,
          terminal_id: TERMINAL_176_ID,
          details_owner_approved: true,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.pathname === '/rest/v1/jobs' && (method === 'POST' || method === 'PATCH')) {
      const saved = { id: JOB_HISTORICAL_ID, ...rawBody };
      return new Response(JSON.stringify(wantsSingle ? saved : [saved]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.pathname === '/rest/v1/drivers' && method === 'GET') {
      return new Response(
        JSON.stringify({
          id: DRIVER_HISTORICAL_ID,
          employee_code: 'D-176',
          terminal_id: TERMINAL_176_ID,
          hire_date: '2025-01-15',
          disabled_at: null,
          terminals: { name: 'Terminal 176' },
          profiles: {
            email: 'driver176@52logisticsinc.com',
            full_name: 'Historical Driver',
            role: 'driver',
            account_status: 'active',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.pathname === '/rest/v1/drivers' && method === 'PATCH') {
      return new Response(JSON.stringify([rawBody]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.pathname === '/rest/v1/rpc/check_rate_limit' && method === 'POST') {
      return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.pathname === '/rest/v1/audit_log' && method === 'POST') {
      return new Response(JSON.stringify({ id: 'dddd0002-1111-4111-8111-111111111111' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch: ${method} ${url.toString()}`);
  }) as typeof fetch;

  try {
    // 1. Creating a new job assigned to deactivated Terminal 176 is rejected (400)
    const newJobRes = await runRouteWithRequest(
      '/api/admin/jobs',
      'POST',
      'https://staging.52logistics.test/api/admin/jobs',
      {
        slug: 'new-t176-opening',
        title: 'New T176 Linehaul',
        positionType: 'Solo Driver',
        daysSchedule: 'Tue-Sat',
        hoursSchedule: 'Dispatch PM',
        terminalId: TERMINAL_176_ID,
        standardCopy: 'Official 52 Logistics hiring copy pending owner approval.',
        status: 'draft',
      },
      (req) => postJob(req)
    );
    assert.equal(newJobRes.status, 400);
    const newJobJson = await newJobRes.json();
    assert.match(newJobJson.error, /Deactivated terminals/i);

    // 2. Updating a historical job that ALREADY belonged to Terminal 176 succeeds
    const editHistJobRes = await runRouteWithRequest(
      '/api/admin/jobs',
      'PATCH',
      'https://staging.52logistics.test/api/admin/jobs',
      {
        id: JOB_HISTORICAL_ID,
        slug: 'hist-t176-opening',
        title: 'Historical T176 Linehaul',
        positionType: 'Solo Driver',
        daysSchedule: 'Tue-Sat',
        hoursSchedule: 'Dispatch PM',
        terminalId: TERMINAL_176_ID,
        standardCopy: 'Official 52 Logistics hiring copy pending owner approval.',
        status: 'archived',
      },
      (req) => patchJob(req)
    );
    assert.equal(editHistJobRes.status, 200);

    // 3. Keeping existing historical driver terminal succeeds; moving driver to a DIFFERENT deactivated terminal fails
    const keepHistDriverRes = await runRouteWithRequest(
      '/api/admin/drivers',
      'PATCH',
      'https://staging.52logistics.test/api/admin/drivers',
      {
        driverId: DRIVER_HISTORICAL_ID,
        action: 'update_details',
        employeeCode: 'D-176-REV',
        terminalId: TERMINAL_176_ID,
      },
      (req) => patchDriver(req)
    );
    assert.equal(keepHistDriverRes.status, 200);

    // Suppose a driver previously assigned to 170 tries to move to deactivated 176:
    terminalsById.set('aaaa1188-1111-4111-8111-111111111188', {
      id: 'aaaa1188-1111-4111-8111-111111111188',
      code: '188',
      name: 'Terminal 188',
      street: '100 Closed Ln',
      city: 'York',
      state: 'PA',
      zip: '17401',
      is_active: false,
    });
    const moveToInactiveRes = await runRouteWithRequest(
      '/api/admin/drivers',
      'PATCH',
      'https://staging.52logistics.test/api/admin/drivers',
      {
        driverId: DRIVER_HISTORICAL_ID,
        action: 'update_details',
        terminalId: 'aaaa1188-1111-4111-8111-111111111188',
      },
      (req) => patchDriver(req)
    );
    assert.equal(moveToInactiveRes.status, 400);
    const moveJson = await moveToInactiveRes.json();
    assert.match(moveJson.error, /Deactivated terminals/i);

    // 4. Applying for Flex with deactivated terminal code '176' is rejected (400)
    const flexSaveRes = await runRouteWithRequest(
      '/api/applications/save',
      'POST',
      'https://staging.52logistics.test/api/applications/save',
      {
        answers: {
          jobSlug: 'flex-driver-program',
          isFlex: true,
          flexPreferredTerminal: '176',
          legalName: 'Flex Applicant',
          email: 'flex@example.com',
        },
      },
      (req) => postSaveApplication(req),
      false
    );
    assert.equal(flexSaveRes.status, 400);
    const flexSaveJson = await flexSaveRes.json();
    assert.match(flexSaveJson.error, /inactive/i);
  } finally {
    globalThis.fetch = origFetch;
  }
});
