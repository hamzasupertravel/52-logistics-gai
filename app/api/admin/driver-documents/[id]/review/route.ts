import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiRole } from '@/lib/auth/api-guard';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { isValidIsoDate, mapDriverDocumentReviewError } from '@/lib/compliance/documents';

const reviewBodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('verify'),
    expirationDate: z.string().trim().optional().nullable(),
    issueDate: z.string().trim().optional().nullable(),
  }),
  z.object({
    action: z.literal('reject'),
    reason: z
      .string()
      .trim()
      .min(3, 'Provide a rejection reason (at least 3 characters).')
      .max(500, 'Rejection reason must be 500 characters or fewer.'),
  }),
]);

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiRole(['admin'], { requireMfa: true });
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!session.authorizedManagement || session.accountStatus !== 'active') {
    return NextResponse.json(
      {
        error:
          'Only active administrators marked as authorized management can review driver documents.',
      },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json(
      { error: 'Document not found.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const parsed = reviewBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid review request.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'Document service unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { data: docRow } = await admin
    .from('driver_documents')
    .select(
      'id, driver_id, document_type_id, version, status, issue_date, expiration_date, document_types(key, name, requires_expiry, requires_issue_date)'
    )
    .eq('id', id)
    .maybeSingle();

  if (!docRow) {
    return NextResponse.json(
      { error: 'Document not found.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (docRow.driver_id === session.userId) {
    return NextResponse.json(
      { error: 'You cannot review your own document.' },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (docRow.status !== 'pending_review') {
    return NextResponse.json(
      { error: 'This document can no longer be reviewed because its status has already changed.' },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const docTypeRel = docRow.document_types as unknown as
    | { key?: string; name?: string; requires_expiry?: boolean; requires_issue_date?: boolean }
    | Array<{ key?: string; name?: string; requires_expiry?: boolean; requires_issue_date?: boolean }>
    | null;
  const docType = Array.isArray(docTypeRel) ? docTypeRel[0] : docTypeRel;
  const docTypeKey = docType?.key || 'unknown';
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const nowIso = new Date().toISOString();

  if (parsed.data.action === 'verify') {
    const oldExpirationDate: string | null = docRow.expiration_date ?? null;
    const oldIssueDate: string | null = docRow.issue_date ?? null;

    const nextExpirationDate =
      parsed.data.expirationDate !== undefined
        ? parsed.data.expirationDate || null
        : oldExpirationDate;
    const nextIssueDate =
      parsed.data.issueDate !== undefined ? parsed.data.issueDate || null : oldIssueDate;

    if (nextIssueDate !== null && !isValidIsoDate(nextIssueDate)) {
      return NextResponse.json(
        { error: 'Issue date must be a valid calendar date in YYYY-MM-DD format.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (nextExpirationDate !== null && !isValidIsoDate(nextExpirationDate)) {
      return NextResponse.json(
        { error: 'Expiration date must be a valid calendar date in YYYY-MM-DD format.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (docType?.requires_expiry && !nextExpirationDate) {
      return NextResponse.json(
        { error: 'This document type needs an expiration date before it can be verified.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (nextIssueDate && nextExpirationDate && nextIssueDate > nextExpirationDate) {
      return NextResponse.json(
        { error: 'Issue date cannot be after the expiration date.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const { data: prevVerified } = await admin
      .from('driver_documents')
      .select('id, version')
      .eq('driver_id', docRow.driver_id)
      .eq('document_type_id', docRow.document_type_id)
      .eq('status', 'verified')
      .neq('id', docRow.id)
      .limit(1)
      .maybeSingle();

    const { data: updated, error: updateErr } = await admin
      .from('driver_documents')
      .update({
        status: 'verified',
        reviewed_by: session.userId,
        reviewed_at: nowIso,
        issue_date: nextIssueDate,
        expiration_date: nextExpirationDate,
      })
      .eq('id', docRow.id)
      .select('id, driver_id, document_type_id, version, status, issue_date, expiration_date, reviewed_at')
      .single();

    if (updateErr || !updated) {
      const mapped = mapDriverDocumentReviewError(updateErr?.message);
      return NextResponse.json(
        { error: mapped.error },
        { status: mapped.status, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    await recordAuditEvent({
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'driver_document_verified',
      entityType: 'driver_documents',
      entityId: updated.id,
      metadata: {
        documentTypeKey: docTypeKey,
        version: updated.version,
        status: 'verified',
        oldExpirationDate,
        newExpirationDate: updated.expiration_date ?? null,
        ...(prevVerified ? { supersededDocumentId: prevVerified.id } : {}),
      },
      ip,
    });

    return NextResponse.json(
      {
        ok: true,
        message: prevVerified
          ? 'Document verified. The previously verified version has been moved to history.'
          : 'Document verified.',
        supersededDocumentId: prevVerified?.id ?? null,
        document: {
          id: updated.id,
          documentTypeKey: docTypeKey,
          version: updated.version,
          status: updated.status,
          issueDate: updated.issue_date ?? null,
          expirationDate: updated.expiration_date ?? null,
          reviewedAt: updated.reviewed_at ?? null,
        },
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // action === 'reject'
  const { data: rejected, error: rejectErr } = await admin
    .from('driver_documents')
    .update({
      status: 'rejected',
      reviewed_by: session.userId,
      reviewed_at: nowIso,
      rejection_reason: parsed.data.reason,
    })
    .eq('id', docRow.id)
    .select('id, driver_id, document_type_id, version, status, reviewed_at, rejection_reason')
    .single();

  if (rejectErr || !rejected) {
    const mapped = mapDriverDocumentReviewError(rejectErr?.message);
    return NextResponse.json(
      { error: mapped.error },
      { status: mapped.status, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  await recordAuditEvent({
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'driver_document_rejected',
    entityType: 'driver_documents',
    entityId: rejected.id,
    metadata: {
      documentTypeKey: docTypeKey,
      version: rejected.version,
      status: 'rejected',
    },
    ip,
  });

  return NextResponse.json(
    {
      ok: true,
      message: 'Document rejected. The driver will see your explanation and can upload a new copy.',
      document: {
        id: rejected.id,
        documentTypeKey: docTypeKey,
        version: rejected.version,
        status: rejected.status,
        reviewedAt: rejected.reviewed_at ?? null,
        rejectionReason: rejected.rejection_reason ?? null,
      },
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
