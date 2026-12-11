import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { MAX_WATERMARK_FILE_BYTES } from '@/lib/security/watermark-text';
import { watermarkAdapters } from '@/lib/security/watermark';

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

const { GET: getHandbookDownload } = await import('./handbook/[id]/download/route');
const { GET: getAnnouncementAttachment } = await import('./announcements/[id]/attachment/route');
const { GET: getRecruiterAppFile } = await import(
  '@/app/api/recruiter/applications/[id]/files/[fileId]/route'
);

const DRIVER_ID = '11110170-1111-4111-8111-111111111170';
const RECRUITER_ID = '11110003-1111-4111-8111-111111111111';
const DISABLED_ID = '11110004-1111-4111-8111-111111111111';
const T170_ID = 'aaaa1170-1111-4111-8111-111111111170';
const HANDBOOK_ID = 'bbbb0001-1111-4111-8111-111111111111';
const ACK_ID = 'cccc0001-1111-4111-8111-111111111111';
const ANN_PNG_ID = 'dddd0001-1111-4111-8111-111111111111';
const ANN_DOCX_ID = 'dddd0002-1111-4111-8111-111111111111';
const ANN_BAD_PDF_ID = 'dddd0003-1111-4111-8111-111111111111';
const APP_ID = 'eeee0001-1111-4111-8111-111111111111';
const FILE_PDF_ID = 'ffff0001-1111-4111-8111-111111111111';
const FILE_DOCX_ID = 'ffff0002-1111-4111-8111-111111111111';
const FILE_BAD_PDF_ID = 'ffff0003-1111-4111-8111-111111111111';
const FILE_HUGE_ID = 'ffff0004-1111-4111-8111-111111111111';
const FILE_HEIC_ID = 'ffff0005-1111-4111-8111-111111111111';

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

async function createFixtures() {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.addPage([612, 792]);
  const validPdfBytes = await pdfDoc.save();

  const validPngBytes = new Uint8Array(
    await sharp({
      create: { width: 240, height: 120, channels: 3, background: { r: 245, g: 245, b: 245 } },
    })
      .png()
      .toBuffer()
  );

  const validJpegBytes = new Uint8Array(
    await sharp({
      create: { width: 220, height: 140, channels: 3, background: { r: 235, g: 240, b: 250 } },
    })
      .jpeg()
      .toBuffer()
  );

  const fakeHeicBytes = new TextEncoder().encode('FAKE_HEIC_PHOTO_PAYLOAD');
  const docxBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
  const corruptPdfBytes = new TextEncoder().encode('UNWATERMARKABLE_CORRUPT_PDF_MARKER');

  return { validPdfBytes, validPngBytes, validJpegBytes, fakeHeicBytes, docxBytes, corruptPdfBytes };
}

