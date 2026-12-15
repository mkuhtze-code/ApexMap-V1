import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib';
import type { BusinessDocumentBrand } from '../lib/businessDetails';
import {
  getBusinessAddressLine,
  getBusinessContactLine,
  getBusinessRegistrationLine
} from '../lib/businessDetails';
import { drawPdfBrandFooter, embedPdfBrandLogo, type EmbeddedPdfLogo } from './pdfBranding';
import type { JobCostReportResult, JobCostReportRow } from './jobCostReport';
import { describeReportFilters } from './jobCostReport';
import { jobStatusLabel } from './jobCosting';

const PAGE_W = 841.89;
const PAGE_H = 595.28;
const MARGIN_X = 32;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const BOTTOM_LIMIT = 66;

const INK = rgb(0.04, 0.07, 0.11);
const BODY = rgb(0.11, 0.15, 0.2);
const MUTED = rgb(0.38, 0.43, 0.5);
const RULE = rgb(0.83, 0.86, 0.9);
const BG_SOFT = rgb(0.965, 0.972, 0.98);
const ACCENT = rgb(0.23, 0.51, 0.96);
const WHITE = rgb(1, 1, 1);
const LIGHT_BLUE = rgb(0.72, 0.85, 1);
const GREEN = rgb(0.05, 0.45, 0.28);
const RED = rgb(0.7, 0.12, 0.2);
const AMBER = rgb(0.65, 0.4, 0.02);

type PdfColor = ReturnType<typeof rgb>;

function safePdfText(value?: string | null): string {
  if (!value) return '';
  return String(value)
    .replace(/→/g, '->')
    .replace(/✓/g, 'OK')
    .replace(/×/g, 'x')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ');
}

