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

const { POST: postVerification } = await import('./route');

const ADMIN_ID = '11110001-1111-4111-8111-111111111111';
const UNAUTH_ADMIN_ID = '11110002-1111-4111-8111-111111111111';
const CONTENT_MANAGER_ID = '11110003-1111-4111-8111-111111111111';
const DRIVER_ID = '11110170-1111-4111-8111-111111111170';

const PROG_PRACTICAL_ID = '77770001-7777-4777-8777-777777777001';
const PROG_VENDOR_ID = '77770002-7777-4777-8777-777777777002';
const PROG_FAILED_ID = '77770003-7777-4777-8777-777777777003';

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

function createState() {
  const lessonPractical = {
    id: '44440001-4444-4444-8444-444444444001',
    system_resource_id: '33330001-3333-4333-8333-333333333001',
    completion_evidence: 'quiz_and_practical',
    passing_score: 80,
    max_attempts: 3,
    due_days: 7,
    renewal_days: 365,
    is_restricted: false,
    terminal_ids: [],
    approval_state: 'approved',
    version_number: 1,
  };
  const lessonVendor = {
    id: '44440002-4444-4444-8444-444444444002',
    system_resource_id: '33330002-3333-4333-8333-333333333002',
    completion_evidence: 'vendor_evidence',
    passing_score: 80,
    max_attempts: 3,
    due_days: 7,
    renewal_days: null,
    is_restricted: false,
    terminal_ids: [],
    approval_state: 'approved',
    version_number: 1,
  };

  return {
    lessons: [lessonPractical, lessonVendor],
    progress: [
      {
        id: PROG_PRACTICAL_ID,
        driver_id: DRIVER_ID,
        system_lesson_id: lessonPractical.id,
        lesson_version: 1,
        status: 'awaiting_practical',
        links_opened: [],
        content_reviewed_at: '2026-04-01T10:00:00Z',
        driver_confirmed_access_at: '2026-04-01T10:01:00Z',
        quiz_attempts_used: 1,
        quiz_passed_at: '2026-04-01T10:05:00Z',
        vendor_evidence_confirmed_at: null,
        practical_verified_by: null,
        practical_verified_at: null,
        practical_notes: null,
        completed_at: null,
        due_at: null,
        expires_at: null,
        reset_reason: null,
      },
      {
        id: PROG_VENDOR_ID,
        driver_id: DRIVER_ID,
        system_lesson_id: lessonVendor.id,
        lesson_version: 1,
        status: 'awaiting_practical',
        links_opened: [],
        content_reviewed_at: '2026-04-01T10:00:00Z',
        driver_confirmed_access_at: '2026-04-01T10:01:00Z',
        quiz_attempts_used: 0,
        quiz_passed_at: null,
        vendor_evidence_confirmed_at: null,
        practical_verified_by: null,
        practical_verified_at: null,
        practical_notes: null,
        completed_at: null,
        due_at: null,
        expires_at: null,
        reset_reason: null,
      },
      {
        id: PROG_FAILED_ID,
        driver_id: DRIVER_ID,
        system_lesson_id: lessonPractical.id,
        lesson_version: 2,
        status: 'failed',
        links_opened: [],
        content_reviewed_at: '2026-04-01T10:00:00Z',
        driver_confirmed_access_at: '2026-04-01T10:01:00Z',
        quiz_attempts_used: 3,
        quiz_passed_at: null,
        vendor_evidence_confirmed_at: null,
        practical_verified_by: null,
        practical_verified_at: null,
        practical_notes: null,
        completed_at: null,
        due_at: null,
        expires_at: null,
        reset_reason: null,
      },
    ] as Array<Record<string, unknown>>,
    auditLogs: [] as Array<Record<string, unknown>>,
  };
}

