import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib';
import type { Project, ProjectSalesOrder } from '../types/crm';
import type { BusinessDocumentBrand } from '../lib/businessDetails';
import {
  getBusinessAddressLine,
  getBusinessContactLine,
  getBusinessRegistrationLine
} from '../lib/businessDetails';
import { drawPdfBrandFooter, embedPdfBrandLogo, type EmbeddedPdfLogo } from './pdfBranding';
import { salesOrderDisplayStatus, salesOrderTotals } from './salesOrders';

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 36;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const BOTTOM_LIMIT = 82;

const INK = rgb(0.04, 0.07, 0.11);
const BODY = rgb(0.11, 0.15, 0.2);
const MUTED = rgb(0.38, 0.43, 0.5);
const RULE = rgb(0.83, 0.86, 0.9);
const BG_SOFT = rgb(0.965, 0.972, 0.98);
const ACCENT = rgb(0.23, 0.51, 0.96);
const WHITE = rgb(1, 1, 1);
const LIGHT_BLUE = rgb(0.72, 0.85, 1);

type PdfColor = ReturnType<typeof rgb>;

function safePdfText(value?: string | null): string {
  if (!value) return '';
  return String(value)
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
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
  maxLines = 4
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
  return `$${rounded.toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDate(value?: string): string {
  if (!value) return 'Not set';
  const date = new Date(value.length <= 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
}

function drawTextRight(
  page: PDFPage,
  text: string,
  options: { xRight: number; y: number; size: number; font: PDFFont; color: PdfColor }
) {
  const width = options.font.widthOfTextAtSize(text, options.size);
  page.drawText(text, {
    x: options.xRight - width,
    y: options.y,
    size: options.size,
    font: options.font,
    color: options.color
  });
}

export interface SalesOrderPdfParams {
  order: ProjectSalesOrder;
  project?: Project;
  brand: BusinessDocumentBrand;
}

/** Archtech sales order PDF using saved business details. */
export async function generateSalesOrderPdf(
  params: SalesOrderPdfParams
): Promise<Uint8Array> {
  const { order, project, brand } = params;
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
    page.drawRectangle({ x: 0, y: PAGE_H - 82, width: PAGE_W, height: 82, color: INK });
    page.drawRectangle({ x: 0, y: PAGE_H - 86, width: PAGE_W, height: 4, color: ACCENT });
    let textX = MARGIN_X;
    if (firstPage) {
      if (logo) {
        const height = 32;
        const width = Math.min(120, height * logo.aspectRatio);
        page.drawImage(logo.image, { x: MARGIN_X, y: PAGE_H - 55, width, height });
        textX = MARGIN_X + width + 12;
      }
      page.drawText(fitText(brand.tradingName.toUpperCase(), bold, 18, 250), {
        x: textX,
        y: PAGE_H - 48,
        size: 18,
        font: bold,
        color: WHITE
      });
      const regLine = getBusinessRegistrationLine(brand);
      const contactLine = getBusinessContactLine(brand);
      const sub = [brand.addressLines[0], contactLine].filter(Boolean).join(' · ');
      page.drawText(fitText(sub || regLine || 'Metal roofing specialists', regular, 7.5, 280), {
        x: textX,
        y: PAGE_H - 62,
        size: 7.5,
        font: regular,
        color: LIGHT_BLUE
      });
    }
    drawTextRight(page, 'SALES ORDER', {
      xRight: PAGE_W - MARGIN_X,
      y: PAGE_H - 45,
      size: 16,
      font: bold,
      color: WHITE
    });
    drawTextRight(page, order.orderNumber || 'Draft', {
      xRight: PAGE_W - MARGIN_X,
      y: PAGE_H - 61,
      size: 9,
      font: regular,
      color: LIGHT_BLUE
    });
    y = PAGE_H - 106;
  };

  const ensureSpace = (needed: number) => {
    if (y - needed >= BOTTOM_LIMIT) return;
    page = doc.addPage([PAGE_W, PAGE_H]);
    pages.push(page);
    drawHeader(false);
  };

  drawHeader(true);

  // Client and order details box.
  const boxTop = y;
  page.drawRectangle({
    x: MARGIN_X,
    y: boxTop - 96,
    width: CONTENT_W,
    height: 96,
    color: BG_SOFT,
    borderColor: RULE,
    borderWidth: 0.5
  });
  const colLeft = MARGIN_X + 10;
  const colRight = MARGIN_X + CONTENT_W / 2 + 8;
  page.drawText('CLIENT', { x: colLeft, y: boxTop - 14, size: 6.5, font: bold, color: MUTED });
  page.drawText(fitText(order.clientName || 'Client', bold, 10, CONTENT_W / 2 - 24), {
    x: colLeft,
    y: boxTop - 27,
    size: 10,
    font: bold,
    color: INK
  });
  let clientY = boxTop - 39;
  for (const line of [order.clientEmail, order.clientPhone].filter(Boolean) as string[]) {
    page.drawText(fitText(line, regular, 7.8, CONTENT_W / 2 - 24), {
      x: colLeft,
      y: clientY,
      size: 7.8,
      font: regular,
      color: BODY
    });
    clientY -= 10;
  }
  page.drawText('SITE', { x: colLeft, y: boxTop - 70, size: 6.5, font: bold, color: MUTED });
  page.drawText(fitText(order.siteAddress || project?.siteAddress || 'Site', regular, 7.8, CONTENT_W / 2 - 24), {
    x: colLeft,
    y: boxTop - 82,
    size: 7.8,
    font: regular,
    color: BODY
  });

  page.drawText('ORDER DATE', { x: colRight, y: boxTop - 14, size: 6.5, font: bold, color: MUTED });
  page.drawText(formatDate(order.orderDate), { x: colRight, y: boxTop - 27, size: 9, font: regular, color: INK });
  page.drawText('REQUIRED DATE', { x: colRight, y: boxTop - 46, size: 6.5, font: bold, color: MUTED });
  page.drawText(formatDate(order.requiredDate), { x: colRight, y: boxTop - 59, size: 9, font: regular, color: INK });
  page.drawText('STATUS', { x: colRight, y: boxTop - 78, size: 6.5, font: bold, color: MUTED });
  page.drawText(salesOrderDisplayStatus(order.status), { x: colRight, y: boxTop - 89, size: 8, font: bold, color: ACCENT });
  y = boxTop - 114;

  // Lines table header.
  const descX = MARGIN_X;
  const qtyX = PAGE_W - MARGIN_X - 250;
  const unitX = PAGE_W - MARGIN_X - 190;
  const rateX = PAGE_W - MARGIN_X - 100;
  const totalRight = PAGE_W - MARGIN_X;

  const drawTableHeader = () => {
    page.drawText('DESCRIPTION', { x: descX, y, size: 6.8, font: bold, color: MUTED });
    page.drawText('QTY', { x: qtyX, y, size: 6.8, font: bold, color: MUTED });
    page.drawText('UNIT', { x: unitX, y, size: 6.8, font: bold, color: MUTED });
    drawTextRight(page, 'RATE', { xRight: rateX + 62, y, size: 6.8, font: bold, color: MUTED });
    drawTextRight(page, 'TOTAL', { xRight: totalRight, y, size: 6.8, font: bold, color: MUTED });
    y -= 6;
    page.drawLine({ start: { x: MARGIN_X, y }, end: { x: totalRight, y }, thickness: 0.6, color: RULE });
    y -= 12;
  };
  drawTableHeader();

  for (const line of order.lines || []) {
    const descLines = wrapText(line.description, regular, 8.2, qtyX - descX - 12, 3);
    const rowHeight = Math.max(18, descLines.length * 9 + 8);
    if (y - rowHeight < BOTTOM_LIMIT) {
      page = doc.addPage([PAGE_W, PAGE_H]);
      pages.push(page);
      drawHeader(false);
      drawTableHeader();
    }
    let lineY = y;
    for (const text of descLines) {
      page.drawText(text, { x: descX, y: lineY, size: 8.2, font: regular, color: BODY });
      lineY -= 9;
    }
    page.drawText(String(line.quantity), { x: qtyX, y, size: 8, font: regular, color: BODY });
    page.drawText(fitText(line.unit, regular, 7.8, 42), { x: unitX, y, size: 7.8, font: regular, color: BODY });
    drawTextRight(page, money(line.rateNZD), { xRight: rateX + 62, y, size: 8, font: regular, color: BODY });
    drawTextRight(page, money(line.totalNZD), { xRight: totalRight, y, size: 8, font: bold, color: INK });
    y -= rowHeight;
    page.drawLine({ start: { x: MARGIN_X, y: y + 5 }, end: { x: totalRight, y: y + 5 }, thickness: 0.4, color: RULE });
  }

  // Totals block.
  const totals = salesOrderTotals(order);
  const totalsW = 200;
  const totalsX = PAGE_W - MARGIN_X - totalsW;
  ensureSpace(104);
  const totalsTop = y;
  page.drawRectangle({
    x: totalsX,
    y: totalsTop - 76,
    width: totalsW,
    height: 76,
    color: BG_SOFT,
    borderColor: RULE,
    borderWidth: 0.5
  });
  const totalRow = (label: string, value: string, rowY: number, strong = false) => {
    page.drawText(label, { x: totalsX + 10, y: rowY, size: strong ? 9 : 7.8, font: strong ? bold : regular, color: strong ? INK : BODY });
    drawTextRight(page, value, { xRight: totalsX + totalsW - 10, y: rowY, size: strong ? 9.5 : 8, font: strong ? bold : regular, color: INK });
  };
  totalRow('Subtotal ex GST', money(totals.subtotalNZD), totalsTop - 16);
  totalRow(`GST (${totals.gstPercent}%)`, money(totals.gstNZD), totalsTop - 29);
  totalRow('Total inc GST', money(totals.totalNZD), totalsTop - 46, true);
  totalRow('Deposit', money(totals.depositNZD), totalsTop - 64);

  let leftY = totalsTop;
  if (totals.depositNZD > 0) {
    page.drawText(
      fitText(
        `Deposit due ${formatDate(order.depositDueDate)} · Balance after deposit ${money(totals.balanceAfterDepositNZD)}`,
        regular,
        7.2,
        totalsX - MARGIN_X - 14
      ),
      { x: MARGIN_X, y: leftY - 4, size: 7.2, font: regular, color: BODY }
    );
  }
  leftY -= 18;

  const schedule = order.paymentSchedule || [];
  if (schedule.length > 0) {
    page.drawText('PAYMENT SCHEDULE', { x: MARGIN_X, y: leftY, size: 6.8, font: bold, color: MUTED });
    leftY -= 12;
    for (const payment of schedule) {
      ensureSpace(18);
      const label = `${payment.label}${payment.dueDate ? ` - due ${formatDate(payment.dueDate)}` : ''}`;
      page.drawText(fitText(label, regular, 7.6, totalsX - MARGIN_X - 70), {
        x: MARGIN_X,
        y: leftY,
        size: 7.6,
        font: regular,
        color: BODY
      });
      drawTextRight(page, money(payment.amountNZD), {
        xRight: totalsX - 12,
        y: leftY,
        size: 7.8,
        font: bold,
        color: INK
      });
      leftY -= 10;
      if (payment.notes) {
        page.drawText(fitText(payment.notes, regular, 6.8, totalsX - MARGIN_X - 20), {
          x: MARGIN_X,
          y: leftY,
          size: 6.8,
          font: regular,
          color: MUTED
        });
        leftY -= 9;
      }
    }
  }

  y = Math.min(y - 90, leftY - 8);

  const notesLines = wrapText(order.notes || '', regular, 8.2, CONTENT_W, 5);
  if (notesLines.length > 0) {
    ensureSpace(notesLines.length * 10 + 18);
    page.drawText('NOTES', { x: MARGIN_X, y, size: 6.8, font: bold, color: MUTED });
    y -= 12;
    for (const line of notesLines) {
      page.drawText(line, { x: MARGIN_X, y, size: 8.2, font: regular, color: BODY });
      y -= 10;
    }
    y -= 6;
  }

  const termsLines = wrapText(brand.paymentTerms || '', regular, 7.8, CONTENT_W, 5);
  if (termsLines.length > 0) {
    ensureSpace(termsLines.length * 10 + 18);
    page.drawText('PAYMENT TERMS', { x: MARGIN_X, y, size: 6.8, font: bold, color: MUTED });
    y -= 12;
    for (const line of termsLines) {
      page.drawText(line, { x: MARGIN_X, y, size: 7.8, font: regular, color: BODY });
      y -= 9.6;
    }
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
      leftLabel: `${order.orderNumber || 'Sales order'} · ${getBusinessAddressLine(brand)}`
    });
  });

  return doc.save();
}
