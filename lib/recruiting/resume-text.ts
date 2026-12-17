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

const MAX_DOCX_ZIP_ENTRIES = 2_000;
const MAX_DOCX_ENTRY_UNCOMPRESSED_BYTES = 30 * 1024 * 1024;
const MAX_DOCX_TOTAL_UNCOMPRESSED_BYTES = 60 * 1024 * 1024;
const ZIP_EOCD_SIGNATURE = 0x06054b50;
const ZIP_CD_HEADER_SIGNATURE = 0x02014b50;
const ZIP64_EOCD_LOCATOR_SIGNATURE = 0x07064b50;

export type InspectDocxZipResult =
  | { ok: true; entryCount: number; totalUncompressedBytes: number }
  | { ok: false; reason: 'too_large' | 'unreadable' };

/**
 * Pure ZIP central-directory inspector (no decompression).
 * Reads the End-of-Central-Directory record and every Central Directory entry's
 * compressed/uncompressed sizes to reject zip bombs and malformed archives
 * before passing a DOCX buffer to mammoth.
 */
export function inspectDocxZipCentralDirectory(
  input: Buffer | Uint8Array
): InspectDocxZipResult {
  try {
    const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
    if (buf.length < 22) {
      return { ok: false, reason: 'unreadable' };
    }

    const minOffset = Math.max(0, buf.length - (22 + 65_535));
    let eocdOffset = -1;
    for (let i = buf.length - 22; i >= minOffset; i--) {
      if (buf.readUInt32LE(i) === ZIP_EOCD_SIGNATURE) {
        const commentLen = buf.readUInt16LE(i + 20);
        if (i + 22 + commentLen === buf.length) {
          eocdOffset = i;
          break;
        }
      }
    }

    if (eocdOffset === -1) {
      return { ok: false, reason: 'unreadable' };
    }

    const diskNumber = buf.readUInt16LE(eocdOffset + 4);
    const cdStartDisk = buf.readUInt16LE(eocdOffset + 6);
    const diskEntries = buf.readUInt16LE(eocdOffset + 8);
    const totalEntries = buf.readUInt16LE(eocdOffset + 10);
    const cdSize = buf.readUInt32LE(eocdOffset + 12);
    const cdOffset = buf.readUInt32LE(eocdOffset + 16);

    if (
      totalEntries === 0xffff ||
      cdSize === 0xffffffff ||
      cdOffset === 0xffffffff
    ) {
      const hasZip64Locator =
        eocdOffset >= 20 &&
        buf.readUInt32LE(eocdOffset - 20) === ZIP64_EOCD_LOCATOR_SIGNATURE;
      return { ok: false, reason: hasZip64Locator ? 'too_large' : 'unreadable' };
    }

    if (diskNumber !== 0 || cdStartDisk !== 0 || diskEntries !== totalEntries) {
      return { ok: false, reason: 'unreadable' };
    }

    if (cdOffset + cdSize > eocdOffset || cdSize < totalEntries * 46) {
      return { ok: false, reason: 'unreadable' };
    }

    if (totalEntries > MAX_DOCX_ZIP_ENTRIES) {
      return { ok: false, reason: 'too_large' };
    }

    const cdEnd = cdOffset + cdSize;
    let cursor = cdOffset;
    let totalUncompressedBytes = 0;

    for (let i = 0; i < totalEntries; i++) {
      if (cursor + 46 > cdEnd) {
        return { ok: false, reason: 'unreadable' };
      }
      if (buf.readUInt32LE(cursor) !== ZIP_CD_HEADER_SIGNATURE) {
        return { ok: false, reason: 'unreadable' };
      }

      const compressedSize = buf.readUInt32LE(cursor + 20);
      const uncompressedSize = buf.readUInt32LE(cursor + 24);
      const fileNameLen = buf.readUInt16LE(cursor + 28);
      const extraLen = buf.readUInt16LE(cursor + 30);
      const commentLen = buf.readUInt16LE(cursor + 32);

      const nextCursor = cursor + 46 + fileNameLen + extraLen + commentLen;
      if (nextCursor > cdEnd) {
        return { ok: false, reason: 'unreadable' };
      }

      if (uncompressedSize === 0xffffffff) {
        return { ok: false, reason: 'too_large' };
      }
      if (compressedSize > buf.length) {
        return { ok: false, reason: 'unreadable' };
      }
      if (uncompressedSize > MAX_DOCX_ENTRY_UNCOMPRESSED_BYTES) {
        return { ok: false, reason: 'too_large' };
      }

      totalUncompressedBytes += uncompressedSize;
      if (totalUncompressedBytes > MAX_DOCX_TOTAL_UNCOMPRESSED_BYTES) {
        return { ok: false, reason: 'too_large' };
      }

      cursor = nextCursor;
    }

    if (cursor !== cdEnd) {
      return { ok: false, reason: 'unreadable' };
    }

    return {
      ok: true,
      entryCount: totalEntries,
      totalUncompressedBytes,
    };
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
}

async function readDocxBuffer(
  buf: Buffer,
  extractDocxRawText: (input: { buffer: Buffer }) => Promise<{ value: string }>
): Promise<ReadResumeTextResult> {
  const zipCheck = inspectDocxZipCentralDirectory(buf);
  if (!zipCheck.ok) {
    return zipCheck;
  }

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
