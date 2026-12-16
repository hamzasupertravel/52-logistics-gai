/**
 * Server-side résumé text reader (PDF via unpdf/pdf.js, DOCX via mammoth).
 *
 * PRIVACY & SECURITY GUARANTEE:
 * The résumé is read inside our own server code and is NEVER sent to any
 * third-party AI, LLM, external API, or outside service of any kind, and is
 * never used to train anything. File contents are never included in errors or logs.
 */

import { fileTypeFromBuffer } from 'file-type';
import { extractText, getDocumentProxy } from 'unpdf';
import mammoth from 'mammoth';
import { MAX_RESUME_FILE_BYTES, RESUME_UPLOAD_MIME_TYPES } from '@/lib/recruiting/validation';

export type ResumeTextFailureReason =
  | 'unsupported_type'
  | 'too_large'
  | 'unreadable'
  | 'no_text'
  | 'too_many_pages'
  | 'timeout';

export type ReadResumeTextResult =
  | { ok: true; text: string }
  | { ok: false; reason: ResumeTextFailureReason };

const MAX_RESUME_PAGES = 15;
const MIN_TEXT_CHARS = 50;
const READ_TIMEOUT_MS = 15_000;
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PDF_MIME = 'application/pdf';

export interface ReadResumeTextDeps {
  extractDocxRawText?: (input: { buffer: Buffer }) => Promise<{ value: string }>;
  timeoutMs?: number;
}

function isSupportedDeclaredMime(mimeType?: string): boolean {
  if (!mimeType) return true;
  return (RESUME_UPLOAD_MIME_TYPES as readonly string[]).includes(mimeType.trim().toLowerCase());
}

async function readPdfBuffer(buf: Buffer): Promise<ReadResumeTextResult> {
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;
  try {
    pdf = await getDocumentProxy(new Uint8Array(buf));
    if (pdf.numPages > MAX_RESUME_PAGES) {
      return { ok: false, reason: 'too_many_pages' };
    }
    const { text } = await extractText(pdf, { mergePages: true });
    const normalized = typeof text === 'string' ? text.trim() : '';
    if (normalized.length < MIN_TEXT_CHARS) {
      return { ok: false, reason: 'no_text' };
    }
    return { ok: true, text: normalized };
  } catch {
    return { ok: false, reason: 'unreadable' };
  } finally {
    try {
      await pdf?.cleanup?.();
    } catch {
      // Ignore cleanup failures
    }
  }
}

async function readDocxBuffer(
  buf: Buffer,
  extractDocxRawText: (input: { buffer: Buffer }) => Promise<{ value: string }>
): Promise<ReadResumeTextResult> {
  try {
    const result = await extractDocxRawText({ buffer: buf });
    const normalized = typeof result?.value === 'string' ? result.value.trim() : '';
    if (normalized.length < MIN_TEXT_CHARS) {
      return { ok: false, reason: 'no_text' };
    }
    return { ok: true, text: normalized };
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
}

export async function readResumeText(
  params: {
    buffer: Buffer | Uint8Array;
    mimeType?: string;
  },
  deps: ReadResumeTextDeps = {}
): Promise<ReadResumeTextResult> {
  try {
    const { buffer, mimeType } = params;
    if (!buffer || buffer.length === 0) {
      return { ok: false, reason: 'unreadable' };
    }
    if (buffer.length > MAX_RESUME_FILE_BYTES) {
      return { ok: false, reason: 'too_large' };
    }

    const normalizedDeclaredMime = mimeType?.trim().toLowerCase();
    if (!isSupportedDeclaredMime(normalizedDeclaredMime)) {
      return { ok: false, reason: 'unsupported_type' };
    }

    const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    const detected = await fileTypeFromBuffer(buf);
    if (!detected) {
      // Plain text or unrecognized corrupt bytes: if declared PDF/DOCX, signature failed -> unreadable; otherwise unsupported_type.
      if (normalizedDeclaredMime === PDF_MIME || normalizedDeclaredMime === DOCX_MIME) {
        return { ok: false, reason: 'unreadable' };
      }
      return { ok: false, reason: 'unsupported_type' };
    }

    const isDetectedPdf = detected.mime === PDF_MIME;
    const isDetectedDocx =
      detected.mime === DOCX_MIME ||
      (detected.mime === 'application/zip' && normalizedDeclaredMime === DOCX_MIME);

    if (!isDetectedPdf && !isDetectedDocx) {
      return { ok: false, reason: 'unsupported_type' };
    }
    if (isDetectedPdf && normalizedDeclaredMime && normalizedDeclaredMime !== PDF_MIME) {
      return { ok: false, reason: 'unsupported_type' };
    }
    if (isDetectedDocx && normalizedDeclaredMime && normalizedDeclaredMime !== DOCX_MIME) {
      return { ok: false, reason: 'unsupported_type' };
    }

    const extractDocxRawText =
      deps.extractDocxRawText ?? ((input: { buffer: Buffer }) => mammoth.extractRawText(input));
    const timeoutMs =
      typeof deps.timeoutMs === 'number' && deps.timeoutMs > 0 ? deps.timeoutMs : READ_TIMEOUT_MS;

    const workPromise = isDetectedPdf
      ? readPdfBuffer(buf)
      : readDocxBuffer(buf, extractDocxRawText);

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<ReadResumeTextResult>((resolve) => {
      timer = setTimeout(() => resolve({ ok: false, reason: 'timeout' }), timeoutMs);
    });

    try {
      return await Promise.race([workPromise, timeoutPromise]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
}
