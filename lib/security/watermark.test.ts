import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import sharp from 'sharp';
import {
  buildWatermarkText,
  watermarkAdapters,
  watermarkFile,
  watermarkImage,
  watermarkPdf,
} from '@/lib/security/watermark';

function decodePdfStrings(bytes: Uint8Array): string {
  // Inspect inflated stream bytes and convert WinAnsi hex literals <...> back to text
  const rawLatin1 = Buffer.from(bytes).toString('latin1');
  const combined = rawLatin1;
  return combined;
}

async function extractPdfContentStreamsText(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const chunks: string[] = [];

  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      const filter = obj.dict.get(PDFName.of('Filter'));
      const isFlate = filter && filter.toString().includes('FlateDecode');
      const rawBuf = Buffer.from(obj.contents);
      const decoded = isFlate ? zlib.inflateSync(rawBuf) : rawBuf;
      const text = decoded.toString('latin1');
      chunks.push(text);
      // Decode pdf-lib WinAnsi hex string literals `<436F6E...>`
      const hexMatches = text.match(/<([0-9A-Fa-f]{4,})>/g) ?? [];
      for (const hexToken of hexMatches) {
        const hex = hexToken.slice(1, -1);
        if (hex.length % 2 === 0) {
          chunks.push(Buffer.from(hex, 'hex').toString('latin1'));
        }
      }
    }
  }

  return chunks.join('\n');
}

test('buildWatermarkText formats string, strips non-ASCII/control chars, and falls back to email', () => {
  const fixedDate = new Date('2026-12-11T19:05:00.000Z');
  const standard = buildWatermarkText({
    fullName: 'Alex Mercer',
    email: 'alex@52logisticsinc.com',
    userId: '11110170-aaaa-4111-8111-111111111170',
    now: fixedDate,
  });
  assert.equal(
    standard,
    'Confidential - 52 Logistics | Alex Mercer | alex@52logisticsinc.com | 11110170 | 2026-12-11 19:05 UTC'
  );

  // Non-ASCII and control characters are stripped; if name becomes empty, email is used
  const nonAsciiName = buildWatermarkText({
    fullName: '🚚José\n\x07',
    email: 'jose@52logisticsinc.com',
    userId: 'abcdef12-3456',
    now: fixedDate,
  });
  assert.equal(
    nonAsciiName,
    'Confidential - 52 Logistics | Jos | jose@52logisticsinc.com | abcdef12 | 2026-12-11 19:05 UTC'
  );

  const emptyAfterStrip = buildWatermarkText({
    fullName: '🚚日本語',
    email: 'driver@52logisticsinc.com',
    userId: '998877665544',
    now: fixedDate,
  });
  assert.equal(
    emptyAfterStrip,
    'Confidential - 52 Logistics | driver@52logisticsinc.com | driver@52logisticsinc.com | 99887766 | 2026-12-11 19:05 UTC'
  );
  // Sanity check printable ASCII only
  assert.match(emptyAfterStrip, /^[\x20-\x7E]+$/);
});

test('watermarkPdf returns a valid PDF with the same page count and embedded watermark text', async () => {
  const sourceDoc = await PDFDocument.create();
  sourceDoc.addPage([612, 792]);
  sourceDoc.addPage([612, 792]);
  const sourceBytes = await sourceDoc.save();

  const text = buildWatermarkText({
    fullName: 'Jordan Driver',
    email: 'jordan@52logisticsinc.com',
    userId: '12345678-aaaa-bbbb-cccc-123456789012',
    now: new Date('2026-12-11T12:00:00Z'),
  });

  const outBytes = await watermarkPdf(sourceBytes, text);
  const parsed = await PDFDocument.load(outBytes);
  assert.equal(parsed.getPageCount(), 2);

  const streamText = await extractPdfContentStreamsText(outBytes);
  assert.ok(streamText.includes('Confidential - 52 Logistics'));
  assert.ok(streamText.includes('jordan@52logisticsinc.com'));
  assert.ok(streamText.includes('12345678'));
  assert.ok(decodePdfStrings(outBytes).startsWith('%PDF-'));
});

