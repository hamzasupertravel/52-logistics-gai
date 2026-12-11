import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import sharp from 'sharp';
import {
  buildWatermarkText,
  getExtensionFromPath,
  isWatermarkableExtension,
  stripAsciiPrintable,
  type BuildWatermarkTextInput,
} from '@/lib/security/watermark-text';

export {
  buildWatermarkText,
  getExtensionFromPath,
  isWatermarkableExtension,
  type BuildWatermarkTextInput,
};

export const watermarkAdapters = {
  sharp,
};

export type WatermarkFileResult =
  | {
      ok: true;
      bytes: Uint8Array;
      contentType: string;
      watermarked: true;
      outputExtension?: string;
    }
  | {
      ok: true;
      watermarked: false;
      skippedReason?: string;
    }
  | {
      ok: false;
      reason: string;
      code?: 'pdf_unreadable' | 'watermark_failed';
    };

function assertServerRuntime() {
  if (typeof window !== 'undefined') {
    throw new Error('lib/security/watermark.ts is server-only.');
  }
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeTextForPdf(text: string): string {
  const safe = stripAsciiPrintable(text);
  return safe || 'Confidential - 52 Logistics';
}

export async function watermarkPdf(
  bytes: Uint8Array | Buffer,
  text: string
): Promise<Uint8Array> {
  assertServerRuntime();
  const safeText = normalizeTextForPdf(text);
  const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const pages = pdfDoc.getPages();

  for (const page of pages) {
    const { width, height } = page.getSize();
    if (width <= 0 || height <= 0) continue;

    // Scale diagonal font size gently with page width
    let diagSize = Math.max(8, Math.min(16, width * 0.02));
    const maxTileSpan = Math.max(width * 0.85, 160);
    const measuredAtDiag = font.widthOfTextAtSize(safeText, diagSize);
    if (measuredAtDiag > maxTileSpan && measuredAtDiag > 0) {
      diagSize = Math.max(6.5, diagSize * (maxTileSpan / measuredAtDiag));
    }

    const textWidth = font.widthOfTextAtSize(safeText, diagSize);
    const angleRad = (35 * Math.PI) / 180;
    const stepX = Math.max(220, Math.ceil(textWidth * Math.cos(angleRad)) + 80);
    const stepY = Math.max(130, Math.ceil(height / 4));

    for (let y = -height * 0.25; y <= height * 1.15; y += stepY) {
      for (let x = -width * 0.4; x <= width * 1.1; x += stepX) {
        page.drawText(safeText, {
          x,
          y,
          size: diagSize,
          font,
          color: rgb(0.42, 0.44, 0.48),
          opacity: 0.25,
          rotate: degrees(35),
        });
      }
    }

    // Bottom margin horizontal watermark line
    let bottomSize = Math.max(6.5, Math.min(9, width * 0.013));
    const availableBottomWidth = Math.max(80, width - 36);
    const measuredBottom = font.widthOfTextAtSize(safeText, bottomSize);
    if (measuredBottom > availableBottomWidth && measuredBottom > 0) {
      bottomSize = Math.max(5.5, bottomSize * (availableBottomWidth / measuredBottom));
    }

    page.drawText(safeText, {
      x: 18,
      y: 12,
      size: bottomSize,
      font,
      color: rgb(0.38, 0.4, 0.45),
      opacity: 0.35,
    });
  }

  return pdfDoc.save();
}

export async function watermarkImage(
  bytes: Uint8Array | Buffer,
  mime: string,
  text: string
): Promise<Uint8Array> {
  assertServerRuntime();
  const safeText = normalizeTextForPdf(text);
  const escaped = escapeXml(safeText);

  // Respect EXIF orientation first before measuring final pixel dimensions
  const { data: rotatedBuf, info } = await watermarkAdapters
    .sharp(bytes)
    .rotate()
    .toBuffer({ resolveWithObject: true });

  const width = info.width;
  const height = info.height;
  if (!width || !height) {
    throw new Error('Image dimensions could not be determined.');
  }

  const baseDiagFont = Math.max(11, Math.min(28, Math.round(width * 0.022)));
  const approxCharWidth = baseDiagFont * 0.54;
  const approxTextWidth = safeText.length * approxCharWidth;
  const diagFontSize =
    approxTextWidth > width * 0.9
      ? Math.max(9, Math.floor(baseDiagFont * ((width * 0.9) / approxTextWidth)))
      : baseDiagFont;

  const patternW = Math.max(260, Math.round(safeText.length * diagFontSize * 0.58) + 90);
  const patternH = Math.max(150, Math.round(diagFontSize * 8));

  const bottomFontSize = Math.max(10, Math.min(16, Math.round(width * 0.015)));
  const bottomY = Math.max(bottomFontSize + 6, height - Math.max(10, Math.round(height * 0.02)));

  const svgOverlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <pattern id="wm" width="${patternW}" height="${patternH}" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)">
      <text x="16" y="${Math.round(patternH * 0.5)}" font-family="Helvetica, Arial, sans-serif" font-size="${diagFontSize}" fill="#374151" fill-opacity="0.24">${escaped}</text>
    </pattern>
  </defs>
  <rect width="100%" height="100%" fill="url(#wm)" />
  <text x="16" y="${bottomY}" font-family="Helvetica, Arial, sans-serif" font-size="${bottomFontSize}" fill="#374151" fill-opacity="0.34">${escaped}</text>
</svg>`;

  const normalizedMime = mime.toLowerCase();
  const pipeline = watermarkAdapters.sharp(rotatedBuf).composite([
    { input: Buffer.from(svgOverlay), top: 0, left: 0 },
  ]);

  let outBuffer: Buffer;
  if (normalizedMime.includes('png')) {
    outBuffer = await pipeline.png().toBuffer();
  } else if (normalizedMime.includes('webp')) {
    outBuffer = await pipeline.webp({ quality: 90 }).toBuffer();
  } else {
    outBuffer = await pipeline.jpeg({ quality: 90 }).toBuffer();
  }

  return new Uint8Array(outBuffer);
}

export async function watermarkFile({
  bytes,
  extension,
  text,
}: {
  bytes: Uint8Array | Buffer;
  extension: string;
  text: string;
}): Promise<WatermarkFileResult> {
  assertServerRuntime();
  const ext = extension.replace(/^\./, '').toLowerCase().trim();

  if (ext === 'pdf') {
    try {
      const out = await watermarkPdf(bytes, text);
      return {
        ok: true,
        bytes: out,
        contentType: 'application/pdf',
        watermarked: true,
      };
    } catch {
      return {
        ok: false,
        reason: 'PDF document could not be watermarked.',
        code: 'pdf_unreadable',
      };
    }
  }

  if (ext === 'heic' || ext === 'heif') {
    try {
      const convertedJpeg = await watermarkAdapters
        .sharp(bytes)
        .rotate()
        .jpeg({ quality: 90 })
        .toBuffer();
      const watermarkedJpeg = await watermarkImage(convertedJpeg, 'image/jpeg', text);
      return {
        ok: true,
        bytes: watermarkedJpeg,
        contentType: 'image/jpeg',
        watermarked: true,
        outputExtension: 'jpg',
      };
    } catch {
      return {
        ok: true,
        watermarked: false,
        skippedReason: 'heic_unsupported',
      };
    }
  }

  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp') {
    const contentType =
      ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    try {
      const out = await watermarkImage(bytes, contentType, text);
      return {
        ok: true,
        bytes: out,
        contentType,
        watermarked: true,
      };
    } catch {
      return {
        ok: false,
        reason: 'Image file could not be watermarked.',
        code: 'watermark_failed',
      };
    }
  }

  return {
    ok: true,
    watermarked: false,
  };
}
