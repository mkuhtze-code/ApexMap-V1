import { PDFDocument, PDFPage, rgb, StandardFonts } from 'pdf-lib';
import { FlashingProfile } from '../types/crm';
import {
  calculateFlashingEngineering,
  FlashingLeg,
  resolveMaterialKeyFromName,
  validateFlashingManufacturability
} from './sheetMetalGeometry';
import {
  resolveFlashingProductCode,
  summarizeWorkshopOrderRollup
} from './exactRoofingFlashingBridge';
import type { BusinessDocumentBrand } from '../lib/businessDetails';
import { drawPdfBrandFooter, embedPdfBrandLogo } from './pdfBranding';
import {
  flashingDrawingPlaceholder,
  reviewFlashingDrawing,
  type FlashingDrawingSignOffMap
} from './flashingDrawings';

export interface ShopPackOrderLineInput {
  profileId: string;
  profileName: string;
  productCode?: string;
  colorName?: string;
  material?: string;
  quantity: number;
  pieceLengthLm: number;
  totalLinearMetres: number;
  girthTier?: string;
  developedBlankWidthMm?: number;
  notes?: string;
  leftEndTreatment?: string;
  rightEndTreatment?: string;
}

export interface GenerateFlashingShopPackPdfParams {
  projectNumber?: string;
  projectTitle?: string;
  clientName?: string;
  siteAddress?: string;
  generatedBy?: string;
  /** Business details and logo printed in the pack header and footer. */
  brand?: BusinessDocumentBrand | null;
  profiles: FlashingProfile[];
  lines: ShopPackOrderLineInput[];
  /** Per-preset drawing sign-off. Without approval the PDF prints a placeholder. */
  drawingSignOffs?: FlashingDrawingSignOffMap;
}

/**
 * StandardFonts.Helvetica only supports WinAnsi (Latin-1 + cp1252 subset).
 * Sanitize strings deterministically so PDF generation never throws on unicode symbols.
 */
function safePdfText(value?: string | null): string {
  if (!value) return '';
  return value
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/✓/g, 'OK')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ');
}

