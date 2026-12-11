export const MAX_WATERMARK_FILE_BYTES = 15 * 1024 * 1024;

export const WATERMARKABLE_EXTENSIONS = new Set([
  'pdf',
  'png',
  'jpg',
  'jpeg',
  'webp',
]);

/**
 * Keeps only printable ASCII characters (0x20-0x7E) so pdf-lib WinAnsi StandardFonts
 * never fail on non-ASCII or control characters.
 */
export function stripAsciiPrintable(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replace(/[^\x20-\x7E]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatWatermarkUtcTimestamp(now: Date = new Date()): string {
  const date = Number.isNaN(now.getTime()) ? new Date() : now;
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const min = String(date.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min} UTC`;
}

export interface BuildWatermarkTextInput {
  fullName?: string | null;
  email?: string | null;
  userId?: string | null;
  now?: Date;
}

export function buildWatermarkText({
  fullName,
  email,
  userId,
  now,
}: BuildWatermarkTextInput): string {
  const safeEmail = stripAsciiPrintable(email) || 'unknown@52logistics';
  const safeName = stripAsciiPrintable(fullName) || safeEmail;
  const rawUserId = stripAsciiPrintable(userId).replace(/\s+/g, '');
  const shortId = (rawUserId || 'unknown').slice(0, 8);
  const stamp = formatWatermarkUtcTimestamp(now);

  return `Confidential - 52 Logistics | ${safeName} | ${safeEmail} | ${shortId} | ${stamp}`;
}

export function getExtensionFromPath(pathOrFilename: string | null | undefined): string {
  if (!pathOrFilename) return '';
  const clean = pathOrFilename.split('?')[0]?.split('#')[0] ?? '';
  const lastSegment = clean.split('/').pop() ?? '';
  const dotIdx = lastSegment.lastIndexOf('.');
  if (dotIdx < 0 || dotIdx === lastSegment.length - 1) return '';
  return lastSegment.slice(dotIdx + 1).toLowerCase().trim();
}

export function isWatermarkableExtension(extension: string | null | undefined): boolean {
  if (!extension) return false;
  return WATERMARKABLE_EXTENSIONS.has(extension.replace(/^\./, '').toLowerCase().trim());
}

export function sanitizeDownloadFilename(
  filename: string | null | undefined,
  fallback = 'document'
): string {
  const cleaned = (filename || '')
    .replace(/[\r\n"\\\/]+/g, '_')
    .replace(/[^\x20-\x7E]/g, '_')
    .trim();
  return cleaned || fallback;
}

export function formatExportUtcFilenameTimestamp(now: Date = new Date()): string {
  const date = Number.isNaN(now.getTime()) ? new Date() : now;
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const min = String(date.getUTCMinutes()).padStart(2, '0');
  const sec = String(date.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}-${min}-${sec}Z`;
}