test('watermarkImage keeps PNG, JPEG, and WebP formats and dimensions, and respects EXIF rotation', async () => {
  const watermarkText = 'Confidential - 52 Logistics | Test & <User> | test@52logisticsinc.com | 11223344 | 2026-12-11 12:00 UTC';

  const pngIn = await sharp({
    create: { width: 400, height: 240, channels: 3, background: { r: 240, g: 240, b: 240 } },
  })
    .png()
    .toBuffer();
  const pngOut = await watermarkImage(pngIn, 'image/png', watermarkText);
  const pngMeta = await sharp(pngOut).metadata();
  assert.equal(pngMeta.format, 'png');
  assert.equal(pngMeta.width, 400);
  assert.equal(pngMeta.height, 240);

  const jpgIn = await sharp({
    create: { width: 320, height: 180, channels: 3, background: { r: 230, g: 235, b: 245 } },
  })
    .jpeg()
    .toBuffer();
  const jpgOut = await watermarkImage(jpgIn, 'image/jpeg', watermarkText);
  const jpgMeta = await sharp(jpgOut).metadata();
  assert.equal(jpgMeta.format, 'jpeg');
  assert.equal(jpgMeta.width, 320);
  assert.equal(jpgMeta.height, 180);

  const webpIn = await sharp({
    create: { width: 300, height: 200, channels: 3, background: { r: 255, g: 255, b: 255 } },
  })
    .webp()
    .toBuffer();
  const webpOut = await watermarkImage(webpIn, 'image/webp', watermarkText);
  const webpMeta = await sharp(webpOut).metadata();
  assert.equal(webpMeta.format, 'webp');
  assert.equal(webpMeta.width, 300);
  assert.equal(webpMeta.height, 200);

  // EXIF orientation 6 (raw 160x100 rotated 90 deg -> oriented 100x160)
  const exifRotatedIn = await sharp({
    create: { width: 160, height: 100, channels: 3, background: { r: 210, g: 220, b: 230 } },
  })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer();
  const exifRotatedOut = await watermarkImage(exifRotatedIn, 'image/jpeg', watermarkText);
  const rotatedMeta = await sharp(exifRotatedOut).metadata();
  assert.equal(rotatedMeta.format, 'jpeg');
  assert.equal(rotatedMeta.width, 100);
  assert.equal(rotatedMeta.height, 160);
});

test('watermarkFile handles supported extensions, unwatermarkable extensions, and wraps failures cleanly', async () => {
  const docxRes = await watermarkFile({
    bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
    extension: 'docx',
    text: 'Confidential - 52 Logistics',
  });
  assert.deepEqual(docxRes, { ok: true, watermarked: false });

  const corruptPdfRes = await watermarkFile({
    bytes: new TextEncoder().encode('SECRET_RAW_CONTENT_NOT_A_PDF'),
    extension: 'pdf',
    text: 'Confidential - 52 Logistics',
  });
  assert.equal(corruptPdfRes.ok, false);
  if (!corruptPdfRes.ok) {
    assert.equal(corruptPdfRes.code, 'pdf_unreadable');
    assert.ok(corruptPdfRes.reason.length > 0);
    assert.equal(corruptPdfRes.reason.includes('SECRET_RAW_CONTENT'), false);
  }
});

test('watermarkFile converts decodable HEIC/HEIF photos to watermarked JPEG with .jpg outputExtension', async (t) => {
  const fakeHeicBytes = new TextEncoder().encode('FAKE_HEIC_BINARY');
  const seedJpegBuffer = await sharp({
    create: { width: 280, height: 180, channels: 3, background: { r: 235, g: 240, b: 245 } },
  })
    .jpeg()
    .toBuffer();

  const realSharp = watermarkAdapters.sharp;
  t.mock.method(watermarkAdapters, 'sharp', ((input?: Parameters<typeof sharp>[0], options?: Parameters<typeof sharp>[1]) => {
    if (input === fakeHeicBytes) {
      return {
        rotate: () => ({
          jpeg: () => ({
            toBuffer: async () => seedJpegBuffer,
          }),
        }),
      } as unknown as ReturnType<typeof sharp>;
    }
    return realSharp(input, options);
  }) as typeof sharp);

  const res = await watermarkFile({
    bytes: fakeHeicBytes,
    extension: 'heic',
    text: 'Confidential - 52 Logistics | Recruiter | rec@52logisticsinc.com | 11223344 | 2026-12-11 12:00 UTC',
  });

  assert.equal(res.ok, true);
  if (res.ok && res.watermarked) {
    assert.equal(res.contentType, 'image/jpeg');
    assert.equal(res.outputExtension, 'jpg');
    const outMeta = await sharp(res.bytes).metadata();
    assert.equal(outMeta.format, 'jpeg');
    assert.equal(outMeta.width, 280);
    assert.equal(outMeta.height, 180);
  } else {
    assert.fail('Expected HEIC file to convert and watermark as JPEG');
  }
});

test('watermarkFile falls back gracefully with skippedReason heic_unsupported when sharp cannot decode HEIC/HEIF', async (t) => {
  const fakeHeifBytes = new TextEncoder().encode('UNSUPPORTED_HEIF_BINARY');

  t.mock.method(watermarkAdapters, 'sharp', (() => ({
    rotate: () => ({
      jpeg: () => ({
        toBuffer: async () => {
          throw new Error('heif: Error while loading plugin');
        },
      }),
    }),
  })) as unknown as typeof sharp);

  const res = await watermarkFile({
    bytes: fakeHeifBytes,
    extension: 'heif',
    text: 'Confidential - 52 Logistics | Recruiter | rec@52logisticsinc.com | 11223344 | 2026-12-11 12:00 UTC',
  });

  assert.deepEqual(res, {
    ok: true,
    watermarked: false,
    skippedReason: 'heic_unsupported',
  });
});
