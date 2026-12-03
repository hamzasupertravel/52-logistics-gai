import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import {
  getRequestSiteUrl,
  getSiteUrl,
  getSupabasePublishableKey,
  getSupabaseUrl,
  hasSupabaseConfig,
} from '@/lib/env';
import { updateSession } from './proxy';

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

test('lib/env sanitizes whitespace, quotes, and missing schemes cleanly', () => {
  withEnv(
    {
      NEXT_PUBLIC_SUPABASE_URL: ' "https://projref.supabase.co/" ',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: " 'sb_publishable_1234567890abcdef' ",
      NEXT_PUBLIC_SITE_URL: '52-logistics.vercel.app',
    },
    () => {
      assert.equal(getSupabaseUrl(), 'https://projref.supabase.co');
      assert.equal(getSupabasePublishableKey(), 'sb_publishable_1234567890abcdef');
      assert.equal(hasSupabaseConfig(), true);
      assert.equal(getSiteUrl(), 'https://52-logistics.vercel.app');
      assert.doesNotThrow(() => new URL(getSiteUrl()));
    }
  );

  withEnv(
    {
      NEXT_PUBLIC_SITE_URL: 'https://broken-prod.vercel.app',
      APP_ENV: 'staging',
    },
    () => {
      const req = new Request('https://preview-branch.vercel.app/api/recruiter/applications/1/missing-item', {
        headers: {
          'x-forwarded-host': 'preview-branch.vercel.app',
          'x-forwarded-proto': 'https',
        },
      });
      assert.equal(getRequestSiteUrl(req), 'https://preview-branch.vercel.app');
    }
  );
});

test('updateSession skips network refresh when no sb- auth cookies exist', async () => {
  let fetchCalled = false;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    throw new Error('fetch must not be called for anonymous requests');
  }) as typeof fetch;

  try {
    await withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
        APP_ENV: 'production',
      },
      async () => {
        const req = new NextRequest('https://52logistics.vercel.app/');
        const res = await updateSession(req);
        assert.equal(res.status, 200);
        assert.equal(fetchCalled, false);
        assert.equal(res.headers.get('X-Robots-Tag'), null);
      }
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('updateSession applies no-store headers on private routes and ignores corrupted cookies safely', async () => {
  await withEnv(
    {
      NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
      APP_ENV: 'production',
    },
    async () => {
      const req = new NextRequest('https://52logistics.vercel.app/portal', {
        headers: {
          cookie: 'sb-projref-auth-token=base64-not!valid@base64',
        },
      });
      const res = await updateSession(req);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('Cache-Control'), 'no-store, no-cache, must-revalidate, private');
      assert.equal(res.headers.get('X-Robots-Tag'), 'noindex, nofollow, noarchive');
    }
  );
});

