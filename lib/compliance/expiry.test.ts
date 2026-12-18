import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  daysUntil,
  DEFAULT_REMINDER_INTERVALS,
  formatDocumentExpiryEmailBody,
  formatDriverDocumentReminderText,
  parseReminderIntervalsInput,
  planReminders,
  reminderIntervalsFromSetting,
} from '@/lib/compliance/expiry';
import { runDocumentExpiryEngine } from '@/lib/compliance/document-expiry';
import {
  buildExpiringComplianceCsv,
  getAdminExpiringComplianceRows,
} from '@/lib/compliance/documents-server';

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

test('daysUntil uses America/New_York calendar days so "today" in NY is not treated as expired', () => {
  // 2026-06-15T02:30:00Z is still 2026-06-14 22:30 EDT in America/New_York
  const lateNightNy = new Date('2026-06-15T02:30:00Z');
  assert.equal(daysUntil('2026-06-14', lateNightNy), 0);
  assert.equal(daysUntil('2026-06-13', lateNightNy), -1);
  assert.equal(daysUntil('2026-06-15', lateNightNy), 1);

  // Winter EST (UTC-5): 2026-01-10T04:15:00Z is 2026-01-09 23:15 EST in NY
  const winterNightNy = new Date('2026-01-10T04:15:00Z');
  assert.equal(daysUntil('2026-01-09', winterNightNy), 0);
  const planned = planReminders({
    documentId: 'doc-tz',
    expirationDate: '2026-01-09',
    today: winterNightNy,
  });
  assert.deepEqual(
    planned.filter((p) => p.kind === 'reminder').map((p) => p.interval_days),
    [0]
  );
  assert.equal(planned.some((p) => p.kind === 'expired'), false);
});

test('reminderIntervalsFromSetting sanitizes, deduplicates, caps at 12, and falls back on invalid values', () => {
  assert.deepEqual(reminderIntervalsFromSetting(null), [...DEFAULT_REMINDER_INTERVALS]);
  assert.deepEqual(reminderIntervalsFromSetting({}), [...DEFAULT_REMINDER_INTERVALS]);
  assert.deepEqual(reminderIntervalsFromSetting({ days: [] }), [...DEFAULT_REMINDER_INTERVALS]);
  assert.deepEqual(reminderIntervalsFromSetting({ days: [-5, 400, 1.5, '30'] }), [
    ...DEFAULT_REMINDER_INTERVALS,
  ]);

  const cleaned = reminderIntervalsFromSetting({
    days: [0, 7, 7, 30, 15, 60, 90, 120, 150, 180, 210, 240, 270, 300, -1, 366],
  });
  assert.equal(cleaned.length, 12);
  assert.deepEqual(cleaned, [300, 270, 240, 210, 180, 150, 120, 90, 60, 30, 15, 7]);

  assert.equal(parseReminderIntervalsInput('90, 30, 0, 30').ok, true);
  assert.equal(parseReminderIntervalsInput('366').ok, false);
  assert.equal(parseReminderIntervalsInput('1.5').ok, false);
  assert.equal(
    parseReminderIntervalsInput('1,2,3,4,5,6,7,8,9,10,11,12,13').ok,
    false
  );
});

