import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies, headers } from 'next/headers';
import {
  getSupabasePublishableKey,
  getSupabaseUrl,
  hasSupabaseConfig,
} from '@/lib/env';
import {
  shouldUseCrossSiteIframeCookies,
  STAGING_IFRAME_COOKIE_OPTIONS,
} from '@/lib/supabase/cookie-options';

const AUTH_SESSION_COOKIE_REGEX = /^sb-[^-]+-auth-token(?:\.(?:0|[1-9][0-9]*))?$/;

export function createSupabasePublicClient() {
  if (!hasSupabaseConfig()) {
    return null;
  }

  return createClient(getSupabaseUrl(), getSupabasePublishableKey(), {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}

export async function createSupabaseServerClient(options?: {
  ignoreIncomingSession?: boolean;
}) {
  if (!hasSupabaseConfig()) {
    return null;
  }

  const cookieStore = await cookies();
  let useCrossSiteIframeCookies = false;
  try {
    const headerStore = await headers();
    useCrossSiteIframeCookies = shouldUseCrossSiteIframeCookies(headerStore);
  } catch {
    useCrossSiteIframeCookies = false;
  }

  const ignoreIncomingSession = Boolean(options?.ignoreIncomingSession);
  const incomingAuthCookieNames = ignoreIncomingSession
    ? cookieStore
        .getAll()
        .map((c) => c.name)
        .filter((name) => AUTH_SESSION_COOKIE_REGEX.test(name))
    : [];

  return createServerClient(getSupabaseUrl(), getSupabasePublishableKey(), {
    cookies: {
      getAll() {
        const all = cookieStore.getAll();
        if (!ignoreIncomingSession) {
          return all;
        }
        return all.filter((c) => !AUTH_SESSION_COOKIE_REGEX.test(c.name));
      },
      setAll(cookiesToSet) {
        try {
          const writtenNames = new Set(cookiesToSet.map((c) => c.name));
          cookiesToSet.forEach(({ name, value, options: cookieOpts }) =>
            cookieStore.set(name, value, {
              ...cookieOpts,
              ...(useCrossSiteIframeCookies ? STAGING_IFRAME_COOKIE_OPTIONS : {}),
            })
          );
          if (ignoreIncomingSession && incomingAuthCookieNames.length > 0 && cookiesToSet.length > 0) {
            for (const staleName of incomingAuthCookieNames) {
              if (!writtenNames.has(staleName)) {
                cookieStore.set(staleName, '', {
                  path: '/',
                  sameSite: 'lax',
                  httpOnly: false,
                  ...(useCrossSiteIframeCookies ? STAGING_IFRAME_COOKIE_OPTIONS : {}),
                  maxAge: 0,
                });
              }
            }
          }
        } catch {
          // Called from a Server Component where setting cookies is handled by session proxy
        }
      },
    },
  });
}
