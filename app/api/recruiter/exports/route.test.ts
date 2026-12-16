import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { AsyncLocalStorage } from 'node:async_hooks';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';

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

const { GET: getRecruiterExport } = await import('./route');
const { GET: getAdminReports } = await import('@/app/api/admin/reports/route');
const { GET: getAdminSystemsProgressExport } = await import(
  '@/app/api/admin/systems/progress/export/route'
);

const DRIVER_ID = '11110170-1111-4111-8111-111111111170';
const RECRUITER_ID = '22220003-2222-4222-8222-222222222203';
const ADMIN_ID = '33330001-3333-4333-8333-333333333301';
const TERMINAL_ID = 'aaaa1170-1111-4111-8111-111111111170';
const LESSON_ID = 'bbbb1111-1111-4111-8111-111111111111';
const SYSTEM_ID = 'cccc1111-1111-4111-8111-111111111111';
const PROGRESS_ID = 'dddd1111-1111-4111-8111-111111111111';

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

async function extractPdfContentStreamsText(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const chunks: string[] = [];

  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      const filter = obj.dict.get(PDFName.of('Filter'));
      const isFlate = filter && filter.toString().includes('FlateDecode');
      const rawBuf = Buffer.from(obj.contents);
      const decoded = isFlate ? zlib.inflateSync(rawBuf) : rawBuf;
      const text = decoded.toString('latin1');
      chunks.push(text);
      const hexMatches = text.match(/<([0-9A-Fa-f]{4,})>/g) ?? [];
      for (const hexToken of hexMatches) {
        const hex = hexToken.slice(1, -1);
        if (hex.length % 2 === 0) {
          chunks.push(Buffer.from(hex, 'hex').toString('latin1'));
        }
      }
    }
  }

  return chunks.join('\n');
}

