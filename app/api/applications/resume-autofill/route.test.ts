import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { ALLOWED_RESUME_SUGGESTION_KEYS } from '@/lib/recruiting/resume-extract';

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

async function buildFakeResumePdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  const lines = [
    'Jordan M. Alvarez',
    '123 Maple Ave, Harrisburg, PA 17101',
    'Mobile: (717) 555-0148',
    'CDL Class A driver with 7 years of tractor-trailer experience.',
    'Endorsements: Doubles/Triples, Tanker',
    'Work History',
    'Keystone Freight Lines LLC - Linehaul Driver',
    '02/2021 - Present',
  ];
  let y = 740;
  for (const line of lines) {
    page.drawText(line, { x: 48, y, size: 11, font });
    y -= 16;
  }
  return Buffer.from(await doc.save());
}

async function buildEmptyPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]);
  return Buffer.from(await doc.save());
}

const VALID_TOKEN = 'fake_session_token_abcdefghijklmnopqrstuvwxyz_123456';
const APP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const STORAGE_PATH = 'applications/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/resume/secret-resume.pdf';

async function runAutofillRequest(params: {
  token?: string;
  autofillEnabled?: boolean | null;
  omitAutofillSetting?: boolean;
  denyIpLimit?: boolean;
  denyAppLimit?: boolean;
  tokenRow?: {
    id: string;
    application_id: string;
    expires_at: string;
    revoked_at: string | null;
  } | null;
  resumeFile?: {
    id: string;
    storage_path: string;
    mime_type: string;
    uploaded_at: string;
  } | null;
  fileBytes?: Buffer;
  failDownload?: boolean;
}) {
  const auditInserts: Record<string, unknown>[] = [];
  const rateLimitCalls: Array<{ p_key: string; p_max: number; p_window_seconds: number }> = [];
  const capturedLogs: string[] = [];

  const origConsole = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
  };
  const capture = (...args: unknown[]) => {
    capturedLogs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  };
  console.log = capture;
  console.info = capture;
  console.warn = capture;
  console.error = capture;

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    );
    const method = (init?.method || 'GET').toUpperCase();

    if (url.pathname === '/rest/v1/settings' && method === 'GET') {
      const rows = params.omitAutofillSetting
        ? []
        : [
            {
              key: 'resume_autofill_enabled',
              value: { enabled: params.autofillEnabled ?? true },
              verified: true,
            },
          ];
      return new Response(JSON.stringify(rows), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/content_blocks' && method === 'GET') {
      return new Response(JSON.stringify(null), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/rpc/check_rate_limit') {
      const reqBody = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      rateLimitCalls.push(reqBody);
      const key = String(reqBody.p_key || '');
      if (key.startsWith('autofill_ip:') && params.denyIpLimit) {
        return new Response('false', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (key.startsWith('autofill_app:') && params.denyAppLimit) {
        return new Response('false', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (url.pathname === '/rest/v1/resume_tokens' && method === 'GET') {
      const row =
        params.tokenRow === undefined
          ? {
              id: '11111111-1111-4111-8111-111111111111',
              application_id: APP_ID,
              expires_at: new Date(Date.now() + 86_400_000).toISOString(),
              revoked_at: null,
            }
          : params.tokenRow;
      return new Response(JSON.stringify(row), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/application_files' && method === 'GET') {
      const file =
        params.resumeFile === undefined
          ? {
              id: '22222222-2222-4222-8222-222222222222',
              storage_path: STORAGE_PATH,
              mime_type: 'application/pdf',
              uploaded_at: new Date().toISOString(),
            }
          : params.resumeFile;
      return new Response(JSON.stringify(file), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname.startsWith('/storage/v1/object/')) {
      if (params.failDownload || !params.fileBytes) {
        return new Response(JSON.stringify({ message: 'Object not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(new Uint8Array(params.fileBytes), {
        status: 200,
        headers: { 'Content-Type': 'application/pdf' },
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
      },
      async () => {
        const request = new NextRequest(
          'https://staging.52logistics.test/api/applications/resume-autofill',
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-forwarded-for': '203.0.113.55',
            },
            body: JSON.stringify({
              token: params.token ?? VALID_TOKEN,
              purpose: 'resume',
            }),
          }
        );
        response = await POST(request);
      }
    );

    return { response, auditInserts, rateLimitCalls, capturedLogs };
  } finally {
    globalThis.fetch = origFetch;
    console.log = origConsole.log;
    console.info = origConsole.info;
    console.warn = origConsole.warn;
    console.error = origConsole.error;
  }
}

test('POST /resume-autofill returns 404 when resume_autofill_enabled setting is off or missing', async () => {
  const disabled = await runAutofillRequest({ autofillEnabled: false });
  assert.equal(disabled.response.status, 404);
  assert.equal(disabled.response.headers.get('cache-control'), 'no-store');

  const omitted = await runAutofillRequest({ omitAutofillSetting: true });
  assert.equal(omitted.response.status, 404);
});

test('POST /resume-autofill returns 401 when token is wrong, revoked, or expired', async () => {
  const missingToken = await runAutofillRequest({ tokenRow: null });
  assert.equal(missingToken.response.status, 401);
  assert.deepEqual(await missingToken.response.json(), {
    error: 'Upload session is invalid or expired.',
  });

  const revoked = await runAutofillRequest({
    tokenRow: {
      id: '111',
      application_id: APP_ID,
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      revoked_at: new Date().toISOString(),
    },
  });
  assert.equal(revoked.response.status, 401);

  const expired = await runAutofillRequest({
    tokenRow: {
      id: '111',
      application_id: APP_ID,
      expires_at: new Date(Date.now() - 10_000).toISOString(),
      revoked_at: null,
    },
  });
  assert.equal(expired.response.status, 401);
});

test('POST /resume-autofill returns 409 when application has no uploaded résumé', async () => {
  const res = await runAutofillRequest({ resumeFile: null });
  assert.equal(res.response.status, 409);
  assert.deepEqual(await res.response.json(), { error: 'Upload your résumé first.' });
  assert.equal(res.response.headers.get('cache-control'), 'no-store');
});

test('POST /resume-autofill enforces 429 rate limits for both IP (20/hr) and application ID (5/hr)', async () => {
  const ipLimited = await runAutofillRequest({ denyIpLimit: true });
  assert.equal(ipLimited.response.status, 429);
  assert.equal(ipLimited.rateLimitCalls[0].p_max, 20);
  assert.equal(ipLimited.rateLimitCalls[0].p_window_seconds, 3600);

  const appLimited = await runAutofillRequest({ denyAppLimit: true });
  assert.equal(appLimited.response.status, 429);
  const appCall = appLimited.rateLimitCalls.find((c) => c.p_key === `autofill_app:${APP_ID}`);
  assert.ok(appCall);
  assert.equal(appCall.p_max, 5);
  assert.equal(appCall.p_window_seconds, 3600);
});

test('POST /resume-autofill extracts suggestions from PDF, returns Cache-Control no-store, audits counts only, and logs no PII/tokens/paths', async () => {
  const pdfBytes = await buildFakeResumePdf();
  const res = await runAutofillRequest({ fileBytes: pdfBytes });

  assert.equal(res.response.status, 200);
  assert.equal(res.response.headers.get('cache-control'), 'no-store');

  const body = await res.response.json();
  assert.equal(body.ok, true);
  assert.ok(body.counts.fieldsFound >= 7);
  assert.equal(body.counts.employersFound, 1);

  const allowedSet = new Set<string>(ALLOWED_RESUME_SUGGESTION_KEYS);
  for (const key of Object.keys(body.suggestions)) {
    assert.ok(allowedSet.has(key));
  }
  assert.equal(body.suggestions.legalName.value, 'Jordan M. Alvarez');
  assert.equal(body.suggestions.state.value, 'PA');
  assert.equal(body.suggestions.employers.value[0].employerName, 'Keystone Freight Lines LLC');

  // Audit contains ONLY counts + outcome
  assert.equal(res.auditInserts.length, 1);
  assert.equal(res.auditInserts[0].action, 'resume_autofill_run');
  assert.equal(res.auditInserts[0].entity_id, APP_ID);
  assert.deepEqual(res.auditInserts[0].metadata, {
    outcome: 'success',
    fieldsFound: body.counts.fieldsFound,
    employersFound: 1,
  });

  // Zero sensitive strings in logs or audit metadata
  const combinedLogs = res.capturedLogs.join('\n');
  const combinedAudit = JSON.stringify(res.auditInserts[0]);
  for (const sensitive of [
    'Jordan',
    'Alvarez',
    '717',
    '555-0148',
    '123 Maple Ave',
    'Harrisburg',
    'Keystone Freight',
    VALID_TOKEN,
    STORAGE_PATH,
    'secret-resume.pdf',
  ]) {
    assert.equal(combinedLogs.includes(sensitive), false, `Log leaked sensitive text: ${sensitive}`);
    assert.equal(combinedAudit.includes(sensitive), false, `Audit leaked sensitive text: ${sensitive}`);
  }
});

test('POST /resume-autofill returns 200 friendly failure message for image-only PDF with zero counts in audit', async () => {
  const emptyPdf = await buildEmptyPdf();
  const res = await runAutofillRequest({ fileBytes: emptyPdf });

  assert.equal(res.response.status, 200);
  assert.equal(res.response.headers.get('cache-control'), 'no-store');
  const body = await res.response.json();
  assert.equal(body.ok, false);
  assert.equal(body.reason, 'no_text');
  assert.ok(String(body.message).includes('scanned image with no selectable text'));

  assert.equal(res.auditInserts.length, 1);
  assert.deepEqual(res.auditInserts[0].metadata, {
    outcome: 'no_text',
    fieldsFound: 0,
    employersFound: 0,
  });
});
