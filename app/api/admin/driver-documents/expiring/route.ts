import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { getAdminExpiringComplianceRows } from '@/lib/compliance/documents-server';

export async function GET(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const sp = request.nextUrl.searchParams;
  const terminalId = sp.get('terminalId') || 'all';
  const typeKey = sp.get('typeKey') || 'all';

  try {
    const summary = await getAdminExpiringComplianceRows(admin, {
      terminalId,
      typeKey,
    });
    return NextResponse.json({ ok: true, ...summary });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to load expiring documents.' },
      { status: 500 }
    );
  }
}
