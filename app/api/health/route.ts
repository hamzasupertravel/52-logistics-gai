import { NextResponse } from 'next/server';
import {
  hasSmtpConfig,
  hasSupabaseAdminConfig,
  hasSupabaseConfig,
  isStaging,
} from '@/lib/env';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(
    {
      status: 'ok',
      environment: isStaging() ? 'staging' : 'production',
      checks: {
        supabasePublic: hasSupabaseConfig(),
        supabaseSecret: hasSupabaseAdminConfig(),
        smtp: hasSmtpConfig(),
      },
    },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