function installFetchMock() {
  const auditLogs: Array<Record<string, unknown>> = [];

  const profiles: Record<string, Record<string, unknown>> = {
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
    [RECRUITER_ID]: {
      id: RECRUITER_ID,
      email: 'recruiter@52logisticsinc.com',
      full_name: 'Riley Recruiter',
      preferred_name: 'Riley',
      role: 'recruiter',
      account_status: 'active',
      authorized_management: false,
      expires_at: null,
      mfa_enrolled: true,
    },
    [ADMIN_ID]: {
      id: ADMIN_ID,
      email: 'admin@52logisticsinc.com',
      full_name: 'Alex Admin',
      preferred_name: 'Alex',
      role: 'admin',
      account_status: 'active',
      authorized_management: true,
      expires_at: null,
      mfa_enrolled: true,
    },
  };

  const applicationsRows = [
    {
      id: 'app-1',
      reference_number: '52L-2026-0001',
      applicant_name: 'Jane Applicant',
      preferred_name: 'Jane',
      email: 'jane@example.com',
      mobile_phone: '610-555-0101',
      city: 'Allentown',
      state: 'PA',
      zip: '18109',
      answers: {
        streetAddress: '100 Main St',
        cdlExpiration: '2028-05-01',
        totalTractorTrailerYears: '6',
        tractorTrailerYearsLast3: '3',
        tractorTrailerYearsLast10: '6',
        doublesTriplesYears: '2',
        doublesTriplesEndorsement: 'yes',
        tractorTrailer2of3: 'Yes',
        tractorTrailer5of10: 'Yes',
        howHeard: 'referral',
        howHeardDetail: '=Employee',
      },
      status: 'ready_for_review',
      source: 'website',
      submitted_at: '2026-12-01T14:00:00Z',
      created_at: '2026-12-01T13:00:00Z',
      qualification_flags: [{ code: 'MVR_CHECK' }],
      has_missing_items: false,
      is_flex: false,
      terminal_id: TERMINAL_ID,
      jobs: { title: 'Linehaul Driver', days_schedule: 'Mon-Fri' },
      terminals: { name: 'Terminal 170', code: '170' },
      fadv_handoffs: [{ handoff_status: 'invited', external_case_id: 'FADV-123' }],
      assigned: { full_name: 'Riley Recruiter' },
    },
  ];

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(urlStr);
    const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const accept =
      new Headers(init?.headers || (input instanceof Request ? input.headers : undefined)).get('accept') || '';
    const wantsSingle = accept.includes('vnd.pgrst.object+json');

    if (url.pathname === '/auth/v1/user') {
      const auth =
        new Headers(init?.headers || (input instanceof Request ? input.headers : undefined)).get('authorization') || '';
      const token = auth.replace(/^Bearer\s+/i, '');
      const parts = token.split('.');
      if (parts.length < 2) {
        return new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 });
      }
      const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
        sub: string;
        email: string;
      };
      return new Response(
        JSON.stringify({
          id: claims.sub,
          email: claims.email,
          app_metadata: { provider: 'email' },
          user_metadata: {},
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/auth/v1/factors') {
      return new Response(JSON.stringify([{ id: 'f1', status: 'verified', factor_type: 'totp' }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/profiles') {
      const idParam = url.searchParams.get('id')?.replace(/^eq\./, '') || '';
      if (idParam) {
        const row = profiles[idParam] ?? null;
        return new Response(JSON.stringify(wantsSingle ? row : row ? [row] : []), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify([profiles[ADMIN_ID], profiles[RECRUITER_ID]]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/applications') {
      return new Response(JSON.stringify(applicationsRows), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/terminals') {
      const rows = [
        {
          id: TERMINAL_ID,
          code: '170',
          name: 'Terminal 170',
          city: 'Allentown',
          state: 'PA',
          is_active: true,
        },
      ];
      return new Response(JSON.stringify(wantsSingle ? rows[0] : rows), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/system_lesson_progress') {
      return new Response(
        JSON.stringify([
          {
            id: PROGRESS_ID,
            driver_id: DRIVER_ID,
            system_lesson_id: LESSON_ID,
            lesson_version: 2,
            status: 'complete',
            started_at: '2026-12-01T10:00:00Z',
            content_reviewed_at: '2026-12-01T10:05:00Z',
            quiz_passed_at: '2026-12-01T10:20:00Z',
            practical_verified_by: ADMIN_ID,
            practical_verified_at: '2026-12-02T14:00:00Z',
            completed_at: '2026-12-02T14:00:00Z',
            due_at: '2026-12-10T00:00:00Z',
            expires_at: '2027-12-02T00:00:00Z',
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/system_lessons') {
      return new Response(
        JSON.stringify([{ id: LESSON_ID, system_resource_id: SYSTEM_ID }]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/system_resources') {
      return new Response(
        JSON.stringify([{ id: SYSTEM_ID, slug: 'tripbuddy', name: 'TripBuddy' }]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/drivers') {
      return new Response(
        JSON.stringify([
          {
            id: DRIVER_ID,
            terminal_id: TERMINAL_ID,
            terminals: { name: 'Terminal 170' },
            profiles: { full_name: 'Driver One', email: 'driver@52logisticsinc.com' },
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/audit_log' && method === 'POST') {
      const payload = init?.body ? JSON.parse(String(init.body)) : {};
      auditLogs.push(payload as Record<string, unknown>);
      return new Response(JSON.stringify({ id: '99990001-9999-4999-8999-999999999999' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    throw new Error(`Unexpected fetch: ${method} ${url.toString()}`);
  }) as typeof fetch;

  return {
    auditLogs,
    restore: () => {
      globalThis.fetch = origFetch;
    },
  };
}

async function runApi(
  routePath: string,
  urlStr: string,
  user: { id: string; email: string } | null,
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
      if (user) {
        headers.set(
          'cookie',
          `sb-projref-auth-token=${buildFakeSessionCookieValue(user.id, user.email)}`
        );
      }
      const requestCookies = new RequestCookies(headers);
      const parsedUrl = new URL(urlStr);
      const request = new NextRequest(urlStr, { method: 'GET', headers });
      const workStore = {
        route: routePath,
        page: routePath,
        isStaticGeneration: false,
        forceDynamic: true,
        fetchCache: undefined,
        isOnDemandRevalidate: false,
        revalidate: false,
        forceStatic: false,
        dynamicShouldError: false,
        pendingRevalidates: {},
        incrementalCache: undefined,
        isDraftMode: false,
      };
      const requestStore = {
        type: 'request' as const,
        phase: 'action' as const,
        url: { pathname: parsedUrl.pathname, search: parsedUrl.search },
        headers,
        cookies: requestCookies,
        mutableCookies: requestCookies,
        userspaceMutableCookies: requestCookies,
        draftMode: { isEnabled: false, enable: () => {}, disable: () => {} },
        renderResumeDataCache: null,
        isHmrRefresh: false,
        serverComponentsHmrCache: undefined,
        implicitTags: { tags: [], expiration: 0 },
      };

      await workAsyncStorage.run(
        workStore as unknown as Parameters<typeof workAsyncStorage.run>[0],
        async () => {
          await workUnitAsyncStorage.run(
            requestStore as unknown as Parameters<typeof workUnitAsyncStorage.run>[0],
            async () => {
              response = await handler(request);
            }
          );
        }
      );
    }
  );
  return response;
}

test('export and report routes return 403 for unauthorized roles', async () => {
  const { restore } = installFetchMock();
  const driverUser = { id: DRIVER_ID, email: 'driver@52logisticsinc.com' };
  const recruiterUser = { id: RECRUITER_ID, email: 'recruiter@52logisticsinc.com' };

  try {
    const recDenied = await runApi(
      '/api/recruiter/exports',
      'https://staging.52logistics.test/api/recruiter/exports?format=pdf',
      driverUser,
      (req) => getRecruiterExport(req)
    );
    assert.equal(recDenied.status, 403);

    const adminReportDenied = await runApi(
      '/api/admin/reports',
      'https://staging.52logistics.test/api/admin/reports?type=applications&format=pdf',
      recruiterUser,
      (req) => getAdminReports(req)
    );
    assert.equal(adminReportDenied.status, 403);

    const adminSysDenied = await runApi(
      '/api/admin/systems/progress/export',
      'https://staging.52logistics.test/api/admin/systems/progress/export',
      recruiterUser,
      (req) => getAdminSystemsProgressExport(req)
    );
    assert.equal(adminSysDenied.status, 403);
  } finally {
    restore();
  }
});

test('PDF exports on recruiter/exports and admin/reports are watermarked, cached no-store, timestamped, and audited without applicant text', async () => {
  const { auditLogs, restore } = installFetchMock();
  const recruiterUser = { id: RECRUITER_ID, email: 'recruiter@52logisticsinc.com' };
  const adminUser = { id: ADMIN_ID, email: 'admin@52logisticsinc.com' };

  try {
    // 1. Recruiter PDF export with search query q=JaneApplicant
    const recPdfRes = await runApi(
      '/api/recruiter/exports',
      'https://staging.52logistics.test/api/recruiter/exports?format=pdf&status=ready_for_review&q=JaneApplicant',
      recruiterUser,
      (req) => getRecruiterExport(req)
    );
    assert.equal(recPdfRes.status, 200);
    assert.equal(recPdfRes.headers.get('content-type'), 'application/pdf');
    assert.equal(recPdfRes.headers.get('cache-control'), 'no-store');
    assert.match(
      recPdfRes.headers.get('content-disposition') || '',
      /^attachment; filename="52logistics-applications-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.pdf"$/
    );

    const recPdfText = await extractPdfContentStreamsText(new Uint8Array(await recPdfRes.arrayBuffer()));
    assert.ok(recPdfText.includes('Confidential - 52 Logistics'));
    assert.ok(recPdfText.includes('recruiter@52logisticsinc.com'));
    assert.ok(recPdfText.includes(RECRUITER_ID.slice(0, 8)));
    assert.ok(recPdfText.includes('How Heard'));
    assert.ok(recPdfText.includes('Employee / Driver Referral'));
    assert.ok(recPdfText.includes('Total 6y / 3y 3y / 10y 6y / Dbl 2y / T Yes'));
    assert.ok(recPdfText.includes('MVR_CHECK'));

    const recAudit = auditLogs[0];
    assert.equal(recAudit?.action, 'recruiter_exported_applications');
    const recMeta = recAudit?.metadata as Record<string, unknown>;
    assert.equal(recMeta?.format, 'pdf');
    assert.equal(recMeta?.rowCount, 1);
    assert.equal(recMeta?.watermarked, true);
    assert.deepEqual(recMeta?.filters, {
      status: 'ready_for_review',
      jobId: 'all',
      terminalId: 'all',
      hasSearchQuery: true,
      from: null,
      to: null,
    });
    assert.equal(JSON.stringify(recAudit).includes('JaneApplicant'), false);
    assert.equal(JSON.stringify(recAudit).includes('Jane Applicant'), false);
    assert.equal(JSON.stringify(recAudit).includes('jane@example.com'), false);

    // 2. Admin PDF report
    const adminPdfRes = await runApi(
      '/api/admin/reports',
      `https://staging.52logistics.test/api/admin/reports?type=applications&format=pdf&terminalId=${TERMINAL_ID}`,
      adminUser,
      (req) => getAdminReports(req)
    );
    assert.equal(adminPdfRes.status, 200);
    assert.equal(adminPdfRes.headers.get('content-type'), 'application/pdf');
    assert.equal(adminPdfRes.headers.get('cache-control'), 'no-store');
    assert.match(
      adminPdfRes.headers.get('content-disposition') || '',
      /^attachment; filename="52logistics-applications-report-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.pdf"$/
    );

    const adminPdfText = await extractPdfContentStreamsText(
      new Uint8Array(await adminPdfRes.arrayBuffer())
    );
    assert.ok(adminPdfText.includes('Confidential - 52 Logistics'));
    assert.ok(adminPdfText.includes('admin@52logisticsinc.com'));
    assert.ok(adminPdfText.includes(ADMIN_ID.slice(0, 8)));
    assert.ok(adminPdfText.includes('6/3/6/2/Yes'));
    assert.ok(adminPdfText.includes('MVR_CHECK'));

    const adminAudit = auditLogs[1];
    assert.equal(adminAudit?.action, 'admin_report_exported');
    const adminMeta = adminAudit?.metadata as Record<string, unknown>;
    assert.equal(adminMeta?.format, 'pdf');
    assert.equal(adminMeta?.terminalId, TERMINAL_ID);
    assert.equal(adminMeta?.status, 'all');
    assert.equal(adminMeta?.rowCount, 1);
    assert.equal(adminMeta?.watermarked, true);
    assert.equal(JSON.stringify(adminAudit).includes('Jane Applicant'), false);
  } finally {
    restore();
  }
});

test('PDF exports fail closed with HTTP 500 when watermarking fails', async (t) => {
  const { auditLogs, restore } = installFetchMock();
  const recruiterUser = { id: RECRUITER_ID, email: 'recruiter@52logisticsinc.com' };
  const adminUser = { id: ADMIN_ID, email: 'admin@52logisticsinc.com' };

  t.mock.method(PDFDocument, 'load', async () => {
    throw new Error('Simulated PDF watermark failure');
  });

  try {
    const recRes = await runApi(
      '/api/recruiter/exports',
      'https://staging.52logistics.test/api/recruiter/exports?format=pdf',
      recruiterUser,
      (req) => getRecruiterExport(req)
    );
    assert.equal(recRes.status, 500);
    assert.equal(recRes.headers.get('cache-control'), 'no-store');
    assert.match(recRes.headers.get('content-type') || '', /application\/json/);

    const adminRes = await runApi(
      '/api/admin/reports',
      'https://staging.52logistics.test/api/admin/reports?type=applications&format=pdf',
      adminUser,
      (req) => getAdminReports(req)
    );
    assert.equal(adminRes.status, 500);
    assert.equal(adminRes.headers.get('cache-control'), 'no-store');
    assert.match(adminRes.headers.get('content-type') || '', /application\/json/);

    assert.equal(auditLogs.length, 0);
  } finally {
    restore();
  }
});

test('CSV exports leave contents byte-for-byte unchanged, include no-store and UTC timestamp filenames, and audit cleanly', async () => {
  const { auditLogs, restore } = installFetchMock();
  const recruiterUser = { id: RECRUITER_ID, email: 'recruiter@52logisticsinc.com' };
  const adminUser = { id: ADMIN_ID, email: 'admin@52logisticsinc.com' };

  try {
    // 1. Recruiter CSV export
    const recCsvRes = await runApi(
      '/api/recruiter/exports',
      'https://staging.52logistics.test/api/recruiter/exports?format=csv&q=Jane',
      recruiterUser,
      (req) => getRecruiterExport(req)
    );
    assert.equal(recCsvRes.status, 200);
    assert.equal(recCsvRes.headers.get('content-type'), 'text/csv; charset=utf-8');
    assert.equal(recCsvRes.headers.get('cache-control'), 'no-store');
    assert.match(
      recCsvRes.headers.get('content-disposition') || '',
      /^attachment; filename="52logistics-applications-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.csv"$/
    );

    const expectedRecCsv = [
      '"Reference Number","Opening","Terminal","Applicant Name","Preferred Name","Email","Mobile Phone","Street Address","City / State / ZIP","CDL Expiration","Total Tractor-Trailer Yrs","Tractor-Trailer Yrs (Last 3 Yrs)","Tractor-Trailer Yrs (Last 10 Yrs)","Doubles/Triples Yrs","Doubles/Triples (T) Endorsement","Tractor-Trailer 2+ Yrs (Last 3 Yrs)","Tractor-Trailer 5+ Yrs (Last 10 Yrs)","How Heard","How Heard Detail","Application Status","Submitted Date","Assigned Recruiter","Missing Items Flagged","Qualification Review Flags","First Advantage Handoff Status","First Advantage External Case ID"',
      `"52L-2026-0001","Linehaul Driver (Mon-Fri)","Terminal 170 (170)","Jane Applicant","Jane","jane@example.com","610-555-0101","100 Main St","Allentown, PA, 18109","2028-05-01","6","3","6","2","Yes","Yes","Yes","Employee / Driver Referral","'=Employee","Recruiter Review","2026-12-01","Riley Recruiter","No","MVR_CHECK","invited","FADV-123"`,
    ].join('\r\n');
    assert.equal(await recCsvRes.text(), expectedRecCsv);

    // 2. Admin Applications Report CSV
    const adminCsvRes = await runApi(
      '/api/admin/reports',
      'https://staging.52logistics.test/api/admin/reports?type=applications&format=csv',
      adminUser,
      (req) => getAdminReports(req)
    );
    assert.equal(adminCsvRes.status, 200);
    assert.equal(adminCsvRes.headers.get('content-type'), 'text/csv; charset=utf-8');
    assert.equal(adminCsvRes.headers.get('cache-control'), 'no-store');
    assert.match(
      adminCsvRes.headers.get('content-disposition') || '',
      /^attachment; filename="52logistics-applications-report-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.csv"$/
    );
    const expectedAdminCsv = [
      'Reference #,Applicant,Position,Terminal,Source,Exp (T/3/10/D/T),Review Flags,Status,Submitted At',
      '52L-2026-0001,Jane Applicant,Linehaul Driver,Terminal 170,website,6/3/6/2/Yes,MVR_CHECK,Recruiter Review,2026-12-01',
    ].join('\r\n');
    assert.equal(await adminCsvRes.text(), expectedAdminCsv);

    // 3. Admin Systems Progress CSV
    const sysCsvRes = await runApi(
      '/api/admin/systems/progress/export',
      'https://staging.52logistics.test/api/admin/systems/progress/export?system=tripbuddy',
      adminUser,
      (req) => getAdminSystemsProgressExport(req)
    );
    assert.equal(sysCsvRes.status, 200);
    assert.equal(sysCsvRes.headers.get('content-type'), 'text/csv; charset=utf-8');
    assert.equal(sysCsvRes.headers.get('cache-control'), 'no-store');
    assert.match(
      sysCsvRes.headers.get('content-disposition') || '',
      /^attachment; filename="52logistics-systems-progress-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.csv"$/
    );
    const expectedSysCsv = [
      'Driver,Terminal,System,Lesson Version,State,Started,Quiz Passed,Practical Verified By,Practical Verified At,Completed,Due,Expires',
      'Driver One,Terminal 170,TripBuddy,v2,Complete,2026-12-01,2026-12-01,Alex Admin,2026-12-02,2026-12-02,2026-12-10,2027-12-02',
    ].join('\r\n');
    assert.equal(await sysCsvRes.text(), expectedSysCsv);

    assert.equal(auditLogs.length, 3);
    assert.equal((auditLogs[0]?.metadata as Record<string, unknown>)?.format, 'csv');
    assert.equal((auditLogs[1]?.metadata as Record<string, unknown>)?.format, 'csv');
    assert.equal((auditLogs[2]?.metadata as Record<string, unknown>)?.format, 'csv');
    assert.equal((auditLogs[2]?.metadata as Record<string, unknown>)?.rowCount, 1);
    assert.equal(JSON.stringify(auditLogs).includes('Jane Applicant'), false);
    assert.equal(JSON.stringify(auditLogs).includes('Driver One'), false);
  } finally {
    restore();
  }
});
