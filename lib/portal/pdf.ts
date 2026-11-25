import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

function asciiClean(value: string): string {
  return value.replace(/[^\x20-\x7E\n]/g, ' ');
}

function wrapText(text: string, maxCharsPerLine: number): string[] {
  const words = asciiClean(text).replace(/\n+/g, ' ').split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxCharsPerLine) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function buildAcknowledgementReceiptPdf(params: {
  receiptId: string;
  driverName: string;
  driverEmail: string;
  objectType: string;
  objectTitle: string;
  objectVersion: string;
  exactStatement: string;
  signatureName: string;
  signatureData?: string | null;
  signedAt: string;
  bodyMarkdown?: string | null;
}): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

  let page = pdfDoc.addPage([612, 792]); // US Letter portrait
  const margin = 48;
  let y = 740;

  const ensureSpace = (needed: number) => {
    if (y - needed < 56) {
      page = pdfDoc.addPage([612, 792]);
      y = 740;
    }
  };

  page.drawText('52 LOGISTICS, INC. — ELECTRONIC ACKNOWLEDGEMENT RECORD', {
    x: margin,
    y,
    size: 13,
    font: fontBold,
    color: rgb(0.125, 0.047, 0.471),
  });
  y -= 18;

  page.drawText('FedEx Linehaul Operations · Harrisburg Terminal 170', {
    x: margin,
    y,
    size: 9.5,
    font: fontRegular,
    color: rgb(0.36, 0.35, 0.43),
  });
  y -= 24;

  const metadataRows: Array<[string, string]> = [
    ['Receipt ID', params.receiptId],
    ['Document / Item', params.objectTitle],
    ['Record Type', params.objectType.replace(/_/g, ' ').toUpperCase()],
    ['Version', params.objectVersion],
    ['Driver Legal Name', params.driverName || params.signatureName],
    ['Driver Account Email', params.driverEmail],
    ['Signed Legal Name', params.signatureName],
    ['Timestamp (UTC)', new Date(params.signedAt).toISOString()],
  ];

  for (const [label, value] of metadataRows) {
    ensureSpace(18);
    page.drawText(`${label}:`, {
      x: margin,
      y,
      size: 9.5,
      font: fontBold,
      color: rgb(0.055, 0.043, 0.122),
    });
    page.drawText(asciiClean(value).slice(0, 72), {
      x: margin + 145,
      y,
      size: 9.5,
      font: fontRegular,
      color: rgb(0.055, 0.043, 0.122),
    });
    y -= 16;
  }

  y -= 10;
  ensureSpace(40);
  page.drawText('Confirmed Acknowledgement Statement', {
    x: margin,
    y,
    size: 10.5,
    font: fontBold,
    color: rgb(0.125, 0.047, 0.471),
  });
  y -= 16;

  for (const line of wrapText(params.exactStatement, 86)) {
    ensureSpace(15);
    page.drawText(line, {
      x: margin,
      y,
      size: 9.5,
      font: fontRegular,
      color: rgb(0.055, 0.043, 0.122),
    });
    y -= 14;
  }

  if (params.signatureData && params.signatureData.startsWith('data:image/png;base64,')) {
    try {
      const base64 = params.signatureData.replace(/^data:image\/png;base64,/, '');
      const pngBytes = Buffer.from(base64, 'base64');
      const pngImage = await pdfDoc.embedPng(pngBytes);
      const dims = pngImage.scaleToFit(220, 70);
      ensureSpace(95);
      y -= 10;
      page.drawText('Captured Electronic Signature:', {
        x: margin,
        y,
        size: 9,
        font: fontBold,
        color: rgb(0.36, 0.35, 0.43),
      });
      y -= dims.height + 8;
      page.drawImage(pngImage, {
        x: margin,
        y,
        width: dims.width,
        height: dims.height,
      });
      y -= 14;
    } catch {
      // Typed legal name and server timestamp remain authoritative if PNG decode fails.
    }
  }

  if (params.bodyMarkdown && params.bodyMarkdown.trim()) {
    y -= 14;
    ensureSpace(36);
    page.drawText('Approved Policy / Document Content Copy', {
      x: margin,
      y,
      size: 10.5,
      font: fontBold,
      color: rgb(0.125, 0.047, 0.471),
    });
    y -= 16;

    const paragraphs = params.bodyMarkdown.replace(/\r\n/g, '\n').split('\n');
    for (const para of paragraphs) {
      const trimmed = para.trim();
      if (!trimmed) {
        y -= 6;
        continue;
      }
      for (const line of wrapText(trimmed, 88)) {
        ensureSpace(14);
        page.drawText(line, {
          x: margin,
          y,
          size: 9,
          font: fontRegular,
          color: rgb(0.15, 0.14, 0.22),
        });
        y -= 13;
      }
    }
  }

  return pdfDoc.save();
}
