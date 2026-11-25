import { createServerClient } from '@supabase/ssr';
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

export async function createSupabaseServerClient() {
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

  return createServerClient(getSupabaseUrl(), getSupabasePublishableKey(), {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, {
                ...options,
                ...(useCrossSiteIframeCookies ? STAGING_IFRAME_COOKIE_OPTIONS : {}),
              })
            );
          } catch {
            // Called from a Server Component where setting cookies is handled by session proxy
          }
        },
      },
    }
  );
}
