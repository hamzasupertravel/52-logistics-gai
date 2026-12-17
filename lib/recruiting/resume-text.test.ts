import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { zipSync } from 'fflate';
import { MAX_RESUME_FILE_BYTES } from './validation';
import { inspectDocxZipCentralDirectory, readResumeText } from './resume-text';

const PDF_MIME = 'application/pdf';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

async function createSamplePdf(textLines: string[], pageCount = 1): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (let p = 0; p < pageCount; p++) {
    const page = doc.addPage([612, 792]);
    if (p === 0 && textLines.length > 0) {
      let y = 740;
      for (const line of textLines) {
        page.drawText(line, { x: 48, y, size: 12, font });
        y -= 18;
      }
    }
  }

  return Buffer.from(await doc.save());
}

function createFakeZipDocxBuffer(): Buffer {
  const bytes = zipSync({
    '[Content_Types].xml': new TextEncoder().encode('<Types></Types>'),
    'word/document.xml': new TextEncoder().encode('<w:document><w:body/></w:document>'),
  });
  return Buffer.from(bytes);
}

function patchCentralDirectoryUncompressedSizes(
  zipBuf: Buffer,
  newSizes: number[]
): Buffer {
  const copy = Buffer.from(zipBuf);
  const eocdOffset = copy.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(eocdOffset >= 0, 'EOCD signature must exist');
  const totalEntries = copy.readUInt16LE(eocdOffset + 10);
  const cdSize = copy.readUInt32LE(eocdOffset + 12);
  const cdOffset = copy.readUInt32LE(eocdOffset + 16);
  const cdEnd = cdOffset + cdSize;

  let cursor = cdOffset;
  for (let i = 0; i < totalEntries && cursor < cdEnd; i++) {
    assert.equal(copy.readUInt32LE(cursor), 0x02014b50);
    if (i < newSizes.length) {
      copy.writeUInt32LE(newSizes[i], cursor + 24);
    }
    const nameLen = copy.readUInt16LE(cursor + 28);
    const extraLen = copy.readUInt16LE(cursor + 30);
    const commentLen = copy.readUInt16LE(cursor + 32);
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  return copy;
}

test('readResumeText extracts text from a valid PDF with >= 50 chars', async () => {
  const pdfBuffer = await createSamplePdf([
    'Jordan Alvarez',
    '123 Maple Ave, Harrisburg, PA 17101',
    'CDL Class A Driver with 6 years of tractor-trailer experience.',
  ]);

  const result = await readResumeText({ buffer: pdfBuffer, mimeType: PDF_MIME });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.ok(result.text.includes('Jordan Alvarez'));
    assert.ok(result.text.includes('Harrisburg, PA 17101'));
  }
});

test('readResumeText returns no_text for image-only or empty PDF (< 50 chars)', async () => {
  const emptyPdf = await createSamplePdf([]);
  const result = await readResumeText({ buffer: emptyPdf, mimeType: PDF_MIME });
  assert.deepEqual(result, { ok: false, reason: 'no_text' });

  const shortPdf = await createSamplePdf(['Too short']);
  const shortRes = await readResumeText({ buffer: shortPdf, mimeType: PDF_MIME });
  assert.deepEqual(shortRes, { ok: false, reason: 'no_text' });
});

test('readResumeText returns too_many_pages for PDFs over 15 pages', async () => {
  const sixteenPagePdf = await createSamplePdf(
    ['Fake Applicant Resume Line with sufficient text to normally pass if fewer pages existed.'],
    16
  );

  const result = await readResumeText({ buffer: sixteenPagePdf, mimeType: PDF_MIME });
  assert.deepEqual(result, { ok: false, reason: 'too_many_pages' });
});

test('readResumeText returns unreadable for corrupt PDF bytes', async () => {
  const corruptPdf = Buffer.from('%PDF-1.4\n%%corrupted binary payload %%%%', 'utf8');
  const result = await readResumeText({ buffer: corruptPdf, mimeType: PDF_MIME });
  assert.deepEqual(result, { ok: false, reason: 'unreadable' });
});

test('readResumeText returns unsupported_type for wrong MIME or non-PDF/DOCX magic header', async () => {
  // Valid PNG 1x1 header masquerading as PDF
  const pngHeader = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);
  const disguised = await readResumeText({ buffer: pngHeader, mimeType: PDF_MIME });
  assert.deepEqual(disguised, { ok: false, reason: 'unsupported_type' });

  const declaredPng = await readResumeText({ buffer: pngHeader, mimeType: 'image/png' });
  assert.deepEqual(declaredPng, { ok: false, reason: 'unsupported_type' });
});

test('readResumeText returns too_large when buffer exceeds MAX_RESUME_FILE_BYTES', async () => {
  const oversized = Buffer.alloc(MAX_RESUME_FILE_BYTES + 1, 0x20);
  const result = await readResumeText({ buffer: oversized, mimeType: PDF_MIME });
  assert.deepEqual(result, { ok: false, reason: 'too_large' });
});

