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

const usersRoute = await import('./route');
const handbookDownloadRoute = await import('../../portal/handbook/[id]/download/route');
const announcementAttachmentRoute = await import('../../portal/announcements/[id]/attachment/route');
const recruiterFileRoute = await import('../../recruiter/applications/[id]/files/[fileId]/route');
const { assertOwnerSafeguards } = await import('@/lib/admin/user-access');
const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');

const AUTH_ADMIN_1 = '11110001-1111-4111-8111-111111111101';
const AUTH_ADMIN_2 = '11110002-1111-4111-8111-111111111102';
const UNAUTH_ADMIN = '11110003-1111-4111-8111-111111111103';
const RECRUITER_ID = '11110004-1111-4111-8111-111111111104';
const DRIVER_ACTIVE_1 = '11110010-1111-4111-8111-111111111010';
const DRIVER_ACTIVE_2 = '11110011-1111-4111-8111-111111111011';
const DRIVER_DISABLED = '11110012-1111-4111-8111-111111111012';
const DRIVER_BAN_FAILS = '11110013-1111-4111-8111-111111111013';
const TEMP_EXPIRED_DEV = '11110014-1111-4111-8111-111111111014';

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

function buildFakeSessionCookieValue(userId: string, email: string, aal: 'aal1' | 'aal2') {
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

function createState() {
  const profiles = new Map<string, Record<string, unknown>>([
    [
      AUTH_ADMIN_1,
      {
        id: AUTH_ADMIN_1,
        email: 'owner1@52logisticsinc.com',
        full_name: 'Owner Admin One',
        preferred_name: 'Owner 1',
        role: 'admin',
        account_status: 'active',
        authorized_management: true,
        expires_at: null,
        mfa_enrolled: true,
      },
    ],
    [
      AUTH_ADMIN_2,
      {
        id: AUTH_ADMIN_2,
        email: 'owner2@52logisticsinc.com',
        full_name: 'Owner Admin Two',
        preferred_name: 'Owner 2',
        role: 'admin',
        account_status: 'active',
        authorized_management: true,
        expires_at: null,
        mfa_enrolled: true,
      },
    ],
    [
      UNAUTH_ADMIN,
      {
        id: UNAUTH_ADMIN,
        email: 'unauth-admin@52logisticsinc.com',
        full_name: 'Non-Mgmt Admin',
        preferred_name: 'Non-Mgmt',
        role: 'admin',
        account_status: 'active',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: true,
      },
    ],
    [
      RECRUITER_ID,
      {
        id: RECRUITER_ID,
        email: 'recruiter@52logisticsinc.com',
        full_name: 'Recruiter One',
        preferred_name: 'Recruiter',
        role: 'recruiter',
        account_status: 'active',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: true,
      },
    ],
    [
      DRIVER_ACTIVE_1,
      {
        id: DRIVER_ACTIVE_1,
        email: 'driver1@52logisticsinc.com',
        full_name: 'Driver One',
        preferred_name: 'Driver 1',
        role: 'driver',
        account_status: 'active',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: false,
      },
    ],
    [
      DRIVER_ACTIVE_2,
      {
        id: DRIVER_ACTIVE_2,
        email: 'driver2@52logisticsinc.com',
        full_name: 'Driver Two',
        preferred_name: 'Driver 2',
        role: 'driver',
        account_status: 'active',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: false,
      },
    ],
    [
      DRIVER_DISABLED,
      {
        id: DRIVER_DISABLED,
        email: 'disabled-driver@52logisticsinc.com',
        full_name: 'Disabled Driver',
        preferred_name: 'Disabled',
        role: 'driver',
        account_status: 'inactive_disabled',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: false,
      },
    ],
    [
      DRIVER_BAN_FAILS,
      {
        id: DRIVER_BAN_FAILS,
        email: 'fail-driver@52logisticsinc.com',
        full_name: 'Fail Driver',
        preferred_name: 'Fail',
        role: 'driver',
        account_status: 'active',
        authorized_management: false,
        expires_at: null,
        mfa_enrolled: false,
      },
    ],
    [
      TEMP_EXPIRED_DEV,
      {
        id: TEMP_EXPIRED_DEV,
        email: 'expired-dev@52logisticsinc.com',
        full_name: 'Expired Dev',
        preferred_name: 'Expired',
        role: 'temp_developer',
        account_status: 'active',
        authorized_management: false,
        expires_at: '2020-01-01T00:00:00.000Z',
        mfa_enrolled: false,
      },
    ],
  ]);

  const drivers = new Map<string, Record<string, unknown>>([
    [DRIVER_ACTIVE_1, { id: DRIVER_ACTIVE_1, disabled_at: null, disabled_reason: null }],
    [DRIVER_ACTIVE_2, { id: DRIVER_ACTIVE_2, disabled_at: null, disabled_reason: null }],
    [DRIVER_DISABLED, { id: DRIVER_DISABLED, disabled_at: '2026-10-01T00:00:00Z', disabled_reason: 'Prior' }],
    [DRIVER_BAN_FAILS, { id: DRIVER_BAN_FAILS, disabled_at: null, disabled_reason: null }],
  ]);

  return {
    profiles,
    drivers,
    bannedUsers: new Map<string, Record<string, unknown>>(),
    invitations: [] as Array<Record<string, unknown>>,
    auditLogs: [] as Array<Record<string, unknown>>,
    rateLimitAllowed: true,
    rateLimitCalls: [] as Array<Record<string, unknown>>,
    failingBanIds: new Set<string>([DRIVER_BAN_FAILS]),
    unbanCalls: [] as string[],
  };
}

function parseFilterValues(raw: string | null): string[] {
  if (!raw || !raw.startsWith('in.(') || !raw.endsWith(')')) return [];
  return raw
    .slice(4, -1)
    .split(',')
    .map((v) => v.trim().replace(/^"|"$/g, ''))
    .filter(Boolean);
}

function installFetchMock(state: ReturnType<typeof createState>) {
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    );
    const method = (init?.method || 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const accept = headers.get('accept') || '';
    const wantsSingle = accept.includes('vnd.pgrst.object+json');
    const authHeader = headers.get('authorization') || '';

    let actorId = AUTH_ADMIN_1;
    if (authHeader.startsWith('Bearer ')) {
      const parts = authHeader.slice(7).trim().split('.');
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
      const p = state.profiles.get(actorId);
      const ban = state.bannedUsers.get(actorId);
      return new Response(
        JSON.stringify({
          id: actorId,
          email: p?.email,
          aud: 'authenticated',
          role: 'authenticated',
          ...(ban?.banned_until ? { banned_until: ban.banned_until } : {}),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.pathname.startsWith('/auth/v1/admin/users/') && method === 'PUT') {
      const targetId = url.pathname.split('/').pop() || '';
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      if (state.failingBanIds.has(targetId) && body.ban_duration !== 'none') {
        return new Response(JSON.stringify({ message: 'Simulated auth ban error' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (body.ban_duration === 'none') {
        state.bannedUsers.delete(targetId);
        state.unbanCalls.push(targetId);
      } else {
        state.bannedUsers.set(targetId, {
          ...body,
          banned_until: new Date(Date.now() + 876000 * 3600 * 1000).toISOString(),
        });
      }
      return new Response(JSON.stringify({ user: { id: targetId } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/rpc/check_rate_limit' && method === 'POST') {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      state.rateLimitCalls.push(body);
      return new Response(JSON.stringify(state.rateLimitAllowed), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/profiles') {
      if (method === 'GET') {
        const idParam = url.searchParams.get('id');
        const eqRole = url.searchParams.get('role')?.replace(/^eq\./, '');
        const eqStatus = url.searchParams.get('account_status')?.replace(/^eq\./, '');
        const eqMgmt = url.searchParams.get('authorized_management')?.replace(/^eq\./, '');

        let rows = Array.from(state.profiles.values());
        if (idParam?.startsWith('eq.')) {
          const eqId = idParam.slice(3);
          rows = rows.filter((r) => r.id === eqId);
        } else if (idParam?.startsWith('in.(')) {
          const inIds = new Set(parseFilterValues(idParam));
          rows = rows.filter((r) => inIds.has(String(r.id)));
        }
        if (eqRole) rows = rows.filter((r) => r.role === eqRole);
        if (eqStatus) rows = rows.filter((r) => r.account_status === eqStatus);
        if (eqMgmt === 'true') rows = rows.filter((r) => r.authorized_management === true);
        if (eqMgmt === 'false') rows = rows.filter((r) => r.authorized_management === false);

        return new Response(JSON.stringify(wantsSingle ? (rows[0] ?? null) : rows), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (method === 'PATCH') {
        const eqId = url.searchParams.get('id')?.replace(/^eq\./, '') || '';
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const prev = state.profiles.get(eqId);
        if (!prev) {
          return new Response(JSON.stringify(wantsSingle ? null : []), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        const next = { ...prev, ...body };
        state.profiles.set(eqId, next);
        return new Response(JSON.stringify(wantsSingle ? next : [next]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    if (url.pathname === '/rest/v1/drivers') {
      if (method === 'GET') {
        const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
        const rows = eqId ? [state.drivers.get(eqId)].filter(Boolean) : Array.from(state.drivers.values());
        return new Response(JSON.stringify(wantsSingle ? (rows[0] ?? null) : rows), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (method === 'PATCH') {
        const eqId = url.searchParams.get('id')?.replace(/^eq\./, '') || '';
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const prev = state.drivers.get(eqId);
        if (prev) {
          const next = { ...prev, ...body };
          state.drivers.set(eqId, next);
          return new Response(JSON.stringify(wantsSingle ? next : [next]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify(wantsSingle ? null : []), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    if (url.pathname === '/rest/v1/user_invitations' && method === 'POST') {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      const row = {
        id: `99990000-0000-4000-8000-00000000000${state.invitations.length + 1}`,
        ...body,
      };
      state.invitations.push(row);
      return new Response(JSON.stringify(wantsSingle ? row : [row]), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/audit_log' && method === 'POST') {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      state.auditLogs.push(body);
      return new Response(JSON.stringify({ id: `audit-${state.auditLogs.length}` }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/rest/v1/email_delivery_log' && method === 'POST') {
      return new Response(JSON.stringify({ id: 'email-log-1' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    throw new Error(`Unexpected fetch in users/route.test.ts: ${method} ${url.toString()}`);
  }) as typeof fetch;

  return () => {
    globalThis.fetch = origFetch;
  };
}

async function runWithCookies<T>(
  actorId: string | null,
  actorEmail: string,
  aal: 'aal1' | 'aal2',
  url: string,
  method: string,
  body: unknown,
  handler: (req: InstanceType<typeof NextRequest>) => Promise<T>
): Promise<T> {
  let out!: T;
  await withEnv(
    {
      NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
      SUPABASE_SECRET_KEY: 'sb_secret_test_key_1234567890',
      APP_ENV: 'staging',
    },
    async () => {
      const headers = new Headers();
      if (actorId) {
        headers.set(
          'cookie',
          `sb-projref-auth-token=${buildFakeSessionCookieValue(actorId, actorEmail, aal)}`
        );
      }
      if (body !== undefined) headers.set('content-type', 'application/json');
      const requestCookies = new RequestCookies(headers);
      const request = new NextRequest(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });

      const workStore = {
        route: '/api/admin/users',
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

      out = await workAsyncStorage.run(workStore, () =>
        workUnitAsyncStorage.run(workUnitStore, () => handler(request))
      );
    }
  );
  return out;
}

test('bulk disable processes active, already_disabled, and failed users and writes exact audit events without summary emails', async () => {
  const state = createState();
  const restore = installFetchMock(state);
  try {
    const res = await runWithCookies(
      AUTH_ADMIN_1,
      'owner1@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/users',
      'POST',
      {
        action: 'bulk_disable',
        userIds: [DRIVER_ACTIVE_1, DRIVER_DISABLED, DRIVER_BAN_FAILS],
        reason: 'Seasonal workforce reduction and terminal realignment',
      },
      (req) => usersRoute.POST(req)
    );

    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.ok, false);
    assert.deepEqual(
      json.results.map((r: { userId: string; status: string }) => ({
        userId: r.userId,
        status: r.status,
      })),
      [
        { userId: DRIVER_ACTIVE_1, status: 'disabled' },
        { userId: DRIVER_DISABLED, status: 'already_disabled' },
        { userId: DRIVER_BAN_FAILS, status: 'failed' },
      ]
    );
    assert.ok(json.results[2].error.includes('Simulated auth ban error'));

    // Active driver is now disabled in profiles & banned
    assert.equal(state.profiles.get(DRIVER_ACTIVE_1)?.account_status, 'inactive_disabled');
    assert.ok(state.bannedUsers.has(DRIVER_ACTIVE_1));
    assert.equal(state.profiles.get(DRIVER_BAN_FAILS)?.account_status, 'active');

    // Audit events: one per-user disable (metadata.bulk: true) and one bulk summary (NO emails in summary metadata)
    const perUserEvents = state.auditLogs.filter((l) => l.action === 'admin_user_access_disabled');
    assert.equal(perUserEvents.length, 1);
    assert.equal(perUserEvents[0].entity_id, DRIVER_ACTIVE_1);
    assert.equal((perUserEvents[0].metadata as Record<string, unknown>).bulk, true);

    const summaryEvents = state.auditLogs.filter((l) => l.action === 'admin_users_bulk_disabled');
    assert.equal(summaryEvents.length, 1);
    const summaryMeta = summaryEvents[0].metadata as Record<string, unknown>;
    assert.equal(summaryMeta.count, 1);
    assert.deepEqual(summaryMeta.userIds, [DRIVER_ACTIVE_1, DRIVER_DISABLED, DRIVER_BAN_FAILS]);
    assert.equal(JSON.stringify(summaryMeta).includes('@'), false);
  } finally {
    restore();
  }
});

test('owner safeguards block disabling or demoting self and last active authorized admin in both single PATCH and bulk POST', async () => {
  const state = createState();
  // Remove AUTH_ADMIN_2 so AUTH_ADMIN_1 is the ONLY active authorized management admin
  state.profiles.delete(AUTH_ADMIN_2);
  const restore = installFetchMock(state);
  try {
    // 1. Self-disable via bulk POST -> refused (400)
    const selfBulk = await runWithCookies(
      AUTH_ADMIN_1,
      'owner1@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/users',
      'POST',
      {
        action: 'bulk_disable',
        userIds: [DRIVER_ACTIVE_1, AUTH_ADMIN_1],
        reason: 'Trying to disable self in bulk',
      },
      (req) => usersRoute.POST(req)
    );
    assert.equal(selfBulk.status, 400);
    // Whole list was blocked before any user changed
    assert.equal(state.profiles.get(DRIVER_ACTIVE_1)?.account_status, 'active');

    // 2. Self-disable via single PATCH -> refused (400)
    const selfPatch = await runWithCookies(
      AUTH_ADMIN_1,
      'owner1@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/users',
      'PATCH',
      {
        action: 'update_user',
        userId: AUTH_ADMIN_1,
        role: 'admin',
        accountStatus: 'inactive_disabled',
        authorizedManagement: true,
        reason: 'Self disable attempt',
      },
      (req) => usersRoute.PATCH(req)
    );
    assert.equal(selfPatch.status, 400);

    // 3. Self-demote via single PATCH -> refused (400)
    const selfDemote = await runWithCookies(
      AUTH_ADMIN_1,
      'owner1@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/users',
      'PATCH',
      {
        action: 'update_user',
        userId: AUTH_ADMIN_1,
        role: 'driver',
        accountStatus: 'active',
        authorizedManagement: true,
        reason: 'Self demote attempt',
      },
      (req) => usersRoute.PATCH(req)
    );
    assert.equal(selfDemote.status, 400);

    // 4. Unauthorized admin trying to disable the last authorized admin via PATCH -> refused (409)
    const lastAdminPatch = await runWithCookies(
      UNAUTH_ADMIN,
      'unauth-admin@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/users',
      'PATCH',
      {
        action: 'update_user',
        userId: AUTH_ADMIN_1,
        role: 'admin',
        accountStatus: 'inactive_disabled',
        authorizedManagement: true,
        reason: 'Attempt to disable last authorized admin',
      },
      (req) => usersRoute.PATCH(req)
    );
    assert.equal(lastAdminPatch.status, 409);
    const lastJson = await lastAdminPatch.json();
    assert.ok(lastJson.error.includes('Authorized Management'));

    // 5. Demoting the last authorized admin via PATCH -> refused (409)
    const lastAdminDemote = await runWithCookies(
      UNAUTH_ADMIN,
      'unauth-admin@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/users',
      'PATCH',
      {
        action: 'update_user',
        userId: AUTH_ADMIN_1,
        role: 'recruiter',
        accountStatus: 'active',
        authorizedManagement: true,
        reason: 'Attempt to demote last authorized admin',
      },
      (req) => usersRoute.PATCH(req)
    );
    assert.equal(lastAdminDemote.status, 409);

    // 6. Bulk safeguard: excluding all remaining active authorized admins fails with 409
    await withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
        SUPABASE_SECRET_KEY: 'sb_secret_test_key_1234567890',
      },
      async () => {
        const adminClient = createSupabaseAdminClient()!;
        const bulkLastAdmin = await assertOwnerSafeguards(adminClient, {
          targetUserIds: [AUTH_ADMIN_1, DRIVER_ACTIVE_1],
          actorId: AUTH_ADMIN_2,
        });
        assert.equal(bulkLastAdmin.ok, false);
        if (!bulkLastAdmin.ok) {
          assert.equal(bulkLastAdmin.status, 409);
          assert.ok(bulkLastAdmin.error.includes('Authorized Management'));
        }
      }
    );

    // 7. Disabling DRIVER_ACTIVE_1 via PATCH works cleanly when AUTH_ADMIN_1 remains active
    const okDriverDisable = await runWithCookies(
      UNAUTH_ADMIN,
      'unauth-admin@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/users',
      'PATCH',
      {
        action: 'update_user',
        userId: DRIVER_ACTIVE_1,
        role: 'driver',
        accountStatus: 'inactive_disabled',
        authorizedManagement: false,
        reason: 'Driver departure',
      },
      (req) => usersRoute.PATCH(req)
    );
    assert.equal(okDriverDisable.status, 200);
    assert.equal(state.profiles.get(DRIVER_ACTIVE_1)?.account_status, 'inactive_disabled');
  } finally {
    restore();
  }
});

test('non-authorized admin receives 403 on bulk disable and restore, while authorized admin can restore user', async () => {
  const state = createState();
  const restore = installFetchMock(state);
  try {
    // 1. Non-authorized admin -> 403 on bulk_disable
    const bulkForbidden = await runWithCookies(
      UNAUTH_ADMIN,
      'unauth-admin@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/users',
      'POST',
      {
        action: 'bulk_disable',
        userIds: [DRIVER_ACTIVE_1],
        reason: 'Not authorized management',
      },
      (req) => usersRoute.POST(req)
    );
    assert.equal(bulkForbidden.status, 403);

    // 2. Non-authorized admin -> 403 with exact message on restore
    const restoreForbidden = await runWithCookies(
      UNAUTH_ADMIN,
      'unauth-admin@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/users',
      'PATCH',
      {
        action: 'update_user',
        userId: DRIVER_DISABLED,
        role: 'driver',
        accountStatus: 'active',
        authorizedManagement: false,
        reason: 'Attempted unauthorized restore',
      },
      (req) => usersRoute.PATCH(req)
    );
    assert.equal(restoreForbidden.status, 403);
    const restoreForbiddenJson = await restoreForbidden.json();
    assert.equal(restoreForbiddenJson.error, 'Only authorized management can re-enable a user');
    assert.equal(state.unbanCalls.length, 0);

    // 3. Authorized admin -> 200 restore + unban + audit event
    const restoreOk = await runWithCookies(
      AUTH_ADMIN_1,
      'owner1@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/users',
      'PATCH',
      {
        action: 'update_user',
        userId: DRIVER_DISABLED,
        role: 'driver',
        accountStatus: 'active',
        authorizedManagement: false,
        reason: 'Driver rehired and cleared',
      },
      (req) => usersRoute.PATCH(req)
    );
    assert.equal(restoreOk.status, 200);
    assert.deepEqual(state.unbanCalls, [DRIVER_DISABLED]);
    assert.equal(state.profiles.get(DRIVER_DISABLED)?.account_status, 'active');
    assert.ok(
      state.auditLogs.some(
        (l) => l.action === 'admin_user_access_restored' && l.entity_id === DRIVER_DISABLED
      )
    );
  } finally {
    restore();
  }
});

test('bulk disable enforces >25 limit, unique UUIDs, rate limit (429), and preserves invite POST without action', async () => {
  const state = createState();
  const restore = installFetchMock(state);
  try {
    // 1. >25 IDs rejected
    const tooManyIds = Array.from({ length: 26 }, (_, i) =>
      `22220000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`
    );
    const tooManyRes = await runWithCookies(
      AUTH_ADMIN_1,
      'owner1@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/users',
      'POST',
      {
        action: 'bulk_disable',
        userIds: tooManyIds,
        reason: 'Too many IDs test',
      },
      (req) => usersRoute.POST(req)
    );
    assert.equal(tooManyRes.status, 400);

    // 2. Duplicate IDs rejected
    const dupRes = await runWithCookies(
      AUTH_ADMIN_1,
      'owner1@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/users',
      'POST',
      {
        action: 'bulk_disable',
        userIds: [DRIVER_ACTIVE_1, DRIVER_ACTIVE_1],
        reason: 'Duplicate IDs test',
      },
      (req) => usersRoute.POST(req)
    );
    assert.equal(dupRes.status, 400);

    // 3. Rate limit (429)
    state.rateLimitAllowed = false;
    const rateLimited = await runWithCookies(
      AUTH_ADMIN_1,
      'owner1@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/users',
      'POST',
      {
        action: 'bulk_disable',
        userIds: [DRIVER_ACTIVE_1],
        reason: 'Rate limited test',
      },
      (req) => usersRoute.POST(req)
    );
    assert.equal(rateLimited.status, 429);
    state.rateLimitAllowed = true;

    // 4. Existing invite POST without action still works
    const inviteNoAction = await runWithCookies(
      AUTH_ADMIN_1,
      'owner1@52logisticsinc.com',
      'aal2',
      'https://staging.52logistics.test/api/admin/users',
      'POST',
      {
        email: 'newdriver@52logisticsinc.com',
        fullName: 'New Driver',
        targetRole: 'driver',
        authorizedManagement: false,
      },
      (req) => usersRoute.POST(req)
    );
    assert.equal(inviteNoAction.status, 200);
    const invJson = await inviteNoAction.json();
    assert.equal(invJson.ok, true);
    assert.equal(state.invitations.length, 1);
  } finally {
    restore();
  }
});

test('disabled and expired temp_developer accounts are rejected on P10a download routes', async () => {
  const state = createState();
  const restore = installFetchMock(state);
  try {
    const handbookId = '33330000-0000-4000-8000-000000000001';
    const announcementId = '33330000-0000-4000-8000-000000000002';
    const appId = '33330000-0000-4000-8000-000000000003';
    const fileId = '33330000-0000-4000-8000-000000000004';

    for (const [uid, email] of [
      [DRIVER_DISABLED, 'disabled-driver@52logisticsinc.com'],
      [TEMP_EXPIRED_DEV, 'expired-dev@52logisticsinc.com'],
    ] as const) {
      const hRes = await runWithCookies(
        uid,
        email,
        'aal2',
        `https://staging.52logistics.test/api/portal/handbook/${handbookId}/download`,
        'GET',
        undefined,
        (req) => handbookDownloadRoute.GET(req, { params: Promise.resolve({ id: handbookId }) })
      );
      assert.equal(hRes.status, 403);

      const aRes = await runWithCookies(
        uid,
        email,
        'aal2',
        `https://staging.52logistics.test/api/portal/announcements/${announcementId}/attachment`,
        'GET',
        undefined,
        (req) =>
          announcementAttachmentRoute.GET(req, { params: Promise.resolve({ id: announcementId }) })
      );
      assert.equal(aRes.status, 403);

      const fRes = await runWithCookies(
        uid,
        email,
        'aal2',
        `https://staging.52logistics.test/api/recruiter/applications/${appId}/files/${fileId}`,
        'GET',
        undefined,
        (req) =>
          recruiterFileRoute.GET(req, { params: Promise.resolve({ id: appId, fileId }) })
      );
      assert.equal(fRes.status, 403);
    }
  } finally {
    restore();
  }
});