function fitText(text: string, font: PDFFont, size: number, maxWidth: number): string {
  const clean = safePdfText(text).replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) return clean;
  let cut = clean;
  while (cut.length > 1 && font.widthOfTextAtSize(`${cut}...`, size) > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut.trimEnd()}...`;
}

function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
  maxLines = 2
): string[] {
  const clean = safePdfText(text).replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= maxWidth) {
      line = next;
    } else {
      if (line) lines.push(line);
      line = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

function money(value: number): string {
  const rounded = Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
  const sign = rounded < 0 ? '-' : '';
  return `${sign}$${Math.abs(rounded).toLocaleString('en-NZ', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  })}`;
}

function signedMoney(value: number): string {
  const rounded = Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
  if (rounded > 0) return `+${money(rounded)}`;
  return money(rounded);
}

function drawText(
  page: PDFPage,
  text: string,
  options: { x: number; y: number; size: number; font: PDFFont; color: PdfColor }
) {
  page.drawText(safePdfText(text), {
    x: options.x,
    y: options.y,
    size: options.size,
    font: options.font,
    color: options.color
  });
}

function drawTextRight(
  page: PDFPage,
  text: string,
  options: { xRight: number; y: number; size: number; font: PDFFont; color: PdfColor }
) {
  const safe = safePdfText(text);
  const width = options.font.widthOfTextAtSize(safe, options.size);
  page.drawText(safe, {
    x: options.xRight - width,
    y: options.y,
    size: options.size,
    font: options.font,
    color: options.color
  });
}

export interface JobCostReportPdfParams {
  report: JobCostReportResult;
  brand: BusinessDocumentBrand;
  title?: string;
  subtitle?: string;
  generatedAt?: string;
}

/** Archtech job cost report PDF, landscape, with business details and totals. */
export async function generateJobCostReportPdf(
  params: JobCostReportPdfParams
): Promise<Uint8Array> {
  const { report, brand } = params;
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let logo: EmbeddedPdfLogo | null = null;
  try {
    logo = await embedPdfBrandLogo(doc, brand);
  } catch {
    logo = null;
  }

  const pages: PDFPage[] = [];
  let page = doc.addPage([PAGE_W, PAGE_H]);
  pages.push(page);
  let y = 0;

  const drawHeader = (firstPage: boolean) => {
    page.drawRectangle({ x: 0, y: PAGE_H - 72, width: PAGE_W, height: 72, color: INK });
    page.drawRectangle({ x: 0, y: PAGE_H - 76, width: PAGE_W, height: 4, color: ACCENT });
    if (firstPage) {
      let textX = MARGIN_X;
      if (logo) {
        const height = 28;
        const width = Math.min(110, height * logo.aspectRatio);
        page.drawImage(logo.image, { x: MARGIN_X, y: PAGE_H - 49, width, height });
        textX = MARGIN_X + width + 10;
      }
      drawText(page, brand.tradingName.toUpperCase(), {
        x: textX,
        y: PAGE_H - 42,
        size: 15,
        font: bold,
        color: WHITE
      });
      const sub = [brand.addressLines[0], getBusinessContactLine(brand)].filter(Boolean).join(' · ');
      drawText(page, fitText(sub || getBusinessRegistrationLine(brand), regular, 7, 320), {
        x: textX,
        y: PAGE_H - 55,
        size: 7,
        font: regular,
        color: LIGHT_BLUE
      });
    }
    drawTextRight(page, fitText(params.title || 'JOB COST REPORT', bold, 15, 260), {
      xRight: PAGE_W - MARGIN_X,
      y: PAGE_H - 39,
      size: 15,
      font: bold,
      color: WHITE
    });
    drawTextRight(page, fitText(params.subtitle || 'All costs and GP ex GST', regular, 8, 280), {
      xRight: PAGE_W - MARGIN_X,
      y: PAGE_H - 54,
      size: 8,
      font: regular,
      color: LIGHT_BLUE
    });
    y = PAGE_H - 92;
  };

  drawHeader(true);

  drawText(page, `Filters: ${describeReportFilters(report.filters)}`, {
    x: MARGIN_X,
    y,
    size: 7.6,
    font: bold,
    color: BODY
  });
  const generated = params.generatedAt || report.generatedAt;
  const generatedLabel = generated
    ? new Date(generated).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' })
    : '';
  if (generatedLabel) {
    drawTextRight(page, `Generated ${generatedLabel}`, {
      xRight: PAGE_W - MARGIN_X,
      y,
      size: 7.4,
      font: regular,
      color: MUTED
    });
  }
  y -= 18;

  const totals = report.totals;
  const summaryItems: Array<{ label: string; value: string; color?: PdfColor }> = [
    { label: 'Sell ex GST', value: money(totals.sellExGst) },
    { label: 'Cost so far ex GST', value: money(totals.costSoFarExGst) },
    { label: 'Forecast cost to finish', value: money(totals.forecastCostToFinishExGst) },
    {
      label: 'Forecast GP ex GST',
      value: `${money(totals.forecastGpExGst)} · ${totals.forecastGpPercent}%`,
      color: totals.forecastGpExGst < 0 ? RED : GREEN
    },
    {
      label: 'Variance vs quote',
      value: signedMoney(totals.gpVarianceExGst),
      color: totals.gpVarianceExGst < 0 ? RED : GREEN
    }
  ];
  const cardGap = 8;
  const cardW = (CONTENT_W - cardGap * (summaryItems.length - 1)) / summaryItems.length;
  for (let i = 0; i < summaryItems.length; i += 1) {
    const item = summaryItems[i];
    const x = MARGIN_X + i * (cardW + cardGap);
    page.drawRectangle({
      x,
      y: y - 36,
      width: cardW,
      height: 36,
      color: BG_SOFT,
      borderColor: RULE,
      borderWidth: 0.5
    });
    drawText(page, item.label.toUpperCase(), {
      x: x + 7,
      y: y - 12,
      size: 5.8,
      font: bold,
      color: MUTED
    });
    drawText(page, fitText(item.value, bold, 9.2, cardW - 14), {
      x: x + 7,
      y: y - 27,
      size: 9.2,
      font: bold,
      color: item.color || INK
    });
  }
  y -= 52;

  if (totals.belowMinimumCount > 0) {
    drawText(
      page,
      `${totals.belowMinimumCount} job${totals.belowMinimumCount === 1 ? '' : 's'} below minimum GP. Check each row marked Below min.`,
      { x: MARGIN_X, y, size: 7.4, font: bold, color: AMBER }
    );
    y -= 14;
  }

  const columns = {
    jobX: MARGIN_X + 4,
    statusX: MARGIN_X + 180,
    sellRight: MARGIN_X + 300,
    matRight: MARGIN_X + 346,
    labRight: MARGIN_X + 392,
    subRight: MARGIN_X + 434,
    otherRight: MARGIN_X + 472,
    costRight: MARGIN_X + 532,
    finishRight: MARGIN_X + 586,
    gpRight: MARGIN_X + 638,
    gpPctRight: MARGIN_X + 674,
    varRight: PAGE_W - MARGIN_X - 4
  };

  const drawTableHead = () => {
    page.drawRectangle({
      x: MARGIN_X,
      y: y - 20,
      width: CONTENT_W,
      height: 20,
      color: INK
    });
    const hy = y - 13;
    const hFont = bold;
    const hSize = 6.1;
    const hColor = WHITE;
    drawText(page, 'JOB / CLIENT', { x: columns.jobX, y: hy, size: hSize, font: hFont, color: hColor });
    drawText(page, 'STATUS', { x: columns.statusX, y: hy, size: hSize, font: hFont, color: hColor });
    drawTextRight(page, 'SELL', { xRight: columns.sellRight, y: hy, size: hSize, font: hFont, color: hColor });
    drawTextRight(page, 'MATERIALS', { xRight: columns.matRight, y: hy, size: hSize, font: hFont, color: hColor });
    drawTextRight(page, 'LABOUR', { xRight: columns.labRight, y: hy, size: hSize, font: hFont, color: hColor });
    drawTextRight(page, 'SUBCON', { xRight: columns.subRight, y: hy, size: hSize, font: hFont, color: hColor });
    drawTextRight(page, 'OTHER', { xRight: columns.otherRight, y: hy, size: hSize, font: hFont, color: hColor });
    drawTextRight(page, 'COST SO FAR', { xRight: columns.costRight, y: hy, size: hSize, font: hFont, color: hColor });
    drawTextRight(page, 'TO FINISH', { xRight: columns.finishRight, y: hy, size: hSize, font: hFont, color: hColor });
    drawTextRight(page, 'GP $', { xRight: columns.gpRight, y: hy, size: hSize, font: hFont, color: hColor });
    drawTextRight(page, 'GP %', { xRight: columns.gpPctRight, y: hy, size: hSize, font: hFont, color: hColor });
    drawTextRight(page, 'VS QUOTE', { xRight: columns.varRight, y: hy, size: hSize, font: hFont, color: hColor });
    y -= 20;
  };
  drawTableHead();

  const drawJobRow = (row: JobCostReportRow, index: number) => {
    const c = row.costing;
    const rowHeight = 28;
    if (y - rowHeight < BOTTOM_LIMIT) {
      page = doc.addPage([PAGE_W, PAGE_H]);
      pages.push(page);
      drawHeader(false);
      drawTableHead();
    }
    if (index % 2 === 1) {
      page.drawRectangle({
        x: MARGIN_X,
        y: y - rowHeight,
        width: CONTENT_W,
        height: rowHeight,
        color: BG_SOFT
      });
    }
    const jobTitle = wrapText(`${c.projectNumber} · ${c.title}`, bold, 7.3, 172, 1)[0] || c.projectNumber;
    drawText(page, jobTitle, { x: columns.jobX, y: y - 11, size: 7.3, font: bold, color: INK });
    drawText(page, fitText(c.clientName, regular, 6.8, 172), {
      x: columns.jobX,
      y: y - 21,
      size: 6.8,
      font: regular,
      color: MUTED
    });
    drawText(page, fitText(jobStatusLabel(c.status), regular, 6.6, 76), {
      x: columns.statusX,
      y: y - 11,
      size: 6.6,
      font: regular,
      color: BODY
    });
    if (c.belowMinimumGp) {
      drawText(page, fitText(`Below min ${c.minimumGpPercent}%`, bold, 5.9, 76), {
        x: columns.statusX,
        y: y - 21,
        size: 5.9,
        font: bold,
        color: AMBER
      });
    }
    const rowY = y - 11;
    const val = (value: number, xRight: number, color: PdfColor = BODY, font: PDFFont = regular) =>
      drawTextRight(page, money(value), { xRight, y: rowY, size: 6.9, font, color });
    val(c.sellExGst, columns.sellRight, INK, bold);
    val(c.materialsCostExGst, columns.matRight);
    val(c.labourCostExGst, columns.labRight);
    val(c.subcontractCostExGst, columns.subRight);
    val(c.otherCostExGst, columns.otherRight);
    val(c.costSoFarExGst, columns.costRight);
    val(c.forecastCostToFinishExGst, columns.finishRight);
    val(c.forecastGpExGst, columns.gpRight, c.forecastGpExGst < 0 ? RED : INK, bold);
    drawTextRight(page, c.sellExGst > 0 ? `${c.forecastGpPercent}%` : 'n/a', {
      xRight: columns.gpPctRight,
      y: rowY,
      size: 6.9,
      font: bold,
      color: c.belowMinimumGp ? AMBER : c.forecastGpPercent < 0 ? RED : BODY
    });
    drawTextRight(page, signedMoney(c.gpVarianceExGst), {
      xRight: columns.varRight,
      y: rowY,
      size: 6.9,
      font: bold,
      color: c.gpVarianceExGst < 0 ? RED : GREEN
    });
    y -= rowHeight;
    page.drawLine({
      start: { x: MARGIN_X, y },
      end: { x: PAGE_W - MARGIN_X, y },
      thickness: 0.4,
      color: RULE
    });
  };

  report.rows.forEach((row, index) => drawJobRow(row, index));
  if (report.rows.length === 0) {
    drawText(page, 'No jobs match these filters.', {
      x: MARGIN_X + 4,
      y: y - 16,
      size: 8,
      font: regular,
      color: MUTED
    });
    y -= 30;
  }

  if (y - 26 < BOTTOM_LIMIT) {
    page = doc.addPage([PAGE_W, PAGE_H]);
    pages.push(page);
    drawHeader(false);
    drawTableHead();
  }
  page.drawRectangle({
    x: MARGIN_X,
    y: y - 24,
    width: CONTENT_W,
    height: 24,
    color: rgb(0.91, 0.94, 0.98)
  });
  const ty = y - 15;
  drawText(page, `TOTAL · ${totals.jobCount} job${totals.jobCount === 1 ? '' : 's'}`, {
    x: columns.jobX,
    y: ty,
    size: 7.4,
    font: bold,
    color: INK
  });
  const totalVal = (value: number, xRight: number, color: PdfColor = INK) =>
    drawTextRight(page, money(value), { xRight, y: ty, size: 7, font: bold, color });
  totalVal(totals.sellExGst, columns.sellRight);
  totalVal(totals.materialsCostExGst, columns.matRight);
  totalVal(totals.labourCostExGst, columns.labRight);
  totalVal(totals.subcontractCostExGst, columns.subRight);
  totalVal(totals.otherCostExGst, columns.otherRight);
  totalVal(totals.costSoFarExGst, columns.costRight);
  totalVal(totals.forecastCostToFinishExGst, columns.finishRight);
  totalVal(totals.forecastGpExGst, columns.gpRight, totals.forecastGpExGst < 0 ? RED : INK);
  drawTextRight(page, `${totals.forecastGpPercent}%`, {
    xRight: columns.gpPctRight,
    y: ty,
    size: 7,
    font: bold,
    color: INK
  });
  drawTextRight(page, signedMoney(totals.gpVarianceExGst), {
    xRight: columns.varRight,
    y: ty,
    size: 7,
    font: bold,
    color: totals.gpVarianceExGst < 0 ? RED : GREEN
  });
  y -= 38;

  if (y - 18 >= BOTTOM_LIMIT) {
    drawText(
      page,
      'GST: all costs and gross profit are ex GST. Sell is the accepted quote subtotal plus approved variations ex GST. Forecast cost to finish = quote cost budget less materials and labour spent.',
      { x: MARGIN_X, y, size: 6.5, font: regular, color: MUTED }
    );
    drawText(
      page,
      'Variance vs quote = forecast GP less quote GP (quote subtotal less quote cost budget). Positive means more GP than the quote.',
      { x: MARGIN_X, y: y - 9, size: 6.5, font: regular, color: MUTED }
    );
  }

  pages.forEach((p, index) => {
    drawPdfBrandFooter({
      page: p,
      brand,
      fontRegular: regular,
      fontBold: bold,
      marginX: MARGIN_X,
      contentWidth: CONTENT_W,
      pageNumberLabel: `Page ${index + 1} of ${pages.length}`,
      leftLabel: `${params.title || 'Job cost report'} · ${getBusinessAddressLine(brand)}`
    });
  });

  return doc.save();
}
