import { PDFDocument, PDFFont, PDFPage, rgb } from 'pdf-lib';
import type { BusinessDocumentBrand } from '../lib/businessDetails';
import {
  getBusinessAddressLine,
  getBusinessContactLine,
  getBusinessRegistrationLine
} from '../lib/businessDetails';

type PdfImage = Awaited<ReturnType<PDFDocument['embedPng']>>;

export interface EmbeddedPdfLogo {
  image: PdfImage;
  aspectRatio: number;
}

function decodeDataUrlBytes(url: string): { mime: 'png' | 'jpg'; bytes: Uint8Array } | null {
  const match = /^data:image\/(png|jpeg|jpg);base64,([\s\S]+)$/i.exec(url.trim());
  if (!match) return null;
  try {
    const binary = atob(match[2].replace(/\s+/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return {
      mime: match[1].toLowerCase() === 'png' ? 'png' : 'jpg',
      bytes
    };
  } catch {
    return null;
  }
}

/**
 * Embeds a custom raster logo for PDF output. SVG/WebP logos cannot be embedded
 * by pdf-lib, so the PDF falls back to the business name text instead of failing.
 */
export async function embedPdfBrandLogo(
  doc: PDFDocument,
  brand?: BusinessDocumentBrand | null
): Promise<EmbeddedPdfLogo | null> {
  if (!brand?.hasCustomLogo) return null;
  const decoded = decodeDataUrlBytes(brand.logoUrl);
  if (!decoded) return null;
  try {
    const image = decoded.mime === 'png'
      ? await doc.embedPng(decoded.bytes)
      : await doc.embedJpg(decoded.bytes);
    return {
      image,
      aspectRatio: image.height > 0 ? image.width / image.height : 1
    };
  } catch {
    return null;
  }
}

function fitText(text: string, font: PDFFont, size: number, maxWidth: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) return clean;
  let cut = clean;
  while (cut.length > 1 && font.widthOfTextAtSize(`${cut}...`, size) > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut.trimEnd()}...`;
}

/** Compact legal, tax and contact lines for PDF footers. Blank parts are omitted. */
export function getPdfBrandFooterLines(brand: BusinessDocumentBrand): string[] {
  const identity = [brand.legalName, getBusinessRegistrationLine(brand)]
    .filter(Boolean)
    .join(' | ');
  const contact = [getBusinessAddressLine(brand), getBusinessContactLine(brand)]
    .filter(Boolean)
    .join(' | ');
  return [identity, contact].filter(Boolean);
}

export function drawPdfBrandFooter(params: {
  page: PDFPage;
  brand?: BusinessDocumentBrand | null;
  fontRegular: PDFFont;
  fontBold?: PDFFont;
  marginX: number;
  contentWidth: number;
  pageNumberLabel?: string;
  leftLabel?: string;
}) {
  const { page, brand, fontRegular, fontBold, marginX, contentWidth, pageNumberLabel, leftLabel } = params;
  if (brand) {
    const lines = getPdfBrandFooterLines(brand);
    const lineOne = fitText(lines[0] || '', fontBold || fontRegular, 6.2, contentWidth);
    const lineTwo = fitText(lines[1] || '', fontRegular, 6.2, contentWidth);
    if (lineOne) {
      page.drawText(lineOne, {
        x: marginX,
        y: 36,
        size: 6.2,
        font: fontBold || fontRegular,
        color: rgb(0.28, 0.33, 0.4)
      });
    }
    if (lineTwo) {
      page.drawText(lineTwo, {
        x: marginX,
        y: 27,
        size: 6.2,
        font: fontRegular,
        color: rgb(0.4, 0.45, 0.52)
      });
    }
  }
  if (leftLabel) {
    page.drawText(fitText(leftLabel, fontRegular, 6.6, contentWidth - 70), {
      x: marginX,
      y: 16,
      size: 6.6,
      font: fontRegular,
      color: rgb(0.34, 0.39, 0.45)
    });
  }
  if (pageNumberLabel) {
    const width = (fontBold || fontRegular).widthOfTextAtSize(pageNumberLabel, 7);
    page.drawText(pageNumberLabel, {
      x: marginX + contentWidth - width,
      y: 16,
      size: 7,
      font: fontBold || fontRegular,
      color: rgb(0.04, 0.07, 0.11)
    });
  }
}
