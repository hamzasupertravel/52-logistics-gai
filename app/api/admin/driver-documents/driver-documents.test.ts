import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { PDFDocument } from 'pdf-lib';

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

const { GET: getAdminDocs } = await import('./route');
const { GET: getAdminDocFile } = await import('./[id]/file/route');
const { POST: postReviewDoc } = await import('./[id]/review/route');
const {
  GET: getDocTypes,
  POST: postDocType,
  PATCH: patchDocType,
} = await import('../document-types/route');
const {
  GET: getDocReqs,
  POST: postDocReq,
  DELETE: deleteDocReq,
} = await import('../document-requirements/route');
const { GET: getDriverHistory } = await import('../drivers/[id]/documents/route');
const { mapDriverDocumentReviewError } = await import('@/lib/compliance/documents');

const T170_ID = 'aaaa1170-1111-4111-8111-111111111170';
const DRIVER_1_ID = '11110001-1111-4111-8111-111111111101';
const ADMIN_AUTHZ_ID = '11110002-1111-4111-8111-111111111102';
const ADMIN_BASIC_ID = '11110003-1111-4111-8111-111111111103';
const RECRUITER_ID = '11110004-1111-4111-8111-111111111104';
const CM_ID = '11110005-1111-4111-8111-111111111105';
const TEMP_DEV_ID = '11110006-1111-4111-8111-111111111106';

const TYPE_CDL_ID = '22220001-2222-4222-8222-222222222201';
const TYPE_NO_EXP_ID = '22220002-2222-4222-8222-222222222202';

const DOC_V1_ID = '44440001-4444-4444-8444-444444444401';
const DOC_V2_PENDING_ID = '44440002-4444-4444-8444-444444444402';
const DOC_SELF_ID = '44440003-4444-4444-8444-444444444403';
const DOC_CORRUPT_ID = '44440004-4444-4444-8444-444444444404';
const DOC_OVERSIZED_ID = '44440005-4444-4444-8444-444444444405';
const UNKNOWN_ID = '99999999-9999-4999-8999-999999999999';

async function buildRealPdfBytes(): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([400, 300]);
  page.drawText('Throwaway CDL Test Document', { x: 40, y: 200, size: 12 });
  return Buffer.from(await pdf.save());
}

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

