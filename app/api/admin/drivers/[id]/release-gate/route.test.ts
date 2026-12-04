import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { GATE_KEYS } from '@/lib/domain/release-gate';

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

const { GET, POST } = await import('./route');

const AUTH_ADMIN_ID = '11110001-1111-4111-8111-111111111111';
const UNAUTH_ADMIN_ID = '11110002-1111-4111-8111-111111111111';
const CONTENT_MANAGER_ID = '11110003-1111-4111-8111-111111111111';
const DRIVER_ID = '11110170-1111-4111-8111-111111111170';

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
  return {
    drivers: new Set<string>([DRIVER_ID, AUTH_ADMIN_ID]),
    gates: new Map<string, Record<string, unknown>>(),
    items: new Map<string, Record<string, unknown>>(),
    auditLogs: [] as Array<Record<string, unknown>>,
    gateWrites: [] as Array<Record<string, unknown>>,
    enforceDbRules: true,
    disabledUpdated: false,
    profileStatusUpdated: false,
  };
}

function installFetchMock(state: ReturnType<typeof createState>) {
  const profiles: Record<string, Record<string, unknown>> = {
    [AUTH_ADMIN_ID]: {
      id: AUTH_ADMIN_ID,
      email: 'admin@52logisticsinc.com',
      full_name: 'Authorized Admin',
      preferred_name: 'Admin',
      role: 'admin',
      account_status: 'active',
      authorized_management: true,
      expires_at: null,
      mfa_enrolled: true,
    },
    [UNAUTH_ADMIN_ID]: {
      id: UNAUTH_ADMIN_ID,
      email: 'unauth@52logisticsinc.com',
      full_name: 'Regular Admin',
      preferred_name: 'Regular Admin',
      role: 'admin',
      account_status: 'active',
      authorized_management: false,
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
      authorized_management: true,
      expires_at: null,
      mfa_enrolled: true,
    },
    [DRIVER_ID]: {
      id: DRIVER_ID,
      email: 'driver@52logisticsinc.com',
      full_name: 'Driver One',
      preferred_name: 'Driver',
      role: 'driver',
      account_status: 'active',
      authorized_management: false,
      expires_at: null,
      mfa_enrolled: false,
    },
  };

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    );
    const method = (init?.method || 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const accept = headers.get('accept') || '';
    const wantsSingle = accept.includes('vnd.pgrst.object+json');
    const authHeader = headers.get('authorization') || '';
    let actorId = AUTH_ADMIN_ID;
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
      const p = profiles[actorId];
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

    if (url.pathname === '/rest/v1/profiles') {
      if (method !== 'GET') {
        state.profileStatusUpdated = true;
      }
      const eqId = url.searchParams.get('id')?.replace(/^eq\./, '') || actorId;
      const row = profiles[eqId] ?? null;
      return new Response(
        JSON.stringify(wantsSingle ? row : row ? [row] : []),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/drivers') {
      if (method !== 'GET') {
        state.disabledUpdated = true;
      }
      const eqId = url.searchParams.get('id')?.replace(/^eq\./, '') || '';
      const row = state.drivers.has(eqId) ? { id: eqId } : null;
      return new Response(
        JSON.stringify(wantsSingle ? row : row ? [row] : []),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/driver_release_gates') {
      if (method === 'GET') {
        const driverId = url.searchParams.get('driver_id')?.replace(/^eq\./, '') || '';
        const row = state.gates.get(driverId) ?? null;
        return new Response(
          JSON.stringify(wantsSingle ? row : row ? [row] : []),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (method === 'POST' || method === 'PATCH') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        state.gateWrites.push(body);
        if ('release_status' in body || 'reason_category' in body) {
          return new Response(
            JSON.stringify({
              code: 'PGRST204',
              message:
                "Could not find the 'release_status' or 'reason_category' column of 'driver_release_gates' in the schema cache",
            }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
        const driverId = String(body.driver_id || url.searchParams.get('driver_id')?.replace(/^eq\./, '') || '');
        const existing = state.gates.get(driverId) ?? {
          driver_id: driverId,
          status: 'not_released',
          release_scope: '',
          limitations: '',
          status_reason_category: null,
          released_by: null,
          released_at: null,
          status_changed_by: null,
          status_changed_at: null,
        };
        const next = { ...existing, ...body, driver_id: driverId };
        state.gates.set(driverId, next);
        return new Response(JSON.stringify(wantsSingle ? next : [next]), {
          status: method === 'POST' ? 201 : 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    if (url.pathname === '/rest/v1/driver_release_gate_items') {
      if (method === 'GET') {
        const driverId = url.searchParams.get('driver_id')?.replace(/^eq\./, '') || '';
        const rows = Array.from(state.items.values()).filter((i) => i.driver_id === driverId);
        return new Response(JSON.stringify(wantsSingle ? (rows[0] ?? null) : rows), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (method === 'POST') {
        const raw = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const entries = Array.isArray(raw) ? raw : [raw];
        const saved: Record<string, unknown>[] = [];
        for (const entry of entries) {
          const key = `${entry.driver_id}:${entry.gate_key}`;
          const prev = state.items.get(key) ?? {};
          const next = { ...prev, ...entry };
          state.items.set(key, next);
          saved.push(next);
        }
        return new Response(JSON.stringify(wantsSingle ? saved[0] : saved), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (method === 'PATCH') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const driverId = url.searchParams.get('driver_id')?.replace(/^eq\./, '') || '';
        const gateKey = url.searchParams.get('gate_key')?.replace(/^eq\./, '') || '';
        const gate = state.gates.get(driverId);

        if (
          state.enforceDbRules &&
          gate?.status === 'released' &&
          body.verified === false
        ) {
          return new Response(
            JSON.stringify({
              code: 'P0001',
              message: 'Cannot unverify a release gate while driver is released to service.',
            }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }

        const key = `${driverId}:${gateKey}`;
        const prev = state.items.get(key) ?? { driver_id: driverId, gate_key: gateKey };
        const next = { ...prev, ...body };
        state.items.set(key, next);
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

    throw new Error(`Unexpected fetch in release-gate.test.ts: ${method} ${url.toString()}`);
  }) as typeof fetch;

  return () => {
    globalThis.fetch = origFetch;
  };
}

async function callRoute(
  method: 'GET' | 'POST',
  targetId: string,
  actorId: string,
  actorEmail: string,
  body?: unknown,
  aal: 'aal1' | 'aal2' = 'aal2'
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
      const url = `https://staging.52logistics.test/api/admin/drivers/${targetId}/release-gate`;
      const headers = new Headers({
        cookie: `sb-projref-auth-token=${buildFakeSessionCookieValue(actorId, actorEmail, aal)}`,
      });
      if (body !== undefined) headers.set('content-type', 'application/json');
      const requestCookies = new RequestCookies(headers);
      const request = new NextRequest(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });

      const workStore = {
        route: '/api/admin/drivers/[id]/release-gate',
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
        workUnitAsyncStorage.run(workUnitStore, () =>
          method === 'GET'
            ? GET(request, { params: Promise.resolve({ id: targetId }) })
            : POST(request, { params: Promise.resolve({ id: targetId }) })
        )
      );
    }
  );
  return response;
}

test('release-gate API enforces admin + MFA + authorized_management and blocks self-targeting', async () => {
  const state = createState();
  const restore = installFetchMock(state);
  try {
    // Non-admin (content_manager & driver) -> 403
    const cmGet = await callRoute('GET', DRIVER_ID, CONTENT_MANAGER_ID, 'cm@52logisticsinc.com');
    assert.equal(cmGet.status, 403);

    const drvPost = await callRoute('POST', DRIVER_ID, DRIVER_ID, 'driver@52logisticsinc.com', {
      action: 'verify_gate',
      gateKey: 'training',
      evidenceReference: 'Self attempt',
    });
    assert.equal(drvPost.status, 403);

    // Admin without authorized_management -> 403
    const unauthGet = await callRoute('GET', DRIVER_ID, UNAUTH_ADMIN_ID, 'unauth@52logisticsinc.com');
    assert.equal(unauthGet.status, 403);

    const unauthPost = await callRoute(
      'POST',
      DRIVER_ID,
      UNAUTH_ADMIN_ID,
      'unauth@52logisticsinc.com',
      { action: 'verify_gate', gateKey: 'training', evidenceReference: 'HR file' }
    );
    assert.equal(unauthPost.status, 403);

    // Admin without AAL2 MFA -> 403
    const noMfaGet = await callRoute(
      'GET',
      DRIVER_ID,
      AUTH_ADMIN_ID,
      'admin@52logisticsinc.com',
      undefined,
      'aal1'
    );
    assert.equal(noMfaGet.status, 403);

    // Self-targeting -> 403 on both GET and POST
    const selfGet = await callRoute('GET', AUTH_ADMIN_ID, AUTH_ADMIN_ID, 'admin@52logisticsinc.com');
    assert.equal(selfGet.status, 403);

    const selfPost = await callRoute('POST', AUTH_ADMIN_ID, AUTH_ADMIN_ID, 'admin@52logisticsinc.com', {
      action: 'verify_gate',
      gateKey: 'training',
      evidenceReference: 'Self verification',
    });
    assert.equal(selfPost.status, 403);
  } finally {
    restore();
  }
});

test('release-gate API initializes 6 items on GET, sets actor IDs from session, enforces DB rules, and never logs free text', async () => {
  const state = createState();
  const restore = installFetchMock(state);
  try {
    // 1. GET creates missing gate and all 6 unverified items
    const getRes = await callRoute('GET', DRIVER_ID, AUTH_ADMIN_ID, 'admin@52logisticsinc.com');
    assert.equal(getRes.status, 200);
    const getJson = await getRes.json();
    assert.equal(getJson.gate.release_status, 'not_released');
    assert.equal(getJson.items.length, 6);
    assert.deepEqual(
      getJson.items.map((i: { gate_key: string }) => i.gate_key),
      [...GATE_KEYS]
    );
    assert.ok(getJson.items.every((i: { verified: boolean }) => i.verified === false));

    // 2. Release before all 6 gates verified fails cleanly
    const prematureRelease = await callRoute(
      'POST',
      DRIVER_ID,
      AUTH_ADMIN_ID,
      'admin@52logisticsinc.com',
      { action: 'release', releaseScope: 'Terminal 170 Linehaul', limitations: 'Daytime only' }
    );
    assert.equal(prematureRelease.status, 400);

    // 3. Verify all 6 gates while attempting to spoof verified_by in request body
    for (const gateKey of GATE_KEYS) {
      const verifyRes = await callRoute(
        'POST',
        DRIVER_ID,
        AUTH_ADMIN_ID,
        'admin@52logisticsinc.com',
        {
          action: 'verify_gate',
          gateKey,
          evidenceReference: `SENSITIVE_REF_${gateKey}_SECRET`,
          verified_by: UNAUTH_ADMIN_ID,
        }
      );
      assert.equal(verifyRes.status, 200);
      const savedItem = state.items.get(`${DRIVER_ID}:${gateKey}`);
      assert.equal(savedItem?.verified_by, AUTH_ADMIN_ID);
      assert.notEqual(savedItem?.verified_by, UNAUTH_ADMIN_ID);
    }

    // 4. Release to service; ignore any spoofed released_by / status_changed_by in body
    const releaseRes = await callRoute(
      'POST',
      DRIVER_ID,
      AUTH_ADMIN_ID,
      'admin@52logisticsinc.com',
      {
        action: 'release',
        releaseScope: 'SCOPE_SECRET_LINEHAUL_T170',
        limitations: 'LIMITATION_SECRET_NOTE',
        released_by: UNAUTH_ADMIN_ID,
        status_changed_by: UNAUTH_ADMIN_ID,
      }
    );
    assert.equal(releaseRes.status, 200);
    const releaseJson = await releaseRes.json();
    assert.equal(releaseJson.gate.release_status, 'released');
    assert.equal(state.gates.get(DRIVER_ID)?.released_by, AUTH_ADMIN_ID);
    assert.equal(state.gates.get(DRIVER_ID)?.status_changed_by, AUTH_ADMIN_ID);

    // 5. DB rule rejecting unverify while released surfaces exact DB error text
    const blockedUnverify = await callRoute(
      'POST',
      DRIVER_ID,
      AUTH_ADMIN_ID,
      'admin@52logisticsinc.com',
      { action: 'unverify_gate', gateKey: 'training' }
    );
    assert.equal(blockedUnverify.status, 400);
    const blockedJson = await blockedUnverify.json();
    assert.match(blockedJson.error, /Cannot unverify a release gate while driver is released to service/i);

    // 6. set_status requires reasonCategory for restricted/suspended/pending_investigation
    const missingReason = await callRoute(
      'POST',
      DRIVER_ID,
      AUTH_ADMIN_ID,
      'admin@52logisticsinc.com',
      { action: 'set_status', status: 'suspended' }
    );
    assert.equal(missingReason.status, 400);

    const suspendRes = await callRoute(
      'POST',
      DRIVER_ID,
      AUTH_ADMIN_ID,
      'admin@52logisticsinc.com',
      {
        action: 'set_status',
        status: 'pending_investigation',
        reasonCategory: 'safety',
        status_changed_by: UNAUTH_ADMIN_ID,
      }
    );
    assert.equal(suspendRes.status, 200);
    const suspendJson = await suspendRes.json();
    assert.equal(suspendJson.gate.release_status, 'pending_investigation');
    assert.equal(suspendJson.gate.reason_category, 'safety');
    assert.equal(state.gates.get(DRIVER_ID)?.status_changed_by, AUTH_ADMIN_ID);

    // 7. Never touches drivers.disabled_at or profiles.account_status
    assert.equal(state.disabledUpdated, false);
    assert.equal(state.profileStatusUpdated, false);

    // 8. Audit metadata never leaks free text (evidenceReference, releaseScope, limitations)
    const allAuditJson = JSON.stringify(state.auditLogs);
    assert.ok(!allAuditJson.includes('SENSITIVE_REF_'));
    assert.ok(!allAuditJson.includes('SCOPE_SECRET_LINEHAUL_T170'));
    assert.ok(!allAuditJson.includes('LIMITATION_SECRET_NOTE'));
    assert.ok(state.auditLogs.some((a) => a.action === 'admin_release_gate_verified'));
    assert.ok(state.auditLogs.some((a) => a.action === 'admin_driver_released'));
    assert.ok(state.auditLogs.some((a) => a.action === 'admin_driver_status_changed'));
  } finally {
    restore();
  }
});

test('driver_release_gates writes use status and status_reason_category and never release_status or reason_category', async () => {
  const state = createState();
  for (const gateKey of GATE_KEYS) {
    state.items.set(`${DRIVER_ID}:${gateKey}`, {
      driver_id: DRIVER_ID,
      gate_key: gateKey,
      verified: true,
      evidence_reference: `Ref ${gateKey}`,
      verified_by: AUTH_ADMIN_ID,
      verified_at: '2026-12-04T10:00:00.000Z',
    });
  }
  state.gates.set(DRIVER_ID, {
    driver_id: DRIVER_ID,
    status: 'not_released',
    release_scope: '',
    limitations: '',
    status_reason_category: null,
    released_by: null,
    released_at: null,
    status_changed_by: null,
    status_changed_at: null,
  });

  const restore = installFetchMock(state);
  try {
    const releaseRes = await callRoute(
      'POST',
      DRIVER_ID,
      AUTH_ADMIN_ID,
      'admin@52logisticsinc.com',
      { action: 'release', releaseScope: 'Terminal 170', limitations: '' }
    );
    assert.equal(releaseRes.status, 200);

    const statusRes = await callRoute(
      'POST',
      DRIVER_ID,
      AUTH_ADMIN_ID,
      'admin@52logisticsinc.com',
      { action: 'set_status', status: 'restricted', reasonCategory: 'training' }
    );
    assert.equal(statusRes.status, 200);

    assert.equal(state.gateWrites.length, 2);
    for (const write of state.gateWrites) {
      assert.equal('release_status' in write, false, 'Must never write release_status to driver_release_gates');
      assert.equal('reason_category' in write, false, 'Must never write reason_category to driver_release_gates');
    }
    assert.equal(state.gateWrites[0].status, 'released');
    assert.equal(state.gateWrites[0].status_reason_category, null);
    assert.equal(state.gateWrites[1].status, 'restricted');
    assert.equal(state.gateWrites[1].status_reason_category, 'training');
  } finally {
    restore();
  }
});
