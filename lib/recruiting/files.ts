import crypto from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  DOCUMENT_IMAGE_UPLOAD_MIME_TYPES,
  MAX_APPLICATION_FILE_BYTES,
  MAX_RESUME_FILE_BYTES,
  type ApplicationFileKind,
} from '@/lib/recruiting/validation';

export function generateApplicationReference(): string {
  const year = new Date().getUTCFullYear();
  const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `52L-${year}-${suffix}`;
}

export function sanitizeStorageFilename(original: string): string {
  const cleaned = original.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  return cleaned || 'document';
}

export function extractSafeExtension(filename: string, mimeType: string): string {
  const extFromMime: Record<string, string> = {
    'application/pdf': 'pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/heic': 'heic',
    'image/heif': 'heic',
  };
  if (extFromMime[mimeType]) return extFromMime[mimeType];
  const parts = filename.toLowerCase().split('.');
  const candidate = parts.length > 1 ? parts[parts.length - 1] : '';
  return ['pdf', 'docx', 'jpg', 'jpeg', 'png', 'heic', 'heif'].includes(candidate)
    ? candidate
    : 'bin';
}

export async function verifyBucketObjectSignature(params: {
  bucket: string;
  storagePath: string;
  maxBytes: number;
  allowedDetectedMimes: ReadonlySet<string>;
  invalidSignatureError: string;
}): Promise<
  | { ok: true; detectedMime: string; byteSize: number; sha256: string }
  | { ok: false; error: string }
> {
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return { ok: false, error: 'Storage admin service unavailable.' };
  }

  const { data: blob, error: downloadError } = await admin.storage
    .from(params.bucket)
    .download(params.storagePath);

  if (downloadError || !blob) {
    return { ok: false, error: 'Uploaded file could not be verified in private storage.' };
  }

  const buffer = Buffer.from(await blob.arrayBuffer());
  if (buffer.length === 0 || buffer.length > params.maxBytes) {
    await admin.storage.from(params.bucket).remove([params.storagePath]);
    return {
      ok: false,
      error: `File size must be between 1 byte and ${Math.round(params.maxBytes / (1024 * 1024))} MB.`,
    };
  }

  const detected = await fileTypeFromBuffer(buffer);
  if (!detected || !params.allowedDetectedMimes.has(detected.mime)) {
    await admin.storage.from(params.bucket).remove([params.storagePath]);
    return {
      ok: false,
      error: params.invalidSignatureError,
    };
  }

  const normalizedMime =
    detected.mime === 'application/zip'
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : detected.mime === 'image/heic-sequence'
        ? 'image/heic'
        : detected.mime === 'image/heif-sequence'
          ? 'image/heif'
          : detected.mime;

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  return {
    ok: true,
    detectedMime: normalizedMime,
    byteSize: buffer.length,
    sha256,
  };
}

export async function verifyUploadedFileSignature(params: {
  storagePath: string;
  declaredMimeType: string;
  fileKind: ApplicationFileKind;
}): Promise<
  | { ok: true; detectedMime: string; byteSize: number; sha256: string; scanStatus: 'skipped_no_scanner' }
  | { ok: false; error: string }
> {
  const maxBytes =
    params.fileKind === 'resume' ? MAX_RESUME_FILE_BYTES : MAX_APPLICATION_FILE_BYTES;
  const isResume = params.fileKind === 'resume';
  // New résumé uploads accept only PDF and DOCX (DOCX files are ZIP archives whose magic header may detect as application/zip).
  const allowedDetectedMimes = new Set<string>(
    isResume
      ? [
          'application/pdf',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          ...(params.declaredMimeType ===
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            ? ['application/zip']
            : []),
        ]
      : [
          ...DOCUMENT_IMAGE_UPLOAD_MIME_TYPES,
          'image/heic-sequence',
          'image/heif-sequence',
        ]
  );

  const result = await verifyBucketObjectSignature({
    bucket: 'applicant-files',
    storagePath: params.storagePath,
    maxBytes,
    allowedDetectedMimes,
    invalidSignatureError: isResume
      ? 'File signature verification failed. Upload only an authentic PDF or Word (.docx) file.'
      : 'File signature verification failed. Upload only an authentic PDF, JPG, PNG, or HEIC file.',
  });

  if (!result.ok) {
    return result;
  }

  // Pluggable malware-scan hook: external AV engine can be wired here via env later;
  // until an AV scanner is configured, mark explicitly as 'skipped_no_scanner'.
  return {
    ...result,
    scanStatus: 'skipped_no_scanner',
  };
}
