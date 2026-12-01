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
const { POST } = await import('./route');

function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void> | void) {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) {
    prev[key] = process.env[key];
    if (vars[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = vars[key];
    }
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
  const jwt = `${header}.${payload}.fakesig`;
  const session = {
    access_token: jwt,
    refresh_token: 'refresh-token',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: 'bearer',
    user: { id: userId, email: 'recruiter@52logisticsinc.com' },
  };
  return 'base64-' + Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
}

async function runMissingItemRequest(initialStatus: ApplicationStatus) {
  const applicationId = '22222222-2222-4222-8222-222222222222';
  const recruiterId = '11111111-1111-4111-8111-111111111111';

  const tokenInserts: Record<string, unknown>[] = [];
  const applicationUpdates: Record<string, unknown>[] = [];
  const statusHistoryInserts: Record<string, unknown>[] = [];

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method || 'GET').toUpperCase();
    const rawBody = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;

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
          role: 'recruiter',
          account_status: 'active',
          authorized_management: false,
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
          reference_number: '52L-2026-0101',
          email: 'applicant@example.com',
          applicant_name: 'Jordan Applicant',
          status: initialStatus,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/resume_tokens' && method === 'POST') {
      tokenInserts.push(rawBody);
      return new Response(
        JSON.stringify({
          id: '33333333-3333-4333-8333-333333333333',
          expires_at: rawBody.expires_at,
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/applications' && method === 'PATCH') {
      applicationUpdates.push(rawBody);
      return new Response(JSON.stringify([rawBody]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/status_history' && method === 'POST') {
      statusHistoryInserts.push(rawBody);
      return new Response(JSON.stringify([rawBody]), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/email_templates' && method === 'GET') {
      return new Response('null', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (
      (url.pathname === '/rest/v1/audit_log' || url.pathname === '/rest/v1/notification_log') &&
      method === 'POST'
    ) {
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
        SMTP_HOST: undefined,
      },
      async () => {
        const cookieVal = buildFakeSessionCookieValue(recruiterId);
        const headers = new Headers({
          cookie: `sb-projref-auth-token=${cookieVal}`,
          'content-type': 'application/json',
        });
        const requestCookies = new RequestCookies(headers);
        const request = new NextRequest(
          `https://staging.52logistics.test/api/recruiter/applications/${applicationId}/missing-item`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              requestedItems: ['Current Medical Examiner Certificate'],
              expiresInDays: 14,
            }),
          }
        );

        const workStore = {
          route: '/api/recruiter/applications/[id]/missing-item',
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
            POST(request, { params: Promise.resolve({ id: applicationId }) })
          )
        );
      }
    );

    return { response, tokenInserts, applicationUpdates, statusHistoryInserts };
  } finally {
    globalThis.fetch = origFetch;
  }
}

test('missing-item request from ready_for_review transitions status to additional_info_required and logs history', async () => {
  const { response, tokenInserts, applicationUpdates, statusHistoryInserts } =
    await runMissingItemRequest('ready_for_review');

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);

  assert.equal(tokenInserts.length, 1);
  assert.equal(tokenInserts[0].purpose, 'missing_item');

  assert.equal(applicationUpdates.length, 1);
  assert.deepEqual(applicationUpdates[0], {
    has_missing_items: true,
    missing_items: ['Current Medical Examiner Certificate'],
    status: 'additional_info_required',
  });

  assert.equal(statusHistoryInserts.length, 1);
  assert.equal(statusHistoryInserts[0].from_status, 'ready_for_review');
  assert.equal(statusHistoryInserts[0].to_status, 'additional_info_required');
});

test('missing-item request from new and incomplete transitions status to additional_info_required and logs history', async () => {
  for (const status of ['new', 'incomplete'] as const) {
    const { response, tokenInserts, applicationUpdates, statusHistoryInserts } =
      await runMissingItemRequest(status);

    assert.equal(response.status, 200);
    assert.equal(tokenInserts.length, 1);
    assert.equal(applicationUpdates[0].status, 'additional_info_required');
    assert.equal(statusHistoryInserts.length, 1);
    assert.equal(statusHistoryInserts[0].from_status, status);
    assert.equal(statusHistoryInserts[0].to_status, 'additional_info_required');
  }
});

test('missing-item request from candidate_completing_fadv creates token and sets flags without changing status or writing status_history', async () => {
  const { response, tokenInserts, applicationUpdates, statusHistoryInserts } =
    await runMissingItemRequest('candidate_completing_fadv');

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);

  assert.equal(tokenInserts.length, 1);
  assert.equal(tokenInserts[0].purpose, 'missing_item');

  assert.equal(applicationUpdates.length, 1);
  assert.deepEqual(applicationUpdates[0], {
    has_missing_items: true,
    missing_items: ['Current Medical Examiner Certificate'],
  });
  assert.equal('status' in applicationUpdates[0], false);

  assert.equal(statusHistoryInserts.length, 0);
});

test('missing-item request from other non-transitioning statuses leaves status unchanged and writes no status_history', async () => {
  for (const status of [
    'ready_to_invite_fadv',
    'fadv_invitation_sent',
    'screening_complete_management_review',
    'ready_for_hiring',
    'fadv_not_cleared',
    'additional_info_required',
  ] as const) {
    const { response, tokenInserts, applicationUpdates, statusHistoryInserts } =
      await runMissingItemRequest(status);

    assert.equal(response.status, 200);
    assert.equal(tokenInserts.length, 1);
    assert.equal(applicationUpdates[0].has_missing_items, true);
    assert.equal('status' in applicationUpdates[0], false);
    assert.equal(statusHistoryInserts.length, 0);
  }
});