test('updateSession refreshes expired token and encodes @supabase/ssr compatible base64- cookie', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    return new Response(
      JSON.stringify({
        access_token: 'new.access.token',
        refresh_token: 'new-refresh-token',
        expires_in: 3600,
        token_type: 'bearer',
        user: { id: 'user-1', email: 'driver@52logisticsinc.com' },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    await withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
        APP_ENV: 'production',
      },
      async () => {
        const expiredSession = {
          access_token: 'old.access.token',
          refresh_token: 'old-refresh-token',
          expires_at: Math.floor(Date.now() / 1000) - 30,
        };
        const rawCookie =
          'base64-' +
          Buffer.from(JSON.stringify(expiredSession), 'utf8').toString('base64url');
        const req = new NextRequest('https://52logistics.vercel.app/portal', {
          headers: {
            cookie: `sb-projref-auth-token=${rawCookie}`,
          },
        });
        const res = await updateSession(req);
        assert.equal(res.status, 200);
        const setCookie = res.cookies.get('sb-projref-auth-token')?.value || '';
        assert.ok(setCookie.startsWith('base64-'));
        const decoded = JSON.parse(
          Buffer.from(setCookie.slice('base64-'.length), 'base64url').toString('utf8')
        );
        assert.equal(decoded.access_token, 'new.access.token');
        assert.equal(decoded.refresh_token, 'new-refresh-token');
      }
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('updateSession clears stale cookies on 401 and swallows network errors gracefully', async () => {
  const origFetch = globalThis.fetch;

  try {
    await withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
        APP_ENV: 'production',
      },
      async () => {
        const expiredCookie =
          'base64-' +
          Buffer.from(
            JSON.stringify({
              access_token: 'old',
              refresh_token: 'revoked',
              expires_at: 100,
            }),
            'utf8'
          ).toString('base64url');

        globalThis.fetch = (async () => new Response('{}', { status: 401 })) as typeof fetch;
        const req401 = new NextRequest('https://52logistics.vercel.app/portal', {
          headers: { cookie: `sb-projref-auth-token=${expiredCookie}` },
        });
        const res401 = await updateSession(req401);
        assert.equal(res401.status, 200);
        assert.equal(res401.cookies.get('sb-projref-auth-token')?.value, '');

        globalThis.fetch = (async () => {
          throw new Error('Edge network timeout');
        }) as typeof fetch;
        const reqErr = new NextRequest('https://52logistics.vercel.app/portal', {
          headers: { cookie: `sb-projref-auth-token=${expiredCookie}` },
        });
        const resErr = await updateSession(reqErr);
        assert.equal(resErr.status, 200);
      }
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('root middleware handles plain Web Request with x-middleware-next and zero external dependencies', async () => {
  const { middleware } = await import('../../middleware');
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    return new Response(
      JSON.stringify({
        access_token: 'refreshed.access.token',
        refresh_token: 'refreshed-refresh-token',
        expires_in: 3600,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    await withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
        APP_ENV: 'production',
      },
      async () => {
        const anonRes = await middleware(new Request('https://52logistics.vercel.app/'));
        assert.equal(anonRes.status, 200);
        assert.equal(anonRes.headers.get('x-middleware-next'), '1');
        assert.equal(anonRes.headers.get('X-Robots-Tag'), null);

        const expiredCookie =
          'base64-' +
          Buffer.from(
            JSON.stringify({
              access_token: 'old',
              refresh_token: 'old-refresh',
              expires_at: 100,
            }),
            'utf8'
          ).toString('base64url');
        const refreshRes = await middleware(
          new Request('https://52logistics.vercel.app/portal', {
            headers: { cookie: `sb-projref-auth-token=${expiredCookie}` },
          })
        );
        assert.equal(refreshRes.status, 200);
        assert.equal(refreshRes.headers.get('x-middleware-next'), '1');
        assert.equal(
          refreshRes.headers.get('Cache-Control'),
          'no-store, no-cache, must-revalidate, private'
        );
        const setCookie = refreshRes.headers.get('set-cookie') || '';
        assert.ok(setCookie.includes('sb-projref-auth-token=base64-'));

        const setupRes = await middleware(
          new Request('https://52logistics.vercel.app/auth/setup?token=singleusetesttoken123456', {
            headers: { cookie: `sb-projref-auth-token=${expiredCookie}` },
          })
        );
        assert.equal(setupRes.status, 200);
        assert.equal(setupRes.headers.get('x-middleware-next'), '1');
        assert.equal(
          setupRes.headers.get('Cache-Control'),
          'no-store, no-cache, must-revalidate, private'
        );

        const missingRes = await middleware(
          new Request('https://52logistics.vercel.app/apply/missing/singleusetoken1234567890abcdef123456', {
            headers: { cookie: `sb-projref-auth-token=${expiredCookie}` },
          })
        );
        assert.equal(missingRes.status, 200);
        assert.equal(missingRes.headers.get('x-middleware-next'), '1');
        assert.equal(
          missingRes.headers.get('Cache-Control'),
          'no-store, no-cache, must-revalidate, private'
        );
      }
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('updateSession proactively refreshes tokens within GoTrue 90s expiry margin (75s left)', async () => {
  let refreshCount = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    refreshCount += 1;
    return new Response(
      JSON.stringify({
        access_token: 'proactive.access.token',
        refresh_token: 'proactive-new-refresh',
        expires_in: 3600,
        token_type: 'bearer',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    await withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
        APP_ENV: 'production',
      },
      async () => {
        const nearExpirySession = {
          access_token: 'near.expiry.token',
          refresh_token: 'near-expiry-refresh-75s',
          expires_at: Math.floor(Date.now() / 1000) + 75,
        };
        const rawCookie =
          'base64-' +
          Buffer.from(JSON.stringify(nearExpirySession), 'utf8').toString('base64url');
        const req = new NextRequest('https://52logistics.vercel.app/portal', {
          headers: { cookie: `sb-projref-auth-token=${rawCookie}` },
        });
        const res = await updateSession(req);
        assert.equal(refreshCount, 1);
        const setCookie = res.cookies.get('sb-projref-auth-token')?.value || '';
        assert.ok(setCookie.startsWith('base64-'));
        const decoded = JSON.parse(
          Buffer.from(setCookie.slice('base64-'.length), 'base64url').toString('utf8')
        );
        assert.equal(decoded.access_token, 'proactive.access.token');
      }
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('updateSession deduplicates concurrent and immediate follow-up refresh requests for same token', async () => {
  let fetchCalls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    await new Promise((resolve) => setTimeout(resolve, 25));
    return new Response(
      JSON.stringify({
        access_token: 'coalesced.access.token',
        refresh_token: 'coalesced-new-refresh',
        expires_in: 3600,
        token_type: 'bearer',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    await withEnv(
      {
        NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
        APP_ENV: 'production',
      },
      async () => {
        const expiredSession = {
          access_token: 'old.access.token',
          refresh_token: 'concurrent-unique-refresh-token',
          expires_at: Math.floor(Date.now() / 1000) - 10,
        };
        const rawCookie =
          'base64-' +
          Buffer.from(JSON.stringify(expiredSession), 'utf8').toString('base64url');

        const [res1, res2] = await Promise.all([
          updateSession(
            new NextRequest('https://52logistics.vercel.app/portal', {
              headers: { cookie: `sb-projref-auth-token=${rawCookie}` },
            })
          ),
          updateSession(
            new NextRequest('https://52logistics.vercel.app/api/portal/profile', {
              headers: { cookie: `sb-projref-auth-token=${rawCookie}` },
            })
          ),
        ]);

        assert.equal(fetchCalls, 1);

        // Immediate overlapping request still carrying pre-rotation cookie uses short-lived cache
        const res3 = await updateSession(
          new NextRequest('https://52logistics.vercel.app/portal/academy', {
            headers: { cookie: `sb-projref-auth-token=${rawCookie}` },
          })
        );
        assert.equal(fetchCalls, 1);

        for (const res of [res1, res2, res3]) {
          const val = res.cookies.get('sb-projref-auth-token')?.value || '';
          assert.ok(val.startsWith('base64-'));
          const decoded = JSON.parse(
            Buffer.from(val.slice('base64-'.length), 'base64url').toString('utf8')
          );
          assert.equal(decoded.access_token, 'coalesced.access.token');
          assert.equal(decoded.refresh_token, 'coalesced-new-refresh');
        }
      }
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('createSupabasePublicClient and createSupabaseBrowserPublicClient avoid session persistence', async () => {
  const { createSupabasePublicClient } = await import('./server');
  const { createSupabaseBrowserPublicClient } = await import('./client');

  await withEnv(
    {
      NEXT_PUBLIC_SUPABASE_URL: 'https://projref.supabase.co',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
    },
    async () => {
      const serverPub = createSupabasePublicClient();
      const browserPub = createSupabaseBrowserPublicClient();
      assert.ok(serverPub);
      assert.ok(browserPub);
      const { data: sData, error: sErr } = await serverPub.auth.getSession();
      assert.equal(sErr, null);
      assert.equal(sData.session, null);
      const { data: bData, error: bErr } = await browserPub.auth.getSession();
      assert.equal(bErr, null);
      assert.equal(bData.session, null);
    }
  );
});