function installMock(state: ReturnType<typeof createState>) {
  const profiles: Record<string, Record<string, unknown>> = {
    [ADMIN_ID]: {
      id: ADMIN_ID,
      email: 'admin@52logisticsinc.com',
      full_name: 'Admin',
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
      full_name: 'Unauth',
      preferred_name: 'Unauth',
      role: 'recruiter',
      account_status: 'active',
      authorized_management: false,
      expires_at: null,
      mfa_enrolled: true,
    },
    [CONTENT_MANAGER_ID]: {
      id: CONTENT_MANAGER_ID,
      email: 'cm@52logisticsinc.com',
      full_name: 'CM',
      preferred_name: 'CM',
      role: 'content_manager',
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
    const authHeader = headers.get('authorization') || '';
    let actorId = ADMIN_ID;
    let aal = 'aal2';
    if (authHeader.startsWith('Bearer ')) {
      try {
        const decoded = JSON.parse(
          Buffer.from(authHeader.slice(7).split('.')[1], 'base64url').toString('utf8')
        );
        if (decoded.sub) actorId = decoded.sub;
        if (decoded.aal) aal = decoded.aal;
      } catch {
        // ignore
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
      return new Response(
        JSON.stringify(
          aal === 'aal2'
            ? [{ id: 'f1', status: 'verified', factor_type: 'totp' }]
            : []
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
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

    if (url.pathname === '/rest/v1/system_lesson_progress') {
      const id = url.searchParams.get('id')?.replace(/^eq\./, '');
      const accept = headers.get('accept') || '';
      const match = state.progress.find((p) => p.id === id) ?? null;
      if (method === 'GET') {
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(match) : JSON.stringify(match ? [match] : []),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (method === 'PATCH') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        if (match) Object.assign(match, body);
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(match) : JSON.stringify(match ? [match] : []),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    if (url.pathname === '/rest/v1/system_lessons' && method === 'GET') {
      const id = url.searchParams.get('id')?.replace(/^eq\./, '');
      const accept = headers.get('accept') || '';
      const match = state.lessons.find((l) => l.id === id) ?? null;
      return new Response(
        accept.includes('vnd.pgrst.object') ? JSON.stringify(match) : JSON.stringify(match ? [match] : []),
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

    throw new Error(`Unexpected fetch in verification.test.ts: ${method} ${url.toString()}`);
  }) as typeof fetch;

  return () => {
    globalThis.fetch = origFetch;
  };
}

async function runVerificationPost(
  userId: string,
  email: string,
  aal: 'aal1' | 'aal2',
  body: Record<string, unknown>
) {
  let response!: Response;
  await withEnv(
    {
      NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
      SUPABASE_SECRET_KEY: 'sb_secret_test_key_1234567890',
    },
    async () => {
      const headers = new Headers({
        cookie: `sb-projref-auth-token=${buildFakeSessionCookieValue(userId, email, aal)}`,
        'content-type': 'application/json',
      });
      const requestCookies = new RequestCookies(headers);
      const request = new NextRequest(
        'https://staging.52logistics.test/api/admin/systems/verification',
        {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
        }
      );

      const workStore = {
        route: '/api/admin/systems/verification',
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
        workUnitAsyncStorage.run(workUnitStore, () => postVerification(request))
      );
    }
  );
  return response;
}

test('admin systems verification enforces role + MFA and audits verify, not_yet, vendor confirm, and reset', async () => {
  const state = createState();
  const restore = installMock(state);
  try {
    // Non-admin rejected
    const cmRes = await runVerificationPost(CONTENT_MANAGER_ID, 'cm@52logisticsinc.com', 'aal2', {
      action: 'verify',
      progressId: PROG_PRACTICAL_ID,
      notes: 'Looks good',
    });
    assert.equal(cmRes.status, 403);

    // Admin without AAL2 MFA rejected
    const noMfaRes = await runVerificationPost(ADMIN_ID, 'admin@52logisticsinc.com', 'aal1', {
      action: 'verify',
      progressId: PROG_PRACTICAL_ID,
      notes: 'Looks good',
    });
    assert.equal(noMfaRes.status, 403);

    // Not yet returns to in_progress with note
    const notYetRes = await runVerificationPost(ADMIN_ID, 'admin@52logisticsinc.com', 'aal2', {
      action: 'not_yet',
      progressId: PROG_PRACTICAL_ID,
      notes: 'Driver still needs yard walkthrough',
    });
    assert.equal(notYetRes.status, 200);
    const notYetJson = await notYetRes.json();
    assert.equal(notYetJson.status, 'in_progress');
    assert.equal(notYetJson.progress.practical_notes, 'Driver still needs yard walkthrough');

    // Move back to awaiting_practical, then verify -> complete with expires_at
    state.progress[0].status = 'awaiting_practical';
    const verifyRes = await runVerificationPost(ADMIN_ID, 'admin@52logisticsinc.com', 'aal2', {
      action: 'verify',
      progressId: PROG_PRACTICAL_ID,
      notes: 'Supervised DVIR sample inspected',
    });
    assert.equal(verifyRes.status, 200);
    const verifyJson = await verifyRes.json();
    assert.equal(verifyJson.status, 'complete');
    assert.ok(verifyJson.progress.completed_at);
    assert.ok(verifyJson.progress.expires_at);

    // Vendor completion evidence confirmation
    const vendorRes = await runVerificationPost(ADMIN_ID, 'admin@52logisticsinc.com', 'aal2', {
      action: 'confirm_vendor_evidence',
      progressId: PROG_VENDOR_ID,
      notes: 'Confirmed certificate on file',
    });
    assert.equal(vendorRes.status, 200);
    const vendorJson = await vendorRes.json();
    assert.equal(vendorJson.status, 'complete');
    assert.ok(vendorJson.progress.vendor_evidence_confirmed_at);

    // Reset failed progress with required reason
    const resetRes = await runVerificationPost(ADMIN_ID, 'admin@52logisticsinc.com', 'aal2', {
      action: 'reset',
      progressId: PROG_FAILED_ID,
      reason: 'Reviewed missed concepts; granting fresh attempts',
    });
    assert.equal(resetRes.status, 200);
    const resetJson = await resetRes.json();
    assert.equal(resetJson.status, 'not_started');
    assert.equal(resetJson.progress.quiz_attempts_used, 0);
    assert.equal(
      resetJson.progress.reset_reason,
      'Reviewed missed concepts; granting fresh attempts'
    );

    assert.equal(state.auditLogs.length, 4);
    assert.deepEqual(
      state.auditLogs.map((a) => a.action),
      [
        'system_lesson_practical_rejected',
        'system_lesson_practical_verified',
        'system_lesson_vendor_evidence_confirmed',
        'system_lesson_reset',
      ]
    );
  } finally {
    restore();
  }
});
