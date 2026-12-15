import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib';
import type { OnsiteMaterialOrder, Project } from '../types/crm';
import type { BusinessDocumentBrand } from '../lib/businessDetails';
import {
  getBusinessAddressLine,
  getBusinessContactLine,
  getBusinessRegistrationLine
} from '../lib/businessDetails';
import {
  drawPdfBrandFooter,
  embedPdfBrandLogo,
  type EmbeddedPdfLogo
} from './pdfBranding';
import { purchaseOrderLineTotal, purchaseOrderTotals } from './purchaseOrders';

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 36;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const BOTTOM_LIMIT = 76;

const INK = rgb(0.04, 0.07, 0.11);
const BODY = rgb(0.11, 0.15, 0.2);
const MUTED = rgb(0.38, 0.43, 0.5);
const RULE = rgb(0.83, 0.86, 0.89);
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
    .replace(/[^\\x20-\\x7E\\xA0-\\xFF]/g, ' ');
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

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number, maxLines = 4): string[] {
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
  if (lines.length === maxLines && words.length > 0) {
    const last = lines[maxLines - 1];
    const remaining = clean.slice(clean.indexOf(last) + last.length).trim();
    if (remaining) {
      lines[maxLines - 1] = fitText(`${last} ...`, font, size, maxWidth);
    }
  }
  return lines;
}