test('planReminders follows threshold skipping, progression, expiry day, expired, custom intervals, and idempotency', () => {
  // First scan at 20 days left: smallest N >= 20 is 30; 90 and 60 are skipped
  const at20 = planReminders({
    documentId: 'doc-20',
    expirationDate: '2026-06-30',
    today: '2026-06-10',
  });
  assert.deepEqual(
    at20.map((r) => [r.interval_days, r.kind]),
    [
      [90, 'skipped'],
      [60, 'skipped'],
      [30, 'reminder'],
    ]
  );

  // First scan at 14 days left (15 crossed): 15 is reminder and 90/60/30 are skipped
  const at14 = planReminders({
    documentId: 'doc-14',
    expirationDate: '2026-06-24',
    today: '2026-06-10',
  });
  assert.deepEqual(
    at14.map((r) => [r.interval_days, r.kind]),
    [
      [90, 'skipped'],
      [60, 'skipped'],
      [30, 'skipped'],
      [15, 'reminder'],
    ]
  );

  // Subsequent scan at 14 days creates nothing new (idempotent)
  assert.deepEqual(
    planReminders({
      documentId: 'doc-14',
      expirationDate: '2026-06-24',
      today: '2026-06-10',
      existing: at14,
    }),
    []
  );

  // At 8 days left, still waiting for 7 to be crossed -> nothing new
  assert.deepEqual(
    planReminders({
      documentId: 'doc-14',
      expirationDate: '2026-06-24',
      today: '2026-06-16',
      existing: at14,
    }),
    []
  );

  // At 7 days left -> creates interval-7 reminder
  const at7 = planReminders({
    documentId: 'doc-14',
    expirationDate: '2026-06-24',
    today: '2026-06-17',
    existing: at14,
  });
  assert.deepEqual(
    at7.map((r) => [r.interval_days, r.kind]),
    [[7, 'reminder']]
  );

  // On expiry day (having jumped past day 1) -> marks 1 skipped and creates interval-0 reminder
  const at0 = planReminders({
    documentId: 'doc-14',
    expirationDate: '2026-06-24',
    today: '2026-06-24',
    existing: [...at14, ...at7],
  });
  assert.deepEqual(
    at0.map((r) => [r.interval_days, r.kind]),
    [
      [1, 'skipped'],
      [0, 'reminder'],
    ]
  );

  // After expiry -> exactly one 'expired' row with interval 0
  const expired = planReminders({
    documentId: 'doc-14',
    expirationDate: '2026-06-24',
    today: '2026-06-25',
    existing: [...at14, ...at7, ...at0],
  });
  assert.deepEqual(expired, [
    {
      document_id: 'doc-14',
      interval_days: 0,
      kind: 'expired',
      due_on: '2026-06-24',
    },
  ]);

  // Running again after expiry creates nothing
  assert.deepEqual(
    planReminders({
      documentId: 'doc-14',
      expirationDate: '2026-06-24',
      today: '2026-06-26',
      existing: [...at14, ...at7, ...at0, ...expired],
    }),
    []
  );

  // Custom intervals [45, 10, 0] at 9 days left
  const custom = planReminders({
    documentId: 'doc-custom',
    expirationDate: '2026-06-19',
    today: '2026-06-10',
    intervals: [45, 10, 0],
  });
  assert.deepEqual(
    custom.map((r) => [r.interval_days, r.kind]),
    [
      [45, 'skipped'],
      [10, 'reminder'],
    ]
  );
});

test('reminder wording matches exact client copy for driver portal and email', () => {
  assert.equal(
    formatDriverDocumentReminderText({
      documentName: 'DOT Medical Card',
      documentTypeKey: 'dot_medical_card',
      daysLeft: 15,
    }),
    'Your DOT Medical Card expires in 15 days. Please upload your renewed medical card through the Driver Portal to avoid interruption to your driving eligibility.'
  );

  const emailBody = formatDocumentExpiryEmailBody({
    documentName: 'CDL - Front',
    daysLeft: -2,
  });
  assert.ok(emailBody.includes('Your CDL - Front has expired.'));
  assert.ok(emailBody.endsWith('SAFETY FIRST'));
});

