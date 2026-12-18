import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { GET, POST } from './route';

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

test('/api/cron/maintenance removes only fadv-packages objects older than 1 hour and reports count', async () => {
  const removedPaths: string[] = [];
  const auditPayloads: Record<string, unknown>[] = [];
  const nowMs = Date.now();

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    );
    const method = (init?.method || 'GET').toUpperCase();

    if (
      (url.pathname === '/rest/v1/profiles' ||
        url.pathname === '/rest/v1/safety_meetings' ||
        url.pathname === '/rest/v1/social_links') &&
      method === 'GET'
    ) {
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (url.pathname === '/storage/v1/object/list/fadv-packages' && method === 'POST') {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      if (!body.prefix) {
        return new Response(JSON.stringify([{ name: 'app-a', id: null }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify([
          {
            name: 'expired-1.zip',
            id: '1',
            created_at: new Date(nowMs - 90 * 60 * 1000).toISOString(),
          },
          {
            name: 'expired-2.zip',
            id: '2',
            created_at: new Date(nowMs - 120 * 60 * 1000).toISOString(),
          },
          {
            name: 'recent-keep.zip',
            id: '3',
            created_at: new Date(nowMs - 10 * 60 * 1000).toISOString(),
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/storage/v1/object/fadv-packages' && method === 'DELETE') {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      if (Array.isArray(body.prefixes)) {
        removedPaths.push(...body.prefixes);
      }
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (url.pathname === '/rest/v1/system_lesson_progress' && method === 'PATCH') {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      assert.equal(body.status, 'expired');
      assert.equal(url.searchParams.get('status'), 'eq.complete');
      assert.ok(
        url.searchParams.getAll('expires_at').some((v) => v.startsWith('lt.'))
      );
      return new Response(JSON.stringify([{ id: 'slp-1' }, { id: 'slp-2' }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/audit_log' && method === 'POST') {
      auditPayloads.push(typeof init?.body === 'string' ? JSON.parse(init.body) : {});
      return new Response(JSON.stringify({ id: '1' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (
      (url.pathname === '/rest/v1/settings' ||
        url.pathname === '/rest/v1/document_types' ||
        url.pathname === '/rest/v1/drivers' ||
        url.pathname === '/rest/v1/driver_documents' ||
        url.pathname === '/rest/v1/document_reminders' ||
        url.pathname === '/rest/v1/driver_release_gates') &&
      method === 'GET'
    ) {
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    throw new Error(`Unexpected fetch in maintenance test: ${method} ${url.toString()}`);
  }) as typeof fetch;

  try {
    await withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
        SUPABASE_SECRET_KEY: 'sb_secret_test_key_1234567890',
        CRON_SECRET: 'cron_secret_at_least_16_chars',
      },
      async () => {
        const unauthReq = new NextRequest('https://staging.52logistics.test/api/cron/maintenance', {
          method: 'POST',
        });
        const unauthRes = await POST(unauthReq);
        assert.equal(unauthRes.status, 401);

        const req = new NextRequest('https://staging.52logistics.test/api/cron/maintenance', {
          method: 'GET',
          headers: { authorization: 'Bearer cron_secret_at_least_16_chars' },
        });
        const res = await GET(req);
        assert.equal(res.status, 200);
        const json = await res.json();
        assert.equal(json.ok, true);
        assert.equal(json.expiredFadvPackagesRemoved, 2);
        assert.equal(json.expiredSystemLessonsMarked, 2);
        assert.equal(json.remindersCreated, 0);
        assert.equal(json.remindersSkipped, 0);
        assert.equal(json.emailsSent, 0);
        assert.equal(json.driversRestricted, 0);
        assert.equal(json.documentExpiryErrors, 0);
        assert.deepEqual(removedPaths, ['app-a/expired-1.zip', 'app-a/expired-2.zip']);
        assert.equal(auditPayloads.length, 1);
        assert.equal(
          (auditPayloads[0].metadata as Record<string, unknown>).expiredFadvPackagesRemoved,
          2
        );
        assert.equal(
          (auditPayloads[0].metadata as Record<string, unknown>).expiredSystemLessonsMarked,
          2
        );
        assert.equal(
          (auditPayloads[0].metadata as Record<string, unknown>).remindersCreated,
          0
        );
        assert.equal(
          (auditPayloads[0].metadata as Record<string, unknown>).driversRestricted,
          0
        );
      }
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('/api/cron/maintenance treats 401/403/429 social links as blocked warning, not failure or verified ok', async () => {
  const socialUpdates: Array<{ id: string; last_check_status: string }> = [];
  const auditPayloads: Record<string, unknown>[] = [];

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    );
    const method = (init?.method || 'GET').toUpperCase();

    if (url.origin === 'https://example.com') {
      if (url.pathname === '/ok') return new Response('OK', { status: 200 });
      if (url.pathname === '/blocked-403') return new Response('Forbidden', { status: 403 });
      if (url.pathname === '/blocked-429') return new Response('Rate limited', { status: 429 });
      if (url.pathname === '/missing-404') return new Response('Not found', { status: 404 });
      throw new Error('Network failure');
    }

    if (url.pathname === '/rest/v1/social_links' && method === 'GET') {
      return new Response(
        JSON.stringify([
          { id: 'soc-ok', url: 'https://example.com/ok' },
          { id: 'soc-403', url: 'https://example.com/blocked-403' },
          { id: 'soc-429', url: 'https://example.com/blocked-429' },
          { id: 'soc-404', url: 'https://example.com/missing-404' },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/social_links' && method === 'PATCH') {
      const id = url.searchParams.get('id')?.replace(/^eq\./, '') || '';
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      socialUpdates.push({ id, last_check_status: String(body.last_check_status) });
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (
      (url.pathname === '/rest/v1/profiles' || url.pathname === '/rest/v1/safety_meetings') &&
      method === 'GET'
    ) {
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (url.pathname === '/rest/v1/storage/v1/object/list/fadv-packages' || url.pathname === '/storage/v1/object/list/fadv-packages') {
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (url.pathname === '/rest/v1/system_lesson_progress' && method === 'PATCH') {
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (url.pathname === '/rest/v1/audit_log' && method === 'POST') {
      auditPayloads.push(typeof init?.body === 'string' ? JSON.parse(init.body) : {});
      return new Response(JSON.stringify({ id: '1' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (
      (url.pathname === '/rest/v1/settings' ||
        url.pathname === '/rest/v1/document_types' ||
        url.pathname === '/rest/v1/drivers' ||
        url.pathname === '/rest/v1/driver_documents' ||
        url.pathname === '/rest/v1/document_reminders' ||
        url.pathname === '/rest/v1/driver_release_gates') &&
      method === 'GET'
    ) {
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    throw new Error(`Unexpected fetch in maintenance blocked test: ${method} ${url.toString()}`);
  }) as typeof fetch;

  try {
    await withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
        SUPABASE_SECRET_KEY: 'sb_secret_test_key_1234567890',
        CRON_SECRET: 'cron_secret_at_least_16_chars',
      },
      async () => {
        const req = new NextRequest('https://staging.52logistics.test/api/cron/maintenance', {
          method: 'POST',
          headers: { authorization: 'Bearer cron_secret_at_least_16_chars' },
        });
        const res = await POST(req);
        assert.equal(res.status, 200);
        const json = await res.json();
        assert.equal(json.ok, true);
        assert.equal(json.socialLinksChecked, 4);
        assert.equal(json.socialLinksWarned, 2);
        assert.equal(json.socialLinksFailed, 1);

        assert.deepEqual(socialUpdates, [
          { id: 'soc-ok', last_check_status: 'ok' },
          { id: 'soc-403', last_check_status: 'blocked' },
          { id: 'soc-429', last_check_status: 'blocked' },
          { id: 'soc-404', last_check_status: 'http_404' },
        ]);

        const meta = (auditPayloads[0]?.metadata || {}) as Record<string, unknown>;
        assert.equal(meta.socialLinksWarned, 2);
        assert.equal(meta.socialLinksFailed, 1);
      }
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('/api/cron/maintenance isolates document expiry failures without failing the route', async () => {
  const auditPayloads: Record<string, unknown>[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    );
    const method = (init?.method || 'GET').toUpperCase();

    if (
      (url.pathname === '/rest/v1/profiles' ||
        url.pathname === '/rest/v1/safety_meetings' ||
        url.pathname === '/rest/v1/social_links') &&
      method === 'GET'
    ) {
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.pathname === '/storage/v1/object/list/fadv-packages' && method === 'POST') {
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.pathname === '/rest/v1/system_lesson_progress' && method === 'PATCH') {
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (
      url.pathname === '/rest/v1/settings' ||
      url.pathname === '/rest/v1/document_types' ||
      url.pathname === '/rest/v1/drivers' ||
      url.pathname === '/rest/v1/driver_documents' ||
      url.pathname === '/rest/v1/document_reminders' ||
      url.pathname === '/rest/v1/driver_release_gates'
    ) {
      return new Response(JSON.stringify({ message: 'Simulated outage' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.pathname === '/rest/v1/audit_log' && method === 'POST') {
      auditPayloads.push(typeof init?.body === 'string' ? JSON.parse(init.body) : {});
      return new Response(JSON.stringify({ id: '1' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    throw new Error(`Unexpected fetch in maintenance failure test: ${method} ${url.toString()}`);
  }) as typeof fetch;

  const origConsoleError = console.error;
  console.error = () => {};
  try {
    await withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
        SUPABASE_SECRET_KEY: 'sb_secret_test_key_1234567890',
        CRON_SECRET: 'cron_secret_at_least_16_chars',
      },
      async () => {
        const req = new NextRequest('https://staging.52logistics.test/api/cron/maintenance', {
          method: 'POST',
          headers: { authorization: 'Bearer cron_secret_at_least_16_chars' },
        });
        const res = await POST(req);
        assert.equal(res.status, 200);
        const json = await res.json();
        assert.equal(json.ok, true);
        assert.equal(json.documentExpiryErrors, 1);
        assert.equal(
          (auditPayloads[0]?.metadata as Record<string, unknown>).documentExpiryErrors,
          1
        );
      }
    );
  } finally {
    globalThis.fetch = origFetch;
    console.error = origConsoleError;
  }
});