function buildFakeSessionCookieValue(userId: string, email: string, aal: 'aal1' | 'aal2' = 'aal2') {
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

function createHarnessState(validPdfBytes: Buffer) {
  return {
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
      [ADMIN_AUTHZ_ID]: {
        id: ADMIN_AUTHZ_ID,
        email: 'authz-admin@example.test',
        full_name: 'Throwaway Authz Admin',
        preferred_name: 'Authz Admin',
        role: 'admin',
        account_status: 'active',
        authorized_management: true,
        expires_at: null,
        mfa_enrolled: true,
      },
      [ADMIN_BASIC_ID]: {
        id: ADMIN_BASIC_ID,
        email: 'basic-admin@example.test',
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
      [CM_ID]: {
        id: CM_ID,
        email: 'cm@example.test',
        full_name: 'Throwaway CM',
        preferred_name: 'CM',
        role: 'content_manager',
        account_status: 'active',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: true,
      },
      [TEMP_DEV_ID]: {
        id: TEMP_DEV_ID,
        email: 'tempdev@example.test',
        full_name: 'Throwaway Temp Dev',
        preferred_name: 'Temp Dev',
        role: 'temp_developer',
        account_status: 'active',
        authorized_management: false,
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        mfa_enrolled: true,
      },
    } as Record<string, Record<string, unknown>>,
    drivers: [
      {
        id: DRIVER_1_ID,
        employee_code: 'D001',
        terminal_id: T170_ID,
        is_flex: false,
      },
      {
        id: ADMIN_AUTHZ_ID,
        employee_code: 'A001',
        terminal_id: null,
        is_flex: false,
      },
    ] as Array<Record<string, unknown>>,
    terminals: [
      { id: T170_ID, code: '170', name: 'Terminal 170', is_active: true },
    ] as Array<Record<string, unknown>>,
    documentTypes: [
      {
        id: TYPE_CDL_ID,
        key: 'cdl_front',
        name: 'CDL - Front',
        category: 'cdl',
        description: 'Front of commercial driver license.',
        requires_issue_date: true,
        requires_expiry: true,
        mandatory_qualification: true,
        active: true,
        sort_order: 10,
      },
      {
        id: TYPE_NO_EXP_ID,
        key: 'cdl_back',
        name: 'CDL - Back',
        category: 'cdl',
        description: 'Back of commercial driver license.',
        requires_issue_date: false,
        requires_expiry: false,
        mandatory_qualification: false,
        active: true,
        sort_order: 20,
      },
    ] as Array<Record<string, unknown>>,
    requirements: [
      {
        id: '33330001-3333-4333-8333-333333333301',
        document_type_id: TYPE_CDL_ID,
        scope: 'all',
        terminal_id: null,
        driver_id: null,
        active: true,
        created_at: '2026-04-01T10:00:00Z',
      },
    ] as Array<Record<string, unknown>>,
    driverDocuments: [
      {
        id: DOC_V1_ID,
        driver_id: DRIVER_1_ID,
        document_type_id: TYPE_CDL_ID,
        version: 1,
        status: 'verified',
        storage_path: `drivers/${DRIVER_1_ID}/v1-secret-path.pdf`,
        original_filename: 'throwaway-cdl-v1-secret.pdf',
        mime_type: 'application/pdf',
        byte_size: validPdfBytes.length,
        issue_date: '2024-01-01',
        expiration_date: '2026-12-31',
        uploaded_by: DRIVER_1_ID,
        uploaded_at: '2026-04-01T10:00:00Z',
        reviewed_by: ADMIN_AUTHZ_ID,
        reviewed_at: '2026-04-02T10:00:00Z',
        rejection_reason: null,
      },
      {
        id: DOC_V2_PENDING_ID,
        driver_id: DRIVER_1_ID,
        document_type_id: TYPE_CDL_ID,
        version: 2,
        status: 'pending_review',
        storage_path: `drivers/${DRIVER_1_ID}/v2-secret-path.pdf`,
        original_filename: 'throwaway-cdl-v2-secret.pdf',
        mime_type: 'application/pdf',
        byte_size: validPdfBytes.length,
        issue_date: '2026-04-10',
        expiration_date: '2028-04-10',
        uploaded_by: DRIVER_1_ID,
        uploaded_at: '2026-04-10T10:00:00Z',
        reviewed_by: null,
        reviewed_at: null,
        rejection_reason: null,
      },
      {
        id: DOC_SELF_ID,
        driver_id: ADMIN_AUTHZ_ID,
        document_type_id: TYPE_CDL_ID,
        version: 1,
        status: 'pending_review',
        storage_path: `drivers/${ADMIN_AUTHZ_ID}/self-secret.pdf`,
        original_filename: 'self-doc.pdf',
        mime_type: 'application/pdf',
        byte_size: validPdfBytes.length,
        issue_date: '2026-01-01',
        expiration_date: '2028-01-01',
        uploaded_by: ADMIN_AUTHZ_ID,
        uploaded_at: '2026-04-11T10:00:00Z',
        reviewed_by: null,
        reviewed_at: null,
        rejection_reason: null,
      },
      {
        id: DOC_CORRUPT_ID,
        driver_id: DRIVER_1_ID,
        document_type_id: TYPE_NO_EXP_ID,
        version: 1,
        status: 'pending_review',
        storage_path: `drivers/${DRIVER_1_ID}/corrupt.pdf`,
        original_filename: 'corrupt.pdf',
        mime_type: 'application/pdf',
        byte_size: 120,
        issue_date: null,
        expiration_date: null,
        uploaded_by: DRIVER_1_ID,
        uploaded_at: '2026-04-12T10:00:00Z',
        reviewed_by: null,
        reviewed_at: null,
        rejection_reason: null,
      },
      {
        id: DOC_OVERSIZED_ID,
        driver_id: DRIVER_1_ID,
        document_type_id: TYPE_NO_EXP_ID,
        version: 2,
        status: 'pending_review',
        storage_path: `drivers/${DRIVER_1_ID}/huge.pdf`,
        original_filename: 'huge.pdf',
        mime_type: 'application/pdf',
        byte_size: 16 * 1024 * 1024,
        issue_date: null,
        expiration_date: null,
        uploaded_by: DRIVER_1_ID,
        uploaded_at: '2026-04-13T10:00:00Z',
        reviewed_by: null,
        reviewed_at: null,
        rejection_reason: null,
      },
    ] as Array<Record<string, unknown>>,
    storageObjects: new Map<string, { bytes: Buffer; mimeType: string }>([
      [`drivers/${DRIVER_1_ID}/v1-secret-path.pdf`, { bytes: validPdfBytes, mimeType: 'application/pdf' }],
      [`drivers/${DRIVER_1_ID}/v2-secret-path.pdf`, { bytes: validPdfBytes, mimeType: 'application/pdf' }],
      [`drivers/${DRIVER_1_ID}/corrupt.pdf`, { bytes: Buffer.from('%PDF-1.4\ncorrupted garbage bytes', 'utf8'), mimeType: 'application/pdf' }],
    ]),
    auditLogs: [] as Array<Record<string, unknown>>,
    deletedReqCount: 0,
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

    if (url.pathname === '/rest/v1/profiles' && method === 'GET') {
      const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
      const accept = headers.get('accept') || '';
      if (eqId) {
        const row = state.profiles[eqId] ?? null;
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(row) : JSON.stringify(row ? [row] : []),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify(Object.values(state.profiles)), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/terminals' && method === 'GET') {
      const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
      const rows = eqId ? state.terminals.filter((t) => t.id === eqId) : state.terminals;
      const accept = headers.get('accept') || '';
      return new Response(
        accept.includes('vnd.pgrst.object') ? JSON.stringify(rows[0] ?? null) : JSON.stringify(rows),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/settings' && method === 'GET') {
      const accept = headers.get('accept') || '';
      const row = { value: { days: [90, 60, 30, 15, 7, 1, 0] } };
      return new Response(
        accept.includes('vnd.pgrst.object') ? JSON.stringify(row) : JSON.stringify([row]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/drivers' && method === 'GET') {
      const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
      let rows: Array<Record<string, unknown>> = state.drivers.map((d) => {
        const term = state.terminals.find((t) => t.id === d.terminal_id);
        const prof = state.profiles[String(d.id)];
        return {
          ...d,
          terminals: term ? { name: term.name } : null,
          profiles: prof ? { full_name: prof.full_name, email: prof.email } : null,
        };
      });
      if (eqId) rows = rows.filter((r) => r.id === eqId);
      const accept = headers.get('accept') || '';
      return new Response(
        accept.includes('vnd.pgrst.object') ? JSON.stringify(rows[0] ?? null) : JSON.stringify(rows),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/document_types') {
      if (method === 'GET') {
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
      if (method === 'POST') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        if (state.documentTypes.some((t) => t.key === body.key)) {
          return new Response(
            JSON.stringify({ code: '23505', message: 'duplicate key value violates unique constraint' }),
            { status: 409, headers: { 'Content-Type': 'application/json' } }
          );
        }
        const created = {
          id: `22220000-2222-4222-8222-${String(state.documentTypes.length + 10).padStart(12, '0')}`,
          ...body,
        };
        state.documentTypes.push(created);
        const accept = headers.get('accept') || '';
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(created) : JSON.stringify([created]),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (method === 'PATCH') {
        const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const target = state.documentTypes.find((t) => t.id === eqId);
        if (target) Object.assign(target, body);
        const accept = headers.get('accept') || '';
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(target ?? null) : JSON.stringify(target ? [target] : []),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    if (url.pathname === '/rest/v1/document_requirements') {
      if (method === 'GET') {
        const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
        const eqTypeId = url.searchParams.get('document_type_id')?.replace(/^eq\./, '');
        const eqScope = url.searchParams.get('scope')?.replace(/^eq\./, '');
        const eqActive = url.searchParams.get('active')?.replace(/^eq\./, '');
        const termParam = url.searchParams.get('terminal_id');
        const driverParam = url.searchParams.get('driver_id');

        let rows: Array<Record<string, unknown>> = state.requirements.map((r) => {
          const dt = state.documentTypes.find((t) => t.id === r.document_type_id);
          return { ...r, document_types: dt ? { key: dt.key } : null };
        });
        if (eqId) rows = rows.filter((r) => r.id === eqId);
        if (eqTypeId) rows = rows.filter((r) => r.document_type_id === eqTypeId);
        if (eqScope) rows = rows.filter((r) => r.scope === eqScope);
        if (eqActive === 'true') rows = rows.filter((r) => r.active === true);
        if (eqActive === 'false') rows = rows.filter((r) => r.active === false);
        if (termParam === 'is.null') rows = rows.filter((r) => r.terminal_id === null);
        else if (termParam?.startsWith('eq.')) rows = rows.filter((r) => r.terminal_id === termParam.slice(3));
        if (driverParam === 'is.null') rows = rows.filter((r) => r.driver_id === null);
        else if (driverParam?.startsWith('eq.')) rows = rows.filter((r) => r.driver_id === driverParam.slice(3));

        const accept = headers.get('accept') || '';
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(rows[0] ?? null) : JSON.stringify(rows),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (method === 'POST') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const created = {
          id: `33330000-3333-4333-8333-${String(state.requirements.length + 10).padStart(12, '0')}`,
          ...body,
          created_at: new Date().toISOString(),
        };
        state.requirements.push(created);
        const accept = headers.get('accept') || '';
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(created) : JSON.stringify([created]),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (method === 'PATCH') {
        const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
        const eqTypeId = url.searchParams.get('document_type_id')?.replace(/^eq\./, '');
        const eqActive = url.searchParams.get('active')?.replace(/^eq\./, '');
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const updated: Array<Record<string, unknown>> = [];
        for (const r of state.requirements) {
          if (eqId && r.id !== eqId) continue;
          if (eqTypeId && r.document_type_id !== eqTypeId) continue;
          if (eqActive === 'true' && r.active !== true) continue;
          Object.assign(r, body);
          updated.push(r);
        }
        const accept = headers.get('accept') || '';
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(updated[0] ?? null) : JSON.stringify(updated),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (method === 'DELETE') {
        state.deletedReqCount += 1;
        return new Response(JSON.stringify([]), { status: 200 });
      }
    }

    if (url.pathname === '/rest/v1/driver_documents') {
      if (method === 'GET') {
        const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
        const neqId = url.searchParams.get('id')?.replace(/^neq\./, '');
        const eqDriver = url.searchParams.get('driver_id')?.replace(/^eq\./, '');
        const eqType = url.searchParams.get('document_type_id')?.replace(/^eq\./, '');
        const eqStatus = url.searchParams.get('status')?.replace(/^eq\./, '');

        let rows: Array<Record<string, unknown>> = state.driverDocuments.map((row) => {
          const dt = state.documentTypes.find((t) => t.id === row.document_type_id);
          return {
            ...row,
            document_types: dt
              ? {
                  key: dt.key,
                  name: dt.name,
                  requires_expiry: dt.requires_expiry,
                  requires_issue_date: dt.requires_issue_date,
                }
              : null,
          };
        });
        if (eqId && !url.searchParams.get('id')?.startsWith('neq.')) {
          rows = rows.filter((r) => r.id === eqId);
        }
        if (url.searchParams.get('id')?.startsWith('neq.') && neqId) {
          rows = rows.filter((r) => r.id !== neqId);
        }
        if (eqDriver) rows = rows.filter((r) => r.driver_id === eqDriver);
        if (eqType) rows = rows.filter((r) => r.document_type_id === eqType);
        if (eqStatus) rows = rows.filter((r) => r.status === eqStatus);

        const accept = headers.get('accept') || '';
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(rows[0] ?? null) : JSON.stringify(rows),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (method === 'PATCH') {
        const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const target = state.driverDocuments.find((d) => d.id === eqId);
        if (!target) {
          return new Response(JSON.stringify(null), { status: 404 });
        }
        // Mirror DB trigger enforce_driver_document_rules(): verifying supersedes previous verified row
        if (body.status === 'verified' && target.status !== 'verified') {
          for (const other of state.driverDocuments) {
            if (
              other.id !== target.id &&
              other.driver_id === target.driver_id &&
              other.document_type_id === target.document_type_id &&
              other.status === 'verified'
            ) {
              other.status = 'superseded';
            }
          }
        }
        Object.assign(target, body);
        const accept = headers.get('accept') || '';
        return new Response(
          accept.includes('vnd.pgrst.object') ? JSON.stringify(target) : JSON.stringify([target]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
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

    throw new Error(`Unexpected fetch in P14b test: ${method} ${url.toString()}`);
  }) as typeof fetch;

  return () => {
    globalThis.fetch = origFetch;
  };
}

async function runApi(
  routePath: string,
  method: string,
  urlStr: string,
  actor: { userId: string; email: string; aal?: 'aal1' | 'aal2' } | null,
  body: unknown,
  handler: (req: InstanceType<typeof NextRequest>) => Promise<Response>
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
      const headers = new Headers();
      if (actor) {
        headers.set(
          'cookie',
          `sb-projref-auth-token=${buildFakeSessionCookieValue(
            actor.userId,
            actor.email,
            actor.aal ?? 'aal2'
          )}`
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

test('mapDriverDocumentReviewError translates DB trigger exceptions to clear 400/403/409 responses', () => {
  assert.equal(
    mapDriverDocumentReviewError('A person cannot review their own document.').status,
    409
  );
  assert.equal(
    mapDriverDocumentReviewError('Only an active administrator marked as authorized management can review documents.').status,
    403
  );
  assert.equal(
    mapDriverDocumentReviewError('This document type needs an expiration date before it can be verified.').status,
    400
  );
  assert.equal(
    mapDriverDocumentReviewError('A rejection must include an explanation.').status,
    400
  );
  assert.equal(
    mapDriverDocumentReviewError('A rejected document cannot change status.').status,
    409
  );
});

test('role matrix: non-admins and admin without MFA refused; non-authz admin is read-only', async () => {
  const pdfBytes = await buildRealPdfBytes();
  const state = createHarnessState(pdfBytes);
  const restore = installFetchMock(state);
  try {
    const blockedActors = [
      { userId: RECRUITER_ID, email: 'recruiter@example.test', aal: 'aal2' as const },
      { userId: CM_ID, email: 'cm@example.test', aal: 'aal2' as const },
      { userId: TEMP_DEV_ID, email: 'tempdev@example.test', aal: 'aal2' as const },
      { userId: DRIVER_1_ID, email: 'driver1@example.test', aal: 'aal2' as const },
      { userId: ADMIN_AUTHZ_ID, email: 'authz-admin@example.test', aal: 'aal1' as const },
    ];

    for (const actor of blockedActors) {
      assert.equal(
        (
          await runApi(
            '/api/admin/driver-documents',
            'GET',
            'https://staging.52logistics.test/api/admin/driver-documents',
            actor,
            undefined,
            (req) => getAdminDocs(req)
          )
        ).status,
        403
      );
      assert.equal(
        (
          await runApi(
            '/api/admin/driver-documents/[id]/file',
            'GET',
            `https://staging.52logistics.test/api/admin/driver-documents/${DOC_V1_ID}/file`,
            actor,
            undefined,
            (req) => getAdminDocFile(req, { params: Promise.resolve({ id: DOC_V1_ID }) })
          )
        ).status,
        403
      );
      assert.equal(
        (
          await runApi(
            '/api/admin/driver-documents/[id]/review',
            'POST',
            `https://staging.52logistics.test/api/admin/driver-documents/${DOC_V2_PENDING_ID}/review`,
            actor,
            { action: 'verify', expirationDate: '2028-04-10' },
            (req) => postReviewDoc(req, { params: Promise.resolve({ id: DOC_V2_PENDING_ID }) })
          )
        ).status,
        403
      );
      assert.equal(
        (
          await runApi(
            '/api/admin/document-types',
            'GET',
            'https://staging.52logistics.test/api/admin/document-types',
            actor,
            undefined,
            () => getDocTypes()
          )
        ).status,
        403
      );
      assert.equal(
        (
          await runApi(
            '/api/admin/document-requirements',
            'GET',
            'https://staging.52logistics.test/api/admin/document-requirements',
            actor,
            undefined,
            (req) => getDocReqs(req)
          )
        ).status,
        403
      );
      assert.equal(
        (
          await runApi(
            '/api/admin/drivers/[id]/documents',
            'GET',
            `https://staging.52logistics.test/api/admin/drivers/${DRIVER_1_ID}/documents`,
            actor,
            undefined,
            (req) => getDriverHistory(req, { params: Promise.resolve({ id: DRIVER_1_ID }) })
          )
        ).status,
        403
      );
    }

    // Admin WITH MFA but NOT authorized_management: read OK, mutations 403
    const basicAdmin = { userId: ADMIN_BASIC_ID, email: 'basic-admin@example.test', aal: 'aal2' as const };
    assert.equal(
      (
        await runApi(
          '/api/admin/driver-documents',
          'GET',
          'https://staging.52logistics.test/api/admin/driver-documents',
          basicAdmin,
          undefined,
          (req) => getAdminDocs(req)
        )
      ).status,
      200
    );
    assert.equal(
      (
        await runApi(
          '/api/admin/document-types',
          'GET',
          'https://staging.52logistics.test/api/admin/document-types',
          basicAdmin,
          undefined,
          () => getDocTypes()
        )
      ).status,
      200
    );
    assert.equal(
      (
        await runApi(
          '/api/admin/document-requirements',
          'GET',
          'https://staging.52logistics.test/api/admin/document-requirements',
          basicAdmin,
          undefined,
          (req) => getDocReqs(req)
        )
      ).status,
      200
    );
    assert.equal(
      (
        await runApi(
          '/api/admin/drivers/[id]/documents',
          'GET',
          `https://staging.52logistics.test/api/admin/drivers/${DRIVER_1_ID}/documents`,
          basicAdmin,
          undefined,
          (req) => getDriverHistory(req, { params: Promise.resolve({ id: DRIVER_1_ID }) })
        )
      ).status,
      200
    );

    assert.equal(
      (
        await runApi(
          '/api/admin/driver-documents/[id]/review',
          'POST',
          `https://staging.52logistics.test/api/admin/driver-documents/${DOC_V2_PENDING_ID}/review`,
          basicAdmin,
          { action: 'verify', expirationDate: '2028-04-10' },
          (req) => postReviewDoc(req, { params: Promise.resolve({ id: DOC_V2_PENDING_ID }) })
        )
      ).status,
      403
    );
    assert.equal(
      (
        await runApi(
          '/api/admin/document-types',
          'POST',
          'https://staging.52logistics.test/api/admin/document-types',
          basicAdmin,
          { key: 'hazmat_cert', name: 'HazMat Cert', category: 'endorsement' },
          (req) => postDocType(req)
        )
      ).status,
      403
    );
    assert.equal(
      (
        await runApi(
          '/api/admin/document-requirements',
          'POST',
          'https://staging.52logistics.test/api/admin/document-requirements',
          basicAdmin,
          { documentTypeId: TYPE_NO_EXP_ID, scope: 'flex' },
          (req) => postDocReq(req)
        )
      ).status,
      403
    );
  } finally {
    restore();
  }
});

test('review workflow: self-review, missing expiry, reject reason, corrected expiration, and superseding', async () => {
  const pdfBytes = await buildRealPdfBytes();
  const state = createHarnessState(pdfBytes);
  const restore = installFetchMock(state);
  try {
    const authzAdmin = { userId: ADMIN_AUTHZ_ID, email: 'authz-admin@example.test', aal: 'aal2' as const };

    // List omits storage_path and original_filename, includes replacement comparison
    const listRes = await runApi(
      '/api/admin/driver-documents',
      'GET',
      'https://staging.52logistics.test/api/admin/driver-documents?status=pending_review',
      authzAdmin,
      undefined,
      (req) => getAdminDocs(req)
    );
    assert.equal(listRes.status, 200);
    const listText = await listRes.text();
    assert.equal(listText.includes('storage_path'), false);
    assert.equal(listText.includes('secret-path'), false);
    assert.equal(listText.includes('throwaway-cdl-v2-secret.pdf'), false);
    const listJson = JSON.parse(listText);
    const pendingV2 = listJson.items.find((i: { id: string }) => i.id === DOC_V2_PENDING_ID);
    assert.ok(pendingV2);
    assert.equal(pendingV2.currentVerifiedDocument?.id, DOC_V1_ID);
    assert.equal(pendingV2.currentVerifiedDocument?.expirationDate, '2026-12-31');

    // Self-review refused (409)
    const selfRes = await runApi(
      '/api/admin/driver-documents/[id]/review',
      'POST',
      `https://staging.52logistics.test/api/admin/driver-documents/${DOC_SELF_ID}/review`,
      authzAdmin,
      { action: 'verify', expirationDate: '2028-01-01' },
      (req) => postReviewDoc(req, { params: Promise.resolve({ id: DOC_SELF_ID }) })
    );
    assert.equal(selfRes.status, 409);

    // Reject without reason refused (400)
    const shortRejectRes = await runApi(
      '/api/admin/driver-documents/[id]/review',
      'POST',
      `https://staging.52logistics.test/api/admin/driver-documents/${DOC_V2_PENDING_ID}/review`,
      authzAdmin,
      { action: 'reject', reason: 'no' },
      (req) => postReviewDoc(req, { params: Promise.resolve({ id: DOC_V2_PENDING_ID }) })
    );
    assert.equal(shortRejectRes.status, 400);

    // Missing expiration date on requires_expiry type refused (400)
    const missingExpRes = await runApi(
      '/api/admin/driver-documents/[id]/review',
      'POST',
      `https://staging.52logistics.test/api/admin/driver-documents/${DOC_V2_PENDING_ID}/review`,
      authzAdmin,
      { action: 'verify', expirationDate: null },
      (req) => postReviewDoc(req, { params: Promise.resolve({ id: DOC_V2_PENDING_ID }) })
    );
    assert.equal(missingExpRes.status, 400);

    // Verify replacement with corrected expiration date: reviewer date wins, v1 becomes superseded
    const verifyRes = await runApi(
      '/api/admin/driver-documents/[id]/review',
      'POST',
      `https://staging.52logistics.test/api/admin/driver-documents/${DOC_V2_PENDING_ID}/review`,
      authzAdmin,
      { action: 'verify', expirationDate: '2029-05-15' },
      (req) => postReviewDoc(req, { params: Promise.resolve({ id: DOC_V2_PENDING_ID }) })
    );
    assert.equal(verifyRes.status, 200);
    const v1 = state.driverDocuments.find((d) => d.id === DOC_V1_ID)!;
    const v2 = state.driverDocuments.find((d) => d.id === DOC_V2_PENDING_ID)!;
    assert.equal(v1.status, 'superseded');
    assert.equal(v2.status, 'verified');
    assert.equal(v2.expiration_date, '2029-05-15');

    const verifyAudit = state.auditLogs.find((a) => a.action === 'driver_document_verified');
    assert.ok(verifyAudit);
    assert.deepEqual(verifyAudit.metadata, {
      documentTypeKey: 'cdl_front',
      version: 2,
      status: 'verified',
      oldExpirationDate: '2028-04-10',
      newExpirationDate: '2029-05-15',
      supersededDocumentId: DOC_V1_ID,
    });

    // Reject a pending document succeeds and audits without exposing free-text reason
    const rejectRes = await runApi(
      '/api/admin/driver-documents/[id]/review',
      'POST',
      `https://staging.52logistics.test/api/admin/driver-documents/${DOC_CORRUPT_ID}/review`,
      authzAdmin,
      { action: 'reject', reason: 'File could not be opened. Upload a clear scan.' },
      (req) => postReviewDoc(req, { params: Promise.resolve({ id: DOC_CORRUPT_ID }) })
    );
    assert.equal(rejectRes.status, 200);
    const rejectAudit = state.auditLogs.find((a) => a.action === 'driver_document_rejected');
    assert.ok(rejectAudit);
    assert.equal(JSON.stringify(rejectAudit).includes('could not be opened'), false);

    // Reviewing already-verified/rejected doc refused (409)
    const reReviewRes = await runApi(
      '/api/admin/driver-documents/[id]/review',
      'POST',
      `https://staging.52logistics.test/api/admin/driver-documents/${DOC_V2_PENDING_ID}/review`,
      authzAdmin,
      { action: 'reject', reason: 'Too late to reject' },
      (req) => postReviewDoc(req, { params: Promise.resolve({ id: DOC_V2_PENDING_ID }) })
    );
    assert.equal(reReviewRes.status, 409);
  } finally {
    restore();
  }
});

test('file route: watermarks PDF, audits access without paths/filenames, fails closed on corrupt PDF, enforces 15 MB and 404', async () => {
  const pdfBytes = await buildRealPdfBytes();
  const state = createHarnessState(pdfBytes);
  const restore = installFetchMock(state);
  try {
    const authzAdmin = { userId: ADMIN_AUTHZ_ID, email: 'authz-admin@example.test', aal: 'aal2' as const };

    // Valid PDF streamed inline & watermarked
    const okRes = await runApi(
      '/api/admin/driver-documents/[id]/file',
      'GET',
      `https://staging.52logistics.test/api/admin/driver-documents/${DOC_V1_ID}/file?inline=1`,
      authzAdmin,
      undefined,
      (req) => getAdminDocFile(req, { params: Promise.resolve({ id: DOC_V1_ID }) })
    );
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('cache-control'), 'no-store');
    assert.equal(okRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(okRes.headers.get('content-disposition') || '', /^inline; filename="cdl_front-v1\.pdf"/);
    const outBytes = Buffer.from(await okRes.arrayBuffer());
    assert.ok(outBytes.length > pdfBytes.length);
    assert.equal(outBytes.equals(pdfBytes), false);
    // Ensure output is still a readable PDF
    const loaded = await PDFDocument.load(outBytes);
    assert.equal(loaded.getPageCount(), 1);

    const accessAudit = state.auditLogs.find((a) => a.action === 'driver_document_accessed');
    assert.ok(accessAudit);
    assert.equal(accessAudit.entity_id, DOC_V1_ID);
    assert.equal(JSON.stringify(accessAudit).includes('secret-path'), false);
    assert.equal(JSON.stringify(accessAudit).includes('throwaway-cdl-v1-secret.pdf'), false);

    // Corrupt PDF fails closed (422)
    const corruptRes = await runApi(
      '/api/admin/driver-documents/[id]/file',
      'GET',
      `https://staging.52logistics.test/api/admin/driver-documents/${DOC_CORRUPT_ID}/file`,
      authzAdmin,
      undefined,
      (req) => getAdminDocFile(req, { params: Promise.resolve({ id: DOC_CORRUPT_ID }) })
    );
    assert.equal(corruptRes.status, 422);
    assert.ok(state.auditLogs.some((a) => a.action === 'driver_document_access_failed'));

    // Oversized > 15 MB returns 413
    const hugeRes = await runApi(
      '/api/admin/driver-documents/[id]/file',
      'GET',
      `https://staging.52logistics.test/api/admin/driver-documents/${DOC_OVERSIZED_ID}/file`,
      authzAdmin,
      undefined,
      (req) => getAdminDocFile(req, { params: Promise.resolve({ id: DOC_OVERSIZED_ID }) })
    );
    assert.equal(hugeRes.status, 413);

    // Unknown ID returns 404
    const missingRes = await runApi(
      '/api/admin/driver-documents/[id]/file',
      'GET',
      `https://staging.52logistics.test/api/admin/driver-documents/${UNKNOWN_ID}/file`,
      authzAdmin,
      undefined,
      (req) => getAdminDocFile(req, { params: Promise.resolve({ id: UNKNOWN_ID }) })
    );
    assert.equal(missingRes.status, 404);
  } finally {
    restore();
  }
});

test('document types and requirements enforce invariants, deactivate guard, soft removal, and audit logging', async () => {
  const pdfBytes = await buildRealPdfBytes();
  const state = createHarnessState(pdfBytes);
  const restore = installFetchMock(state);
  try {
    const authzAdmin = { userId: ADMIN_AUTHZ_ID, email: 'authz-admin@example.test', aal: 'aal2' as const };

    // mandatory_qualification requires requires_expiry
    const badTypeRes = await runApi(
      '/api/admin/document-types',
      'POST',
      'https://staging.52logistics.test/api/admin/document-types',
      authzAdmin,
      {
        key: 'bad_type',
        name: 'Bad Mandatory Type',
        category: 'certification',
        mandatoryQualification: true,
        requiresExpiry: false,
      },
      (req) => postDocType(req)
    );
    assert.equal(badTypeRes.status, 400);

    // Create valid type
    const createTypeRes = await runApi(
      '/api/admin/document-types',
      'POST',
      'https://staging.52logistics.test/api/admin/document-types',
      authzAdmin,
      {
        key: 'tanker_endorsement',
        name: 'Tanker Endorsement',
        category: 'endorsement',
        requiresExpiry: true,
        mandatoryQualification: true,
      },
      (req) => postDocType(req)
    );
    assert.equal(createTypeRes.status, 201);
    const createdType = (await createTypeRes.json()).documentType;
    assert.ok(state.auditLogs.some((a) => a.action === 'document_type_created'));

    // Key is immutable on PATCH
    const renameKeyRes = await runApi(
      '/api/admin/document-types',
      'PATCH',
      'https://staging.52logistics.test/api/admin/document-types',
      authzAdmin,
      { id: createdType.id, key: 'different_key' },
      (req) => patchDocType(req)
    );
    assert.equal(renameKeyRes.status, 400);

    // Assign terminal requirement and flex requirement
    const badScopeRes = await runApi(
      '/api/admin/document-requirements',
      'POST',
      'https://staging.52logistics.test/api/admin/document-requirements',
      authzAdmin,
      { documentTypeId: createdType.id, scope: 'terminal', terminalId: null },
      (req) => postDocReq(req)
    );
    assert.equal(badScopeRes.status, 400);

    const assignTermRes = await runApi(
      '/api/admin/document-requirements',
      'POST',
      'https://staging.52logistics.test/api/admin/document-requirements',
      authzAdmin,
      { documentTypeId: createdType.id, scope: 'terminal', terminalId: T170_ID },
      (req) => postDocReq(req)
    );
    assert.equal(assignTermRes.status, 201);
    const termReq = (await assignTermRes.json()).requirement;
    assert.ok(state.auditLogs.some((a) => a.action === 'document_requirement_assigned'));

    // Deactivate guard refuses hiding type while active requirement exists (409)
    const hideBlockedRes = await runApi(
      '/api/admin/document-types',
      'PATCH',
      'https://staging.52logistics.test/api/admin/document-types',
      authzAdmin,
      { id: createdType.id, active: false },
      (req) => patchDocType(req)
    );
    assert.equal(hideBlockedRes.status, 409);
    const hideBlockedBody = await hideBlockedRes.json();
    assert.equal(hideBlockedBody.activeRequirementCount, 1);

    // Hiding WITH deactivateRequirements: true succeeds and soft-deactivates requirement
    const hideWithReqRes = await runApi(
      '/api/admin/document-types',
      'PATCH',
      'https://staging.52logistics.test/api/admin/document-types',
      authzAdmin,
      { id: createdType.id, active: false, deactivateRequirements: true },
      (req) => patchDocType(req)
    );
    assert.equal(hideWithReqRes.status, 200);
    assert.equal(state.requirements.find((r) => r.id === termReq.id)?.active, false);
    assert.equal(state.deletedReqCount, 0);
    assert.ok(state.auditLogs.some((a) => a.action === 'document_type_updated'));

    // Soft-remove requirement via DELETE sets active=false without deleting row
    const existingReqId = String(state.requirements[0].id);
    const delRes = await runApi(
      '/api/admin/document-requirements',
      'DELETE',
      `https://staging.52logistics.test/api/admin/document-requirements?id=${existingReqId}`,
      authzAdmin,
      undefined,
      (req) => deleteDocReq(req)
    );
    assert.equal(delRes.status, 200);
    assert.equal(state.requirements[0].active, false);
    assert.equal(state.deletedReqCount, 0);
    assert.ok(state.auditLogs.some((a) => a.action === 'document_requirement_removed'));
  } finally {
    restore();
  }
});
