import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { MAX_RESUME_FILE_BYTES } from '@/lib/recruiting/validation';
import { POST as uploadUrlPost } from './route';
import { POST as uploadConfirmPost } from '../upload-confirm/route';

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

async function callRoute(
  handler: (req: NextRequest) => Promise<Response>,
  urlStr: string,
  body: Record<string, unknown>
) {
  const applicationId = '22222222-2222-4222-8222-222222222222';
  let settingsQueried = false;
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method || 'GET').toUpperCase();

    if (url.pathname === '/rest/v1/rpc/check_rate_limit') {
      return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.pathname === '/rest/v1/settings') {
      settingsQueried = true;
      return new Response('null', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.pathname === '/rest/v1/resume_tokens' && method === 'GET') {
      return new Response(
        JSON.stringify({
          id: '33333333-3333-4333-8333-333333333333',
          application_id: applicationId,
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
          revoked_at: null,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.pathname.startsWith('/storage/v1/object/upload/sign/applicant-files/') && method === 'POST') {
      return new Response(JSON.stringify({ url: '/object/upload/sign/applicant-files/app/file?token=tok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch in upload route test: ${method} ${url.toString()}`);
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
        const req = new NextRequest(urlStr, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
        response = await handler(req);
      }
    );
    return { response, settingsQueried };
  } finally {
    globalThis.fetch = origFetch;
  }
}

test('upload-url and upload-confirm restrict new resumes to PDF/DOCX <= 10 MB, reject .doc and images, and ignore legacy CDL/DOT flags', async () => {
  const token = 'a'.repeat(64);
  const applicationId = '22222222-2222-4222-8222-222222222222';

  // 1. Rejects .doc on upload-url
  const docUrlRes = await callRoute(uploadUrlPost, 'https://staging.52logistics.test/api/applications/upload-url', {
    token,
    purpose: 'resume',
    fileKind: 'resume',
    originalFilename: 'driver_resume.doc',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    byteSize: 2048,
  });
  assert.equal(docUrlRes.response.status, 400);
  const docUrlBody = await docUrlRes.response.json();
  assert.match(docUrlBody.error, /Older Word \(\.doc\)/);

  // 2. Rejects image on upload-url for resume
  const imgUrlRes = await callRoute(uploadUrlPost, 'https://staging.52logistics.test/api/applications/upload-url', {
    token,
    purpose: 'resume',
    fileKind: 'resume',
    originalFilename: 'resume.jpg',
    mimeType: 'image/jpeg',
    byteSize: 2048,
  });
  assert.equal(imgUrlRes.response.status, 400);
  const imgUrlBody = await imgUrlRes.response.json();
  assert.match(imgUrlBody.error, /PDF or Word \(\.docx\)/);

  // 3. Rejects > 10 MB on upload-url for resume
  const bigUrlRes = await callRoute(uploadUrlPost, 'https://staging.52logistics.test/api/applications/upload-url', {
    token,
    purpose: 'resume',
    fileKind: 'resume',
    originalFilename: 'resume.pdf',
    mimeType: 'application/pdf',
    byteSize: MAX_RESUME_FILE_BYTES + 1,
  });
  assert.equal(bigUrlRes.response.status, 400);
  const bigUrlBody = await bigUrlRes.response.json();
  assert.match(bigUrlBody.error, /10 MB/);

  // 4. Rejects image on upload-confirm for resume
  const imgConfirmRes = await callRoute(
    uploadConfirmPost,
    'https://staging.52logistics.test/api/applications/upload-confirm',
    {
      token,
      purpose: 'resume',
      fileKind: 'resume',
      storagePath: `applications/${applicationId}/test.jpg`,
      originalFilename: 'resume.jpg',
      mimeType: 'image/jpeg',
      byteSize: 2048,
    }
  );
  assert.equal(imgConfirmRes.response.status, 400);

  // 5. Rejects .docx for cdl_front
  const docxCdlRes = await callRoute(uploadUrlPost, 'https://staging.52logistics.test/api/applications/upload-url', {
    token,
    purpose: 'resume',
    fileKind: 'cdl_front',
    originalFilename: 'cdl.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    byteSize: 2048,
  });
  assert.equal(docxCdlRes.response.status, 400);

  // 6. Allows PDF/DOCX for resume and HEIC for cdl_front without querying legacy cdl/dot toggle settings
  const pdfResumeRes = await callRoute(uploadUrlPost, 'https://staging.52logistics.test/api/applications/upload-url', {
    token,
    purpose: 'resume',
    fileKind: 'resume',
    originalFilename: 'resume.pdf',
    mimeType: 'application/pdf',
    byteSize: 1024 * 1024,
  });
  assert.equal(pdfResumeRes.response.status, 200);
  assert.equal(pdfResumeRes.settingsQueried, false);

  const heicCdlRes = await callRoute(uploadUrlPost, 'https://staging.52logistics.test/api/applications/upload-url', {
    token,
    purpose: 'resume',
    fileKind: 'cdl_front',
    originalFilename: 'IMG_001.HEIC',
    mimeType: 'image/heic',
    byteSize: 11 * 1024 * 1024,
  });
  assert.equal(heicCdlRes.response.status, 200);
  assert.equal(heicCdlRes.settingsQueried, false);
});
