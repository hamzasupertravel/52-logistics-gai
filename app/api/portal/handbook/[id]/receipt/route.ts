import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { buildAcknowledgementReceiptPdf } from '@/lib/portal/pdf';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiRole(['driver', 'admin', 'content_manager'], {
    requireMfa: false,
  });
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid receipt identifier.' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
  }

  // id can match an acknowledgements.id directly OR a handbook_versions.id for current user
  let { data: ack } = await admin
    .from('acknowledgements')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (!ack) {
    const { data: handbookAck } = await admin
      .from('acknowledgements')
      .select('*')
      .eq('user_id', session.userId)
      .eq('object_type', 'handbook_version')
      .eq('object_id', id)
      .order('signed_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    ack = handbookAck;
  }

  if (!ack) {
    return NextResponse.json({ error: 'Acknowledgement record not found.' }, { status: 404 });
  }

  const canView =
    ack.user_id === session.userId ||
    session.role === 'admin' ||
    session.authorizedManagement;

  if (!canView) {
    return NextResponse.json({ error: 'Access denied for this receipt.' }, { status: 403 });
  }

  const { data: ownerProfile } = await admin
    .from('profiles')
    .select('full_name, email')
    .eq('id', ack.user_id)
    .maybeSingle();

  const meta = (ack.source_metadata || {}) as Record<string, unknown>;
  const objectTitle = String(
    meta.handbookTitle || meta.title || meta.topic || ack.object_type.replace(/_/g, ' ')
  );

  const pdfBytes = await buildAcknowledgementReceiptPdf({
    receiptId: ack.id,
    driverName: ownerProfile?.full_name || ack.signature_name,
    driverEmail: ownerProfile?.email || session.email,
    objectType: ack.object_type,
    objectTitle,
    objectVersion: ack.object_version,
    exactStatement: ack.exact_statement,
    signatureName: ack.signature_name,
    signatureData: ack.signature_data,
    signedAt: ack.signed_at,
  });

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="52logistics-acknowledgement-${ack.id.slice(0, 8)}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
}
