import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export type AdminReportType =
  | 'applications'
  | 'recruiter_processing'
  | 'fadv_handoffs'
  | 'academy_completion'
  | 'overdue_compliance';

export interface AdminReportResult {
  type: AdminReportType;
  title: string;
  description: string;
  generatedAt: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  highlights: Array<{ label: string; value: string }>;
  error?: string;
}

/**
 * Escapes CSV cells according to RFC 4180 and neutralizes spreadsheet formula injection (=, +, -, @, tab).
 */
export function escapeCsvCell(raw: string | number | null | undefined): string {
  const str = String(raw ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildReportCsv(report: AdminReportResult): string {
  const headerLine = report.columns.map(escapeCsvCell).join(',');
  const dataLines = report.rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headerLine, ...dataLines].join('\r\n');
}

function asciiClean(value: string | number): string {
  return String(value ?? '').replace(/[^\x20-\x7E]/g, ' ');
}

export async function buildReportPdf(report: AdminReportResult): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

  let page = pdfDoc.addPage([792, 612]); // US Letter landscape for multi-column tables
  const margin = 40;
  let y = 570;

  const ensureSpace = (needed: number) => {
    if (y - needed < 42) {
      page = pdfDoc.addPage([792, 612]);
      y = 570;
    }
  };

  page.drawText(`52 LOGISTICS, INC. — ${asciiClean(report.title).toUpperCase()}`, {
    x: margin,
    y,
    size: 13,
    font: fontBold,
    color: rgb(0.125, 0.047, 0.471),
  });
  y -= 16;

  page.drawText(
    `Terminals 170 & 176 (PA) · Generated ${new Date(report.generatedAt).toISOString()} · Total Rows: ${report.rows.length}`,
    {
      x: margin,
      y,
      size: 9,
      font: fontRegular,
      color: rgb(0.36, 0.35, 0.43),
    }
  );
  y -= 20;

  if (report.highlights.length > 0) {
    const summaryText = report.highlights
      .map((h) => `${asciiClean(h.label)}: ${asciiClean(h.value)}`)
      .join('  |  ');
    page.drawText(summaryText.slice(0, 120), {
      x: margin,
      y,
      size: 9.5,
      font: fontBold,
      color: rgb(0.055, 0.043, 0.122),
    });
    y -= 20;
  }

  const colCount = Math.max(1, report.columns.length);
  const tableWidth = 792 - margin * 2;
  const colWidth = tableWidth / colCount;
  const maxCharsPerCol = Math.max(10, Math.floor(colWidth / 5.2));

  const drawRow = (cells: Array<string | number>, bold = false) => {
    ensureSpace(18);
    cells.forEach((cell, idx) => {
      const text = asciiClean(cell).slice(0, maxCharsPerCol);
      page.drawText(text, {
        x: margin + idx * colWidth,
        y,
        size: bold ? 8.5 : 8,
        font: bold ? fontBold : fontRegular,
        color: bold ? rgb(0.125, 0.047, 0.471) : rgb(0.055, 0.043, 0.122),
      });
    });
    y -= bold ? 16 : 14;
  };

  drawRow(report.columns, true);

  if (report.rows.length === 0) {
    ensureSpace(18);
    page.drawText('No matching records found for this reporting period.', {
      x: margin,
      y,
      size: 9,
      font: fontRegular,
      color: rgb(0.36, 0.35, 0.43),
    });
  } else {
    for (const row of report.rows) {
      drawRow(row, false);
    }
  }

  return pdfDoc.save();
}