test('runDocumentExpiryEngine handles idempotency, disabled drivers, email toggling/failure, and restriction rules', async () => {
  const todayIso = '2026-06-10';
  const nowDate = new Date('2026-06-10T14:00:00Z'); // 10:00 EDT in NY

  const remindersStore: Array<{
    id: string;
    driver_id: string;
    document_id: string;
    interval_days: number;
    kind: 'reminder' | 'expired' | 'skipped';
    due_on: string;
    email_sent_at: string | null;
  }> = [];

  const gatesStore: Array<{
    driver_id: string;
    status: string;
    status_reason_category: string | null;
    status_changed_by: string | null;
  }> = [
    { driver_id: 'drv-released-exp', status: 'released', status_reason_category: null, status_changed_by: 'admin-1' },
    { driver_id: 'drv-not-released-exp', status: 'not_released', status_reason_category: null, status_changed_by: null },
    { driver_id: 'drv-released-missing', status: 'released', status_reason_category: null, status_changed_by: 'admin-1' },
    { driver_id: 'drv-released-nonmand', status: 'released', status_reason_category: null, status_changed_by: 'admin-1' },
    { driver_id: 'drv-released-soon', status: 'released', status_reason_category: null, status_changed_by: 'admin-1' },
  ];

  const auditEvents: Array<Record<string, unknown>> = [];
  const emailsAttempted: string[] = [];
  let emailEnabled = false;
  let failEmailForDriver: string | null = null;
  let nextReminderId = 1;

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    );
    const method = (init?.method || 'GET').toUpperCase();

    if (url.pathname === '/rest/v1/settings' && method === 'GET') {
      return new Response(
        JSON.stringify([
          { key: 'document_reminder_intervals', value: { days: [90, 60, 30, 15, 7, 1, 0] } },
          { key: 'document_reminder_email_enabled', value: { enabled: emailEnabled } },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/document_types' && method === 'GET') {
      return new Response(
        JSON.stringify([
          { id: 't-cdl', key: 'cdl_front', name: 'CDL - Front', mandatory_qualification: true, active: true },
          { id: 't-med', key: 'dot_medical_card', name: 'DOT Medical Card', mandatory_qualification: true, active: true },
          { id: 't-opt', key: 'cert_extra', name: 'Optional Cert', mandatory_qualification: false, active: true },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/drivers' && method === 'GET') {
      return new Response(
        JSON.stringify([
          { id: 'drv-released-exp', disabled_at: null, profiles: { email: 'a@example.test', account_status: 'active' } },
          { id: 'drv-not-released-exp', disabled_at: null, profiles: { email: 'b@example.test', account_status: 'active' } },
          { id: 'drv-released-missing', disabled_at: null, profiles: { email: 'c@example.test', account_status: 'active' } },
          { id: 'drv-released-nonmand', disabled_at: null, profiles: { email: 'd@example.test', account_status: 'active' } },
          { id: 'drv-released-soon', disabled_at: null, profiles: { email: 'e@example.test', account_status: 'active' } },
          { id: 'drv-disabled', disabled_at: '2026-01-01T00:00:00Z', profiles: { email: 'dis@example.test', account_status: 'inactive_disabled' } },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/driver_documents' && method === 'GET') {
      return new Response(
        JSON.stringify([
          // Expired mandatory for released driver -> MUST restrict
          { id: 'doc-1', driver_id: 'drv-released-exp', document_type_id: 't-cdl', status: 'verified', expiration_date: '2026-06-08' },
          // Expired mandatory for NOT-released driver -> MUST NOT change status
          { id: 'doc-2', driver_id: 'drv-not-released-exp', document_type_id: 't-cdl', status: 'verified', expiration_date: '2026-06-08' },
          // Expired non-mandatory for released driver -> MUST NOT restrict
          { id: 'doc-3', driver_id: 'drv-released-nonmand', document_type_id: 't-opt', status: 'verified', expiration_date: '2026-06-08' },
          // Expiring soon (15 days) for released driver -> reminder only
          { id: 'doc-4', driver_id: 'drv-released-soon', document_type_id: 't-med', status: 'verified', expiration_date: '2026-06-25' },
          // Disabled driver expired mandatory -> MUST skip completely
          { id: 'doc-5', driver_id: 'drv-disabled', document_type_id: 't-cdl', status: 'verified', expiration_date: '2026-06-01' },
          // Missing mandatory for drv-released-missing -> has no row at all, MUST NOT restrict
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/document_reminders' && method === 'GET') {
      return new Response(JSON.stringify(remindersStore), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/document_reminders' && method === 'POST') {
      const body = (typeof init?.body === 'string' ? JSON.parse(init.body) : []) as Array<{
        driver_id: string;
        document_id: string;
        interval_days: number;
        kind: 'reminder' | 'expired' | 'skipped';
        due_on: string;
      }>;
      const inserted = [];
      for (const row of body) {
        const dup = remindersStore.find(
          (r) =>
            r.document_id === row.document_id &&
            r.interval_days === row.interval_days &&
            r.kind === row.kind
        );
        if (!dup) {
          const rec = { ...row, id: `rem-${nextReminderId++}`, email_sent_at: null };
          remindersStore.push(rec);
          inserted.push(rec);
        }
      }
      return new Response(JSON.stringify(inserted), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/document_reminders' && method === 'PATCH') {
      const id = url.searchParams.get('id')?.replace(/^eq\./, '');
      const body = (typeof init?.body === 'string' ? JSON.parse(init.body) : {}) as {
        email_sent_at?: string;
      };
      const found = remindersStore.find((r) => r.id === id);
      if (found && body.email_sent_at) {
        found.email_sent_at = body.email_sent_at;
      }
      return new Response(JSON.stringify(found ? [found] : []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/driver_release_gates' && method === 'GET') {
      return new Response(JSON.stringify(gatesStore), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/driver_release_gates' && method === 'POST') {
      const body = (typeof init?.body === 'string' ? JSON.parse(init.body) : {}) as {
        driver_id: string;
        status: string;
        status_reason_category: string | null;
        status_changed_by: string | null;
      };
      const existing = gatesStore.find((g) => g.driver_id === body.driver_id);
      if (existing) {
        existing.status = body.status;
        existing.status_reason_category = body.status_reason_category;
        existing.status_changed_by = body.status_changed_by;
      } else {
        gatesStore.push(body);
      }
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/audit_log' && method === 'POST') {
      const body = (typeof init?.body === 'string' ? JSON.parse(init.body) : {}) as Record<string, unknown>;
      auditEvents.push(body);
      return new Response(JSON.stringify({ id: 'aud-1' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    throw new Error(`Unexpected fetch in expiry test: ${method} ${url.toString()}`);
  }) as typeof fetch;

  const consoleLogs: string[] = [];
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    consoleLogs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  };

  try {
    await withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
        SUPABASE_SECRET_KEY: 'sb_secret_test_key_1234567890',
      },
      async () => {
        const admin = createSupabaseAdminClient()!;
        const fakeSendEmail = async (params: { to: string; recipientRef?: string }) => {
          emailsAttempted.push(params.to);
          if (params.recipientRef === failEmailForDriver) {
            return { ok: false, status: 'failed' as const, error: 'SMTP down' };
          }
          return { ok: true, status: 'sent' as const };
        };

        // Run 1: email OFF
        const r1 = await runDocumentExpiryEngine(admin, {
          now: nowDate,
          sendTemplateEmail: fakeSendEmail,
        });
        assert.equal(r1.today, todayIso);
        assert.equal(r1.remindersCreated, 4); // 3 expired + 1 expiring (15 days)
        assert.equal(r1.remindersSkipped, 3); // 90/60/30 skipped for doc-4
        assert.equal(r1.emailsSent, 0);
        assert.equal(r1.driversRestricted, 1); // ONLY drv-released-exp
        assert.equal(r1.errors, 0);

        // Disabled driver produced zero reminders
        assert.equal(remindersStore.some((r) => r.driver_id === 'drv-disabled'), false);

        // Verify restriction state and system actor (status_changed_by = null)
        assert.deepEqual(
          gatesStore.find((g) => g.driver_id === 'drv-released-exp'),
          {
            driver_id: 'drv-released-exp',
            status: 'restricted',
            status_reason_category: 'credential',
            status_changed_by: null,
          }
        );
        assert.equal(gatesStore.find((g) => g.driver_id === 'drv-not-released-exp')?.status, 'not_released');
        assert.equal(gatesStore.find((g) => g.driver_id === 'drv-released-missing')?.status, 'released');
        assert.equal(gatesStore.find((g) => g.driver_id === 'drv-released-nonmand')?.status, 'released');
        assert.equal(gatesStore.find((g) => g.driver_id === 'drv-released-soon')?.status, 'released');

        // Verify audit event holds driver id and type key
        assert.equal(auditEvents.length, 1);
        assert.equal(auditEvents[0].action, 'document_expired_restriction');
        assert.equal((auditEvents[0].metadata as Record<string, unknown>).driverId, 'drv-released-exp');
        assert.equal((auditEvents[0].metadata as Record<string, unknown>).documentTypeKey, 'cdl_front');

        // Run 2: idempotent twice-run
        const r2 = await runDocumentExpiryEngine(admin, {
          now: nowDate,
          sendTemplateEmail: fakeSendEmail,
        });
        assert.equal(r2.remindersCreated, 0);
        assert.equal(r2.remindersSkipped, 0);
        assert.equal(r2.emailsSent, 0);
        assert.equal(r2.driversRestricted, 0);

        // Run 3: email ON, advance to 7 days before doc-4 expiry; one email fails without stopping
        emailEnabled = true;
        failEmailForDriver = 'drv-released-soon';
        const r3 = await runDocumentExpiryEngine(admin, {
          now: new Date('2026-06-18T14:00:00Z'), // 7 days before 2026-06-25
          sendTemplateEmail: fakeSendEmail,
        });
        assert.equal(r3.remindersCreated, 1);
        assert.equal(r3.emailsSent, 0);
        assert.equal(r3.errors, 1);
        assert.equal(emailsAttempted.length, 1);
        // Log must NOT contain email address
        assert.equal(consoleLogs.some((line) => line.includes('e@example.test')), false);

        // Run 4: email ON, advance to 1 day before doc-4 expiry; succeeds once and sets email_sent_at
        failEmailForDriver = null;
        const r4 = await runDocumentExpiryEngine(admin, {
          now: new Date('2026-06-24T14:00:00Z'), // 1 day before 2026-06-25
          sendTemplateEmail: fakeSendEmail,
        });
        assert.equal(r4.remindersCreated, 1);
        assert.equal(r4.emailsSent, 1);
        assert.equal(r4.errors, 0);
        const day1Row = remindersStore.find(
          (r) => r.document_id === 'doc-4' && r.interval_days === 1
        );
        assert.ok(day1Row?.email_sent_at);

        // Repeat Run 4: no duplicate email
        const r4b = await runDocumentExpiryEngine(admin, {
          now: new Date('2026-06-24T16:00:00Z'),
          sendTemplateEmail: fakeSendEmail,
        });
        assert.equal(r4b.emailsSent, 0);
        assert.equal(r4b.remindersCreated, 0);
        assert.equal(r4b.driversRestricted, 0);
      }
    );
  } finally {
    globalThis.fetch = origFetch;
    console.error = origConsoleError;
  }
});

test('getAdminExpiringComplianceRows returns all 4 compliance categories, skips disabled drivers, filters, and sanitizes CSV', async () => {
  const now = new Date('2026-06-10T15:00:00Z');
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    );
    if (url.pathname === '/rest/v1/drivers') {
      return new Response(
        JSON.stringify([
          {
            id: 'd1',
            terminal_id: 'term-170',
            is_flex: false,
            disabled_at: null,
            terminals: { name: 'Terminal 170' },
            profiles: { full_name: '=Formula Driver', email: 'd1@example.test', account_status: 'active' },
          },
          {
            id: 'd2',
            terminal_id: null,
            is_flex: true,
            disabled_at: null,
            terminals: null,
            profiles: { full_name: 'Flex Driver', email: 'd2@example.test', account_status: 'active' },
          },
          {
            id: 'd3',
            terminal_id: 'term-170',
            is_flex: false,
            disabled_at: '2026-01-01T00:00:00Z',
            terminals: { name: 'Terminal 170' },
            profiles: { full_name: 'Disabled Driver', email: 'd3@example.test', account_status: 'inactive_disabled' },
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.pathname === '/rest/v1/document_types') {
      return new Response(
        JSON.stringify([
          { id: 't-cdl', key: 'cdl_front', name: 'CDL - Front', category: 'cdl', description: '', requires_issue_date: false, requires_expiry: true, mandatory_qualification: true, active: true, sort_order: 10 },
          { id: 't-med', key: 'dot_medical_card', name: 'DOT Medical Card', category: 'medical', description: '', requires_issue_date: false, requires_expiry: true, mandatory_qualification: true, active: true, sort_order: 20 },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.pathname === '/rest/v1/document_requirements') {
      return new Response(
        JSON.stringify([
          { id: 'r1', document_type_id: 't-cdl', scope: 'all', terminal_id: null, driver_id: null, active: true },
          { id: 'r2', document_type_id: 't-med', scope: 'all', terminal_id: null, driver_id: null, active: true },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.pathname === '/rest/v1/driver_documents') {
      return new Response(
        JSON.stringify([
          // d1 CDL expired
          { id: 'doc-a', driver_id: 'd1', document_type_id: 't-cdl', version: 1, status: 'verified', original_filename: 'secret.pdf', mime_type: 'application/pdf', byte_size: 100, issue_date: null, expiration_date: '2026-06-01', uploaded_by: 'd1', uploaded_at: '2025-06-01T00:00:00Z', reviewed_by: 'adm', reviewed_at: '2025-06-02T00:00:00Z', rejection_reason: null },
          // d1 pending medical replacement waiting 5 days
          { id: 'doc-b', driver_id: 'd1', document_type_id: 't-med', version: 1, status: 'pending_review', original_filename: 'secret2.pdf', mime_type: 'application/pdf', byte_size: 100, issue_date: null, expiration_date: '2027-01-01', uploaded_by: 'd1', uploaded_at: '2026-06-05T10:00:00Z', reviewed_by: null, reviewed_at: null, rejection_reason: null },
          // d2 Flex expiring in 30 days (CDL), missing medical card (upload_required)
          { id: 'doc-c', driver_id: 'd2', document_type_id: 't-cdl', version: 1, status: 'verified', original_filename: 'secret3.pdf', mime_type: 'application/pdf', byte_size: 100, issue_date: null, expiration_date: '2026-07-10', uploaded_by: 'd2', uploaded_at: '2025-07-10T00:00:00Z', reviewed_by: 'adm', reviewed_at: '2025-07-11T00:00:00Z', rejection_reason: null },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.pathname === '/rest/v1/driver_release_gates') {
      return new Response(
        JSON.stringify([{ driver_id: 'd1', status: 'restricted' }]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected fetch: ${url.toString()}`);
  }) as typeof fetch;

  try {
    await withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
        SUPABASE_SECRET_KEY: 'sb_secret_test_key_1234567890',
      },
      async () => {
        const admin = createSupabaseAdminClient()!;
        const summary = await getAdminExpiringComplianceRows(admin, { now });
        assert.deepEqual(summary.counts, {
          expired: 1,
          expiring: 1,
          pendingOver3Days: 1,
          uploadRequired: 1,
          total: 4,
        });
        assert.equal(summary.items[0].releaseStatus, 'restricted');
        assert.equal(summary.items[0].releaseFlowHref, '/admin/drivers?driverId=d1');

        const flexOnly = await getAdminExpiringComplianceRows(admin, {
          terminalId: '__flex__',
          now,
        });
        assert.equal(flexOnly.items.length, 2);

        const csv = buildExpiringComplianceCsv(summary.items);
        assert.ok(csv.includes(`"'=Formula Driver"`));
        assert.equal(csv.includes('secret.pdf'), false);
        assert.equal(csv.includes('secret2.pdf'), false);
      }
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});
