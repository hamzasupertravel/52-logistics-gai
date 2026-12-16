import crypto from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';

if (!('AsyncLocalStorage' in globalThis)) {
  (globalThis as unknown as { AsyncLocalStorage: typeof AsyncLocalStorage }).AsyncLocalStorage =
    AsyncLocalStorage;
}

const { NextRequest } = await import('next/server');
const { POST } = await import('./route');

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

interface MockAppRecord {
  id: string;
  reference_number: string;
  email: string;
  status: string;
  answers: Record<string, unknown>;
}

async function runRequestResumeLink(params: {
  body: Record<string, unknown>;
  matchedApp?: MockAppRecord | null;
  denyIpLimit?: boolean;
  denyEmailLimit?: boolean;
  failTokenInsert?: boolean;
}) {
  const tokenUpdates: Record<string, unknown>[] = [];
  const tokenUpdateUrls: string[] = [];
  const tokenInserts: Record<string, unknown>[] = [];
  const tokenOpOrder: Array<'insert' | 'revoke'> = [];
  const auditInserts: Record<string, unknown>[] = [];
  const notificationInserts: Record<string, unknown>[] = [];
  const rateLimitKeys: string[] = [];

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    );
    const method = (init?.method || 'GET').toUpperCase();

    if (url.pathname === '/rest/v1/rpc/check_rate_limit') {
      const reqBody = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      const key = String(reqBody.p_key || '');
      rateLimitKeys.push(key);
      if (key.startsWith('resume_req_ip:') && params.denyIpLimit) {
        return new Response('false', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (key.startsWith('resume_req_email:') && params.denyEmailLimit) {
        return new Response('false', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (url.pathname === '/rest/v1/applications' && method === 'GET') {
      const rows = params.matchedApp && params.matchedApp.status === 'incomplete' ? [params.matchedApp] : [];
      return new Response(JSON.stringify(rows), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/resume_tokens' && method === 'PATCH') {
      const reqBody = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      tokenOpOrder.push('revoke');
      tokenUpdateUrls.push(url.search);
      tokenUpdates.push(reqBody);
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/settings' && method === 'GET') {
      return new Response(
        JSON.stringify({
          key: 'retention_policy',
          value: { resume_token_expiry_days: 14 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/resume_tokens' && method === 'POST') {
      const reqBody = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      tokenOpOrder.push('insert');
      tokenInserts.push(reqBody);
      if (params.failTokenInsert) {
        return new Response(
          JSON.stringify({ code: '23505', message: 'insert failed' }),
          {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          }
        );
      }
      return new Response(JSON.stringify({ id: '99999999-9999-4999-8999-999999999999' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/email_templates' && method === 'GET') {
      return new Response(JSON.stringify(null), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/notification_log' && method === 'POST') {
      const reqBody = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      notificationInserts.push(reqBody);
      return new Response(JSON.stringify({ id: '88888888-8888-4888-8888-888888888888' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/audit_log' && method === 'POST') {
      const reqBody = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      auditInserts.push(reqBody);
      return new Response(JSON.stringify({ id: '77777777-7777-4777-8777-777777777777' }), {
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
        SMTP_USER: undefined,
        SMTP_PASS: undefined,
      },
      async () => {
        const request = new NextRequest(
          'https://staging.52logistics.test/api/applications/request-resume-link',
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-forwarded-for': '203.0.113.42',
            },
            body: JSON.stringify(params.body),
          }
        );
        response = await POST(request);
      }
    );

    return {
      response,
      tokenUpdates,
      tokenUpdateUrls,
      tokenInserts,
      tokenOpOrder,
      auditInserts,
      notificationInserts,
      rateLimitKeys,
    };
  } finally {
    globalThis.fetch = origFetch;
  }
}

test('POST /request-resume-link validates email & referenceNumber with 400', async () => {
  const badEmail = await runRequestResumeLink({
    body: { email: 'not-an-email', referenceNumber: '52L-2026-AB12' },
  });
  assert.equal(badEmail.response.status, 400);

  const missingRef = await runRequestResumeLink({
    body: { email: 'driver@example.com', referenceNumber: '' },
  });
  assert.equal(missingRef.response.status, 400);
});

test('POST /request-resume-link returns identical generic 200 answer for match, no-match, and submitted apps without leaking tokens/links', async () => {
  const expectedMsg =
    'If we found a saved application matching those details, we sent a private resume link to that email address.';
  const matchedAppId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  const matched = await runRequestResumeLink({
    body: { email: 'DRIVER@Example.COM', referenceNumber: '52l-2026-ab12' },
    matchedApp: {
      id: matchedAppId,
      reference_number: '52L-2026-AB12',
      email: 'driver@example.com',
      status: 'incomplete',
      answers: { legalName: 'Alex Driver' },
    },
  });

  const unmatched = await runRequestResumeLink({
    body: { email: 'missing@example.com', referenceNumber: '52L-2026-NONE' },
    matchedApp: null,
  });

  const submitted = await runRequestResumeLink({
    body: { email: 'driver@example.com', referenceNumber: '52L-2026-SUBM' },
    matchedApp: {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      reference_number: '52L-2026-SUBM',
      email: 'driver@example.com',
      status: 'new',
      answers: {},
    },
  });

  assert.equal(matched.response.status, 200);
  assert.equal(unmatched.response.status, 200);
  assert.equal(submitted.response.status, 200);

  const matchedJson = await matched.response.json();
  const unmatchedJson = await unmatched.response.json();
  const submittedJson = await submitted.response.json();

  assert.deepEqual(matchedJson, { ok: true, message: expectedMsg });
  assert.deepEqual(unmatchedJson, { ok: true, message: expectedMsg });
  assert.deepEqual(submittedJson, { ok: true, message: expectedMsg });
  assert.equal('resumeUrl' in matchedJson, false);
  assert.equal('resumeToken' in matchedJson, false);

  // Matched flow inserts new hashed token first, then revokes older unused tokens (excluding new token), logs safe deferred notification, and audits by entityId
  assert.deepEqual(matched.tokenOpOrder, ['insert', 'revoke']);
  assert.equal(matched.tokenUpdates.length, 1);
  assert.ok(typeof matched.tokenUpdates[0].revoked_at === 'string');
  assert.equal(matched.tokenInserts.length, 1);
  assert.equal(matched.tokenInserts[0].application_id, matchedAppId);
  assert.equal(matched.tokenInserts[0].purpose, 'resume');
  assert.ok(
    matched.tokenUpdateUrls[0].includes(`token_hash=neq.${String(matched.tokenInserts[0].token_hash)}`)
  );
  assert.equal(matched.notificationInserts.length, 1);
  assert.equal(matched.notificationInserts[0].event_key, 'incomplete_application');
  assert.equal(matched.auditInserts.length, 1);
  assert.equal(matched.auditInserts[0].action, 'resume_link_requested');
  assert.equal(matched.auditInserts[0].entity_id, matchedAppId);
  assert.equal(matched.auditInserts[0].actor_email, null);
  const matchedAuditStr = JSON.stringify(matched.auditInserts[0]);
  assert.equal(matchedAuditStr.toLowerCase().includes('driver@example.com'), false);
  assert.equal(matchedAuditStr.includes('/apply/resume/'), false);

  // Unmatched & submitted do not issue tokens and log only hashed email in audit
  assert.equal(unmatched.tokenInserts.length, 0);
  assert.equal(submitted.tokenInserts.length, 0);
  assert.equal(unmatched.auditInserts.length, 1);
  assert.equal(unmatched.auditInserts[0].action, 'resume_link_requested');
  assert.equal(unmatched.auditInserts[0].entity_id, null);
  const expectedMissingHash = crypto
    .createHash('sha256')
    .update('missing@example.com')
    .digest('hex');
  assert.deepEqual(unmatched.auditInserts[0].metadata, {
    matched: false,
    emailHash: expectedMissingHash,
  });
  const unmatchedAuditStr = JSON.stringify(unmatched.auditInserts[0]);
  assert.equal(unmatchedAuditStr.includes('missing@example.com'), false);
  assert.equal(unmatchedAuditStr.includes('52L-2026-NONE'), false);
});

test('POST /request-resume-link enforces 429 for both IP (5/hr) and email (3/hr) rate limits', async () => {
  const ipLimited = await runRequestResumeLink({
    body: { email: 'driver@example.com', referenceNumber: '52L-2026-AB12' },
    denyIpLimit: true,
  });
  assert.equal(ipLimited.response.status, 429);

  const emailLimited = await runRequestResumeLink({
    body: { email: 'driver@example.com', referenceNumber: '52L-2026-AB12' },
    denyEmailLimit: true,
  });
  assert.equal(emailLimited.response.status, 429);
  assert.ok(emailLimited.rateLimitKeys.some((k) => k.startsWith('resume_req_ip:')));
  assert.ok(emailLimited.rateLimitKeys.some((k) => k.startsWith('resume_req_email:')));
});

test('POST /request-resume-link returns generic 200 without revoking older tokens or logging PII when token insert fails', async () => {
  const expectedMsg =
    'If we found a saved application matching those details, we sent a private resume link to that email address.';
  const matchedAppId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const loggedErrors: unknown[][] = [];
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    loggedErrors.push(args);
  };

  try {
    const failed = await runRequestResumeLink({
      body: { email: 'driver@example.com', referenceNumber: '52L-2026-FAIL' },
      matchedApp: {
        id: matchedAppId,
        reference_number: '52L-2026-FAIL',
        email: 'driver@example.com',
        status: 'incomplete',
        answers: { legalName: 'Alex Driver' },
      },
      failTokenInsert: true,
    });

    assert.equal(failed.response.status, 200);
    const json = await failed.response.json();
    assert.deepEqual(json, { ok: true, message: expectedMsg });
    assert.deepEqual(failed.tokenOpOrder, ['insert']);
    assert.equal(failed.tokenUpdates.length, 0);
    assert.equal(failed.notificationInserts.length, 0);
    assert.equal(failed.auditInserts.length, 0);

    assert.equal(loggedErrors.length, 1);
    const serializedLog = JSON.stringify(loggedErrors[0]).toLowerCase();
    assert.ok(serializedLog.includes(matchedAppId));
    assert.equal(serializedLog.includes('driver@example.com'), false);
    assert.equal(serializedLog.includes('52l-2026-fail'), false);
    assert.equal(serializedLog.includes(String(failed.tokenInserts[0].token_hash).toLowerCase()), false);
    assert.equal(serializedLog.includes('/apply/resume/'), false);
  } finally {
    console.error = origConsoleError;
  }
});