function truncateText(text: string, maxChars: number): string {
  const clean = safePdfText(text).trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(1, maxChars - 3))}...`;
}

function toFlashingLegs(profile: FlashingProfile): FlashingLeg[] {
  return (profile.segments || []).map((s, idx) => ({
    id: s.id || `l-${idx}`,
    lengthMm: s.taper ? s.taper.startWidthMm : s.lengthMm,
    taper: s.taper ?? null,
    endLengthMm: s.endLengthMm,
    interiorAngleDeg: s.angleDeg,
    turnDirection: s.turnDirection,
    kind: (s.kind === 'hem' ? 'open_hem' : s.kind) as FlashingLeg['kind'],
    hemGapMm: s.hemGapMm
  }));
}

function computeProfileVertices(profile: FlashingProfile): { x: number; y: number }[] {
  if (
    profile.geometryPointsMm &&
    profile.geometryPointsMm.length === (profile.segments?.length || 0) + 1
  ) {
    return profile.geometryPointsMm.map((pt) => ({ x: pt.x, y: -pt.y }));
  }

  const pts: { x: number; y: number }[] = [{ x: 0, y: 0 }];
  let heading = 0;
  let x = 0;
  let y = 0;
  const segments = profile.segments || [];
  segments.forEach((seg, idx) => {
    const len = Math.max(4, Number(seg.lengthMm) || 10);
    x += Math.cos((heading * Math.PI) / 180) * len;
    y += Math.sin((heading * Math.PI) / 180) * len;
    pts.push({ x, y });
    if (idx < segments.length - 1) {
      const turn = Math.max(0, Math.min(180, 180 - (Number(seg.angleDeg) || 90)));
      heading += turn * (seg.turnDirection || 1);
    }
  });
  return pts;
}

function drawProfileSectionCard(params: {
  page: PDFPage;
  topY: number;
  profile: FlashingProfile;
  fontRegular: Awaited<ReturnType<PDFDocument['embedFont']>>;
  fontBold: Awaited<ReturnType<PDFDocument['embedFont']>>;
  drawingSignOffs?: FlashingDrawingSignOffMap;
  orderSummary: {
    pieces: number;
    totalLm: number;
    maxPieceLm: number;
    colorName: string;
    material: string;
    productCode: string;
    stickBreakdown: string[];
    notes: string[];
  };
}) {
  const { page, topY, profile, fontRegular, fontBold, orderSummary, drawingSignOffs } = params;
  const marginX = 36;
  const cardW = 595.28 - marginX * 2; // A4 width 595.28
  const cardH = 345;
  const bottomY = topY - cardH;

  const legs = toFlashingLegs(profile);
  const materialKey =
    profile.materialKey || resolveMaterialKeyFromName(orderSummary.material || profile.material, profile.thicknessMm);
  const eng = calculateFlashingEngineering(
    legs,
    materialKey,
    Math.max(0.5, orderSummary.maxPieceLm || 3.0),
    Math.max(1, orderSummary.pieces || 1),
    {
      paintSide: profile.paintSide,
      endTreatments: profile.endTreatments
    }
  );
  const validation = validateFlashingManufacturability(
    legs,
    materialKey,
    Math.max(0.5, orderSummary.maxPieceLm || 3.0)
  );

  // Card border & header strip
  page.drawRectangle({
    x: marginX,
    y: bottomY,
    width: cardW,
    height: cardH,
    borderColor: rgb(0.8, 0.84, 0.9),
    borderWidth: 1,
    color: rgb(1, 1, 1)
  });

  page.drawRectangle({
    x: marginX,
    y: topY - 34,
    width: cardW,
    height: 34,
    color: rgb(0.95, 0.97, 0.99),
    borderColor: rgb(0.85, 0.89, 0.93),
    borderWidth: 0.75
  });

  page.drawText(
    truncateText(`[${orderSummary.productCode}] ${profile.name}`, 56),
    {
      x: marginX + 10,
      y: topY - 15,
      size: 11,
      font: fontBold,
      color: rgb(0.06, 0.09, 0.16)
    }
  );
  page.drawText(
    truncateText(
      `${orderSummary.colorName}  |  ${eng.materialSpec.name} (${eng.materialSpec.thicknessMm}mm)  |  ${eng.girthTier}`,
      85
    ),
    {
      x: marginX + 10,
      y: topY - 27,
      size: 7.5,
      font: fontRegular,
      color: rgb(0.32, 0.38, 0.48)
    }
  );

  // Order count badge on top right
  const qtyText = safePdfText(`${orderSummary.pieces} pcs  |  ${orderSummary.totalLm.toFixed(2)} lm`);
  page.drawText(qtyText, {
    x: marginX + cardW - 125,
    y: topY - 20,
    size: 9.5,
    font: fontBold,
    color: rgb(0.02, 0.45, 0.65)
  });

  // Left: Cross-section vector box
  const boxX = marginX + 10;
  const boxW = 195;
  const boxH = 155;
  const boxBottomY = topY - 44 - boxH;
  page.drawRectangle({
    x: boxX,
    y: boxBottomY,
    width: boxW,
    height: boxH,
    color: rgb(0.98, 0.99, 1),
    borderColor: rgb(0.86, 0.89, 0.94),
    borderWidth: 0.75
  });

  const drawingReview = reviewFlashingDrawing(profile, drawingSignOffs || {});
  const drawingApproved = drawingReview.status === 'approved';
  if (!drawingApproved) {
    // Plain placeholder until the owner signs off the detail drawing.
    const placeholder = flashingDrawingPlaceholder(profile);
    page.drawRectangle({
      x: boxX + 10,
      y: boxBottomY + 18,
      width: boxW - 20,
      height: boxH - 36,
      borderColor: rgb(0.72, 0.77, 0.84),
      borderWidth: 0.75,
      color: rgb(0.99, 0.995, 1)
    });
    page.drawText(truncateText(placeholder.code, 28), {
      x: boxX + 20,
      y: boxBottomY + boxH / 2 + 14,
      size: 10,
      font: fontBold,
      color: rgb(0.1, 0.16, 0.26)
    });
    page.drawText(placeholder.text, {
      x: boxX + 20,
      y: boxBottomY + boxH / 2 - 2,
      size: 9,
      font: fontRegular,
      color: rgb(0.35, 0.42, 0.52)
    });
    page.drawText('No approved detail drawing on this schedule.', {
      x: boxX + 20,
      y: boxBottomY + boxH / 2 - 16,
      size: 6.8,
      font: fontRegular,
      color: rgb(0.45, 0.52, 0.62)
    });
  }
  const pts = drawingApproved ? computeProfileVertices(profile) : [];
  if (pts.length >= 2) {
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const w = Math.max(1, maxX - minX);
    const h = Math.max(1, maxY - minY);
    const pad = 26;
    const scale = Math.min((boxW - pad * 2) / w, (boxH - pad * 2) / h);
    const offsetX = boxX + (boxW - w * scale) / 2;
    const offsetY = boxBottomY + (boxH - h * scale) / 2;

    const mapped = pts.map((p) => ({
      x: offsetX + (p.x - minX) * scale,
      y: offsetY + (p.y - minY) * scale
    }));

    // Draw parallel red Paint Face trace + "PAINT" label so weathering side is unmistakable
    const paintSign = profile.paintSide === 'inside' || profile.paintSide === 'right' ? -1 : 1;
    const paintOffsetPx = 4.2 * paintSign;
    const paintMapped = mapped.map((p, i) => {
      let nx = 0;
      let ny = 1;
      if (i < mapped.length - 1) {
        const dx = mapped[i + 1].x - p.x;
        const dy = mapped[i + 1].y - p.y;
        const len = Math.max(0.001, Math.hypot(dx, dy));
        nx = -dy / len;
        ny = dx / len;
      } else if (i > 0) {
        const dx = p.x - mapped[i - 1].x;
        const dy = p.y - mapped[i - 1].y;
        const len = Math.max(0.001, Math.hypot(dx, dy));
        nx = -dy / len;
        ny = dx / len;
      }
      return { x: p.x + nx * paintOffsetPx, y: p.y + ny * paintOffsetPx };
    });

    for (let i = 0; i < paintMapped.length - 1; i++) {
      page.drawLine({
        start: paintMapped[i],
        end: paintMapped[i + 1],
        thickness: 1.15,
        color: rgb(0.86, 0.16, 0.16)
      });
    }
    const midPaint = paintMapped[Math.floor(paintMapped.length / 2)] || paintMapped[0];
    page.drawText('PAINT', {
      x: Math.min(boxX + boxW - 26, Math.max(boxX + 4, midPaint.x + 3)),
      y: Math.min(boxBottomY + boxH - 10, Math.max(boxBottomY + 5, midPaint.y + 3)),
      size: 6,
      font: fontBold,
      color: rgb(0.82, 0.12, 0.14)
    });

    for (let i = 0; i < mapped.length - 1; i++) {
      page.drawLine({
        start: mapped[i],
        end: mapped[i + 1],
        thickness: 2.2,
        color: rgb(0.01, 0.52, 0.78)
      });
    }
    mapped.forEach((p, idx) => {
      page.drawCircle({
        x: p.x,
        y: p.y,
        size: idx === 0 || idx === mapped.length - 1 ? 2.8 : 2,
        color: idx === 0 ? rgb(0.06, 0.65, 0.35) : rgb(0.08, 0.14, 0.24)
      });
    });

    page.drawText('START', {
      x: mapped[0].x + 4,
      y: Math.min(boxBottomY + boxH - 12, Math.max(boxBottomY + 6, mapped[0].y + 4)),
      size: 6.5,
      font: fontBold,
      color: rgb(0.06, 0.55, 0.3)
    });
  }

  // Left spec summary below cross-section
  const leftMetaY = boxBottomY - 14;
  const paintLabel =
    profile.paintSide === 'inside' || profile.paintSide === 'right' ? 'Inside Face' : 'Outside Face';
  const leftEnd = profile.endTreatments?.left?.type || 'square';
  const rightEnd = profile.endTreatments?.right?.type || 'square';

  const blankSpecLine = eng.isTapered
    ? `Tapered Blank: ${eng.startBlankWidthMm}->${eng.endBlankWidthMm}mm (Max ${eng.developedBlankWidthMm}mm)`
    : `True Blank: ${eng.developedBlankWidthMm} mm (Nom ${eng.nominalSumMm}mm, BD -${eng.totalBendDeductionMm}mm)`;

  const leftSpecs = [
    blankSpecLine,
    `Coil Slit: ${eng.recommendedSlitWidthMm} mm (Waste ${eng.slittingWasteMm}mm)  |  Est ${eng.totalWeightKg} kg`,
    `Paint Side: ${paintLabel}  |  Ends: L=${leftEnd}, R=${rightEnd}`,
    `Lengths: ${orderSummary.stickBreakdown.join(', ') || `${orderSummary.pieces} x ${orderSummary.maxPieceLm}m`}`,
    `Brake Check: ${
      !validation.isValid
        ? `ERROR - ${validation.errors[0]?.message || 'Check coil/flange'}`
        : validation.hasWarnings
        ? `WARN - ${validation.warnings[0]?.message || 'Check tolerances'}`
        : 'PASS - Within NZ brake press limits'
    }`
  ];

  leftSpecs.forEach((line, i) => {
    page.drawText(truncateText(line, 56), {
      x: boxX,
      y: leftMetaY - i * 12,
      size: 7.2,
      font: i === 0 || i === 4 ? fontBold : fontRegular,
      color:
        i === 4 && !validation.isValid
          ? rgb(0.75, 0.12, 0.16)
          : i === 4 && validation.hasWarnings
          ? rgb(0.72, 0.44, 0.04)
          : rgb(0.2, 0.25, 0.35)
    });
  });

  if (orderSummary.notes.length > 0) {
    page.drawText(truncateText(`Runs/Notes: ${orderSummary.notes.join(' | ')}`, 100), {
      x: marginX + 10,
      y: bottomY + 12,
      size: 7.2,
      font: fontRegular,
      color: rgb(0.32, 0.38, 0.48)
    });
  }

  // Right: Legs + Bend Schedule table
  const tableX = boxX + boxW + 14;
  const tableW = cardW - (tableX - marginX) - 10;
  let tableY = topY - 46;

  const legsInline = (profile.segments || [])
    .map((s, idx) => {
      const startW = s.taper ? s.taper.startWidthMm : s.lengthMm;
      const endW = s.taper ? s.taper.endWidthMm : s.endLengthMm ?? startW;
      const lenLabel =
        Math.abs(endW - startW) >= 0.5
          ? `${startW}->${endW}mm`
          : `${startW}mm`;
      return `L${idx + 1}:${lenLabel}${idx < profile.segments.length - 1 ? `@${s.angleDeg}d` : ''}`;
    })
    .join('  ');
  page.drawText(truncateText(`Legs: ${legsInline}`, 62), {
    x: tableX,
    y: tableY,
    size: 7.4,
    font: fontBold,
    color: rgb(0.15, 0.22, 0.33)
  });

  tableY -= 14;
  // Table header
  page.drawRectangle({
    x: tableX,
    y: tableY - 14,
    width: tableW,
    height: 15,
    color: rgb(0.1, 0.15, 0.24)
  });
  const cols = [
    { label: 'Seq', x: tableX + 5 },
    { label: 'Fold Type', x: tableX + 34 },
    { label: 'Dir', x: tableX + 122 },
    { label: 'Bend', x: tableX + 156 },
    { label: 'Stop mm', x: tableX + 196 },
    { label: 'BD mm', x: tableX + 258 }
  ];
  cols.forEach((c) => {
    page.drawText(c.label, {
      x: c.x,
      y: tableY - 10,
      size: 7,
      font: fontBold,
      color: rgb(1, 1, 1)
    });
  });

  const orderedSteps = [...eng.bendSteps].sort(
    (a, b) => a.recommendedFoldOrder - b.recommendedFoldOrder
  );
  const maxSteps = Math.min(orderedSteps.length, 13);
  for (let i = 0; i < maxSteps; i++) {
    const step = orderedSteps[i];
    const rowTop = tableY - 14 - i * 16;
    if (i % 2 === 1) {
      page.drawRectangle({
        x: tableX,
        y: rowTop - 16,
        width: tableW,
        height: 16,
        color: rgb(0.97, 0.98, 0.99)
      });
    }
    const rowY = rowTop - 11;
    const stopLabel =
      step.endStopPositionMm !== undefined && step.endStopPositionMm !== step.stopPositionMm
        ? `${step.stopPositionMm}/${step.endStopPositionMm}`
        : `${step.stopPositionMm}`;
    page.drawText(`F${step.recommendedFoldOrder}(#${step.stepNumber})`, {
      x: tableX + 4,
      y: rowY,
      size: 6.8,
      font: fontBold,
      color: rgb(0.1, 0.14, 0.2)
    });
    page.drawText(truncateText(step.foldType, 16), { x: tableX + 34, y: rowY, size: 7.2, font: fontRegular, color: rgb(0.15, 0.2, 0.3) });
    page.drawText(step.bendDirection, {
      x: tableX + 122,
      y: rowY,
      size: 7.2,
      font: fontBold,
      color: step.bendDirection === 'UP' ? rgb(0.02, 0.45, 0.68) : rgb(0.75, 0.4, 0.03)
    });
    page.drawText(`${step.bendAngleDeg} deg`, { x: tableX + 156, y: rowY, size: 7.2, font: fontRegular, color: rgb(0.15, 0.2, 0.3) });
    page.drawText(truncateText(stopLabel, 11), { x: tableX + 196, y: rowY, size: 7.1, font: fontBold, color: rgb(0.06, 0.1, 0.18) });
    page.drawText(`-${step.bendDeductionMm.toFixed(1)}`, { x: tableX + 258, y: rowY, size: 7.2, font: fontRegular, color: rgb(0.35, 0.42, 0.52) });
  }

  if (eng.bendSteps.length === 0) {
    page.drawText('Single flat strip - no brake bends required.', {
      x: tableX + 6,
      y: tableY - 30,
      size: 7.5,
      font: fontRegular,
      color: rgb(0.45, 0.5, 0.58)
    });
  }
}

