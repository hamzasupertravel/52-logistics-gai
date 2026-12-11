import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import {
  buildSystemsProgressCsv,
  filterSystemsProgressRows,
  loadSystemsProgressBoardData,
} from '@/lib/admin/systems-progress';
import { formatExportUtcFilenameTimestamp } from '@/lib/security/watermark-text';

export async function GET(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const search = request.nextUrl.searchParams;
  const terminalId = search.get('terminalId') || 'all';
  const systemSlug = search.get('system') || search.get('systemSlug') || 'all';
  const state = search.get('state') || 'all';
  const overdueOnly = search.get('overdue') === 'true' || search.get('overdue') === '1';

  const { rows, queryError } = await loadSystemsProgressBoardData(admin);
  if (queryError) {
    return NextResponse.json({ error: queryError }, { status: 500 });
  }

  const filtered = filterSystemsProgressRows(rows, {
    terminalId,
    systemSlug,
    state,
    overdueOnly,
  });

  const csv = buildSystemsProgressCsv(filtered);

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_systems_progress_exported',
    entityType: 'system_lesson_progress',
    entityId: 'csv_export',
    metadata: {
      format: 'csv',
      terminalId,
      systemSlug,
      state,
      overdueOnly,
      rowCount: filtered.length,
    },
    ip,
  });

  const stamp = formatExportUtcFilenameTimestamp();
  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="52logistics-systems-progress-${stamp}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
