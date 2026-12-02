import test from 'node:test';
import assert from 'node:assert/strict';
import { generateAdminReport } from './data';

const T170_ID = 'aaaa1170-1111-4111-8111-111111111170';
const T176_ID = 'aaaa1176-1111-4111-8111-111111111176';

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

test('generateAdminReport supports combined status + terminal filtering and resolves drivers terminal from terminals(name)', async () => {
  const terminals = new Map([
    [T170_ID, { code: '170', name: 'Terminal 170', city: 'Lewisberry' }],
    [T176_ID, { code: '176', name: 'Terminal 176', city: 'Middletown' }],
  ]);

  const applications = [
    {
      id: 'app-1',
      reference_number: '52L-2026-0001',
      applicant_name: 'Alice One',
      status: 'ready_for_review',
      source: 'website',
      submitted_at: '2026-11-20T10:00:00Z',
      created_at: '2026-11-20T10:00:00Z',
      updated_at: '2026-11-20T10:00:00Z',
      terminal_id: T170_ID,
      jobs: { title: 'T170 Solo Linehaul' },
      terminals: { name: 'Terminal 170', code: '170' },
    },
    {
      id: 'app-2',
      reference_number: '52L-2026-0002',
      applicant_name: 'Bob Two',
      status: 'hired',
      source: 'website',
      submitted_at: '2026-11-21T10:00:00Z',
      created_at: '2026-11-21T10:00:00Z',
      updated_at: '2026-11-21T10:00:00Z',
      terminal_id: T170_ID,
      jobs: { title: 'T170 Solo Linehaul' },
      terminals: { name: 'Terminal 170', code: '170' },
    },
    {
      id: 'app-3',
      reference_number: '52L-2026-0003',
      applicant_name: 'Cara Three',
      status: 'ready_for_review',
      source: 'website',
      submitted_at: '2026-11-22T10:00:00Z',
      created_at: '2026-11-22T10:00:00Z',
      updated_at: '2026-11-22T10:00:00Z',
      terminal_id: T176_ID,
      jobs: { title: 'T176 P&D' },
      terminals: { name: 'Terminal 176', code: '176' },
    },
  ];

  const drivers = [
    {
      id: 'drv-1',
      employee_code: 'E-176',
      terminal: 'Legacy Stale Harrisburg Text',
      terminal_id: T176_ID,
      terminals: { name: 'Terminal 176' },
      profiles: { full_name: 'Driver Middletown', email: 'd176@example.com', account_status: 'active' },
    },
    {
      id: 'drv-2',
      employee_code: 'E-170',
      terminal: 'Legacy Stale Text',
      terminal_id: T170_ID,
      terminals: { name: 'Terminal 170' },
      profiles: { full_name: 'Driver Lewisberry', email: 'd170@example.com', account_status: 'invited' },
    },
  ];

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const accept = new Headers(init?.headers).get('accept') || '';
    const wantsSingle = accept.includes('vnd.pgrst.object+json');

    if (url.pathname === '/rest/v1/terminals') {
      const id = url.searchParams.get('id')?.replace(/^eq\./, '');
      const match = id ? terminals.get(id) ?? null : null;
      return new Response(JSON.stringify(wantsSingle ? match : match ? [match] : []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/applications') {
      const termId = url.searchParams.get('terminal_id')?.replace(/^eq\./, '');
      const status = url.searchParams.get('status')?.replace(/^eq\./, '');
      const filtered = applications.filter((a) => {
        if (termId && a.terminal_id !== termId) return false;
        if (status && a.status !== status) return false;
        return true;
      });
      return new Response(JSON.stringify(filtered), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/status_history') {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/fadv_handoffs') {
      return new Response(
        JSON.stringify([
          {
            handoff_status: 'sent',
            invited_at: '2026-11-23T10:00:00Z',
            external_case_id: 'CASE-170',
            last_check_at: null,
            next_check_date: null,
            checklist: {},
            applications: {
              reference_number: '52L-2026-0001',
              applicant_name: 'Alice One',
              status: 'ready_for_review',
              terminal_id: T170_ID,
            },
          },
          {
            handoff_status: 'sent',
            invited_at: '2026-11-23T10:00:00Z',
            external_case_id: 'CASE-176',
            last_check_at: null,
            next_check_date: null,
            checklist: {},
            applications: {
              reference_number: '52L-2026-0003',
              applicant_name: 'Cara Three',
              status: 'fadv_invitation_sent',
              terminal_id: T176_ID,
            },
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/drivers') {
      const termId = url.searchParams.get('terminal_id')?.replace(/^eq\./, '');
      const filtered = drivers.filter((d) => (termId ? d.terminal_id === termId : true));
      return new Response(JSON.stringify(filtered), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/modules') {
      return new Response(
        JSON.stringify([{ id: 'mod-1', module_number: 1, title: 'Welcome', approval_state: 'approved' }]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname === '/rest/v1/progress') {
      return new Response(JSON.stringify([{ driver_id: 'drv-1', module_id: 'mod-1', status: 'completed' }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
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
        // 1. Combined terminal + status on applications report
        const appReport = await generateAdminReport('applications', T170_ID, 'ready_for_review');
        assert.equal(appReport.rows.length, 1);
        assert.equal(appReport.rows[0][0], '52L-2026-0001');

        // 2. Combined terminal + status on recruiter_processing report
        const procReport = await generateAdminReport('recruiter_processing', T170_ID, 'hired');
        assert.equal(procReport.rows.length, 1);
        assert.equal(procReport.rows[0][0], '52L-2026-0002');

        // 3. Combined terminal + status on fadv_handoffs report
        const fadvReport = await generateAdminReport('fadv_handoffs', T176_ID, 'fadv_invitation_sent');
        assert.equal(fadvReport.rows.length, 1);
        assert.equal(fadvReport.rows[0][0], '52L-2026-0003');

        // 4. academy_completion resolves terminals.name instead of legacy drivers.terminal
        const academyReport = await generateAdminReport('academy_completion', T176_ID, 'active');
        assert.equal(academyReport.rows.length, 1);
        assert.equal(academyReport.rows[0][3], 'Terminal 176');
        assert.notEqual(academyReport.rows[0][3], 'Legacy Stale Harrisburg Text');
      }
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});