test('readResumeText reads DOCX via mammoth extractor and handles no_text', async () => {
  const docxBuffer = createFakeZipDocxBuffer();

  const success = await readResumeText(
    { buffer: docxBuffer, mimeType: DOCX_MIME },
    {
      extractDocxRawText: async () => ({
        value:
          'Morgan Tyler\n450 Oak Rd, Columbus, OH 43215\nCDL Class A with Doubles/Triples and Tanker endorsements.',
      }),
    }
  );
  assert.equal(success.ok, true);
  if (success.ok) {
    assert.ok(success.text.includes('Morgan Tyler'));
  }

  const tooShort = await readResumeText(
    { buffer: docxBuffer, mimeType: DOCX_MIME },
    {
      extractDocxRawText: async () => ({ value: 'Short' }),
    }
  );
  assert.deepEqual(tooShort, { ok: false, reason: 'no_text' });
});

test('readResumeText returns timeout via Promise.race guard when parser hangs', async () => {
  const docxBuffer = createFakeZipDocxBuffer();
  const result = await readResumeText(
    { buffer: docxBuffer, mimeType: DOCX_MIME },
    {
      timeoutMs: 15,
      extractDocxRawText: () => new Promise(() => {
        // Never resolves within 15ms
      }),
    }
  );
  assert.deepEqual(result, { ok: false, reason: 'timeout' });
});

test('inspectDocxZipCentralDirectory validates tiny ZIP and rejects entry count > 2,000, entry > 30 MB, total > 60 MB, and malformed directories without invoking mammoth', async () => {
  const validZip = createFakeZipDocxBuffer();
  const validRes = inspectDocxZipCentralDirectory(validZip);
  assert.equal(validRes.ok, true);
  if (validRes.ok) {
    assert.equal(validRes.entryCount, 2);
    assert.ok(validRes.totalUncompressedBytes > 0);
  }

  // 1) > 2,000 entries -> too_large without invoking mammoth
  const manyEntries: Record<string, Uint8Array> = {
    '[Content_Types].xml': new TextEncoder().encode('<Types/>'),
    'word/document.xml': new TextEncoder().encode('<w:document/>'),
  };
  for (let i = 0; i < 1999; i++) {
    manyEntries[`f_${i}.txt`] = new Uint8Array(0);
  }
  const tooManyEntriesZip = Buffer.from(zipSync(manyEntries));
  assert.deepEqual(inspectDocxZipCentralDirectory(tooManyEntriesZip), {
    ok: false,
    reason: 'too_large',
  });

  let mammothCalled = false;
  const readTooMany = await readResumeText(
    { buffer: tooManyEntriesZip, mimeType: DOCX_MIME },
    {
      extractDocxRawText: async () => {
        mammothCalled = true;
        return { value: 'should not be called '.repeat(10) };
      },
    }
  );
  assert.deepEqual(readTooMany, { ok: false, reason: 'too_large' });
  assert.equal(mammothCalled, false);

  // 2) Single entry uncompressed size > 30 MB -> too_large without invoking mammoth
  const singleEntryOver30Mb = patchCentralDirectoryUncompressedSizes(validZip, [
    30 * 1024 * 1024 + 1,
  ]);
  assert.deepEqual(inspectDocxZipCentralDirectory(singleEntryOver30Mb), {
    ok: false,
    reason: 'too_large',
  });
  const readSingleOver = await readResumeText(
    { buffer: singleEntryOver30Mb, mimeType: DOCX_MIME },
    {
      extractDocxRawText: async () => {
        mammothCalled = true;
        return { value: 'should not be called '.repeat(10) };
      },
    }
  );
  assert.deepEqual(readSingleOver, { ok: false, reason: 'too_large' });
  assert.equal(mammothCalled, false);

  // 3) Total uncompressed size > 60 MB across multiple <= 30 MB entries -> too_large
  const threeEntryZip = Buffer.from(
    zipSync({
      '[Content_Types].xml': new TextEncoder().encode('<Types/>'),
      'word/document.xml': new TextEncoder().encode('<w:document/>'),
      'word/media/big.xml': new TextEncoder().encode('<data/>'),
    })
  );
  const totalOver60Mb = patchCentralDirectoryUncompressedSizes(threeEntryZip, [
    21 * 1024 * 1024,
    21 * 1024 * 1024,
    21 * 1024 * 1024,
  ]);
  assert.deepEqual(inspectDocxZipCentralDirectory(totalOver60Mb), {
    ok: false,
    reason: 'too_large',
  });
  const readTotalOver = await readResumeText(
    { buffer: totalOver60Mb, mimeType: DOCX_MIME },
    {
      extractDocxRawText: async () => {
        mammothCalled = true;
        return { value: 'should not be called '.repeat(10) };
      },
    }
  );
  assert.deepEqual(readTotalOver, { ok: false, reason: 'too_large' });
  assert.equal(mammothCalled, false);

  // 4) Malformed central directory -> unreadable without invoking mammoth
  const corruptedCd = Buffer.from(validZip);
  const eocdOffset = corruptedCd.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const cdOffset = corruptedCd.readUInt32LE(eocdOffset + 16);
  // Corrupt the central directory entry signature
  corruptedCd.writeUInt32LE(0xdeadbeef, cdOffset);
  assert.deepEqual(inspectDocxZipCentralDirectory(corruptedCd), {
    ok: false,
    reason: 'unreadable',
  });
  const readMalformed = await readResumeText(
    { buffer: corruptedCd, mimeType: DOCX_MIME },
    {
      extractDocxRawText: async () => {
        mammothCalled = true;
        return { value: 'should not be called '.repeat(10) };
      },
    }
  );
  assert.deepEqual(readMalformed, { ok: false, reason: 'unreadable' });
  assert.equal(mammothCalled, false);
});
