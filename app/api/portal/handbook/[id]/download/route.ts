import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { canDownloadHandbook } from '@/lib/portal/academy';
import { buildAcknowledgementReceiptPdf } from '@/lib/portal/pdf';
import { recordAuditEvent } from '@/lib/audit';
import { buildWatermarkText, watermarkFile } from '@/lib/security/watermark';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid handbook version identifier.' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
  }

  const { data: handbook } = await admin
    .from('handbook_versions')
    .select(
      'id, version_label, title, content_markdown, pdf_storage_path, approval_state, acknowledgement_statement'
    )
    .eq('id', id)
    .maybeSingle();

  if (!handbook) {
    return NextResponse.json({ error: 'Handbook version not found.' }, { status: 404 });
  }

  const { data: ack } = await admin
    .from('acknowledgements')
    .select('id, exact_statement, signature_name, signature_data, signed_at')
    .eq('user_id', session.userId)
    .eq('object_type', 'handbook_version')
    .eq('object_id', handbook.id)
    .order('signed_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const check = canDownloadHandbook({
    approvalState: handbook.approval_state,
    hasSignedAcknowledgement: Boolean(ack),
  });

  if (!check.allowed || !ack) {
    return NextResponse.json(
      { error: check.reason || 'Electronic acknowledgement is required before download.' },
      { status: 403 }
    );
  }

  const watermarkText = buildWatermarkText({
    fullName: session.fullName || session.preferredName || ack.signature_name,
    email: session.email,
    userId: session.userId,
  });
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const safeVer = handbook.version_label.replace(/[^a-zA-Z0-9._-]/g, '_');

  let sourceBytes: Uint8Array | null = null;
  let usedStoredPdf = false;

  if (handbook.pdf_storage_path) {
    const { data: fileBlob, error: storageErr } = await admin.storage
      .from('portal-documents')
      .download(handbook.pdf_storage_path);

    if (!storageErr && fileBlob) {
      sourceBytes = new Uint8Array(await fileBlob.arrayBuffer());
      usedStoredPdf = true;
    }
  }

  if (!sourceBytes) {
    // Fallback when admin published approved handbook text without uploading a separate binary PDF
    sourceBytes = await buildAcknowledgementReceiptPdf({
      receiptId: ack.id,
      driverName: session.fullName || ack.signature_name,
      driverEmail: session.email,
      objectType: 'handbook_version',
      objectTitle: handbook.title,
      objectVersion: handbook.version_label,
      exactStatement: ack.exact_statement,
      signatureName: ack.signature_name,
      signatureData: ack.signature_data,
      signedAt: ack.signed_at,
      bodyMarkdown: handbook.content_markdown,
    });
  }

  const watermarked = await watermarkFile({
    bytes: sourceBytes,
    extension: 'pdf',
    text: watermarkText,
  });

  if (!watermarked.ok || !watermarked.watermarked) {
    const reasonCode = !watermarked.ok
      ? watermarked.code || 'watermark_failed'
      : 'watermark_skipped';
    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'handbook_download_failed',
      entityType: 'handbook_versions',
      entityId: handbook.id,
      metadata: {
        version: handbook.version_label,
        reason: reasonCode,
      },
      ip,
    });
    return NextResponse.json(
      { error: watermarked.ok ? 'Unable to watermark handbook PDF.' : watermarked.reason },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'handbook_downloaded',
    entityType: 'handbook_versions',
    entityId: handbook.id,
    metadata: {
      version: handbook.version_label,
      hasStoredPdf: usedStoredPdf,
      watermarked: true,
    },
    ip,
  });

  return new NextResponse(Buffer.from(watermarked.bytes), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="52-logistics-driver-handbook-${safeVer}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
}
