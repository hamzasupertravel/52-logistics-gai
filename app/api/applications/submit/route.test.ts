import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import {
  EMPTY_APPLICATION_FORM,
  EXPERIENCE_NOT_MET_FLAG_LABEL,
  type ApplicationFormPayload,
} from '@/lib/recruiting/validation';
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
    totalTractorTrailerYears: '4',
    tractorTrailerYearsLast3: '2.5',
    tractorTrailerYearsLast10: '4',
    doublesTriplesYears: '2',
    doublesTriplesEndorsement: 'yes' as const,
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
  minDoublesTriplesYears?: number;
  uploadedFileKinds: string[];
  answersOverride?: Partial<ApplicationFormPayload>;
  jobOverride?: {
    slug: string;
    title: string;
    days_schedule: string;
    hours_schedule: string;
    terminal_id: string | null;
    terminals: { id: string; is_active: boolean } | null;
  };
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
          slug: params.jobOverride?.slug ?? 't170-linehaul-sun-thu',
          title: params.jobOverride?.title ?? 'Terminal 170 — Harrisburg Linehaul URR',
          days_schedule: params.jobOverride?.days_schedule ?? 'Sunday-Thursday',
          hours_schedule: params.jobOverride?.hours_schedule ?? '9:30 AM until finished',
          status: 'published',
          terminal_id:
            params.jobOverride !== undefined
              ? params.jobOverride.terminal_id
              : '66666666-6666-4666-8666-666666666666',
          terminals:
            params.jobOverride !== undefined
              ? params.jobOverride.terminals
              : { id: '66666666-6666-4666-8666-666666666666', is_active: true },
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
      if (keyFilter.includes('min_doubles_triples_years')) {
        return new Response(
          params.minDoublesTriplesYears !== undefined
            ? JSON.stringify({ value: { years: params.minDoublesTriplesYears } })
            : 'null',
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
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

test('POST /api/applications/submit succeeds when all 4 required documents exist, derives legacy fields, and stores qualification flags without blocking', async () => {
  const { response, applicationPatchBody } = await runSubmit({
    cdlUploadEnabled: true,
    dotMedicalUploadEnabled: true,
    minDoublesTriplesYears: 3,
    uploadedFileKinds: ['resume', 'cdl_front', 'cdl_back', 'dot_medical_card'],
    answersOverride: {
      cdlExpiration: '01/2020',
      totalTractorTrailerYears: '3',
      tractorTrailerYearsLast3: '1',
      tractorTrailerYearsLast10: '3',
      doublesTriplesYears: '1',
      doublesTriplesEndorsement: 'no',
      endorsements: ['Doubles/Triples (T)'],
    },
  });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.ok(applicationPatchBody);

  const savedAnswers = (applicationPatchBody?.answers ?? {}) as Record<string, unknown>;
  assert.equal(savedAnswers.tractorTrailer2of3, 'no');
  assert.equal(savedAnswers.tractorTrailer5of10, 'no');
  assert.equal(savedAnswers.commercialDrivingYears, '3');

  const flags = (applicationPatchBody?.qualification_flags ?? []) as Array<{ code: string; label: string }>;
  assert.ok(flags.some((f) => f.code === 'cdl_expiration_past'));
  assert.ok(
    flags.some(
      (f) =>
        f.code === 'experience_requirement_not_met' && f.label === EXPERIENCE_NOT_MET_FLAG_LABEL
    )
  );
  assert.ok(flags.some((f) => f.code === 'doubles_triples_experience_below_minimum'));
  assert.ok(flags.some((f) => f.code === 'no_doubles_triples_listed'));
  assert.ok(flags.some((f) => f.code === 'doubles_triples_endorsement_conflict'));
});

test('POST /api/applications/submit ignores legacy upload toggles and blocks submission without all 4 documents', async () => {
  const { response: missingAll } = await runSubmit({
    cdlUploadEnabled: false,
    dotMedicalUploadEnabled: false,
    uploadedFileKinds: [],
  });

  assert.equal(missingAll.status, 400);
  const missingAllBody = await missingAll.json();
  assert.deepEqual(missingAllBody.missingDocuments, [
    'Resume',
    'CDL front',
    'CDL back',
    'DOT medical card',
  ]);

  const { response: missingResumeOnly } = await runSubmit({
    cdlUploadEnabled: false,
    dotMedicalUploadEnabled: false,
    uploadedFileKinds: ['cdl_front', 'cdl_back', 'dot_medical_card'],
  });
  assert.equal(missingResumeOnly.status, 400);
  const missingResumeBody = await missingResumeOnly.json();
  assert.deepEqual(missingResumeBody.missingDocuments, ['Resume']);
});

test('POST /api/applications/submit accepts simplified Flex application with terminal_id = null and no schedule/terminal preferences', async () => {
  const { response, applicationPatchBody } = await runSubmit({
    cdlUploadEnabled: false,
    dotMedicalUploadEnabled: false,
    uploadedFileKinds: ['resume', 'cdl_front', 'cdl_back', 'dot_medical_card'],
    jobOverride: {
      slug: 'flex-driver-program',
      title: 'Flex Driver Program',
      days_schedule: 'Shift-Based (No Fixed Schedule)',
      hours_schedule: 'Shifts posted in Driver Portal once approved',
      terminal_id: null,
      terminals: null,
    },
    answersOverride: {
      jobSlug: 'flex-driver-program',
      isFlex: true,
      fedexIdStatus: 'active',
      fedexIdNumber: 'FX-12345',
      scheduleAvailability: '',
      howHeard: 'employee_referral',
      howHeardDetail: 'Alex Driver',
    },
  });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(applicationPatchBody?.terminal_id, null);
  assert.equal(applicationPatchBody?.is_flex, true);
  assert.equal(applicationPatchBody?.flex_preferred_terminal, null);
  assert.deepEqual(applicationPatchBody?.flex_days_available, []);
  assert.equal(applicationPatchBody?.fedex_id_status, 'active');
  assert.equal(applicationPatchBody?.fedex_id_number, 'FX-12345');
});
