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

const { GET: getDocuments } = await import('./route');
const { POST: postUploadUrl } = await import('./upload-url/route');
const { POST: postConfirm } = await import('./confirm/route');
const { GET: getDocumentFile } = await import('./[id]/file/route');
const { PATCH: patchAdminDriver } = await import('../../admin/drivers/route');
const { addCalendarDays, todayInEastern } = await import('@/lib/compliance/documents');
const { getUploadTokenSecret } = await import('@/lib/compliance/documents-server');

const T170_ID = 'aaaa1170-1111-4111-8111-111111111170';
const DRIVER_1_ID = '11110001-1111-4111-8111-111111111101';
const DRIVER_2_ID = '11110002-1111-4111-8111-111111111102';
const ADMIN_AUTHZ_ID = '11110003-1111-4111-8111-111111111103';
const ADMIN_NO_AUTHZ_ID = '11110004-1111-4111-8111-111111111104';
const RECRUITER_ID = '11110005-1111-4111-8111-111111111105';

const TYPE_CDL_ID = '22220001-2222-4222-8222-222222222201';
const TYPE_FLEX_ID = '22220002-2222-4222-8222-222222222202';
const TYPE_OPTIONAL_ID = '22220003-2222-4222-8222-222222222203';

const VALID_PDF_BYTES = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<<>>\n%%EOF\n',
  'utf8'
);

const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
  0xde, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
  0x44, 0xae, 0x42, 0x60, 0x82,
]);

const FAKE_EXE_BYTES = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);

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

function buildFakeSessionCookieValue(userId: string, email: string) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub: userId, email, aal: 'aal2', exp: Math.floor(Date.now() / 1000) + 3600 })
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

function createHarnessState() {
  return {
    rateLimitAllowed: true,
    profiles: {
      [DRIVER_1_ID]: {
        id: DRIVER_1_ID,
        email: 'driver1@example.test',
        full_name: 'Throwaway Driver One',
        preferred_name: 'Driver One',
        role: 'driver',
        account_status: 'active',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: false,
      },
      [DRIVER_2_ID]: {
        id: DRIVER_2_ID,
        email: 'driver2@example.test',
        full_name: 'Throwaway Driver Two',
        preferred_name: 'Driver Two',
        role: 'driver',
        account_status: 'active',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: false,
      },
      [ADMIN_AUTHZ_ID]: {
        id: ADMIN_AUTHZ_ID,
        email: 'admin-authz@example.test',
        full_name: 'Throwaway Authz Admin',
        preferred_name: 'Authz Admin',
        role: 'admin',
        account_status: 'active',
        authorized_management: true,
        expires_at: null,
        mfa_enrolled: true,
      },
      [ADMIN_NO_AUTHZ_ID]: {
        id: ADMIN_NO_AUTHZ_ID,
        email: 'admin-basic@example.test',
        full_name: 'Throwaway Basic Admin',
        preferred_name: 'Basic Admin',
        role: 'admin',
        account_status: 'active',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: true,
      },
      [RECRUITER_ID]: {
        id: RECRUITER_ID,
        email: 'recruiter@example.test',
        full_name: 'Throwaway Recruiter',
        preferred_name: 'Recruiter',
        role: 'recruiter',
        account_status: 'active',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: true,
      },
    } as Record<string, Record<string, unknown>>,
    drivers: {
      [DRIVER_1_ID]: {
        id: DRIVER_1_ID,
        employee_code: 'D001',
        terminal: 'Terminal 170',
        terminal_id: T170_ID,
        is_flex: false,
        terminals: { id: T170_ID, code: '170', name: 'Terminal 170', is_active: true },
        hire_date: null,
        portal_invited_at: null,
        portal_activated_at: null,
        disabled_at: null,
        emergency_contact: {},
      },
      [DRIVER_2_ID]: {
        id: DRIVER_2_ID,
        employee_code: 'D002',
        terminal: 'Terminal not assigned yet',
        terminal_id: null,
        is_flex: true,
        terminals: null,
        hire_date: null,
        portal_invited_at: null,
        portal_activated_at: null,
        disabled_at: null,
        emergency_contact: {},
      },
    } as Record<string, Record<string, unknown>>,
    terminals: {
      [T170_ID]: { id: T170_ID, code: '170', name: 'Terminal 170', is_active: true },
    } as Record<string, Record<string, unknown>>,
    documentTypes: [
      {
        id: TYPE_CDL_ID,
        key: 'cdl_front',
        name: 'CDL (Front)',
        category: 'cdl',
        description: 'Front of your CDL.',
        requires_issue_date: true,
        requires_expiry: true,
        mandatory_qualification: true,
        active: true,
        sort_order: 1,
      },
      {
        id: TYPE_FLEX_ID,
        key: 'flex_route_ack',
        name: 'Flex Multi-Terminal Ack',
        category: 'certification',
        description: 'Required for Flex drivers.',
        requires_issue_date: false,
        requires_expiry: false,
        mandatory_qualification: false,
        active: true,
        sort_order: 2,
      },
      {
        id: TYPE_OPTIONAL_ID,
        key: 'optional_cert',
        name: 'Optional Training',
        category: 'other',
        description: 'Optional certificate.',
        requires_issue_date: false,
        requires_expiry: false,
        mandatory_qualification: false,
        active: true,
        sort_order: 3,
      },
    ],
    requirements: [
      {
        id: '33330001-3333-4333-8333-333333333301',
        document_type_id: TYPE_CDL_ID,
        scope: 'all',
        terminal_id: null,
        driver_id: null,
        active: true,
      },
      {
        id: '33330002-3333-4333-8333-333333333302',
        document_type_id: TYPE_FLEX_ID,
        scope: 'flex',
        terminal_id: null,
        driver_id: null,
        active: true,
      },
    ],
    driverDocuments: [] as Array<Record<string, unknown>>,
    settings: {
      document_reminder_intervals: { days: [90, 60, 30, 15, 7, 1, 0] },
    } as Record<string, unknown>,
    storageObjects: new Map<string, { bytes: Buffer; mimeType: string }>(),
    deletedStoragePaths: [] as string[],
    auditLogs: [] as Array<Record<string, unknown>>,
  };
}

