import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import {
  buildExpiringComplianceCsv,
  getAdminExpiringComplianceRows,
} from '@/lib/compliance/documents-server';
import { formatExportUtcFilenameTimestamp } from '@/lib/security/watermark-text';

export async function GET(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const sp = request.nextUrl.searchParams;
  const terminalId = sp.get('terminalId') || 'all';
  const typeKey = sp.get('typeKey') || 'all';

  let summary: Awaited<ReturnType<typeof getAdminExpiringComplianceRows>>;
  try {
    summary = await getAdminExpiringComplianceRows(admin, {
      terminalId,
      typeKey,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to export expiring documents.' },
      { status: 500 }
    );
  }

  const csv = buildExpiringComplianceCsv(summary.items);

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_expiring_documents_exported',
    entityType: 'driver_documents',
    entityId: 'expiring_csv_export',
    metadata: {
      format: 'csv',
      terminalId,
      typeKey,
      rowCount: summary.items.length,
      expiredCount: summary.counts.expired,
      expiringCount: summary.counts.expiring,
      pendingOver3DaysCount: summary.counts.pendingOver3Days,
      uploadRequiredCount: summary.counts.uploadRequired,
    },
    ip,
  });

  const stamp = formatExportUtcFilenameTimestamp();
  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="52logistics-expiring-documents-${stamp}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
