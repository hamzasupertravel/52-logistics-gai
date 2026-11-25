import crypto from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  MAX_APPLICATION_FILE_BYTES,
  MAX_RESUME_FILE_BYTES,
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
  };
  if (extFromMime[mimeType]) return extFromMime[mimeType];
  const parts = filename.toLowerCase().split('.');
  const candidate = parts.length > 1 ? parts[parts.length - 1] : '';
  return ['pdf', 'docx', 'jpg', 'jpeg', 'png'].includes(candidate) ? candidate : 'bin';
}

export async function verifyUploadedFileSignature(params: {
  storagePath: string;
  declaredMimeType: string;
  fileKind: 'resume' | 'dot_medical_card' | 'docusign_supporting';
}): Promise<
  | { ok: true; detectedMime: string; byteSize: number; sha256: string; scanStatus: 'skipped_no_scanner' }
  | { ok: false; error: string }
> {
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return { ok: false, error: 'Storage admin service unavailable.' };
  }

  const { data: blob, error: downloadError } = await admin.storage
    .from('applicant-files')
    .download(params.storagePath);

  if (downloadError || !blob) {
    return { ok: false, error: 'Uploaded file could not be verified in private storage.' };
  }

  const buffer = Buffer.from(await blob.arrayBuffer());
  const maxBytes =
    params.fileKind === 'resume' ? MAX_RESUME_FILE_BYTES : MAX_APPLICATION_FILE_BYTES;

  if (buffer.length === 0 || buffer.length > maxBytes) {
    await admin.storage.from('applicant-files').remove([params.storagePath]);
    return {
      ok: false,
      error: `File size must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB.`,
    };
  }

  const detected = await fileTypeFromBuffer(buffer);
  // DOCX files are ZIP archives whose magic header may detect as application/zip or application/vnd.openxmlformats-officedocument.wordprocessingml.document
  const allowedDetectedMimes = new Set<string>([
    ...ALLOWED_UPLOAD_MIME_TYPES,
    ...(params.declaredMimeType ===
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      ? ['application/zip']
      : []),
  ]);

  if (!detected || !allowedDetectedMimes.has(detected.mime)) {
    await admin.storage.from('applicant-files').remove([params.storagePath]);
    return {
      ok: false,
      error:
        'File signature verification failed. Upload only an authentic PDF, DOCX, JPG, or PNG file.',
    };
  }

  // Pluggable malware-scan hook: external AV engine can be wired here via env later;
  // until an AV scanner is configured, mark explicitly as 'skipped_no_scanner'.
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  return {
    ok: true,
    detectedMime:
      detected.mime === 'application/zip'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : detected.mime,
    byteSize: buffer.length,
    sha256,
    scanStatus: 'skipped_no_scanner',
  };
}
