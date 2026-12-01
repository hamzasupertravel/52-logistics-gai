import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { EMPTY_APPLICATION_FORM, type ApplicationFormPayload } from '@/lib/recruiting/validation';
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

function buildValidSubmitAnswers(): ApplicationFormPayload {
  return {
    ...EMPTY_APPLICATION_FORM,
    jobSlug: 't170-linehaul-sun-thu',
    legalName: 'Jordan Vance',
    email: 'jordan.vance@example.com',
    mobilePhone: '717-555-0142',
    streetAddress: '510 Industrial Dr',
    city: 'Lewisberry',
    state: 'PA',
    zip: '17339',
    preferredContact: 'email' as const,
    age21Confirmed: true,
    howHeard: 'indeed' as const,
    howHeardDetail: 'Sponsored posting',
    authorizedToWork: 'yes' as const,
    cdlStatus: 'active_cdl_a' as const,
    cdlClass: 'Class A' as const,
    cdlState: 'PA',
    cdlExpiration: '08/2028',
    endorsements: ['Doubles/Triples (T)'],
    commercialDrivingYears: '4',
    tractorTrailer2of3: 'yes' as const,
    tractorTrailer5of10: 'yes' as const,
    tractorTrailerMonths: '48',
    scheduleAvailability: 'Available Sun-Thu 9:30 AM until finished',
    startAvailability: 'two_weeks' as const,
    meetJobFunctions: 'yes' as const,
    dotMedicalCardStatus: 'current' as const,
    dotMedicalExpiration: '08/2027',
    complySafetyAttendanceDrugAlcohol: true,
    currentEmployerName: 'Keystone Freight',
    currentEmployerRole: 'Linehaul Driver',
    currentEmployerStart: '02/2022',
    permissionToContact: 'yes' as const,
    privacyNoticeAcknowledged: true,
    electronicConsentAccepted: true,
    certificationAccepted: true,
    typedSignature: 'Jordan Vance',
  };
}

async function runSubmit(params: {
  cdlUploadEnabled: boolean;
  dotMedicalUploadEnabled: boolean;
  uploadedFileKinds: string[];
  answersOverride?: Partial<ApplicationFormPayload>;
}) {
  const applicationId = '22222222-2222-4222-8222-222222222222';
  const jobId = '55555555-5555-4555-8555-555555555555';
  const rawToken = 'b'.repeat(64);
  const patchBodies: Record<string, unknown>[] = [];

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method || 'GET').toUpperCase();
    const rawBody = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;

    if (url.pathname === '/rest/v1/rpc/check_rate_limit') {
      return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (url.pathname === '/rest/v1/jobs' && method === 'GET') {
      return new Response(
        JSON.stringify({
          id: jobId,
          slug: 't170-linehaul-sun-thu',
          title: 'Terminal 170 Linehaul URR',
          days_schedule: 'Sunday-Thursday',
          hours_schedule: '9:30 AM until finished',
          status: 'published',
          terminal_id: '66666666-6666-4666-8666-666666666666',
          terminals: { id: '66666666-6666-4666-8666-666666666666', is_active: true },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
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

    if (url.pathname === '/rest/v1/applications' && method === 'GET') {
      return new Response(
        JSON.stringify({
          id: applicationId,
          reference_number: '52L-2026-0202',
          status: 'incomplete',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/settings' && method === 'GET') {
      const keyFilter = url.searchParams.get('key') || '';
      if (keyFilter.includes('cdl_upload_enabled')) {
        return new Response(
          JSON.stringify([
            {
              key: 'cdl_upload_enabled',
              verified: true,
              value: { enabled: params.cdlUploadEnabled },
            },
            {
              key: 'dot_medical_upload_enabled',
              verified: true,
              value: { enabled: params.dotMedicalUploadEnabled },
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('null', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (url.pathname === '/rest/v1/application_files' && method === 'GET') {
      return new Response(
        JSON.stringify(params.uploadedFileKinds.map((file_kind) => ({ file_kind }))),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/applications' && method === 'PATCH') {
      patchBodies.push(rawBody as Record<string, unknown>);
      return new Response(JSON.stringify([rawBody]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/content_blocks' && method === 'GET') {
      return new Response('null', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (url.pathname === '/rest/v1/email_templates' && method === 'GET') {
      return new Response('null', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (
      (url.pathname === '/rest/v1/application_submissions' ||
        url.pathname === '/rest/v1/status_history' ||
        url.pathname === '/rest/v1/fadv_handoffs' ||
        url.pathname === '/rest/v1/audit_log' ||
        url.pathname === '/rest/v1/notification_log') &&
      method === 'POST'
    ) {
      return new Response(JSON.stringify([{ id: '77777777-7777-4777-8777-777777777777' }]), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/resume_tokens' && method === 'PATCH') {
      return new Response(JSON.stringify([rawBody]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    throw new Error(`Unexpected fetch in submit test: ${method} ${url.toString()}`);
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
        const request = new NextRequest('https://staging.52logistics.test/api/applications/submit', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            resumeToken: rawToken,
            answers: {
              ...buildValidSubmitAnswers(),
              ...(params.answersOverride ?? {}),
            },
          }),
        });
        response = await POST(request);
      }
    );

    return { response, applicationPatchBody: patchBodies[0] ?? null };
  } finally {
    globalThis.fetch = origFetch;
  }
}

test('POST /api/applications/submit blocks missing required Step 5 documents with exact labels when settings enabled', async () => {
  const { response } = await runSubmit({
    cdlUploadEnabled: true,
    dotMedicalUploadEnabled: true,
    uploadedFileKinds: ['resume'],
  });

  assert.equal(response.status, 400);
  const body = await response.json();
  assert.deepEqual(body.missingDocuments, ['CDL front', 'CDL back', 'DOT medical card']);
  assert.match(body.error, /CDL front, CDL back, DOT medical card/);
});

test('POST /api/applications/submit succeeds when all required Step 5 documents exist and stores flags without blocking', async () => {
  const { response, applicationPatchBody } = await runSubmit({
    cdlUploadEnabled: true,
    dotMedicalUploadEnabled: true,
    uploadedFileKinds: ['cdl_front', 'cdl_back', 'dot_medical_card'],
    answersOverride: {
      cdlExpiration: '01/2020',
      tractorTrailer2of3: 'no',
      tractorTrailer5of10: 'no',
    },
  });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.ok(applicationPatchBody);

  const flags = (applicationPatchBody?.qualification_flags ?? []) as Array<{ code: string; label: string }>;
  assert.ok(flags.some((f) => f.code === 'cdl_expiration_past'));
  assert.ok(
    flags.some(
      (f) =>
        f.code === 'experience_requirement_not_met' &&
        f.label === 'Does not meet the 2-in-3 or 5-in-10 tractor-trailer experience rule - human review'
    )
  );
});

test('POST /api/applications/submit allows submission without docs when admin upload settings are disabled', async () => {
  const { response } = await runSubmit({
    cdlUploadEnabled: false,
    dotMedicalUploadEnabled: false,
    uploadedFileKinds: [],
  });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
});
