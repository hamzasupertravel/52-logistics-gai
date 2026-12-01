import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import type { ApplicationStatus } from '@/lib/domain/rules';
import { POST } from './route';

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

async function runMissingCompletion(params: {
  currentStatus: ApplicationStatus;
  latestAdditionalInfoTransition?: { from_status: ApplicationStatus | null } | null;
}) {
  const applicationId = '22222222-2222-4222-8222-222222222222';
  const tokenId = '33333333-3333-4333-8333-333333333333';
  const rawToken = 'a'.repeat(64);

  const applicationUpdates: Record<string, unknown>[] = [];
  const statusHistoryInserts: Record<string, unknown>[] = [];
  const tokenRevocations: Record<string, unknown>[] = [];
  let statusHistoryQueried = false;

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method || 'GET').toUpperCase();
    const rawBody = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;

    if (url.pathname === '/rest/v1/rpc/check_rate_limit') {
      return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (url.pathname === '/rest/v1/resume_tokens' && method === 'GET') {
      return new Response(
        JSON.stringify({
          id: tokenId,
          application_id: applicationId,
          requested_items: ['Current Medical Examiner Certificate'],
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
          revoked_at: null,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/applications' && method === 'GET') {
      return new Response(
        JSON.stringify({
          id: applicationId,
          reference_number: '52L-2026-0101',
          applicant_name: 'Jordan Applicant',
          status: params.currentStatus,
          answers: { phone: '717-555-0101' },
          job_id: '55555555-5555-4555-8555-555555555555',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/status_history' && method === 'GET') {
      statusHistoryQueried = true;
      assert.equal(url.searchParams.get('application_id'), `eq.${applicationId}`);
      assert.equal(url.searchParams.get('to_status'), 'eq.additional_info_required');
      assert.equal(url.searchParams.get('order'), 'created_at.desc');
      assert.equal(url.searchParams.get('limit'), '1');
      return new Response(
        JSON.stringify(params.latestAdditionalInfoTransition ?? null),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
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

    if (url.pathname === '/rest/v1/resume_tokens' && method === 'PATCH') {
      tokenRevocations.push(rawBody);
      return new Response(JSON.stringify([rawBody]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/settings' && method === 'GET') {
      return new Response('null', { status: 200, headers: { 'Content-Type': 'application/json' } });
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
        const request = new NextRequest('https://staging.52logistics.test/api/applications/missing', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            token: rawToken,
            applicantNote: 'Uploaded updated medical card.',
            confirmItemsAddressed: true,
          }),
        });
        response = await POST(request);
      }
    );

    return {
      response,
      statusHistoryQueried,
      applicationUpdates,
      statusHistoryInserts,
      tokenRevocations,
    };
  } finally {
    globalThis.fetch = origFetch;
  }
}

test('missing-item completion restores the earlier status from status_history when current status is additional_info_required', async () => {
  const { response, statusHistoryQueried, applicationUpdates, statusHistoryInserts, tokenRevocations } =
    await runMissingCompletion({
      currentStatus: 'additional_info_required',
      latestAdditionalInfoTransition: { from_status: 'incomplete' },
    });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(statusHistoryQueried, true);

  assert.equal(applicationUpdates.length, 1);
  assert.equal(applicationUpdates[0].has_missing_items, false);
  assert.equal(applicationUpdates[0].status, 'incomplete');

  assert.equal(statusHistoryInserts.length, 1);
  assert.equal(statusHistoryInserts[0].from_status, 'additional_info_required');
  assert.equal(statusHistoryInserts[0].to_status, 'incomplete');

  assert.equal(tokenRevocations.length, 1);
});

test('missing-item completion falls back to ready_for_review when no prior transition to additional_info_required exists', async () => {
  const { response, statusHistoryQueried, applicationUpdates, statusHistoryInserts } =
    await runMissingCompletion({
      currentStatus: 'additional_info_required',
      latestAdditionalInfoTransition: null,
    });

  assert.equal(response.status, 200);
  assert.equal(statusHistoryQueried, true);
  assert.equal(applicationUpdates[0].status, 'ready_for_review');
  assert.equal(statusHistoryInserts.length, 1);
  assert.equal(statusHistoryInserts[0].from_status, 'additional_info_required');
  assert.equal(statusHistoryInserts[0].to_status, 'ready_for_review');
});

test('missing-item completion leaves status unchanged and writes no status_history when current status is not additional_info_required', async () => {
  const { response, statusHistoryQueried, applicationUpdates, statusHistoryInserts, tokenRevocations } =
    await runMissingCompletion({
      currentStatus: 'candidate_completing_fadv',
    });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(statusHistoryQueried, false);

  assert.equal(applicationUpdates.length, 1);
  assert.equal(applicationUpdates[0].has_missing_items, false);
  assert.equal('status' in applicationUpdates[0], false);

  assert.equal(statusHistoryInserts.length, 0);
  assert.equal(tokenRevocations.length, 1);
});