function installFetchMock(state: ReturnType<typeof createHarnessState>) {
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(urlStr);
    const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const headers = new Headers(init?.headers);
    const authHeader = headers.get('authorization') || '';

    let actorId: string | null = null;
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      const parts = token.split('.');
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
      if (!actorId || !state.profiles[actorId]) {
        return new Response(JSON.stringify({ message: 'Invalid JWT' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const p = state.profiles[actorId];
      return new Response(
        JSON.stringify({ id: actorId, email: p.email, aud: 'authenticated', role: 'authenticated' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/auth/v1/factors') {
      if (actorId && state.profiles[actorId]?.mfa_enrolled) {
        return new Response(JSON.stringify([{ id: 'factor-1', status: 'verified', factor_type: 'totp' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/rpc/check_rate_limit') {
      return new Response(JSON.stringify(state.rateLimitAllowed), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/profiles' && method === 'GET') {
      const eqId = url.searchParams.get('id')?.replace(/^eq\./, '') || actorId || '';
      const row = state.profiles[eqId] ?? null;
      const accept = headers.get('accept') || '';
      return new Response(
        accept.includes('vnd.pgrst.object') ? JSON.stringify(row) : JSON.stringify(row ? [row] : []),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/terminals' && method === 'GET') {
      const eqId = url.searchParams.get('id')?.replace(/^eq\./, '') || '';
      const row = state.terminals[eqId] ?? null;
      const accept = headers.get('accept') || '';
      return new Response(
        accept.includes('vnd.pgrst.object') ? JSON.stringify(row) : JSON.stringify(row ? [row] : []),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/drivers') {
      const eqId = url.searchParams.get('id')?.replace(/^eq\./, '') || '';
      if (method === 'GET') {
        const driverRow = state.drivers[eqId] ?? null;
        const enriched = driverRow
          ? {
              ...driverRow,
              profiles: state.profiles[eqId] ?? null,
            }
          : null;
        const accept = headers.get('accept') || '';
        return new Response(
          accept.includes('vnd.pgrst.object')
            ? JSON.stringify(enriched)
            : JSON.stringify(enriched ? [enriched] : []),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (method === 'PATCH') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        if (state.drivers[eqId]) {
          Object.assign(state.drivers[eqId], body);
        }
        return new Response(JSON.stringify([state.drivers[eqId]]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    if (url.pathname === '/rest/v1/document_types' && method === 'GET') {
      const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
      const eqKey = url.searchParams.get('key')?.replace(/^eq\./, '');
      let rows = [...state.documentTypes];
      if (eqId) rows = rows.filter((t) => t.id === eqId);
      if (eqKey) rows = rows.filter((t) => t.key === eqKey);
      const accept = headers.get('accept') || '';
      return new Response(
        accept.includes('vnd.pgrst.object') ? JSON.stringify(rows[0] ?? null) : JSON.stringify(rows),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/document_requirements' && method === 'GET') {
      return new Response(JSON.stringify(state.requirements), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/settings' && method === 'GET') {
      const eqKey = url.searchParams.get('key')?.replace(/^eq\./, '') || '';
      const row = eqKey in state.settings ? { value: state.settings[eqKey] } : null;
      const accept = headers.get('accept') || '';
      return new Response(
        accept.includes('vnd.pgrst.object') ? JSON.stringify(row) : JSON.stringify(row ? [row] : []),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/driver_documents') {
      if (method === 'GET') {
        const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
        const eqDriver = url.searchParams.get('driver_id')?.replace(/^eq\./, '');
        const eqType = url.searchParams.get('document_type_id')?.replace(/^eq\./, '');
        const eqStatus = url.searchParams.get('status')?.replace(/^eq\./, '');
        const eqStoragePath = url.searchParams.get('storage_path')?.replace(/^eq\./, '');

        let rows: Array<Record<string, unknown>> = state.driverDocuments.map((row) => {
          const dt = state.documentTypes.find((t) => t.id === row.document_type_id);
          return {
            ...row,
            document_types: dt ? { key: dt.key } : null,
          };
        });
        if (eqId && !url.searchParams.get('id')?.startsWith('neq.')) {
          rows = rows.filter((r) => r.id === eqId);
        }
        if (eqDriver) rows = rows.filter((r) => r.driver_id === eqDriver);
        if (eqType) rows = rows.filter((r) => r.document_type_id === eqType);
        if (eqStatus) rows = rows.filter((r) => r.status === eqStatus);
        if (eqStoragePath) rows = rows.filter((r) => r.storage_path === eqStoragePath);
        rows.sort((a, b) => Number(b.version) - Number(a.version));

        const limit = url.searchParams.get('limit');
        if (limit) rows = rows.slice(0, Number(limit));

        const accept = headers.get('accept') || '';
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(rows[0] ?? null) : JSON.stringify(rows),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (method === 'POST') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const item = Array.isArray(body) ? body[0] : body;
        if (
          item.storage_path &&
          state.driverDocuments.some((r) => r.storage_path === item.storage_path)
        ) {
          return new Response(
            JSON.stringify({
              code: '23505',
              message:
                'duplicate key value violates unique constraint "uq_driver_documents_storage_path"',
            }),
            { status: 409, headers: { 'Content-Type': 'application/json' } }
          );
        }
        const existingVersions = state.driverDocuments
          .filter(
            (r) => r.driver_id === item.driver_id && r.document_type_id === item.document_type_id
          )
          .map((r) => Number(r.version) || 0);
        const nextVersion = (existingVersions.length > 0 ? Math.max(...existingVersions) : 0) + 1;
        const created = {
          id: `44440000-4444-4444-8444-${String(state.driverDocuments.length + 1).padStart(12, '0')}`,
          ...item,
          version: nextVersion,
          uploaded_at: new Date().toISOString(),
          reviewed_by: null,
          reviewed_at: null,
          rejection_reason: null,
        };
        state.driverDocuments.push(created);
        const accept = headers.get('accept') || '';
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(created) : JSON.stringify([created]),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    if (url.pathname === '/rest/v1/audit_log' && method === 'POST') {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      const items = Array.isArray(body) ? body : [body];
      state.auditLogs.push(...items);
      return new Response(JSON.stringify(items), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname.startsWith('/storage/v1/object/upload/sign/driver-documents/') && method === 'POST') {
      const storagePath = decodeURIComponent(
        url.pathname.replace('/storage/v1/object/upload/sign/driver-documents/', '')
      );
      return new Response(
        JSON.stringify({
          url: `/object/upload/sign/driver-documents/${storagePath}?token=test-upload-token`,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname.startsWith('/storage/v1/object/driver-documents/') && method === 'GET') {
      const storagePath = decodeURIComponent(
        url.pathname.replace('/storage/v1/object/driver-documents/', '')
      );
      const stored = state.storageObjects.get(storagePath);
      if (!stored) {
        return new Response(JSON.stringify({ error: 'Object not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(new Uint8Array(stored.bytes), {
        status: 200,
        headers: { 'Content-Type': stored.mimeType },
      });
    }

    if (url.pathname === '/storage/v1/object/driver-documents' && method === 'DELETE') {
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as { prefixes?: string[] }) : {};
      if (Array.isArray(body.prefixes)) {
        for (const path of body.prefixes) {
          state.deletedStoragePaths.push(path);
          state.storageObjects.delete(path);
        }
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    throw new Error(`Unexpected fetch in documents test: ${method} ${url.toString()}`);
  }) as typeof fetch;

  return () => {
    globalThis.fetch = origFetch;
  };
}

async function runApi(
  routePath: string,
  method: string,
  urlStr: string,
  actor: { userId: string; email: string } | null,
  body: unknown,
  handler: (req: InstanceType<typeof NextRequest>) => Promise<Response>,
  envOverrides: Record<string, string | undefined> = {}
) {
  let response!: Response;
  await withEnv(
    {
      NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
      SUPABASE_SECRET_KEY: 'sb_secret_test_key_1234567890',
      CRON_SECRET: 'cron_secret_test_key_1234567890',
      DOCUMENT_UPLOAD_SECRET: 'test-document-upload-secret-at-least-32-chars',
      APP_ENV: 'staging',
      ...envOverrides,
    },
    async () => {
      const headers = new Headers();
      if (actor) {
        headers.set(
          'cookie',
          `sb-projref-auth-token=${buildFakeSessionCookieValue(actor.userId, actor.email)}`
        );
      }
      if (body !== undefined) {
        headers.set('content-type', 'application/json');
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

test('portal documents routes enforce auth (401) and driver-only role (403)', async () => {
  const state = createHarnessState();
  const restore = installFetchMock(state);
  try {
    // Unauthenticated
    const unauthGet = await runApi(
      '/api/portal/documents',
      'GET',
      'https://staging.52logistics.test/api/portal/documents',
      null,
      undefined,
      () => getDocuments()
    );
    assert.equal(unauthGet.status, 401);

    const unauthUploadUrl = await runApi(
      '/api/portal/documents/upload-url',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/upload-url',
      null,
      { documentTypeKey: 'cdl_front', filename: 'cdl.pdf', mimeType: 'application/pdf', byteSize: 512 },
      (req) => postUploadUrl(req)
    );
    assert.equal(unauthUploadUrl.status, 401);

    // Non-driver roles refused
    for (const actor of [
      { userId: ADMIN_AUTHZ_ID, email: 'admin-authz@example.test' },
      { userId: RECRUITER_ID, email: 'recruiter@example.test' },
    ]) {
      const forbiddenGet = await runApi(
        '/api/portal/documents',
        'GET',
        'https://staging.52logistics.test/api/portal/documents',
        actor,
        undefined,
        () => getDocuments()
      );
      assert.equal(forbiddenGet.status, 403);

      const forbiddenUpload = await runApi(
        '/api/portal/documents/upload-url',
        'POST',
        'https://staging.52logistics.test/api/portal/documents/upload-url',
        actor,
        { documentTypeKey: 'cdl_front', filename: 'cdl.pdf', mimeType: 'application/pdf', byteSize: 512 },
        (req) => postUploadUrl(req)
      );
      assert.equal(forbiddenUpload.status, 403);

      const forbiddenConfirm = await runApi(
        '/api/portal/documents/confirm',
        'POST',
        'https://staging.52logistics.test/api/portal/documents/confirm',
        actor,
        { uploadId: 'invalid.token', documentTypeKey: 'cdl_front' },
        (req) => postConfirm(req)
      );
      assert.equal(forbiddenConfirm.status, 403);
    }
  } finally {
    restore();
  }
});

test('upload-url validates MIME, HEIC fallback, 10 MB limit, and rate limiting', async () => {
  const state = createHarnessState();
  const restore = installFetchMock(state);
  try {
    const driver = { userId: DRIVER_1_ID, email: 'driver1@example.test' };

    // Rejects unsupported .docx
    const badMimeRes = await runApi(
      '/api/portal/documents/upload-url',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/upload-url',
      driver,
      {
        documentTypeKey: 'cdl_front',
        filename: 'license.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        byteSize: 2048,
      },
      (req) => postUploadUrl(req)
    );
    assert.equal(badMimeRes.status, 400);

    // Rejects > 10 MB
    const bigFileRes = await runApi(
      '/api/portal/documents/upload-url',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/upload-url',
      driver,
      {
        documentTypeKey: 'cdl_front',
        filename: 'scan.pdf',
        mimeType: 'application/pdf',
        byteSize: 10 * 1024 * 1024 + 1,
      },
      (req) => postUploadUrl(req)
    );
    assert.equal(bigFileRes.status, 400);

    // Accepts HEIC even when mobile browser sends application/octet-stream
    const heicRes = await runApi(
      '/api/portal/documents/upload-url',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/upload-url',
      driver,
      {
        documentTypeKey: 'cdl_front',
        filename: 'IMG_1029.HEIC',
        mimeType: 'application/octet-stream',
        byteSize: 4096,
      },
      (req) => postUploadUrl(req)
    );
    assert.equal(heicRes.status, 200);
    const heicBody = await heicRes.json();
    assert.equal(heicBody.resolvedMimeType, 'image/heic');
    assert.ok(heicBody.storagePath.startsWith(`drivers/${DRIVER_1_ID}/`));

    // Enforces 429 when rate limited
    state.rateLimitAllowed = false;
    const rateRes = await runApi(
      '/api/portal/documents/upload-url',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/upload-url',
      driver,
      {
        documentTypeKey: 'cdl_front',
        filename: 'scan.pdf',
        mimeType: 'application/pdf',
        byteSize: 2048,
      },
      (req) => postUploadUrl(req)
    );
    assert.equal(rateRes.status, 429);
  } finally {
    restore();
  }
});

test('confirm verifies signature & dates, removes orphans on failure, ignores review fields, handles replacements, and streams owner downloads', async () => {
  const state = createHarnessState();
  const restore = installFetchMock(state);
  try {
    const driver1 = { userId: DRIVER_1_ID, email: 'driver1@example.test' };
    const driver2 = { userId: DRIVER_2_ID, email: 'driver2@example.test' };
    const today = todayInEastern();

    // 1. Disguised EXE file fails magic-byte signature verification and deletes orphan storage object
    const badUploadRes = await runApi(
      '/api/portal/documents/upload-url',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/upload-url',
      driver1,
      {
        documentTypeKey: 'cdl_front',
        filename: 'fake-cdl.pdf',
        mimeType: 'application/pdf',
        byteSize: FAKE_EXE_BYTES.length,
      },
      (req) => postUploadUrl(req)
    );
    const badUpload = await badUploadRes.json();
    state.storageObjects.set(badUpload.storagePath, {
      bytes: FAKE_EXE_BYTES,
      mimeType: 'application/pdf',
    });

    const badConfirmRes = await runApi(
      '/api/portal/documents/confirm',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/confirm',
      driver1,
      {
        uploadId: badUpload.uploadId,
        documentTypeKey: 'cdl_front',
        expirationDate: addCalendarDays(today, 365),
      },
      (req) => postConfirm(req)
    );
    assert.equal(badConfirmRes.status, 400);
    assert.ok(state.deletedStoragePaths.includes(badUpload.storagePath));
    assert.equal(state.driverDocuments.length, 0);

    // 2. Date failure (> 30 days expired) deletes orphan storage object
    const expiredUploadRes = await runApi(
      '/api/portal/documents/upload-url',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/upload-url',
      driver1,
      {
        documentTypeKey: 'cdl_front',
        filename: 'old-cdl.pdf',
        mimeType: 'application/pdf',
        byteSize: VALID_PDF_BYTES.length,
      },
      (req) => postUploadUrl(req)
    );
    const expiredUpload = await expiredUploadRes.json();
    state.storageObjects.set(expiredUpload.storagePath, {
      bytes: VALID_PDF_BYTES,
      mimeType: 'application/pdf',
    });

    const expiredConfirmRes = await runApi(
      '/api/portal/documents/confirm',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/confirm',
      driver1,
      {
        uploadId: expiredUpload.uploadId,
        documentTypeKey: 'cdl_front',
        expirationDate: addCalendarDays(today, -45),
      },
      (req) => postConfirm(req)
    );
    assert.equal(expiredConfirmRes.status, 400);
    assert.ok(state.deletedStoragePaths.includes(expiredUpload.storagePath));

    // 3. Valid upload ignores forged status / reviewer fields and audits metadata cleanly
    const goodUploadRes = await runApi(
      '/api/portal/documents/upload-url',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/upload-url',
      driver1,
      {
        documentTypeKey: 'cdl_front',
        filename: 'driver1-cdl-secret-name.png',
        mimeType: 'image/png',
        byteSize: VALID_PNG_BYTES.length,
      },
      (req) => postUploadUrl(req)
    );
    const goodUpload = await goodUploadRes.json();
    state.storageObjects.set(goodUpload.storagePath, {
      bytes: VALID_PNG_BYTES,
      mimeType: 'image/png',
    });

    const v1Exp = addCalendarDays(today, 200);
    const goodConfirmRes = await runApi(
      '/api/portal/documents/confirm',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/confirm',
      driver1,
      {
        uploadId: goodUpload.uploadId,
        documentTypeKey: 'cdl_front',
        issueDate: addCalendarDays(today, -10),
        expirationDate: v1Exp,
        status: 'verified',
        reviewed_by: DRIVER_1_ID,
        rejection_reason: 'forged',
      },
      (req) => postConfirm(req)
    );
    assert.equal(goodConfirmRes.status, 201);
    const goodConfirmBody = await goodConfirmRes.json();
    assert.equal(goodConfirmBody.document.status, 'pending_review');
    assert.equal(goodConfirmBody.isReplacement, false);
    assert.equal(state.driverDocuments.length, 1);
    assert.equal(state.driverDocuments[0].status, 'pending_review');
    assert.equal(state.driverDocuments[0].reviewed_by, null);
    assert.equal(state.driverDocuments[0].uploaded_by, DRIVER_1_ID);

    const uploadAudit = state.auditLogs.find((a) => a.action === 'driver_document_uploaded');
    assert.ok(uploadAudit);
    assert.deepEqual(uploadAudit.metadata, { documentTypeKey: 'cdl_front', version: 1 });
    assert.equal(JSON.stringify(uploadAudit).includes('driver1-cdl-secret-name'), false);
    assert.equal(JSON.stringify(uploadAudit).includes(goodUpload.storagePath), false);

    // 4. Simulate management verifying v1, then driver uploads v2 replacement
    state.driverDocuments[0].status = 'verified';
    state.driverDocuments[0].reviewed_by = ADMIN_AUTHZ_ID;
    state.driverDocuments[0].reviewed_at = new Date().toISOString();

    const replUploadRes = await runApi(
      '/api/portal/documents/upload-url',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/upload-url',
      driver1,
      {
        documentTypeKey: 'cdl_front',
        filename: 'renewed-cdl.pdf',
        mimeType: 'application/pdf',
        byteSize: VALID_PDF_BYTES.length,
      },
      (req) => postUploadUrl(req)
    );
    const replUpload = await replUploadRes.json();
    state.storageObjects.set(replUpload.storagePath, {
      bytes: VALID_PDF_BYTES,
      mimeType: 'application/pdf',
    });

    const replConfirmRes = await runApi(
      '/api/portal/documents/confirm',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/confirm',
      driver1,
      {
        uploadId: replUpload.uploadId,
        documentTypeKey: 'cdl_front',
        issueDate: today,
        expirationDate: addCalendarDays(today, 400),
      },
      (req) => postConfirm(req)
    );
    assert.equal(replConfirmRes.status, 201);
    const replBody = await replConfirmRes.json();
    assert.equal(replBody.isReplacement, true);
    assert.equal(replBody.document.status, 'pending_review');
    assert.equal(replBody.document.version, 2);
    assert.match(replBody.message, /stays in force until management verifies/i);

    // GET /api/portal/documents shows existing verified v1 stays in force, no storage_path leaked
    const listRes = await runApi(
      '/api/portal/documents',
      'GET',
      'https://staging.52logistics.test/api/portal/documents',
      driver1,
      undefined,
      () => getDocuments()
    );
    assert.equal(listRes.status, 200);
    const listText = await listRes.text();
    assert.equal(listText.includes('storage_path'), false);
    assert.equal(listText.includes('drivers/'), false);
    const listData = JSON.parse(listText);
    const cdlItem = listData.items.find((i: { documentTypeKey: string }) => i.documentTypeKey === 'cdl_front');
    assert.ok(cdlItem);
    assert.equal(cdlItem.state, 'verified');
    assert.equal(cdlItem.hasPendingReplacement, true);
    assert.equal(cdlItem.effectiveDocumentId, state.driverDocuments[0].id);
    assert.equal(cdlItem.pendingDocumentId, state.driverDocuments[1].id);
    assert.equal(cdlItem.expirationDate, v1Exp);

    // Non-flex driver does NOT see flex requirement; flex driver DOES
    assert.equal(
      listData.items.some((i: { documentTypeKey: string }) => i.documentTypeKey === 'flex_route_ack'),
      false
    );
    const flexListRes = await runApi(
      '/api/portal/documents',
      'GET',
      'https://staging.52logistics.test/api/portal/documents',
      driver2,
      undefined,
      () => getDocuments()
    );
    assert.equal(flexListRes.status, 200);
    const flexListData = await flexListRes.json();
    assert.equal(
      flexListData.items.some((i: { documentTypeKey: string }) => i.documentTypeKey === 'flex_route_ack'),
      true
    );

    // 5. Owner can download any version directly with Cache-Control: no-store
    const v1Id = String(state.driverDocuments[0].id);
    const downloadOwnRes = await runApi(
      '/api/portal/documents/[id]/file',
      'GET',
      `https://staging.52logistics.test/api/portal/documents/${v1Id}/file`,
      driver1,
      undefined,
      (req) => getDocumentFile(req, { params: Promise.resolve({ id: v1Id }) })
    );
    assert.equal(downloadOwnRes.status, 200);
    assert.equal(downloadOwnRes.headers.get('cache-control'), 'no-store');
    assert.equal(downloadOwnRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(downloadOwnRes.headers.get('content-disposition') || '', /^attachment;/);
    const downloadedBytes = Buffer.from(await downloadOwnRes.arrayBuffer());
    assert.deepEqual(downloadedBytes, VALID_PNG_BYTES);

    const downloadAudit = state.auditLogs.find((a) => a.action === 'driver_document_downloaded_by_owner');
    assert.ok(downloadAudit);
    assert.equal(JSON.stringify(downloadAudit).includes(goodUpload.storagePath), false);

    // 6. Another driver receives 404 on owner download route
    const otherDriverRes = await runApi(
      '/api/portal/documents/[id]/file',
      'GET',
      `https://staging.52logistics.test/api/portal/documents/${v1Id}/file`,
      driver2,
      undefined,
      (req) => getDocumentFile(req, { params: Promise.resolve({ id: v1Id }) })
    );
    assert.equal(otherDriverRes.status, 404);
  } finally {
    restore();
  }
});

test('admin drivers PATCH enforces authorized_management for Flex marker, writes audit, and allows terminal + Flex without blocking', async () => {
  const state = createHarnessState();
  const restore = installFetchMock(state);
  try {
    // Non-admin role refused (403)
    const recruiterRes = await runApi(
      '/api/admin/drivers',
      'PATCH',
      'https://staging.52logistics.test/api/admin/drivers',
      { userId: RECRUITER_ID, email: 'recruiter@example.test' },
      { action: 'update_details', driverId: DRIVER_1_ID, terminalId: T170_ID, isFlex: true },
      (req) => patchAdminDriver(req)
    );
    assert.equal(recruiterRes.status, 403);
    assert.equal(state.drivers[DRIVER_1_ID].is_flex, false);

    // Admin without authorized_management refused (403) when attempting to toggle Flex
    const basicAdminRes = await runApi(
      '/api/admin/drivers',
      'PATCH',
      'https://staging.52logistics.test/api/admin/drivers',
      { userId: ADMIN_NO_AUTHZ_ID, email: 'admin-basic@example.test' },
      { action: 'update_details', driverId: DRIVER_1_ID, terminalId: T170_ID, isFlex: true },
      (req) => patchAdminDriver(req)
    );
    assert.equal(basicAdminRes.status, 403);
    assert.equal(state.drivers[DRIVER_1_ID].is_flex, false);

    // Authorized management active admin succeeds, writes is_flex + terminal_id together, and records audit event
    const authzAdminRes = await runApi(
      '/api/admin/drivers',
      'PATCH',
      'https://staging.52logistics.test/api/admin/drivers',
      { userId: ADMIN_AUTHZ_ID, email: 'admin-authz@example.test' },
      { action: 'update_details', driverId: DRIVER_1_ID, terminalId: T170_ID, isFlex: true },
      (req) => patchAdminDriver(req)
    );
    assert.equal(authzAdminRes.status, 200);
    assert.equal(state.drivers[DRIVER_1_ID].is_flex, true);
    assert.equal(state.drivers[DRIVER_1_ID].terminal_id, T170_ID);

    const flexAudit = state.auditLogs.find((a) => a.action === 'driver_flex_flag_changed');
    assert.ok(flexAudit);
    assert.equal(flexAudit.entity_id, DRIVER_1_ID);
    assert.deepEqual(flexAudit.metadata, {
      driverId: DRIVER_1_ID,
      isFlex: true,
    });
  } finally {
    restore();
  }
});

test('confirming the same uploadId twice is idempotent (one row, storage object preserved)', async () => {
  const state = createHarnessState();
  const restore = installFetchMock(state);
  try {
    const driver1 = { userId: DRIVER_1_ID, email: 'driver1@example.test' };
    const today = todayInEastern();

    const urlRes = await runApi(
      '/api/portal/documents/upload-url',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/upload-url',
      driver1,
      {
        documentTypeKey: 'cdl_front',
        filename: 'idempotent-cdl.pdf',
        mimeType: 'application/pdf',
        byteSize: VALID_PDF_BYTES.length,
      },
      (req) => postUploadUrl(req)
    );
    assert.equal(urlRes.status, 200);
    const uploadData = await urlRes.json();
    state.storageObjects.set(uploadData.storagePath, {
      bytes: VALID_PDF_BYTES,
      mimeType: 'application/pdf',
    });

    const expDate = addCalendarDays(today, 180);
    const firstConfirm = await runApi(
      '/api/portal/documents/confirm',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/confirm',
      driver1,
      {
        uploadId: uploadData.uploadId,
        documentTypeKey: 'cdl_front',
        issueDate: today,
        expirationDate: expDate,
      },
      (req) => postConfirm(req)
    );
    assert.equal(firstConfirm.status, 201);
    const firstBody = await firstConfirm.json();

    const secondConfirm = await runApi(
      '/api/portal/documents/confirm',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/confirm',
      driver1,
      {
        uploadId: uploadData.uploadId,
        documentTypeKey: 'cdl_front',
        issueDate: today,
        expirationDate: expDate,
      },
      (req) => postConfirm(req)
    );
    assert.equal(secondConfirm.status, 201);
    const secondBody = await secondConfirm.json();

    assert.deepEqual(secondBody, firstBody);
    assert.equal(state.driverDocuments.length, 1);
    assert.equal(state.storageObjects.has(uploadData.storagePath), true);
    assert.equal(state.deletedStoragePaths.includes(uploadData.storagePath), false);
    assert.equal(
      state.auditLogs.filter((a) => a.action === 'driver_document_uploaded').length,
      1
    );
  } finally {
    restore();
  }
});

test('upload-url and confirm require DOCUMENT_UPLOAD_SECRET (>= 32 chars) with no fallbacks and log without the secret value', async () => {
  const state = createHarnessState();
  const restore = installFetchMock(state);
  const origConsoleError = console.error;
  const loggedLines: string[] = [];
  console.error = (...args: unknown[]) => {
    loggedLines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  };

  try {
    const driver1 = { userId: DRIVER_1_ID, email: 'driver1@example.test' };

    // Direct helper check: ignores SUPABASE_SECRET_KEY / CRON_SECRET when DOCUMENT_UPLOAD_SECRET is unset
    await withEnv(
      {
        DOCUMENT_UPLOAD_SECRET: undefined,
        SUPABASE_SECRET_KEY: 'sb_secret_test_key_with_plenty_of_length_12345',
        CRON_SECRET: 'cron_secret_test_key_with_plenty_of_length_12345',
      },
      async () => {
        assert.equal(getUploadTokenSecret(), null);
      }
    );

    const missingUrlRes = await runApi(
      '/api/portal/documents/upload-url',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/upload-url',
      driver1,
      {
        documentTypeKey: 'cdl_front',
        filename: 'cdl.pdf',
        mimeType: 'application/pdf',
        byteSize: 512,
      },
      (req) => postUploadUrl(req),
      { DOCUMENT_UPLOAD_SECRET: undefined }
    );
    assert.equal(missingUrlRes.status, 503);
    assert.deepEqual(await missingUrlRes.json(), { error: 'Document upload is not configured.' });

    const shortSecret = 'short-secret-value-under-32';
    const shortConfirmRes = await runApi(
      '/api/portal/documents/confirm',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/confirm',
      driver1,
      {
        uploadId: 'some.fake.upload.id',
        documentTypeKey: 'cdl_front',
      },
      (req) => postConfirm(req),
      { DOCUMENT_UPLOAD_SECRET: shortSecret }
    );
    assert.equal(shortConfirmRes.status, 503);
    assert.deepEqual(await shortConfirmRes.json(), { error: 'Document upload is not configured.' });

    assert.ok(loggedLines.length >= 2);
    assert.equal(loggedLines.some((line) => line.includes(shortSecret)), false);
  } finally {
    console.error = origConsoleError;
    restore();
  }
});

test('confirm replay preserves storage object and returns original document even with invalid expiration date or deactivated type, while first-time invalid date deletes orphan', async () => {
  const state = createHarnessState();
  const restore = installFetchMock(state);
  try {
    const driver1 = { userId: DRIVER_1_ID, email: 'driver1@example.test' };
    const today = todayInEastern();

    // 1. First-time confirmation with an invalid expiration date still removes the orphan object
    const firstBadUrlRes = await runApi(
      '/api/portal/documents/upload-url',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/upload-url',
      driver1,
      {
        documentTypeKey: 'cdl_front',
        filename: 'first-bad-date.pdf',
        mimeType: 'application/pdf',
        byteSize: VALID_PDF_BYTES.length,
      },
      (req) => postUploadUrl(req)
    );
    assert.equal(firstBadUrlRes.status, 200);
    const firstBadUpload = await firstBadUrlRes.json();
    state.storageObjects.set(firstBadUpload.storagePath, {
      bytes: VALID_PDF_BYTES,
      mimeType: 'application/pdf',
    });

    const firstBadConfirmRes = await runApi(
      '/api/portal/documents/confirm',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/confirm',
      driver1,
      {
        uploadId: firstBadUpload.uploadId,
        documentTypeKey: 'cdl_front',
        expirationDate: addCalendarDays(today, -45),
      },
      (req) => postConfirm(req)
    );
    assert.equal(firstBadConfirmRes.status, 400);
    assert.ok(state.deletedStoragePaths.includes(firstBadUpload.storagePath));
    assert.equal(state.storageObjects.has(firstBadUpload.storagePath), false);
    assert.equal(state.driverDocuments.length, 0);

    // 2. Valid first-time confirmation creates one row
    const urlRes = await runApi(
      '/api/portal/documents/upload-url',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/upload-url',
      driver1,
      {
        documentTypeKey: 'cdl_front',
        filename: 'valid-cdl.pdf',
        mimeType: 'application/pdf',
        byteSize: VALID_PDF_BYTES.length,
      },
      (req) => postUploadUrl(req)
    );
    assert.equal(urlRes.status, 200);
    const validUpload = await urlRes.json();
    state.storageObjects.set(validUpload.storagePath, {
      bytes: VALID_PDF_BYTES,
      mimeType: 'application/pdf',
    });

    const validConfirmRes = await runApi(
      '/api/portal/documents/confirm',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/confirm',
      driver1,
      {
        uploadId: validUpload.uploadId,
        documentTypeKey: 'cdl_front',
        issueDate: today,
        expirationDate: addCalendarDays(today, 365),
      },
      (req) => postConfirm(req)
    );
    assert.equal(validConfirmRes.status, 201);
    const originalBody = await validConfirmRes.json();
    assert.equal(state.driverDocuments.length, 1);

    // 3. Replay with an invalid expiration date returns the original document and does NOT remove the object
    const badDateReplayRes = await runApi(
      '/api/portal/documents/confirm',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/confirm',
      driver1,
      {
        uploadId: validUpload.uploadId,
        documentTypeKey: 'cdl_front',
        expirationDate: addCalendarDays(today, -90),
      },
      (req) => postConfirm(req)
    );
    assert.equal(badDateReplayRes.status, 201);
    assert.deepEqual(await badDateReplayRes.json(), originalBody);
    assert.equal(state.driverDocuments.length, 1);
    assert.equal(state.storageObjects.has(validUpload.storagePath), true);
    assert.equal(state.deletedStoragePaths.includes(validUpload.storagePath), false);

    // 4. Replay after the document type is deactivated returns the original document and does NOT remove the object
    const cdlType = state.documentTypes.find((t) => t.id === TYPE_CDL_ID);
    assert.ok(cdlType);
    cdlType.active = false;

    const inactiveTypeReplayRes = await runApi(
      '/api/portal/documents/confirm',
      'POST',
      'https://staging.52logistics.test/api/portal/documents/confirm',
      driver1,
      {
        uploadId: validUpload.uploadId,
        documentTypeKey: 'cdl_front',
        issueDate: today,
        expirationDate: addCalendarDays(today, 365),
      },
      (req) => postConfirm(req)
    );
    assert.equal(inactiveTypeReplayRes.status, 201);
    assert.deepEqual(await inactiveTypeReplayRes.json(), originalBody);
    assert.equal(state.driverDocuments.length, 1);
    assert.equal(state.storageObjects.has(validUpload.storagePath), true);
    assert.equal(state.deletedStoragePaths.includes(validUpload.storagePath), false);
  } finally {
    restore();
  }
});
