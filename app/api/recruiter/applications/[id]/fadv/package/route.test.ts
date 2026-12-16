import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { unzipSync } from 'fflate';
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

function buildFakeSessionCookieValue(userId: string, aal: 'aal1' | 'aal2' = 'aal2') {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      aal,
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

async function runPackagePost(params: {
  role?: 'recruiter' | 'admin' | 'driver';
  aal?: 'aal1' | 'aal2';
  authenticated?: boolean;
  appStatus?: ApplicationStatus;
  cdlUploadEnabled?: boolean;
  dotMedicalUploadEnabled?: boolean;
  failUpload?: boolean;
  failSignUrl?: boolean;
  fileRows?: Array<{
    id: string;
    file_kind: string;
    original_filename: string;
    mime_type: string;
    storage_path: string;
    uploaded_at: string;
  }>;
  fileBytesByPath?: Record<string, Uint8Array>;
}) {
  const applicationId = '22222222-2222-4222-8222-222222222222';
  const recruiterId = '11111111-1111-4111-8111-111111111111';

  const auditInserts: Record<string, unknown>[] = [];
  const applicationUpdates: Record<string, unknown>[] = [];
  const statusHistoryInserts: Record<string, unknown>[] = [];
  const removedPackagePaths: string[] = [];
  let uploadedPackagePath: string | null = null;
  let uploadedPackageBytes: Uint8Array | null = null;
  let signedUrlRequestedTtl: number | null = null;
  let emailSentCount = 0;

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    );
    const method = (init?.method || 'GET').toUpperCase();

    if (url.pathname === '/auth/v1/user') {
      if (params.authenticated === false) {
        return new Response(JSON.stringify({ message: 'Invalid JWT' }), { status: 401 });
      }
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
          authorized_management: false,
          expires_at: null,
          mfa_enrolled: true,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/rpc/check_rate_limit') {
      return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (url.pathname === '/rest/v1/applications' && method === 'GET') {
      return new Response(
        JSON.stringify({
          id: applicationId,
          reference_number: '52L-2026-PKG1',
          status: params.appStatus ?? 'ready_to_invite_fadv',
          submitted_at: '2026-11-30T15:30:00Z',
          applicant_name: 'Jordan Applicant',
          preferred_name: 'Jordy',
          email: 'applicant@example.com',
          mobile_phone: '717-555-0101',
          city: 'Lewisberry',
          state: 'PA',
          zip: '17339',
          age_21_confirmed: true,
          age_18_confirmed: true,
          is_flex: false,
          flex_preferred_terminal: null,
          flex_days_available: [],
          flex_preferred_hours: null,
          flex_restrictions: null,
          fedex_id_status: 'none',
          fedex_id_number: null,
          answers: {
            streetAddress: '100 Haul Ln',
            authorizedToWork: 'yes',
            cdlStatus: 'active_cdl_a',
            cdlClass: 'Class A',
            cdlState: 'PA',
            cdlExpiration: '08/2028',
            endorsements: ['Doubles/Triples (T)'],
            tractorTrailer2of3: 'yes',
            tractorTrailer5of10: 'yes',
            tractorTrailerMonths: '60',
            scheduleAvailability: 'Sun-Thu nights',
            startAvailability: 'immediate',
            dotMedicalCardStatus: 'current',
            dotMedicalExpiration: '09/2027',
            currentEmployerName: 'Alpha Trucking',
            currentEmployerRole: 'Driver',
            currentEmployerStart: '01/2021',
            currentEmployerIsCurrent: true,
            currentCommercialRelevant: true,
            permissionToContact: 'yes',
            additionalEmployers: [],
            privacyNoticeAcknowledged: true,
            electronicConsentAccepted: true,
            complySafetyAttendanceDrugAlcohol: true,
            certificationAccepted: true,
          },
          jobs: {
            title: 'Terminal 170 Linehaul URR',
            days_schedule: 'Sunday-Thursday',
            terminal_location: 'Terminal 170 — Lewisberry, PA',
          },
          terminals: {
            name: 'Terminal 170',
            city: 'Lewisberry',
            state: 'PA',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/application_submissions' && method === 'GET') {
      return new Response(
        JSON.stringify({
          job_title_snapshot: 'Terminal 170 Linehaul URR',
          certification_text: 'Truthful information certification accepted.',
          typed_signature: 'Jordan Applicant',
          signed_at: '2026-11-30T15:30:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/application_files' && method === 'GET') {
      return new Response(JSON.stringify(params.fileRows ?? []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/settings' && method === 'GET') {
      return new Response(
        JSON.stringify([
          {
            key: 'cdl_upload_enabled',
            verified: true,
            value: { enabled: params.cdlUploadEnabled ?? true },
          },
          {
            key: 'dot_medical_upload_enabled',
            verified: true,
            value: { enabled: params.dotMedicalUploadEnabled ?? true },
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Storage: list objects in fadv-packages
    if (url.pathname === '/storage/v1/object/list/fadv-packages' && method === 'POST') {
      const reqBody = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      if (!reqBody.prefix) {
        return new Response(JSON.stringify([{ name: 'old-app', id: null }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify([
          {
            name: 'stale.zip',
            id: 'obj-stale',
            created_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
          },
          {
            name: 'recent.zip',
            id: 'obj-recent',
            created_at: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Storage: delete expired objects in fadv-packages
    if (url.pathname === '/storage/v1/object/fadv-packages' && method === 'DELETE') {
      const reqBody = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      if (Array.isArray(reqBody.prefixes)) {
        removedPackagePaths.push(...reqBody.prefixes);
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Storage: download from applicant-files
    if (url.pathname.startsWith('/storage/v1/object/applicant-files/') && method === 'GET') {
      const storagePath = decodeURIComponent(
        url.pathname.replace('/storage/v1/object/applicant-files/', '')
      );
      const bytes = params.fileBytesByPath?.[storagePath];
      if (!bytes) {
        return new Response(JSON.stringify({ message: 'Object not found' }), { status: 404 });
      }
      return new Response(Buffer.from(bytes), {
        status: 200,
        headers: { 'Content-Type': 'application/octet-stream' },
      });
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

    // Storage: upload ZIP to fadv-packages/<applicationId>/<timestamp>.zip
    if (url.pathname.startsWith('/storage/v1/object/fadv-packages/') && method === 'POST') {
      if (params.failUpload) {
        return new Response(JSON.stringify({ message: 'Simulated storage upload failure' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      uploadedPackagePath = decodeURIComponent(
        url.pathname.replace('/storage/v1/object/fadv-packages/', '')
      );
      if (init?.body instanceof Uint8Array || Buffer.isBuffer(init?.body)) {
        uploadedPackageBytes = new Uint8Array(init.body);
      } else if (init?.body instanceof Blob) {
        uploadedPackageBytes = new Uint8Array(await init.body.arrayBuffer());
      } else if (init?.body instanceof ArrayBuffer) {
        uploadedPackageBytes = new Uint8Array(init.body);
      } else if (typeof FormData !== 'undefined' && init?.body instanceof FormData) {
        const fileEntry = init.body.get('');
        if (fileEntry instanceof Blob) {
          uploadedPackageBytes = new Uint8Array(await fileEntry.arrayBuffer());
        }
      }
      return new Response(JSON.stringify({ Key: `fadv-packages/${uploadedPackagePath}` }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Storage: createSignedUrl
    if (url.pathname.startsWith('/storage/v1/object/sign/fadv-packages/') && method === 'POST') {
      if (params.failSignUrl) {
        return new Response(JSON.stringify({ message: 'Simulated signed URL failure' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const reqBody = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      signedUrlRequestedTtl = reqBody.expiresIn ?? null;
      return new Response(
        JSON.stringify({
          signedURL: `/object/sign/fadv-packages/${uploadedPackagePath}?token=signed-300s-token`,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/audit_log' && method === 'POST') {
      const rawBody = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      auditInserts.push(rawBody);
      return new Response(JSON.stringify({ id: '44444444-4444-4444-8444-444444444444' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/notification_log' && method === 'POST') {
      emailSentCount += 1;
      return new Response(JSON.stringify({ id: '55555555-5555-4555-8555-555555555555' }), {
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
        const cookieVal = buildFakeSessionCookieValue(recruiterId, params.aal ?? 'aal2');
        const headers = new Headers(
          params.authenticated === false
            ? {}
            : { cookie: `sb-projref-auth-token=${cookieVal}` }
        );
        const requestCookies = new RequestCookies(headers);
        const request = new NextRequest(
          `https://staging.52logistics.test/api/recruiter/applications/${applicationId}/fadv/package`,
          { method: 'POST', headers }
        );

        const workStore = {
          route: '/api/recruiter/applications/[id]/fadv/package',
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

    return {
      response,
      auditInserts,
      applicationUpdates,
      statusHistoryInserts,
      removedPackagePaths,
      uploadedPackagePath,
      uploadedPackageBytes,
      signedUrlRequestedTtl,
      emailSentCount,
    };
  } finally {
    globalThis.fetch = origFetch;
  }
}

test('POST /fadv/package enforces recruiter/admin role and MFA (aal2)', async () => {
  const unauth = await runPackagePost({ authenticated: false });
  assert.equal(unauth.response.status, 401);

  const noMfa = await runPackagePost({ role: 'recruiter', aal: 'aal1' });
  assert.equal(noMfa.response.status, 403);

  const wrongRole = await runPackagePost({ role: 'driver', aal: 'aal2' });
  assert.equal(wrongRole.response.status, 403);
});

test('POST /fadv/package returns 409 when application status is not allowed', async () => {
  for (const disallowed of ['new', 'incomplete', 'ready_for_review', 'hired', 'rejected'] as const) {
    const res = await runPackagePost({ appStatus: disallowed });
    assert.equal(res.response.status, 409);
    const body = await res.response.json();
    assert.match(body.error, /First Advantage package can only be prepared/);
  }
});

test('POST /fadv/package returns 409 listing missing CDL/DOT files even when legacy upload toggles are disabled', async () => {
  const res = await runPackagePost({
    appStatus: 'ready_to_invite_fadv',
    cdlUploadEnabled: false,
    dotMedicalUploadEnabled: false,
    fileRows: [
      {
        id: 'f1',
        file_kind: 'cdl_front',
        original_filename: 'front.jpg',
        mime_type: 'image/jpeg',
        storage_path: '22222222-2222-4222-8222-222222222222/front.jpg',
        uploaded_at: '2026-11-30T15:00:00Z',
      },
    ],
  });

  assert.equal(res.response.status, 409);
  const body = await res.response.json();
  assert.deepEqual(body.missingFiles, ['CDL back', 'DOT medical card']);
});

test('POST /fadv/package still builds a ZIP package for legacy applications without a resume when CDL and DOT card are present', async () => {
  const appId = '22222222-2222-4222-8222-222222222222';
  const cdlFrontBytes = Buffer.from('RAW_CDL_FRONT_JPG_BYTES');
  const cdlBackBytes = Buffer.from('RAW_CDL_BACK_PNG_BYTES');
  const medBytes = Buffer.from('%PDF-1.4\nRAW_MED_CARD_BYTES');

  const res = await runPackagePost({
    appStatus: 'ready_to_invite_fadv',
    cdlUploadEnabled: false,
    dotMedicalUploadEnabled: false,
    fileRows: [
      {
        id: 'f-front',
        file_kind: 'cdl_front',
        original_filename: 'front.jpg',
        mime_type: 'image/jpeg',
        storage_path: `${appId}/front.jpg`,
        uploaded_at: '2026-11-30T15:02:00Z',
      },
      {
        id: 'f-back',
        file_kind: 'cdl_back',
        original_filename: 'back.png',
        mime_type: 'image/png',
        storage_path: `${appId}/back.png`,
        uploaded_at: '2026-11-30T15:03:00Z',
      },
      {
        id: 'f-med',
        file_kind: 'dot_medical_card',
        original_filename: 'medical.pdf',
        mime_type: 'application/pdf',
        storage_path: `${appId}/med.pdf`,
        uploaded_at: '2026-11-30T15:04:00Z',
      },
    ],
    fileBytesByPath: {
      [`${appId}/front.jpg`]: cdlFrontBytes,
      [`${appId}/back.png`]: cdlBackBytes,
      [`${appId}/med.pdf`]: medBytes,
    },
  });

  assert.equal(res.response.status, 200);
  const body = await res.response.json();
  assert.equal(body.ok, true);
  assert.equal(body.status, 'fadv_package_prepared');
  assert.equal(body.statusLabel, 'First Advantage Document Package Prepared');
  assert.deepEqual(res.applicationUpdates, [{ status: 'fadv_package_prepared' }]);
  assert.equal(res.statusHistoryInserts.length, 1);
  assert.equal(res.statusHistoryInserts[0].from_status, 'ready_to_invite_fadv');
  assert.equal(res.statusHistoryInserts[0].to_status, 'fadv_package_prepared');
  assert.deepEqual(body.files, [
    '01_Application_52L-2026-PKG1.pdf',
    '03_CDL_Front_52L-2026-PKG1.jpg',
    '04_CDL_Back_52L-2026-PKG1.png',
    '05_DOT_Medical_Card_52L-2026-PKG1.pdf',
  ]);
});

test('POST /fadv/package builds ZIP with reference-named PDF and original bytes, pre-cleans expired objects, returns 300s signed URL, keeps later stages unchanged, and audits without URL/bytes', async () => {
  const appId = '22222222-2222-4222-8222-222222222222';
  const resumeBytes = Buffer.from('RAW_DOCX_RESUME_BYTES');
  const cdlFrontBytes = Buffer.from('RAW_CDL_FRONT_JPG_BYTES');
  const cdlBackBytes = Buffer.from('RAW_CDL_BACK_PNG_BYTES');
  const medBytes = Buffer.from('%PDF-1.4\nRAW_MED_CARD_BYTES');

  const res = await runPackagePost({
    appStatus: 'candidate_completing_fadv',
    cdlUploadEnabled: true,
    dotMedicalUploadEnabled: true,
    fileRows: [
      {
        id: 'f-resume',
        file_kind: 'resume',
        original_filename: 'Jordan_Applicant_CV.docx',
        mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        storage_path: `${appId}/resume.docx`,
        uploaded_at: '2026-11-30T15:01:00Z',
      },
      {
        id: 'f-front',
        file_kind: 'cdl_front',
        original_filename: 'front_pic.jpg',
        mime_type: 'image/jpeg',
        storage_path: `${appId}/front.jpg`,
        uploaded_at: '2026-11-30T15:02:00Z',
      },
      {
        id: 'f-back',
        file_kind: 'cdl_back',
        original_filename: 'back_pic.png',
        mime_type: 'image/png',
        storage_path: `${appId}/back.png`,
        uploaded_at: '2026-11-30T15:03:00Z',
      },
      {
        id: 'f-med',
        file_kind: 'dot_medical_card',
        original_filename: 'medical_card.pdf',
        mime_type: 'application/pdf',
        storage_path: `${appId}/med.pdf`,
        uploaded_at: '2026-11-30T15:04:00Z',
      },
    ],
    fileBytesByPath: {
      [`${appId}/resume.docx`]: resumeBytes,
      [`${appId}/front.jpg`]: cdlFrontBytes,
      [`${appId}/back.png`]: cdlBackBytes,
      [`${appId}/med.pdf`]: medBytes,
    },
  });

  assert.equal(res.response.status, 200);
  const body = await res.response.json();
  assert.equal(body.ok, true);
  assert.equal(body.status, 'candidate_completing_fadv');
  assert.equal(res.applicationUpdates.length, 0);
  assert.equal(res.statusHistoryInserts.length, 0);
  assert.equal(body.expiresInSeconds, 300);
  assert.ok(typeof body.url === 'string' && body.url.includes('signed-300s-token'));
  assert.deepEqual(body.files, [
    '01_Application_52L-2026-PKG1.pdf',
    '02_Resume_52L-2026-PKG1.docx',
    '03_CDL_Front_52L-2026-PKG1.jpg',
    '04_CDL_Back_52L-2026-PKG1.png',
    '05_DOT_Medical_Card_52L-2026-PKG1.pdf',
  ]);

  // Pre-cleanup removed only > 1 hour object
  assert.deepEqual(res.removedPackagePaths, ['old-app/stale.zip']);

  // Signed URL TTL 300s & path "<applicationId>/<timestamp>.zip"
  assert.equal(res.signedUrlRequestedTtl, 300);
  assert.ok(res.uploadedPackagePath && new RegExp(`^${appId}/\\d+\\.zip$`).test(res.uploadedPackagePath));
  assert.ok(res.uploadedPackageBytes);

  // Verify ZIP contents and unaltered original bytes
  const unzipped = unzipSync(res.uploadedPackageBytes!);
  assert.deepEqual(Object.keys(unzipped), body.files);
  assert.equal(
    Buffer.from(unzipped['01_Application_52L-2026-PKG1.pdf'].slice(0, 5)).toString('utf8'),
    '%PDF-'
  );
  assert.deepEqual(Buffer.from(unzipped['02_Resume_52L-2026-PKG1.docx']), resumeBytes);
  assert.deepEqual(Buffer.from(unzipped['03_CDL_Front_52L-2026-PKG1.jpg']), cdlFrontBytes);
  assert.deepEqual(Buffer.from(unzipped['04_CDL_Back_52L-2026-PKG1.png']), cdlBackBytes);
  assert.deepEqual(Buffer.from(unzipped['05_DOT_Medical_Card_52L-2026-PKG1.pdf']), medBytes);

  // Verify audit event logged cleanly without URL or file bytes, and zero emails sent
  assert.equal(res.emailSentCount, 0);
  assert.equal(res.auditInserts.length, 1);
  const audit = res.auditInserts[0];
  assert.equal(audit.action, 'fadv_package_prepared');
  const metadataStr = JSON.stringify(audit.metadata);
  assert.equal(metadataStr.includes('signed-300s-token'), false);
  assert.equal(metadataStr.includes('RAW_CDL_FRONT'), false);
  assert.equal((audit.metadata as Record<string, unknown>).referenceNumber, '52L-2026-PKG1');
});

test('POST /fadv/package regenerates in fadv_package_prepared without changing status, and leaves status untouched on failure', async () => {
  const appId = '22222222-2222-4222-8222-222222222222';
  const fileRows = [
    {
      id: 'f-front',
      file_kind: 'cdl_front',
      original_filename: 'front.jpg',
      mime_type: 'image/jpeg',
      storage_path: `${appId}/front.jpg`,
      uploaded_at: '2026-11-30T15:02:00Z',
    },
    {
      id: 'f-back',
      file_kind: 'cdl_back',
      original_filename: 'back.png',
      mime_type: 'image/png',
      storage_path: `${appId}/back.png`,
      uploaded_at: '2026-11-30T15:03:00Z',
    },
    {
      id: 'f-med',
      file_kind: 'dot_medical_card',
      original_filename: 'med.pdf',
      mime_type: 'application/pdf',
      storage_path: `${appId}/med.pdf`,
      uploaded_at: '2026-11-30T15:04:00Z',
    },
  ];
  const fileBytesByPath = {
    [`${appId}/front.jpg`]: Buffer.from('RAW_CDL_FRONT'),
    [`${appId}/back.png`]: Buffer.from('RAW_CDL_BACK'),
    [`${appId}/med.pdf`]: Buffer.from('%PDF-1.4\nMED'),
  };

  const regen = await runPackagePost({
    appStatus: 'fadv_package_prepared',
    fileRows,
    fileBytesByPath,
  });
  assert.equal(regen.response.status, 200);
  const regenBody = await regen.response.json();
  assert.equal(regenBody.status, 'fadv_package_prepared');
  assert.equal(regen.applicationUpdates.length, 0);
  assert.equal(regen.statusHistoryInserts.length, 0);

  const failedSign = await runPackagePost({
    appStatus: 'ready_to_invite_fadv',
    failSignUrl: true,
    fileRows,
    fileBytesByPath,
  });
  assert.equal(failedSign.response.status, 500);
  assert.equal(failedSign.applicationUpdates.length, 0);
  assert.equal(failedSign.statusHistoryInserts.length, 0);
});