/**
 * Exports a commercial-neutral multi-page Flashing Shop Fabrication Pack PDF (no $ pricing).
 * Page 1: Coil & Order Roll-Up Summary + Run List.
 * Pages 2+: Individual profile cross-sections, end treatments, brake checks, and bend schedules.
 */
export async function generateFlashingShopPackPdf(
  params: GenerateFlashingShopPackPdfParams
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await embedPdfBrandLogo(doc, params.brand);

  const A4: [number, number] = [595.28, 841.89];
  const marginX = 36;
  const contentW = A4[0] - marginX * 2;
  const profileMap = new Map(params.profiles.map((p) => [p.id, p]));

  const rollup = summarizeWorkshopOrderRollup(params.lines, params.profiles);
  const totalPieces = rollup.reduce((s, r) => s + r.totalPieces, 0);
  const totalLm = rollup.reduce((s, r) => s + r.totalLinearMetres, 0);
  const totalKg = rollup.reduce((s, r) => s + r.estimatedWeightKg, 0);

  // ---------------- PAGE 1: SUMMARY & ROLL-UP ----------------
  const page1 = doc.addPage(A4);
  let cursorY = A4[1] - 36;

  // Header band
  page1.drawRectangle({
    x: marginX,
    y: cursorY - 58,
    width: contentW,
    height: 58,
    color: rgb(0.05, 0.08, 0.15)
  });
  const packTitle = params.brand
    ? `${params.brand.tradingName} | FLASHING SHOP FABRICATION PACK`
    : 'FLASHING SHOP FABRICATION PACK (NON-COMMERCIAL)';
  page1.drawText(truncateText(packTitle, logo ? 58 : 80), {
    x: marginX + 14,
    y: cursorY - 19,
    size: logo ? 11 : 12.5,
    font: fontBold,
    color: rgb(1, 1, 1)
  });
  if (logo) {
    const logoH = 30;
    const logoW = Math.min(100, logoH * logo.aspectRatio);
    page1.drawRectangle({
      x: marginX + contentW - logoW - 18,
      y: cursorY - 48,
      width: logoW + 8,
      height: logoH + 8,
      color: rgb(1, 1, 1)
    });
    page1.drawImage(logo.image, {
      x: marginX + contentW - logoW - 14,
      y: cursorY - 44,
      width: logoW,
      height: logoH
    });
  }
  page1.drawText(
    truncateText(
      `Job: ${params.projectNumber || 'CUSTOM'} - ${params.projectTitle || 'Architectural Flashing Pack'}  |  Client: ${params.clientName || 'N/A'}`,
      88
    ),
    {
      x: marginX + 14,
      y: cursorY - 35,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.75, 0.85, 0.96)
    }
  );
  page1.drawText(
    truncateText(
      `Site: ${params.siteAddress || 'Workshop Pickup'}  |  Prepared By: ${params.generatedBy || 'Detailer'}  |  Date: ${new Date().toISOString().slice(0, 10)}`,
      88
    ),
    {
      x: marginX + 14,
      y: cursorY - 48,
      size: 7.8,
      font: fontRegular,
      color: rgb(0.58, 0.68, 0.82)
    }
  );

  cursorY -= 76;

  // KPI strip (4 boxes)
  const kpis = [
    { label: 'UNIQUE PROFILES', value: String(rollup.length) },
    { label: 'TOTAL STICKS', value: `${totalPieces} pcs` },
    { label: 'TOTAL LINEAL', value: `${totalLm.toFixed(2)} lm` },
    { label: 'EST. COIL MASS', value: `${totalKg.toFixed(1)} kg` }
  ];
  const kpiGap = 10;
  const kpiW = (contentW - kpiGap * 3) / 4;
  kpis.forEach((k, idx) => {
    const kx = marginX + idx * (kpiW + kpiGap);
    page1.drawRectangle({
      x: kx,
      y: cursorY - 44,
      width: kpiW,
      height: 44,
      color: rgb(0.96, 0.97, 0.99),
      borderColor: rgb(0.84, 0.88, 0.93),
      borderWidth: 0.75
    });
    page1.drawText(k.label, {
      x: kx + 8,
      y: cursorY - 14,
      size: 7,
      font: fontBold,
      color: rgb(0.38, 0.45, 0.56)
    });
    page1.drawText(k.value, {
      x: kx + 8,
      y: cursorY - 33,
      size: 13,
      font: fontBold,
      color: rgb(0.06, 0.1, 0.18)
    });
  });

  cursorY -= 64;

  // Grouped Roll-Up Table
  page1.drawText('1. COIL & PROFILE ORDER ROLL-UP (GROUPED BY PROFILE / COLOUR / BLANK WIDTH)', {
    x: marginX,
    y: cursorY,
    size: 9,
    font: fontBold,
    color: rgb(0.08, 0.12, 0.2)
  });
  cursorY -= 12;

  page1.drawRectangle({
    x: marginX,
    y: cursorY - 18,
    width: contentW,
    height: 18,
    color: rgb(0.1, 0.15, 0.24)
  });
  const rCols = [
    { label: 'Profile', x: marginX + 6 },
    { label: 'Colour / Gauge', x: marginX + 165 },
    { label: 'Blank / Slit', x: marginX + 295 },
    { label: 'Stick Cut Split', x: marginX + 365 },
    { label: 'Total lm', x: marginX + 455 },
    { label: 'Mass', x: marginX + 500 }
  ];
  rCols.forEach((c) => {
    page1.drawText(c.label, { x: c.x, y: cursorY - 12, size: 7.3, font: fontBold, color: rgb(1, 1, 1) });
  });
  cursorY -= 18;

  const maxRollupRows = Math.min(rollup.length, 14);
  for (let i = 0; i < maxRollupRows; i++) {
    const item = rollup[i];
    if (i % 2 === 1) {
      page1.drawRectangle({
        x: marginX,
        y: cursorY - 18,
        width: contentW,
        height: 18,
        color: rgb(0.97, 0.98, 0.99)
      });
    }
    const yText = cursorY - 12;
    const blankLabel =
      item.isTapered && item.startBlankWidthMm && item.endBlankWidthMm
        ? `${item.startBlankWidthMm}->${item.endBlankWidthMm}/${item.recommendedSlitWidthMm}`
        : `${item.blankWidthMm} / ${item.recommendedSlitWidthMm}`;
    page1.drawText(truncateText(item.profileName, 28), { x: marginX + 6, y: yText, size: 7.5, font: fontBold, color: rgb(0.08, 0.12, 0.2) });
    page1.drawText(truncateText(`${item.colorName} / ${item.material}`, 23), { x: marginX + 165, y: yText, size: 7.2, font: fontRegular, color: rgb(0.25, 0.3, 0.4) });
    page1.drawText(blankLabel, { x: marginX + 295, y: yText, size: 7.1, font: fontRegular, color: rgb(0.15, 0.2, 0.3) });
    page1.drawText(truncateText(item.stickBreakdown.join(', '), 17), { x: marginX + 365, y: yText, size: 7.2, font: fontRegular, color: rgb(0.15, 0.2, 0.3) });
    page1.drawText(`${item.totalLinearMetres.toFixed(2)}`, { x: marginX + 455, y: yText, size: 7.5, font: fontBold, color: rgb(0.02, 0.48, 0.32) });
    page1.drawText(`${item.estimatedWeightKg}kg`, { x: marginX + 500, y: yText, size: 7.2, font: fontRegular, color: rgb(0.3, 0.36, 0.45) });
    cursorY -= 18;
  }

  cursorY -= 20;

  // Run Schedule Table
  if (cursorY > 140) {
    page1.drawText('2. LINE-BY-LINE FABRICATION RUN SCHEDULE', {
      x: marginX,
      y: cursorY,
      size: 9,
      font: fontBold,
      color: rgb(0.08, 0.12, 0.2)
    });
    cursorY -= 12;
    page1.drawRectangle({
      x: marginX,
      y: cursorY - 17,
      width: contentW,
      height: 17,
      color: rgb(0.18, 0.24, 0.34)
    });
    page1.drawText('Profile & Code', { x: marginX + 6, y: cursorY - 12, size: 7.2, font: fontBold, color: rgb(1, 1, 1) });
    page1.drawText('Qty x Len', { x: marginX + 195, y: cursorY - 12, size: 7.2, font: fontBold, color: rgb(1, 1, 1) });
    page1.drawText('Finish', { x: marginX + 265, y: cursorY - 12, size: 7.2, font: fontBold, color: rgb(1, 1, 1) });
    page1.drawText('Run / Mitre / End Notes', { x: marginX + 340, y: cursorY - 12, size: 7.2, font: fontBold, color: rgb(1, 1, 1) });
    cursorY -= 17;

    for (let i = 0; i < params.lines.length; i++) {
      if (cursorY < 58) break;
      const line = params.lines[i];
      if (i % 2 === 1) {
        page1.drawRectangle({
          x: marginX,
          y: cursorY - 16,
          width: contentW,
          height: 16,
          color: rgb(0.97, 0.98, 0.99)
        });
      }
      const code = line.productCode || resolveFlashingProductCode({ profileId: line.profileId, flashingKind: 'apron' });
      const endInfo =
        line.leftEndTreatment || line.rightEndTreatment
          ? ` [Ends: ${line.leftEndTreatment || 'sq'}/${line.rightEndTreatment || 'sq'}]`
          : '';
      const rowY = cursorY - 11;
      page1.drawText(truncateText(`${code} ${line.profileName}`, 34), { x: marginX + 6, y: rowY, size: 7.2, font: fontBold, color: rgb(0.1, 0.14, 0.22) });
      page1.drawText(`${line.quantity} x ${Number(line.pieceLengthLm).toFixed(2)}m`, { x: marginX + 195, y: rowY, size: 7.2, font: fontRegular, color: rgb(0.15, 0.2, 0.3) });
      page1.drawText(truncateText(line.colorName || 'FlaxPod', 14), { x: marginX + 265, y: rowY, size: 7.2, font: fontRegular, color: rgb(0.25, 0.3, 0.4) });
      page1.drawText(truncateText(`${line.notes || 'Standard square cut'}${endInfo}`, 40), { x: marginX + 340, y: rowY, size: 7.1, font: fontRegular, color: rgb(0.25, 0.3, 0.4) });
      cursorY -= 16;
    }
  }

  // ---------------- PAGES 2+: PER-PROFILE FOLDING SHEETS (2 PER PAGE) ----------------
  const uniqueEntries = new Map<
    string,
    {
      profile: FlashingProfile;
      pieces: number;
      totalLm: number;
      maxPieceLm: number;
      colorName: string;
      material: string;
      productCode: string;
      stickBreakdown: string[];
      notes: string[];
    }
  >();

  rollup.forEach((r) => {
    const prof = profileMap.get(r.profileId);
    if (!prof) return;
    const matchingLines = params.lines.filter((l) => l.profileId === r.profileId);
    const maxPieceLm = matchingLines.reduce((m, l) => Math.max(m, Number(l.pieceLengthLm) || 3.0), 3.0);
    const notes = matchingLines
      .map((l) => l.notes?.trim())
      .filter((n): n is string => Boolean(n));
    const code =
      matchingLines.find((l) => l.productCode)?.productCode ||
      resolveFlashingProductCode({ profileId: prof.id, flashingKind: 'apron' });

    uniqueEntries.set(r.rollupKey, {
      profile: prof,
      pieces: r.totalPieces,
      totalLm: r.totalLinearMetres,
      maxPieceLm,
      colorName: r.colorName,
      material: r.material,
      productCode: code,
      stickBreakdown: r.stickBreakdown,
      notes: Array.from(new Set(notes))
    });
  });

  // Fallback when exporting library cut sheets directly with 0 order lines
  if (uniqueEntries.size === 0 && params.profiles.length > 0) {
    params.profiles.forEach((prof) => {
      uniqueEntries.set(prof.id, {
        profile: prof,
        pieces: 1,
        totalLm: 3.0,
        maxPieceLm: 3.0,
        colorName: prof.colorName || 'FlaxPod',
        material: prof.material || '0.55mm ColorCote Vitor+',
        productCode: resolveFlashingProductCode({ profileId: prof.id, flashingKind: 'apron' }),
        stickBreakdown: ['1 x 3.00m'],
        notes: []
      });
    });
  }

  const cards = Array.from(uniqueEntries.values());
  for (let i = 0; i < cards.length; i += 2) {
    const page = doc.addPage(A4);

    page.drawText(
      truncateText(
        `BRAKE PRESS FOLDING SHEETS  |  ${params.projectNumber || 'CUSTOM'} ${params.projectTitle || ''}`,
        90
      ),
      {
        x: marginX,
        y: A4[1] - 30,
        size: 8.5,
        font: fontBold,
        color: rgb(0.25, 0.32, 0.42)
      }
    );

    drawProfileSectionCard({
      page,
      topY: A4[1] - 46,
      profile: cards[i].profile,
      fontRegular,
      fontBold,
      drawingSignOffs: params.drawingSignOffs,
      orderSummary: cards[i]
    });

    if (cards[i + 1]) {
      drawProfileSectionCard({
        page,
        topY: A4[1] - 410,
        profile: cards[i + 1].profile,
        fontRegular,
        fontBold,
        drawingSignOffs: params.drawingSignOffs,
        orderSummary: cards[i + 1]
      });
    }

  }

  const pages = doc.getPages();
  pages.forEach((page, idx) => {
    page.drawLine({
      start: { x: marginX, y: 46 },
      end: { x: marginX + contentW, y: 46 },
      thickness: 0.6,
      color: rgb(0.8, 0.84, 0.9)
    });
    drawPdfBrandFooter({
      page,
      brand: params.brand,
      fontRegular,
      fontBold,
      marginX,
      contentWidth: contentW,
      leftLabel:
        idx === 0
          ? 'ApexMap Flashing Fabrication Pack | Quantities & Fold Geometry Only (No Pricing)'
          : 'Check paint side & stop-end marks before folding',
      pageNumberLabel: `Page ${idx + 1} of ${pages.length}`
    });
  });

  return doc.save();
}
