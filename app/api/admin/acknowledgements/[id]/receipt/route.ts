import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { buildAcknowledgementReceiptPdf } from '@/lib/portal/pdf';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { id } = await context.params;

  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: 'Invalid acknowledgement ID.' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
  }

  const { data: ack, error } = await admin
    .from('acknowledgements')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error || !ack) {
    return NextResponse.json({ error: 'Acknowledgement record not found.' }, { status: 404 });
  }

  const { data: ownerProfile } = await admin
    .from('profiles')
    .select('full_name, email')
    .eq('id', ack.user_id)
    .maybeSingle();

  const meta = (ack.source_metadata || {}) as Record<string, unknown>;
  let objectTitle = String(
    meta.handbookTitle || meta.title || meta.topic || ''
  ).trim();

  if (!objectTitle) {
    if (ack.object_type === 'handbook_version') {
      const { data } = await admin
        .from('handbook_versions')
        .select('title')
        .eq('id', ack.object_id)
        .maybeSingle();
      objectTitle = data?.title || 'Driver Handbook';
    } else if (ack.object_type === 'module_version') {
      const { data } = await admin
        .from('module_versions')
        .select('title')
        .eq('id', ack.object_id)
        .maybeSingle();
      objectTitle = data?.title || 'Driver Academy Module';
    } else if (ack.object_type === 'safety_resource') {
      const { data } = await admin
        .from('safety_resources')
        .select('topic')
        .eq('id', ack.object_id)
        .maybeSingle();
      objectTitle = data?.topic || 'Safety Center Resource';
    } else if (ack.object_type === 'safety_meeting') {
      const { data } = await admin
        .from('safety_meetings')
        .select('title')
        .eq('id', ack.object_id)
        .maybeSingle();
      objectTitle = data?.title || 'Safety Meeting';
    } else if (ack.object_type === 'announcement') {
      const { data } = await admin
        .from('announcements')
        .select('title')
        .eq('id', ack.object_id)
        .maybeSingle();
      objectTitle = data?.title || 'Company Announcement';
    } else {
      objectTitle = ack.object_type.replace(/_/g, ' ');
    }
  }

  const pdfBytes = await buildAcknowledgementReceiptPdf({
    receiptId: ack.id,
    driverName: ownerProfile?.full_name || ack.signature_name,
    driverEmail: ownerProfile?.email || 'driver@52logisticsinc.com',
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
