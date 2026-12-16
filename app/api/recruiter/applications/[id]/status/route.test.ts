import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ApplicationStatus } from '@/lib/domain/rules';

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
const { PATCH } = await import('./route');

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

function buildFakeSessionCookieValue(userId: string) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      aal: 'aal2',
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
  ).toString('base64url');
  const session = {
    access_token: `${header}.${payload}.fakesig`,
    refresh_token: 'refresh-token',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: 'bearer',
    user: { id: userId, email: 'recruiter@52logisticsinc.com' },
  };
  return 'base64-' + Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
}

async function runStatusPatch(params: {
  role?: 'recruiter' | 'admin';
  authorizedManagement?: boolean;
  fromStatus: ApplicationStatus;
  toStatus: ApplicationStatus;
  reason?: string;
}) {
  const applicationId = '22222222-2222-4222-8222-222222222222';
  const recruiterId = '11111111-1111-4111-8111-111111111111';

  const applicationUpdates: Record<string, unknown>[] = [];
  const statusHistoryInserts: Record<string, unknown>[] = [];
  const auditInserts: Record<string, unknown>[] = [];

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    );
    const method = (init?.method || 'GET').toUpperCase();

    if (url.pathname === '/auth/v1/user') {
      return new Response(
        JSON.stringify({
          id: recruiterId,
          email: 'recruiter@52logisticsinc.com',
          app_metadata: {},
          user_metadata: {},
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/profiles' && method === 'GET') {
      return new Response(
        JSON.stringify({
          id: recruiterId,
          email: 'recruiter@52logisticsinc.com',
          full_name: 'Riley Recruiter',
          preferred_name: 'Riley',
          role: params.role ?? 'recruiter',
          account_status: 'active',
          authorized_management: params.authorizedManagement ?? false,
          expires_at: null,
          mfa_enrolled: true,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/applications' && method === 'GET') {
      return new Response(
        JSON.stringify({
          id: applicationId,
          reference_number: '52L-2026-STAT1',
          status: params.fromStatus,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/applications' && method === 'PATCH') {
      const reqBody = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      applicationUpdates.push(reqBody);
      return new Response(JSON.stringify([{ id: applicationId, ...reqBody }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/status_history' && method === 'POST') {
      const reqBody = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      statusHistoryInserts.push(reqBody);
      return new Response(JSON.stringify({ id: '66666666-6666-4666-8666-666666666666' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/audit_log' && method === 'POST') {
      const reqBody = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      auditInserts.push(reqBody);
      return new Response(JSON.stringify({ id: '44444444-4444-4444-8444-444444444444' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    throw new Error(`Unexpected fetch in test: ${method} ${url.toString()}`);
  }) as typeof fetch;

  try {
    let response!: Response;
    await withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
        SUPABASE_SECRET_KEY: 'sb_secret_test_key_1234567890',
        APP_ENV: 'staging',
      },
      async () => {
        const cookieVal = buildFakeSessionCookieValue(recruiterId);
        const headers = new Headers({
          'content-type': 'application/json',
          cookie: `sb-projref-auth-token=${cookieVal}`,
        });
        const requestCookies = new RequestCookies(headers);
        const request = new NextRequest(
          `https://staging.52logistics.test/api/recruiter/applications/${applicationId}/status`,
          {
            method: 'PATCH',
            headers,
            body: JSON.stringify({
              toStatus: params.toStatus,
              reason: params.reason ?? '',
            }),
          }
        );

        const workStore = {
          route: '/api/recruiter/applications/[id]/status',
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
            PATCH(request, { params: Promise.resolve({ id: applicationId }) })
          )
        );
      }
    );

    return {
      response,
      applicationUpdates,
      statusHistoryInserts,
      auditInserts,
    };
  } finally {
    globalThis.fetch = origFetch;
  }
}

test('PATCH /status blocks ready_to_invite_fadv -> fadv_invitation_sent for standard recruiters and requires reason for management override', async () => {
  const blocked = await runStatusPatch({
    role: 'recruiter',
    authorizedManagement: false,
    fromStatus: 'ready_to_invite_fadv',
    toStatus: 'fadv_invitation_sent',
    reason: 'Trying to skip package preparation',
  });
  assert.equal(blocked.response.status, 403);
  assert.equal(blocked.applicationUpdates.length, 0);

  const missingReason = await runStatusPatch({
    role: 'recruiter',
    authorizedManagement: true,
    fromStatus: 'ready_to_invite_fadv',
    toStatus: 'fadv_invitation_sent',
    reason: '',
  });
  assert.equal(missingReason.response.status, 400);
  assert.equal(missingReason.applicationUpdates.length, 0);

  const allowedOverride = await runStatusPatch({
    role: 'recruiter',
    authorizedManagement: true,
    fromStatus: 'ready_to_invite_fadv',
    toStatus: 'fadv_invitation_sent',
    reason: 'Manager override: FADV invitation sent manually via portal.',
  });
  assert.equal(allowedOverride.response.status, 200);
  assert.deepEqual(allowedOverride.applicationUpdates, [{ status: 'fadv_invitation_sent' }]);
  assert.equal(allowedOverride.statusHistoryInserts.length, 1);
  assert.equal(
    allowedOverride.statusHistoryInserts[0].reason,
    'Manager override: FADV invitation sent manually via portal.'
  );
  assert.equal(allowedOverride.auditInserts.length, 1);
  assert.equal(allowedOverride.auditInserts[0].action, 'recruiter_changed_application_status');
  assert.equal(
    allowedOverride.auditInserts[0].reason,
    'Manager override: FADV invitation sent manually via portal.'
  );
  assert.equal(
    (allowedOverride.auditInserts[0].metadata as Record<string, unknown>).fadvPackageOverride,
    true
  );
});

test('PATCH /status allows standard recruiters to advance through fadv_package_prepared -> fadv_invitation_sent', async () => {
  const toPrepared = await runStatusPatch({
    role: 'recruiter',
    authorizedManagement: false,
    fromStatus: 'ready_to_invite_fadv',
    toStatus: 'fadv_package_prepared',
  });
  assert.equal(toPrepared.response.status, 200);
  assert.deepEqual(toPrepared.applicationUpdates, [{ status: 'fadv_package_prepared' }]);

  const toInvited = await runStatusPatch({
    role: 'recruiter',
    authorizedManagement: false,
    fromStatus: 'fadv_package_prepared',
    toStatus: 'fadv_invitation_sent',
  });
  assert.equal(toInvited.response.status, 200);
  assert.deepEqual(toInvited.applicationUpdates, [{ status: 'fadv_invitation_sent' }]);
});
