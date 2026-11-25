import { createClient } from '@supabase/supabase-js';
import {
  getSupabaseSecretKey,
  getSupabaseUrl,
  hasSupabaseAdminConfig,
} from '@/lib/env';

export function createSupabaseAdminClient() {
  if (typeof window !== 'undefined') {
    throw new Error('createSupabaseAdminClient must never be called in a browser context.');
  }

  if (!hasSupabaseAdminConfig()) {
    return null;
  }

  return createClient(getSupabaseUrl(), getSupabaseSecretKey(), {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