function installFetchMock(
  fixtures: Awaited<ReturnType<typeof createFixtures>>,
  options: { handbookCorrupt?: boolean } = {}
) {
  const auditLogs: Array<Record<string, unknown>> = [];

  const profiles: Record<string, Record<string, unknown>> = {
    [DRIVER_ID]: {
      id: DRIVER_ID,
      email: 'driver@52logisticsinc.com',
      full_name: 'Driver One',
      preferred_name: 'Driver One',
      role: 'driver',
      account_status: 'active',
      authorized_management: false,
      expires_at: null,
      mfa_enrolled: false,
    },
    [RECRUITER_ID]: {
      id: RECRUITER_ID,
      email: 'recruiter@52logisticsinc.com',
      full_name: 'Recruiter User',
      preferred_name: 'Recruiter',
      role: 'recruiter',
      account_status: 'active',
      authorized_management: false,
      expires_at: null,
      mfa_enrolled: true,
    },
    [DISABLED_ID]: {
      id: DISABLED_ID,
      email: 'disabled@52logisticsinc.com',
      full_name: 'Disabled Driver',
      preferred_name: 'Disabled',
      role: 'driver',
      account_status: 'disabled',
      authorized_management: false,
      expires_at: null,
      mfa_enrolled: false,
    },
  };

  const announcements: Record<string, Record<string, unknown>> = {
    [ANN_PNG_ID]: {
      id: ANN_PNG_ID,
      title: 'Safety Diagram',
      attachment_path: 'announcements/diagram.png',
      status: 'approved',
      terminal_ids: [T170_ID],
    },
    [ANN_DOCX_ID]: {
      id: ANN_DOCX_ID,
      title: 'Checklist Docx',
      attachment_path: 'announcements/checklist.docx',
      status: 'approved',
      terminal_ids: [T170_ID],
    },
    [ANN_BAD_PDF_ID]: {
      id: ANN_BAD_PDF_ID,
      title: 'Corrupt Attachment',
      attachment_path: 'announcements/broken.pdf',
      status: 'approved',
      terminal_ids: [T170_ID],
    },
  };

  const appFiles: Record<string, Record<string, unknown>> = {
    [FILE_PDF_ID]: {
      id: FILE_PDF_ID,
      application_id: APP_ID,
      file_kind: 'resume',
      original_filename: 'Applicant Resume.pdf',
      mime_type: 'application/pdf',
      byte_size: fixtures.validPdfBytes.byteLength,
      storage_path: `${APP_ID}/resume.pdf`,
      scan_status: 'clean',
    },
    [FILE_DOCX_ID]: {
      id: FILE_DOCX_ID,
      application_id: APP_ID,
      file_kind: 'resume',
      original_filename: 'Applicant Resume.docx',
      mime_type:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      byte_size: fixtures.docxBytes.byteLength,
      storage_path: `${APP_ID}/resume.docx`,
      scan_status: 'clean',
    },
    [FILE_BAD_PDF_ID]: {
      id: FILE_BAD_PDF_ID,
      application_id: APP_ID,
      file_kind: 'cdl_front',
      original_filename: 'Corrupt.pdf',
      mime_type: 'application/pdf',
      byte_size: fixtures.corruptPdfBytes.byteLength,
      storage_path: `${APP_ID}/corrupt.pdf`,
      scan_status: 'clean',
    },
    [FILE_HUGE_ID]: {
      id: FILE_HUGE_ID,
      application_id: APP_ID,
      file_kind: 'cdl_front',
      original_filename: 'HugeScan.pdf',
      mime_type: 'application/pdf',
      byte_size: MAX_WATERMARK_FILE_BYTES + 1024,
      storage_path: `${APP_ID}/huge.pdf`,
      scan_status: 'clean',
    },
    [FILE_HEIC_ID]: {
      id: FILE_HEIC_ID,
      application_id: APP_ID,
      file_kind: 'cdl_front',
      original_filename: 'Driver License.heic',
      mime_type: 'image/heic',
      byte_size: fixtures.fakeHeicBytes.byteLength,
      storage_path: `${APP_ID}/cdl.heic`,
      scan_status: 'clean',
    },
  };

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(urlStr);
    const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const accept = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined)).get('accept') || '';
    const wantsSingle = accept.includes('vnd.pgrst.object+json');

    if (url.pathname === '/auth/v1/user') {
      const auth = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined)).get('authorization') || '';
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
      const row = profiles[idParam] ?? null;
      return new Response(JSON.stringify(wantsSingle ? row : row ? [row] : []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/drivers') {
      const idParam = url.searchParams.get('id')?.replace(/^eq\./, '') || '';
      const row =
        idParam === DRIVER_ID
          ? {
              id: DRIVER_ID,
              user_id: DRIVER_ID,
              terminal_id: T170_ID,
              status: 'active',
              disabled_at: null,
              terminals: { name: 'Terminal 170', code: '170' },
            }
          : null;
      return new Response(JSON.stringify(wantsSingle ? row : row ? [row] : []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/handbook_versions') {
      const idParam = url.searchParams.get('id')?.replace(/^eq\./, '') || '';
      const row =
        idParam === HANDBOOK_ID
          ? {
              id: HANDBOOK_ID,
              version_label: '2026.1',
              title: '52 Logistics Driver Handbook',
              content_markdown: '# Handbook',
              pdf_storage_path: 'handbook/v2026-1.pdf',
              approval_state: 'approved',
              acknowledgement_statement: 'I acknowledge the handbook.',
            }
          : null;
      return new Response(JSON.stringify(wantsSingle ? row : row ? [row] : []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/acknowledgements') {
      const row = {
        id: ACK_ID,
        exact_statement: 'I acknowledge the handbook.',
        signature_name: 'Driver One',
        signature_data: null,
        signed_at: '2026-12-01T12:00:00Z',
      };
      return new Response(JSON.stringify(wantsSingle ? row : [row]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/announcements') {
      const idParam = url.searchParams.get('id')?.replace(/^eq\./, '') || '';
      const row = announcements[idParam] ?? null;
      return new Response(JSON.stringify(wantsSingle ? row : row ? [row] : []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/application_files') {
      const idParam = url.searchParams.get('id')?.replace(/^eq\./, '') || '';
      const appParam = url.searchParams.get('application_id')?.replace(/^eq\./, '') || '';
      const candidate = appFiles[idParam];
      const row = candidate && candidate.application_id === appParam ? candidate : null;
      return new Response(JSON.stringify(wantsSingle ? row : row ? [row] : []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/audit_log' && method === 'POST') {
      const payload = init?.body ? JSON.parse(String(init.body)) : {};
      auditLogs.push(payload as Record<string, unknown>);
      return new Response(JSON.stringify({ id: '99990001-9999-4999-8999-999999999999' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/storage/v1/object/portal-documents/handbook/v2026-1.pdf') {
      const body = options.handbookCorrupt ? fixtures.corruptPdfBytes : fixtures.validPdfBytes;
      return new Response(Buffer.from(body), {
        status: 200,
        headers: { 'Content-Type': 'application/pdf' },
      });
    }

    if (url.pathname === '/storage/v1/object/portal-documents/announcements/diagram.png') {
      return new Response(Buffer.from(fixtures.validPngBytes), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      });
    }

    if (url.pathname === '/storage/v1/object/portal-documents/announcements/checklist.docx') {
      return new Response(Buffer.from(fixtures.docxBytes), {
        status: 200,
        headers: {
          'Content-Type':
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        },
      });
    }

    if (url.pathname === '/storage/v1/object/portal-documents/announcements/broken.pdf') {
      return new Response(Buffer.from(fixtures.corruptPdfBytes), {
        status: 200,
        headers: { 'Content-Type': 'application/pdf' },
      });
    }

    if (url.pathname === `/storage/v1/object/applicant-files/${APP_ID}/resume.pdf`) {
      return new Response(Buffer.from(fixtures.validPdfBytes), {
        status: 200,
        headers: { 'Content-Type': 'application/pdf' },
      });
    }

    if (url.pathname === `/storage/v1/object/applicant-files/${APP_ID}/resume.docx`) {
      return new Response(Buffer.from(fixtures.docxBytes), {
        status: 200,
        headers: {
          'Content-Type':
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        },
      });
    }

    if (url.pathname === `/storage/v1/object/applicant-files/${APP_ID}/corrupt.pdf`) {
      return new Response(Buffer.from(fixtures.corruptPdfBytes), {
        status: 200,
        headers: { 'Content-Type': 'application/pdf' },
      });
    }

    if (url.pathname === `/storage/v1/object/applicant-files/${APP_ID}/cdl.heic`) {
      return new Response(Buffer.from(fixtures.fakeHeicBytes), {
        status: 200,
        headers: { 'Content-Type': 'image/heic' },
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
        url: { pathname: new URL(urlStr).pathname, search: '' },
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

test('protected download routes reject unauthenticated (401), wrong role (403), and disabled users', async () => {
  const fixtures = await createFixtures();
  const { restore } = installFetchMock(fixtures);

  try {
    // 1. Unauthenticated -> 401 across all 3 routes
    assert.equal(
      (
        await runApi(
          '/api/portal/handbook/[id]/download',
          `https://staging.52logistics.test/api/portal/handbook/${HANDBOOK_ID}/download`,
          null,
          (req) => getHandbookDownload(req, { params: Promise.resolve({ id: HANDBOOK_ID }) })
        )
      ).status,
      401
    );
    assert.equal(
      (
        await runApi(
          '/api/portal/announcements/[id]/attachment',
          `https://staging.52logistics.test/api/portal/announcements/${ANN_PNG_ID}/attachment`,
          null,
          (req) => getAnnouncementAttachment(req, { params: Promise.resolve({ id: ANN_PNG_ID }) })
        )
      ).status,
      401
    );
    assert.equal(
      (
        await runApi(
          '/api/recruiter/applications/[id]/files/[fileId]',
          `https://staging.52logistics.test/api/recruiter/applications/${APP_ID}/files/${FILE_PDF_ID}`,
          null,
          (req) =>
            getRecruiterAppFile(req, {
              params: Promise.resolve({ id: APP_ID, fileId: FILE_PDF_ID }),
            })
        )
      ).status,
      401
    );

    // 2. Wrong role -> 403
    assert.equal(
      (
        await runApi(
          '/api/portal/handbook/[id]/download',
          `https://staging.52logistics.test/api/portal/handbook/${HANDBOOK_ID}/download`,
          { id: RECRUITER_ID, email: 'recruiter@52logisticsinc.com' },
          (req) => getHandbookDownload(req, { params: Promise.resolve({ id: HANDBOOK_ID }) })
        )
      ).status,
      403
    );
    assert.equal(
      (
        await runApi(
          '/api/portal/announcements/[id]/attachment',
          `https://staging.52logistics.test/api/portal/announcements/${ANN_PNG_ID}/attachment`,
          { id: RECRUITER_ID, email: 'recruiter@52logisticsinc.com' },
          (req) => getAnnouncementAttachment(req, { params: Promise.resolve({ id: ANN_PNG_ID }) })
        )
      ).status,
      403
    );
    assert.equal(
      (
        await runApi(
          '/api/recruiter/applications/[id]/files/[fileId]',
          `https://staging.52logistics.test/api/recruiter/applications/${APP_ID}/files/${FILE_PDF_ID}`,
          { id: DRIVER_ID, email: 'driver@52logisticsinc.com' },
          (req) =>
            getRecruiterAppFile(req, {
              params: Promise.resolve({ id: APP_ID, fileId: FILE_PDF_ID }),
            })
        )
      ).status,
      403
    );

    // 3. Disabled user denied
    const disabledUser = { id: DISABLED_ID, email: 'disabled@52logisticsinc.com' };
    assert.equal(
      (
        await runApi(
          '/api/portal/handbook/[id]/download',
          `https://staging.52logistics.test/api/portal/handbook/${HANDBOOK_ID}/download`,
          disabledUser,
          (req) => getHandbookDownload(req, { params: Promise.resolve({ id: HANDBOOK_ID }) })
        )
      ).status,
      403
    );
    assert.equal(
      (
        await runApi(
          '/api/portal/announcements/[id]/attachment',
          `https://staging.52logistics.test/api/portal/announcements/${ANN_PNG_ID}/attachment`,
          disabledUser,
          (req) => getAnnouncementAttachment(req, { params: Promise.resolve({ id: ANN_PNG_ID }) })
        )
      ).status,
      403
    );
    assert.equal(
      (
        await runApi(
          '/api/recruiter/applications/[id]/files/[fileId]',
          `https://staging.52logistics.test/api/recruiter/applications/${APP_ID}/files/${FILE_PDF_ID}`,
          disabledUser,
          (req) =>
            getRecruiterAppFile(req, {
              params: Promise.resolve({ id: APP_ID, fileId: FILE_PDF_ID }),
            })
        )
      ).status,
      403
    );
  } finally {
    restore();
  }
});

test('handbook, announcement, and recruiter file routes watermark PDFs/images, stream unwatermarkable types with watermarked:false, and fail 500 on corrupt PDF', async () => {
  const fixtures = await createFixtures();
  const { auditLogs, restore } = installFetchMock(fixtures);
  const driverUser = { id: DRIVER_ID, email: 'driver@52logisticsinc.com' };
  const recruiterUser = { id: RECRUITER_ID, email: 'recruiter@52logisticsinc.com' };

  try {
    // Handbook download -> watermarked PDF + no-store + audit metadata.watermarked:true
    const handbookRes = await runApi(
      '/api/portal/handbook/[id]/download',
      `https://staging.52logistics.test/api/portal/handbook/${HANDBOOK_ID}/download`,
      driverUser,
      (req) => getHandbookDownload(req, { params: Promise.resolve({ id: HANDBOOK_ID }) })
    );
    assert.equal(handbookRes.status, 200);
    assert.equal(handbookRes.headers.get('content-type'), 'application/pdf');
    assert.equal(handbookRes.headers.get('cache-control'), 'no-store');
    const handbookPdf = await PDFDocument.load(await handbookRes.arrayBuffer());
    assert.equal(handbookPdf.getPageCount(), 1);
    const handbookAudit = auditLogs.find((a) => a.action === 'handbook_downloaded');
    assert.equal((handbookAudit?.metadata as Record<string, unknown>)?.watermarked, true);

    // Announcement PNG -> watermarked PNG + no-store
    const annPngRes = await runApi(
      '/api/portal/announcements/[id]/attachment',
      `https://staging.52logistics.test/api/portal/announcements/${ANN_PNG_ID}/attachment`,
      driverUser,
      (req) => getAnnouncementAttachment(req, { params: Promise.resolve({ id: ANN_PNG_ID }) })
    );
    assert.equal(annPngRes.status, 200);
    assert.equal(annPngRes.headers.get('content-type'), 'image/png');
    assert.equal(annPngRes.headers.get('cache-control'), 'no-store');
    const annPngMeta = await sharp(Buffer.from(await annPngRes.arrayBuffer())).metadata();
    assert.equal(annPngMeta.format, 'png');
    assert.equal(annPngMeta.width, 240);

    // Announcement DOCX -> streamed unwatermarked with metadata.watermarked:false
    const annDocxRes = await runApi(
      '/api/portal/announcements/[id]/attachment',
      `https://staging.52logistics.test/api/portal/announcements/${ANN_DOCX_ID}/attachment`,
      driverUser,
      (req) => getAnnouncementAttachment(req, { params: Promise.resolve({ id: ANN_DOCX_ID }) })
    );
    assert.equal(annDocxRes.status, 200);
    assert.equal(annDocxRes.headers.get('cache-control'), 'no-store');
    assert.deepEqual(new Uint8Array(await annDocxRes.arrayBuffer()), fixtures.docxBytes);
    const annAudits = auditLogs.filter((a) => a.action === 'announcement_attachment_downloaded');
    assert.equal((annAudits[0]?.metadata as Record<string, unknown>)?.watermarked, true);
    assert.equal((annAudits[1]?.metadata as Record<string, unknown>)?.watermarked, false);

    // Announcement corrupt PDF -> 500, never returns unwatermarked bytes, logs pdf_unreadable
    const annBadRes = await runApi(
      '/api/portal/announcements/[id]/attachment',
      `https://staging.52logistics.test/api/portal/announcements/${ANN_BAD_PDF_ID}/attachment`,
      driverUser,
      (req) => getAnnouncementAttachment(req, { params: Promise.resolve({ id: ANN_BAD_PDF_ID }) })
    );
    assert.equal(annBadRes.status, 500);
    const annBadText = await annBadRes.text();
    assert.equal(annBadText.includes('UNWATERMARKABLE_CORRUPT_PDF_MARKER'), false);
    const annFailAudit = auditLogs.find((a) => a.action === 'announcement_attachment_download_failed');
    assert.equal((annFailAudit?.metadata as Record<string, unknown>)?.reason, 'pdf_unreadable');

    // Recruiter PDF -> binary attachment (no signedUrl JSON), no-store, no filename in audit
    const recPdfRes = await runApi(
      '/api/recruiter/applications/[id]/files/[fileId]',
      `https://staging.52logistics.test/api/recruiter/applications/${APP_ID}/files/${FILE_PDF_ID}`,
      recruiterUser,
      (req) =>
        getRecruiterAppFile(req, {
          params: Promise.resolve({ id: APP_ID, fileId: FILE_PDF_ID }),
        })
    );
    assert.equal(recPdfRes.status, 200);
    assert.equal(recPdfRes.headers.get('content-type'), 'application/pdf');
    assert.equal(recPdfRes.headers.get('cache-control'), 'no-store');
    assert.match(recPdfRes.headers.get('content-disposition') || '', /^attachment;/);
    const recPdfParsed = await PDFDocument.load(await recPdfRes.arrayBuffer());
    assert.equal(recPdfParsed.getPageCount(), 1);
    const recPdfAudit = auditLogs.find((a) => a.action === 'recruiter_accessed_application_file');
    assert.equal((recPdfAudit?.metadata as Record<string, unknown>)?.watermarked, true);
    assert.equal((recPdfAudit?.metadata as Record<string, unknown>)?.originalFilename, undefined);

    // Recruiter DOCX -> streamed with watermarked:false
    const recDocxRes = await runApi(
      '/api/recruiter/applications/[id]/files/[fileId]',
      `https://staging.52logistics.test/api/recruiter/applications/${APP_ID}/files/${FILE_DOCX_ID}`,
      recruiterUser,
      (req) =>
        getRecruiterAppFile(req, {
          params: Promise.resolve({ id: APP_ID, fileId: FILE_DOCX_ID }),
        })
    );
    assert.equal(recDocxRes.status, 200);
    assert.deepEqual(new Uint8Array(await recDocxRes.arrayBuffer()), fixtures.docxBytes);
    const recAudits = auditLogs.filter((a) => a.action === 'recruiter_accessed_application_file');
    assert.equal((recAudits[1]?.metadata as Record<string, unknown>)?.watermarked, false);

    // Recruiter corrupt/encrypted PDF -> 422 with safe guidance, no file bytes, audited as recruiter_file_access_failed
    const recBadRes = await runApi(
      '/api/recruiter/applications/[id]/files/[fileId]',
      `https://staging.52logistics.test/api/recruiter/applications/${APP_ID}/files/${FILE_BAD_PDF_ID}`,
      recruiterUser,
      (req) =>
        getRecruiterAppFile(req, {
          params: Promise.resolve({ id: APP_ID, fileId: FILE_BAD_PDF_ID }),
        })
    );
    assert.equal(recBadRes.status, 422);
    assert.equal(recBadRes.headers.get('cache-control'), 'no-store');
    const recBadBody = (await recBadRes.json()) as { error?: string };
    assert.equal(
      recBadBody.error,
      'This PDF is password-protected or damaged and cannot be opened safely. Ask the applicant to upload a new copy.'
    );
    const recFailAudit = auditLogs.find((a) => a.action === 'recruiter_file_access_failed');
    assert.ok(recFailAudit);
    assert.equal((recFailAudit.metadata as Record<string, unknown>)?.reason, 'pdf_unreadable');
    assert.equal((recFailAudit.metadata as Record<string, unknown>)?.filename, undefined);
    assert.equal((recFailAudit.metadata as Record<string, unknown>)?.originalFilename, undefined);

    // Recruiter >15 MB file -> 413 rejected
    const recHugeRes = await runApi(
      '/api/recruiter/applications/[id]/files/[fileId]',
      `https://staging.52logistics.test/api/recruiter/applications/${APP_ID}/files/${FILE_HUGE_ID}`,
      recruiterUser,
      (req) =>
        getRecruiterAppFile(req, {
          params: Promise.resolve({ id: APP_ID, fileId: FILE_HUGE_ID }),
        })
    );
    assert.equal(recHugeRes.status, 413);
  } finally {
    restore();
  }
});

test('recruiter file route converts HEIC to watermarked JPEG (.jpg) when sharp supports HEIC, and falls back gracefully when unsupported', async (t) => {
  const fixtures = await createFixtures();
  const { auditLogs, restore } = installFetchMock(fixtures);
  const recruiterUser = { id: RECRUITER_ID, email: 'recruiter@52logisticsinc.com' };

  try {
    // 1. Supported HEIC -> converted JPEG, watermarked, filename .jpg
    const realSharp = watermarkAdapters.sharp;
    const supportedMock = t.mock.method(
      watermarkAdapters,
      'sharp',
      ((input?: Parameters<typeof sharp>[0], options?: Parameters<typeof sharp>[1]) => {
        if (
          input instanceof Uint8Array &&
          Buffer.from(input).equals(Buffer.from(fixtures.fakeHeicBytes))
        ) {
          return {
            rotate: () => ({
              jpeg: () => ({
                toBuffer: async () => Buffer.from(fixtures.validJpegBytes),
              }),
            }),
          } as unknown as ReturnType<typeof sharp>;
        }
        return realSharp(input, options);
      }) as typeof sharp
    );

    const heicConvertedRes = await runApi(
      '/api/recruiter/applications/[id]/files/[fileId]',
      `https://staging.52logistics.test/api/recruiter/applications/${APP_ID}/files/${FILE_HEIC_ID}`,
      recruiterUser,
      (req) =>
        getRecruiterAppFile(req, {
          params: Promise.resolve({ id: APP_ID, fileId: FILE_HEIC_ID }),
        })
    );
    assert.equal(heicConvertedRes.status, 200);
    assert.equal(heicConvertedRes.headers.get('content-type'), 'image/jpeg');
    assert.equal(heicConvertedRes.headers.get('cache-control'), 'no-store');
    assert.equal(
      heicConvertedRes.headers.get('content-disposition'),
      'attachment; filename="Driver License.jpg"'
    );
    const convertedMeta = await sharp(Buffer.from(await heicConvertedRes.arrayBuffer())).metadata();
    assert.equal(convertedMeta.format, 'jpeg');
    assert.equal(convertedMeta.width, 220);

    const convertedAudit = auditLogs[auditLogs.length - 1];
    assert.equal(convertedAudit?.action, 'recruiter_accessed_application_file');
    assert.equal((convertedAudit?.metadata as Record<string, unknown>)?.watermarked, true);

    supportedMock.mock.restore();

    // 2. Unsupported HEIC -> unwatermarked original bytes, .heic preserved, watermarkSkippedReason: heic_unsupported
    t.mock.method(
      watermarkAdapters,
      'sharp',
      (() => ({
        rotate: () => ({
          jpeg: () => ({
            toBuffer: async () => {
              throw new Error('libheif not available in this build');
            },
          }),
        }),
      })) as unknown as typeof sharp
    );

    const heicFallbackRes = await runApi(
      '/api/recruiter/applications/[id]/files/[fileId]',
      `https://staging.52logistics.test/api/recruiter/applications/${APP_ID}/files/${FILE_HEIC_ID}`,
      recruiterUser,
      (req) =>
        getRecruiterAppFile(req, {
          params: Promise.resolve({ id: APP_ID, fileId: FILE_HEIC_ID }),
        })
    );
    assert.equal(heicFallbackRes.status, 200);
    assert.equal(heicFallbackRes.headers.get('content-type'), 'image/heic');
    assert.equal(heicFallbackRes.headers.get('cache-control'), 'no-store');
    assert.equal(
      heicFallbackRes.headers.get('content-disposition'),
      'attachment; filename="Driver License.heic"'
    );
    assert.deepEqual(new Uint8Array(await heicFallbackRes.arrayBuffer()), fixtures.fakeHeicBytes);

    const fallbackAudit = auditLogs[auditLogs.length - 1];
    assert.equal(fallbackAudit?.action, 'recruiter_accessed_application_file');
    assert.equal((fallbackAudit?.metadata as Record<string, unknown>)?.watermarked, false);
    assert.equal(
      (fallbackAudit?.metadata as Record<string, unknown>)?.watermarkSkippedReason,
      'heic_unsupported'
    );
  } finally {
    restore();
  }
});

test('handbook download returns 500, logs pdf_unreadable, and never serves unwatermarked bytes if PDF watermarking fails', async () => {
  const fixtures = await createFixtures();
  const { auditLogs, restore } = installFetchMock(fixtures, { handbookCorrupt: true });
  const driverUser = { id: DRIVER_ID, email: 'driver@52logisticsinc.com' };

  try {
    const res = await runApi(
      '/api/portal/handbook/[id]/download',
      `https://staging.52logistics.test/api/portal/handbook/${HANDBOOK_ID}/download`,
      driverUser,
      (req) => getHandbookDownload(req, { params: Promise.resolve({ id: HANDBOOK_ID }) })
    );
    assert.equal(res.status, 500);
    const bodyText = await res.text();
    assert.equal(bodyText.includes('UNWATERMARKABLE_CORRUPT_PDF_MARKER'), false);
    assert.equal(auditLogs.filter((a) => a.action === 'handbook_downloaded').length, 0);
    const failAudit = auditLogs.find((a) => a.action === 'handbook_download_failed');
    assert.equal((failAudit?.metadata as Record<string, unknown>)?.reason, 'pdf_unreadable');
  } finally {
    restore();
  }
});
