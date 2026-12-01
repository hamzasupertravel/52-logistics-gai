import { NextRequest, NextResponse } from 'next/server';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { adminMediaUpdateSchema, findForbiddenLocationField } from '@/lib/admin/validation';
import { generateApprovedWebpDerivatives, inspectMediaBuffer } from '@/lib/admin/media';

const HELD_CITY_FILES = new Set([
  '06-1000272908.jpg',
  '08-1000272902.jpg',
  '09-1000272903.jpg',
]);

export async function POST(request: NextRequest) {
  const guard = await requireApiRole(['admin', 'content_manager']);
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const contentType = request.headers.get('content-type') || '';
  if (!contentType.includes('multipart/form-data')) {
    return NextResponse.json(
      { error: 'Upload master media via multipart/form-data.' },
      { status: 400 }
    );
  }

  const fd = await request.formData();
  const assetId = String(fd.get('id') || '').trim();
  const fileEntry = fd.get('file');
  if (!assetId || !(fileEntry instanceof File) || fileEntry.size === 0) {
    return NextResponse.json(
      { error: 'Select a media register row and provide a valid image file.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const { data: asset } = await admin
    .from('media_assets')
    .select('id, original_filename, asset_set, unit_number, approval_state')
    .eq('id', assetId)
    .maybeSingle();

  if (!asset) {
    return NextResponse.json({ error: 'Media asset register row not found.' }, { status: 404 });
  }

  const buffer = Buffer.from(await fileEntry.arrayBuffer());
  let meta;
  try {
    meta = await inspectMediaBuffer(buffer);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Invalid image upload.' },
      { status: 400 }
    );
  }

  const cleanFile = asset.original_filename.toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
  const originalPath = `${asset.asset_set.toLowerCase().replace(/\s+/g, '-')}/${cleanFile}`;

  const { error: uploadErr } = await admin.storage
    .from('media-originals')
    .upload(originalPath, buffer, {
      contentType: fileEntry.type || 'image/jpeg',
      upsert: true,
    });

  if (uploadErr) {
    return NextResponse.json({ error: uploadErr.message }, { status: 500 });
  }

  const { data: updated, error: updateErr } = await admin
    .from('media_assets')
    .update({
      sha256_checksum: meta.sha256,
      orientation: meta.orientation,
      edited_filename: originalPath,
      derivatives: {
        original_path: originalPath,
        source_width: meta.width,
        source_height: meta.height,
        source_format: meta.format,
        public_urls: {},
      },
    })
    .eq('id', asset.id)
    .select('*')
    .single();

  if (updateErr || !updated) {
    return NextResponse.json(
      { error: updateErr?.message || 'Unable to save uploaded media metadata.' },
      { status: 500 }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_media_master_uploaded',
    entityType: 'media_assets',
    entityId: asset.id,
    metadata: {
      originalFilename: asset.original_filename,
      sha256: meta.sha256,
      width: meta.width,
      height: meta.height,
    },
    ip,
  });

  return NextResponse.json({ ok: true, asset: updated });
}

export async function PATCH(request: NextRequest) {
  const guard = await requireApiRole(['admin', 'content_manager']);
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = adminMediaUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid media update payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const forbidden = findForbiddenLocationField({
    restrictions: d.restrictions,
    editInstructions: d.editInstructions,
    pageUse: d.pageUse,
    altText: d.altText,
    reuseLimits: d.reuseLimits,
  });
  if (forbidden) {
    return NextResponse.json({ error: forbidden }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: 'Database client unavailable.' }, { status: 503 });
  }

  const { data: existing } = await admin
    .from('media_assets')
    .select('*')
    .eq('id', d.id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Media asset record not found.' }, { status: 404 });
  }

  // Only Admin may transition approval_state to approved/rejected
  if (
    (d.approvalState === 'approved' || d.approvalState === 'rejected') &&
    session.role !== 'admin'
  ) {
    return NextResponse.json(
      { error: 'Only an Administrator may approve or reject media assets for publication.' },
      { status: 403 }
    );
  }

  // Historical unit 338917 archive (Set D) must never be published as current fleet
  if (
    d.approvalState === 'approved' &&
    (existing.asset_set === 'Set D' ||
      String(existing.unit_number || '').includes('338917') ||
      String(d.unitNumber || '').includes('338917'))
  ) {
    return NextResponse.json(
      {
        error:
          'Historical unit 338917 photos (Set D) are archive-only and cannot be published as current fleet. Unit 335358 stays in text only.',
      },
      { status: 400 }
    );
  }

  // Enforce hold confirmation rule for Set B non-Harrisburg door-lettering assets
  let effectiveRestrictions = d.restrictions;
  if (HELD_CITY_FILES.has(existing.original_filename) && d.approvalState === 'approved') {
    if (!d.confirmHeldCityOverride || !d.ownerConfirmationNote?.trim()) {
      return NextResponse.json(
        {
          error:
            'Held Set B city-lettering assets cannot be approved without explicit owner confirmation and note.',
        },
        { status: 400 }
      );
    }
    if (!effectiveRestrictions.includes('OWNER OVERRIDE CONFIRMED')) {
      effectiveRestrictions = `${effectiveRestrictions} [OWNER OVERRIDE CONFIRMED: ${d.ownerConfirmationNote.trim()}]`.trim();
    }
  }

  const existingDerivatives =
    (existing.derivatives as Record<string, unknown> | null) ?? {};
  const nextDerivatives: Record<string, unknown> = { ...existingDerivatives };

  // When approved and a source master file exists in media-originals, generate crisp WebP derivatives into media-approved
  if (d.approvalState === 'approved' && typeof existingDerivatives.original_path === 'string') {
    const { data: downloaded } = await admin.storage
      .from('media-originals')
      .download(existingDerivatives.original_path);

    if (downloaded) {
      const sourceBuffer = Buffer.from(await downloaded.arrayBuffer());
      const built = await generateApprovedWebpDerivatives({
        sourceBuffer,
        unitNumber: d.unitNumber || existing.unit_number,
        assetSet: existing.asset_set,
        statusTag: 'approved',
      });

      const publicUrls: Record<string, string> = {};
      for (const item of built) {
        const destPath = `${existing.id}/${item.filename}`;
        const { error: putErr } = await admin.storage
          .from('media-approved')
          .upload(destPath, item.buffer, {
            contentType: 'image/webp',
            upsert: true,
          });
        if (!putErr) {
          const { data: pubUrl } = admin.storage.from('media-approved').getPublicUrl(destPath);
          publicUrls[String(item.width)] = pubUrl.publicUrl;
        }
      }
      nextDerivatives.public_urls = publicUrls;
    }
  }

  // Never allow rejected/held versions in public bucket
  if (d.approvalState !== 'approved' && existingDerivatives.public_urls) {
    const pathsToRemove = Object.values(
      existingDerivatives.public_urls as Record<string, string>
    )
      .map((u) => {
        const marker = '/media-approved/';
        const idx = u.indexOf(marker);
        return idx >= 0 ? decodeURIComponent(u.slice(idx + marker.length)) : null;
      })
      .filter((p): p is string => Boolean(p));

    if (pathsToRemove.length > 0) {
      await admin.storage.from('media-approved').remove(pathsToRemove);
    }
    nextDerivatives.public_urls = {};
  }

  const { data: updated, error } = await admin
    .from('media_assets')
    .update({
      unit_number: d.unitNumber ?? null,
      orientation: d.orientation,
      restrictions: effectiveRestrictions,
      edit_instructions: d.editInstructions,
      edited_filename: d.editedFilename ?? existing.edited_filename,
      page_use: d.pageUse,
      alt_text: d.altText,
      approval_state: d.approvalState,
      approver_id: d.approvalState === 'approved' ? session.userId : existing.approver_id,
      approved_at: d.approvalState === 'approved' ? new Date().toISOString() : null,
      reuse_limits: d.reuseLimits,
      desktop_focal_point: d.desktopFocalPoint,
      mobile_focal_point: d.mobileFocalPoint,
      derivatives: nextDerivatives,
    })
    .eq('id', existing.id)
    .select('*')
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message || 'Unable to update media asset.' },
      { status: 500 }
    );
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'admin_media_asset_updated',
    entityType: 'media_assets',
    entityId: updated.id,
    reason: d.ownerConfirmationNote || null,
    metadata: {
      originalFilename: updated.original_filename,
      approvalState: updated.approval_state,
      hasDerivatives: Object.keys((nextDerivatives.public_urls as Record<string, unknown>) || {}).length > 0,
    },
    ip,
  });

  return NextResponse.json({ ok: true, asset: updated });
}
