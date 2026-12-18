import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { getAdminDriverDocumentsList } from '@/lib/compliance/documents-server';

const allowedStatuses = new Set(['pending_review', 'all', 'verified', 'rejected', 'superseded']);

export async function GET(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'Document service unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const sp = request.nextUrl.searchParams;
  const rawStatus = (sp.get('status') || 'pending_review').trim();
  if (!allowedStatuses.has(rawStatus)) {
    return NextResponse.json(
      { error: 'Invalid status filter.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const rawDriverId = (sp.get('driverId') || '').trim();
  if (rawDriverId && !z.string().uuid().safeParse(rawDriverId).success) {
    return NextResponse.json(
      { error: 'Invalid driver ID filter.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const rawTypeKey = (sp.get('typeKey') || '').trim();
  if (rawTypeKey && !/^[a-z0-9_]{2,40}$/.test(rawTypeKey)) {
    return NextResponse.json(
      { error: 'Invalid document type filter.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const rawPage = Number(sp.get('page') || '1');
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

  const result = await getAdminDriverDocumentsList(admin, {
    status: rawStatus as 'pending_review' | 'all' | 'verified' | 'rejected' | 'superseded',
    driverId: rawDriverId || null,
    typeKey: rawTypeKey || null,
    page,
  });

  return NextResponse.json(
    {
      ok: true,
      ...result,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
