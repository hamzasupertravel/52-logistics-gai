import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { generateAdminReport } from '@/lib/admin/data';
import {
  type AdminReportType,
  buildReportCsv,
  buildReportPdf,
} from '@/lib/admin/reports';
import { recordAuditEvent } from '@/lib/audit';
import { buildWatermarkText, watermarkPdf } from '@/lib/security/watermark';
import { formatExportUtcFilenameTimestamp } from '@/lib/security/watermark-text';

const VALID_TYPES = new Set<AdminReportType>([
  'applications',
  'recruiter_processing',
  'fadv_handoffs',
  'academy_completion',
  'overdue_compliance',
]);

export async function GET(request: NextRequest) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const search = request.nextUrl.searchParams;
  const typeParam = (search.get('type') || 'applications') as AdminReportType;
  const format = (search.get('format') || 'json').toLowerCase();
  const terminalIdParam = search.get('terminalId') || '';
  const terminalId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    terminalIdParam
  )
    ? terminalIdParam
    : null;
  const statusParam = (search.get('status') || '').trim() || null;

  if (!VALID_TYPES.has(typeParam)) {
    return NextResponse.json({ error: 'Unsupported report type requested.' }, { status: 400 });
  }

  const report = await generateAdminReport(typeParam, terminalId, statusParam);
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const stamp = formatExportUtcFilenameTimestamp();

  if (format === 'csv') {
    const csv = buildReportCsv(report);
    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_report_exported',
      entityType: 'reports',
      entityId: typeParam,
      metadata: {
        format,
        terminalId: terminalId || 'all',
        status: statusParam || 'all',
        rowCount: report.rows.length,
      },
      ip,
    });
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="52logistics-${typeParam}-report-${stamp}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  if (format === 'pdf') {
    const rawPdfBytes = await buildReportPdf(report);
    const watermarkText = buildWatermarkText({
      fullName: session.fullName || session.preferredName,
      email: session.email,
      userId: session.userId,
    });

    let pdfBytes: Uint8Array;
    try {
      pdfBytes = await watermarkPdf(rawPdfBytes, watermarkText);
    } catch {
      return NextResponse.json(
        { error: 'Unable to watermark PDF report.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'admin_report_exported',
      entityType: 'reports',
      entityId: typeParam,
      metadata: {
        format,
        terminalId: terminalId || 'all',
        status: statusParam || 'all',
        rowCount: report.rows.length,
        watermarked: true,
      },
      ip,
    });

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="52logistics-${typeParam}-report-${stamp}.pdf"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_report_exported',
    entityType: 'reports',
    entityId: typeParam,
    metadata: {
      format,
      terminalId: terminalId || 'all',
      status: statusParam || 'all',
      rowCount: report.rows.length,
    },
    ip,
  });

  return NextResponse.json({ ok: true, report });
}
