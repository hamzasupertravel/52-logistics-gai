import { NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { ensureDriverRecord } from '@/lib/portal/data';
import { getDriverDocumentsOverview } from '@/lib/compliance/documents-server';

export async function GET() {
  const guard = await requireApiRole(['driver'], { requireMfa: false });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'Document service unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const driver = await ensureDriverRecord(session);
  if (!driver) {
    return NextResponse.json(
      { error: 'Driver profile not found.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const overview = await getDriverDocumentsOverview(admin, {
    id: driver.id,
    terminal_id: driver.terminal_id,
    is_flex: driver.is_flex,
  });

  return NextResponse.json(
    {
      ok: true,
      ...overview,
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}