function money(value: number): string {
  const rounded = Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
  return `$${rounded.toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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

export interface PurchaseOrderPdfParams {
  order: OnsiteMaterialOrder;
  project: Project;
  brand: BusinessDocumentBrand;
  /** Default PO terms printed at the foot of the supplier PO. */
  terms?: string;
}

export async function generatePurchaseOrderPdf(
  params: PurchaseOrderPdfParams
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
  let y = PAGE_H;

  const drawHeader = (firstPage: boolean) => {
    page.drawRectangle({
      x: 0,
      y: PAGE_H - 82,
      width: PAGE_W,
      height: 82,
      color: INK
    });
    page.drawRectangle({ x: 0, y: PAGE_H - 86, width: PAGE_W, height: 4, color: ACCENT });

    if (firstPage) {
      let textX = MARGIN_X;
      if (logo) {
        const height = 32;
        const width = Math.min(120, height * logo.aspectRatio);
        page.drawImage(logo.image, {
          x: MARGIN_X,
          y: PAGE_H - 55,
          width,
          height
        });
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
      drawTextRight(page, 'PURCHASE ORDER', {
        xRight: PAGE_W - MARGIN_X,
        y: PAGE_H - 45,
        size: 16,
        font: bold,
        color: WHITE
      });
      drawTextRight(page, order.orderNumber || 'Draft (number pending)', {
        xRight: PAGE_W - MARGIN_X,
        y: PAGE_H - 61,
        size: 10,
        font: bold,
        color: LIGHT_BLUE
      });
    } else {
      page.drawText(fitText(brand.tradingName.toUpperCase(), bold, 11, 240), {
        x: MARGIN_X,
        y: PAGE_H - 50,
        size: 11,
        font: bold,
        color: WHITE
      });
      drawTextRight(page, `PURCHASE ORDER ${order.orderNumber || ''}`.trim(), {
        xRight: PAGE_W - MARGIN_X,
        y: PAGE_H - 50,
        size: 10,
        font: bold,
        color: LIGHT_BLUE
      });
    }
    y = PAGE_H - 104;
  };

  const newPage = () => {
    page = doc.addPage([PAGE_W, PAGE_H]);
    pages.push(page);
    drawHeader(false);
  };

  drawHeader(true);

  const labelValue = (label: string, value: string, x: number, currentY: number, maxWidth: number) => {
    page.drawText(label.toUpperCase(), {
      x,
      y: currentY,
      size: 6.8,
      font: bold,
      color: MUTED
    });
    const lines = wrapText(value || '—', regular, 9.2, maxWidth, 3);
    let lineY = currentY - 12;
    for (const line of lines) {
      page.drawText(line, { x, y: lineY, size: 9.2, font: regular, color: BODY });
      lineY -= 11.5;
    }
    return lineY;
  };

  // Supplier and PO details.
  const leftY = labelValue('Supplier', order.supplier, MARGIN_X, y, 250);
  const supplierContact = (brand as any) ? '' : '';
  void supplierContact;
  labelValue('Delivery destination', order.deliveryDestination === 'yard' ? 'Archtech yard' : 'Job site', MARGIN_X, leftY - 6, 250);

  const rightX = 322;
  const rightTop = labelValue('PO number', order.orderNumber || 'Pending', rightX, y, 230);
  labelValue('Order date', order.orderDate || '—', rightX, rightTop - 4, 105);
  labelValue('Required by', order.requiredByDate || '—', rightX + 120, rightTop - 4, 105);
  labelValue('Status', order.status === 'Sent to The Roofing Store' ? 'Ready to send' : order.status, rightX, rightTop - 35, 105);
  labelValue('Buyer', order.orderedBy || 'Archtech team', rightX + 120, rightTop - 35, 105);

  y = Math.min(y - 72, rightTop - 72);

  // Job / delivery strip.
  const stripTop = y;
  const deliveryAddress =
    order.deliveryAddress || order.deliverySiteAddress || project.siteAddress || '—';
  const jobInfo = [
    `${project.projectNumber || order.projectNumber || 'Job'} · ${project.title || ''}`.trim(),
    `Site: ${project.siteAddress || '—'}`,
    `${order.deliveryDestination === 'yard' ? 'Deliver to yard' : 'Deliver to site'}: ${deliveryAddress}`
  ].join('\n');
  const jobLines = jobInfo
    .split('\n')
    .flatMap((segment) => wrapText(segment, regular, 8.8, CONTENT_W - 104, 2));
  const stripHeight = Math.max(38, 28 + jobLines.length * 11);
  page.drawRectangle({
    x: MARGIN_X,
    y: stripTop - stripHeight,
    width: CONTENT_W,
    height: stripHeight,
    color: BG_SOFT,
    borderColor: RULE,
    borderWidth: 0.6
  });
  page.drawText('JOB & DELIVERY', {
    x: MARGIN_X + 10,
    y: stripTop - 13,
    size: 6.8,
    font: bold,
    color: MUTED
  });
  let infoY = stripTop - 24;
  for (const line of jobLines) {
    page.drawText(line, {
      x: MARGIN_X + 10,
      y: infoY,
      size: 8.8,
      font: regular,
      color: BODY
    });
    infoY -= 11;
  }
  y = stripTop - stripHeight - 18;

  // Line table.
  const colDescription = MARGIN_X;
  const colQtyRight = MARGIN_X + 286;
  const colUnit = MARGIN_X + 310;
  const colRateRight = MARGIN_X + 428;
  const colAmountRight = PAGE_W - MARGIN_X;
  const descriptionWidth = 232;

  const drawTableHeader = () => {
    page.drawRectangle({
      x: MARGIN_X,
      y: y - 20,
      width: CONTENT_W,
      height: 20,
      color: INK
    });
    page.drawText('DESCRIPTION', {
      x: colDescription + 6,
      y: y - 13.5,
      size: 6.8,
      font: bold,
      color: WHITE
    });
    drawTextRight(page, 'QTY', { xRight: colQtyRight, y: y - 13.5, size: 6.8, font: bold, color: WHITE });
    page.drawText('UNIT', { x: colUnit, y: y - 13.5, size: 6.8, font: bold, color: WHITE });
    drawTextRight(page, 'RATE (NZD)', { xRight: colRateRight, y: y - 13.5, size: 6.8, font: bold, color: WHITE });
    drawTextRight(page, 'AMOUNT', { xRight: colAmountRight, y: y - 13.5, size: 6.8, font: bold, color: WHITE });
    y -= 20;
  };

  drawTableHeader();

  let zebra = false;
  for (const item of order.items) {
    const descriptionLines = wrapText(item.itemDescription || 'Line item', regular, 8.8, descriptionWidth, 3);
    const rowHeight = Math.max(22, 10 + descriptionLines.length * 10.5);
    if (y - rowHeight < BOTTOM_LIMIT + 10) {
      newPage();
      drawTableHeader();
    }
    if (zebra) {
      page.drawRectangle({
        x: MARGIN_X,
        y: y - rowHeight,
        width: CONTENT_W,
        height: rowHeight,
        color: BG_SOFT
      });
    }
    let lineY = y - 13;
    for (const line of descriptionLines) {
      page.drawText(line, {
        x: colDescription + 6,
        y: lineY,
        size: 8.8,
        font: regular,
        color: BODY
      });
      lineY -= 10.5;
    }
    const rowMid = y - 13;
    drawTextRight(page, String(item.quantity), {
      xRight: colQtyRight,
      y: rowMid,
      size: 8.8,
      font: regular,
      color: BODY
    });
    page.drawText(fitText(item.unit || 'ea', regular, 8.8, 54), {
      x: colUnit,
      y: rowMid,
      size: 8.8,
      font: regular,
      color: BODY
    });
    drawTextRight(page, money(item.rateNZD || 0), {
      xRight: colRateRight,
      y: rowMid,
      size: 8.8,
      font: regular,
      color: BODY
    });
    drawTextRight(page, money(purchaseOrderLineTotal(item)), {
      xRight: colAmountRight,
      y: rowMid,
      size: 8.8,
      font: bold,
      color: INK
    });
    y -= rowHeight;
    page.drawLine({
      start: { x: MARGIN_X, y },
      end: { x: PAGE_W - MARGIN_X, y },
      thickness: 0.4,
      color: RULE
    });
    zebra = !zebra;
  }

  const totals = purchaseOrderTotals(order, brand.gstPercent);
  const notesLines = wrapText(order.notes || '', regular, 8.5, 260, 6);
  const termsText = params.terms || '';
  const termsLines = wrapText(termsText, regular, 8, 260, 7);
  const notesBlockHeight = Math.max(
    58,
    24 +
      (notesLines.length ? notesLines.length * 10 + 10 : 0) +
      (termsLines.length ? termsLines.length * 9.6 + 10 : 0)
  );
  if (y - notesBlockHeight < BOTTOM_LIMIT) {
    newPage();
  }

  const totalsTop = y - 8;
  const totalsX = 338;
  page.drawRectangle({
    x: totalsX,
    y: totalsTop - 58,
    width: PAGE_W - MARGIN_X - totalsX,
    height: 58,
    color: BG_SOFT,
    borderColor: RULE,
    borderWidth: 0.6
  });
  page.drawText('Subtotal ex GST', { x: totalsX + 10, y: totalsTop - 15, size: 8.2, font: regular, color: BODY });
  drawTextRight(page, money(totals.subtotalExGst), {
    xRight: PAGE_W - MARGIN_X - 10,
    y: totalsTop - 15,
    size: 8.2,
    font: regular,
    color: BODY
  });
  page.drawText(`GST (${totals.gstPercent}%)`, { x: totalsX + 10, y: totalsTop - 29, size: 8.2, font: regular, color: BODY });
  drawTextRight(page, money(totals.gst), {
    xRight: PAGE_W - MARGIN_X - 10,
    y: totalsTop - 29,
    size: 8.2,
    font: regular,
    color: BODY
  });
  page.drawLine({
    start: { x: totalsX + 10, y: totalsTop - 37 },
    end: { x: PAGE_W - MARGIN_X - 10, y: totalsTop - 37 },
    thickness: 0.5,
    color: RULE
  });
  page.drawText('Total inc GST', { x: totalsX + 10, y: totalsTop - 49, size: 9.2, font: bold, color: INK });
  drawTextRight(page, money(totals.totalIncGst), {
    xRight: PAGE_W - MARGIN_X - 10,
    y: totalsTop - 49,
    size: 10,
    font: bold,
    color: INK
  });

  let leftY2 = totalsTop;
  if (notesLines.length > 0) {
    page.drawText('NOTES', {
      x: MARGIN_X,
      y: leftY2,
      size: 6.8,
      font: bold,
      color: MUTED
    });
    leftY2 -= 12;
    for (const line of notesLines) {
      page.drawText(line, {
        x: MARGIN_X,
        y: leftY2,
        size: 8.5,
        font: regular,
        color: BODY
      });
      leftY2 -= 10;
    }
    leftY2 -= 5;
  }
  if (termsLines.length > 0) {
    page.drawText('PO TERMS', {
      x: MARGIN_X,
      y: leftY2,
      size: 6.8,
      font: bold,
      color: MUTED
    });
    leftY2 -= 12;
    for (const line of termsLines) {
      page.drawText(line, {
        x: MARGIN_X,
        y: leftY2,
        size: 8,
        font: regular,
        color: BODY
      });
      leftY2 -= 9.6;
    }
  }

  // Footer on every page.
  pages.forEach((p, index) => {
    drawPdfBrandFooter({
      page: p,
      brand,
      fontRegular: regular,
      fontBold: bold,
      marginX: MARGIN_X,
      contentWidth: CONTENT_W,
      pageNumberLabel: `Page ${index + 1} of ${pages.length}`,
      leftLabel: `${order.orderNumber || 'Purchase order'} · ${getBusinessAddressLine(brand)}`
    });
  });

  return doc.save();
}
