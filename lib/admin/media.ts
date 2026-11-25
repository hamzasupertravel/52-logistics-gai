import crypto from 'node:crypto';
import sharp from 'sharp';

export const DERIVATIVE_WIDTHS = [2400, 1920, 1600, 1200, 768, 640, 320] as const;

export interface ValidatedMediaBuffer {
  sha256: string;
  width: number;
  height: number;
  format: string;
  orientation: 'landscape' | 'portrait' | 'square';
  byteSize: number;
}

export function slugifyFilenamePart(input: string | null | undefined, fallback: string): string {
  const cleaned = (input || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

export function buildDerivativeFilename(params: {
  unitOrSubject: string | null | undefined;
  viewOrSet: string | null | undefined;
  statusTag: string;
  width: number;
}): string {
  const unit = slugifyFilenamePart(params.unitOrSubject, 'fleet');
  const view = slugifyFilenamePart(params.viewOrSet, 'photo');
  const status = slugifyFilenamePart(params.statusTag, 'approved');
  return `52logistics_${unit}_${view}_${status}_${params.width}.webp`;
}

export async function inspectMediaBuffer(buffer: Buffer): Promise<ValidatedMediaBuffer> {
  if (!buffer || buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }
  if (buffer.length > 52_428_800) {
    throw new Error('Uploaded image exceeds 50 MB source limit.');
  }

  const metadata = await sharp(buffer).metadata();
  const format = metadata.format || 'unknown';
  if (!['jpeg', 'png', 'webp', 'avif'].includes(format)) {
    throw new Error(`Unsupported image format (${format}). Upload JPG, PNG, WebP, or AVIF.`);
  }

  const width = metadata.width || 0;
  const height = metadata.height || 0;
  if (width < 100 || height < 100) {
    throw new Error('Image dimensions are too small for publication (minimum 100px).');
  }

  const orientation: 'landscape' | 'portrait' | 'square' =
    width > height ? 'landscape' : height > width ? 'portrait' : 'square';

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  return {
    sha256,
    width,
    height,
    format,
    orientation,
    byteSize: buffer.length,
  };
}

export interface GeneratedDerivative {
  width: number;
  filename: string;
  buffer: Buffer;
  byteSize: number;
}

export async function generateApprovedWebpDerivatives(params: {
  sourceBuffer: Buffer;
  unitNumber: string | null;
  assetSet: string;
  statusTag?: string;
}): Promise<GeneratedDerivative[]> {
  const meta = await inspectMediaBuffer(params.sourceBuffer);
  const targetWidths = DERIVATIVE_WIDTHS.filter((w) => w <= meta.width);
  const widthsToBuild = targetWidths.length > 0 ? targetWidths : [meta.width];

  const results: GeneratedDerivative[] = [];
  for (const width of widthsToBuild) {
    const outBuffer = await sharp(params.sourceBuffer)
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer();

    results.push({
      width,
      filename: buildDerivativeFilename({
        unitOrSubject: params.unitNumber || params.assetSet,
        viewOrSet: params.assetSet,
        statusTag: params.statusTag || 'approved',
        width,
      }),
      buffer: outBuffer,
      byteSize: outBuffer.length,
    });
  }

  return results;
}
