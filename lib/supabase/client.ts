import { createBrowserClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import {
  getSupabasePublishableKey,
  getSupabaseUrl,
  hasSupabaseConfig,
  isStaging,
} from '@/lib/env';
import { STAGING_IFRAME_COOKIE_OPTIONS } from '@/lib/supabase/cookie-options';

export function createSupabaseBrowserPublicClient() {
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

export function createSupabaseBrowserClient() {
  if (!hasSupabaseConfig()) {
    return null;
  }

  const isHttpsBrowser =
    typeof window !== 'undefined' && window.location.protocol === 'https:';
  const useCrossSiteIframeCookies = isStaging() && isHttpsBrowser;

  return createBrowserClient(
    getSupabaseUrl(),
    getSupabasePublishableKey(),
    useCrossSiteIframeCookies
      ? {
          cookieOptions: STAGING_IFRAME_COOKIE_OPTIONS,
        }
      : undefined
  );
}
