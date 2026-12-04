import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { INCIDENT_STATUSES, mapDataIncidentRow } from '@/lib/domain/incidents';

export async function GET(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!session.authorizedManagement) {
    return NextResponse.json(
      { error: 'Authorized management approval is required.' },
      { status: 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const statusParam = request.nextUrl.searchParams.get('status');
  let query = admin
    .from('data_incidents')
    .select('*')
    .order('created_at', { ascending: false });

  if (statusParam && (INCIDENT_STATUSES as readonly string[]).includes(statusParam)) {
    query = query.eq('status', statusParam);
  }

  const [{ data: rows, error }, { data: profiles }] = await Promise.all([
    query,
    admin.from('profiles').select('id, email, full_name, role'),
  ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const profileMap = new Map<string, { id: string; email: string; full_name: string; role: string }>();
  for (const p of (profiles ?? []) as Array<Record<string, unknown>>) {
    profileMap.set(String(p.id), {
      id: String(p.id),
      email: String(p.email ?? ''),
      full_name: String(p.full_name ?? ''),
      role: String(p.role ?? ''),
    });
  }

  const incidents = (rows ?? []).map((row) => {
    const mapped = mapDataIncidentRow(row as Record<string, unknown>);
    return {
      ...mapped,
      reporterProfile: mapped.reporter_id ? profileMap.get(mapped.reporter_id) ?? null : null,
      notifiedByProfile: mapped.management_notified_by
        ? profileMap.get(mapped.management_notified_by) ?? null
        : null,
      closedByProfile: mapped.closed_by ? profileMap.get(mapped.closed_by) ?? null : null,
    };
  });

  return NextResponse.json({ ok: true, incidents });
}
