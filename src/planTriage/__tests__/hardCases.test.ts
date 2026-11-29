import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { readVectorPdf } from '../readVectorPdf';
import { importEnvelopeIntent } from '../importToApexMap';
import {
  buildTriageDiagnosisPayload,
  sanitizeTriageDiagnosis
} from '../triageDiagnosisShared';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const fixturesDir = path.resolve(__dirname, '..', 'fixtures');

const PT_PER_MM = 72 / 25.4;
const mm = (val: number) => val * PT_PER_MM;

async function buildCadImperfectionsHatchPdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([mm(420), mm(297)]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const black = rgb(0.08, 0.1, 0.14);
  const gray = rgb(0.35, 0.4, 0.48);

  const line = (x1: number, y1: number, x2: number, y2: number, thickness = 1.2) => {
    page.drawLine({
      start: { x: mm(x1), y: mm(y1) },
      end: { x: mm(x2), y: mm(y2) },
      thickness,
      color: black
    });
  };

  // Title block
  page.drawText('ROOF PLAN - CAD IMPERFECTION TEST', { x: mm(250), y: mm(60), size: 10, font: fontBold, color: black });
  page.drawText('Scale: 1:100', { x: mm(250), y: mm(50), size: 9, font, color: black });
  page.drawText('Pitch: 20 degrees', { x: mm(250), y: mm(42), size: 9, font, color: black });
  page.drawText('Wind zone: Medium (M)', { x: mm(250), y: mm(34), size: 9, font, color: black });

  // 10.000m x 6.000m outline at 1:100 => 100mm x 60mm box at [60, 110] .. [160, 170]
  // Introduce 0.8mm corner/collinear CAD gaps AND overlapping duplicate strokes
  // Bottom edge (split in two with 0.8mm mid-gap + overlapping duplicate)
  line(60, 110, 109.6, 110, 1.5);
  line(110.4, 110, 159.3, 110, 1.5);
  line(62, 110, 108, 110, 0.9); // overlapping duplicate stroke

  // Right edge with 0.7mm corner gap at bottom and top
  line(160, 110.7, 160, 169.3, 1.5);
  line(160, 112, 160, 168, 0.9); // overlapping duplicate stroke

  // Top edge with 0.8mm corner gaps
  line(159.2, 170, 60.8, 170, 1.5);

  // Left edge with 0.7mm corner gaps
  line(60, 169.3, 60, 110.7, 1.5);

  // 14 dense 45-deg roof hatch strokes inside the roof (3mm perpendicular spacing, <= 35mm long)
  for (let i = 0; i < 14; i++) {
    const startX = 72 + i * 4.24; // ~3mm perpendicular step at 45 deg
    const startY = 122;
    const len = 18; // ~25.4mm stroke <= 45mm
    line(startX, startY, startX + len, startY + len, 0.45);
  }

  // Overall dimensions
  page.drawLine({ start: { x: mm(60), y: mm(98) }, end: { x: mm(160), y: mm(98) }, thickness: 0.6, color: gray });
  page.drawText('10.000', { x: mm(104), y: mm(92), size: 9, font: fontBold, color: black });
  page.drawLine({ start: { x: mm(46), y: mm(110) }, end: { x: mm(46), y: mm(170) }, thickness: 0.6, color: gray });
  page.drawText('6.000', { x: mm(30), y: mm(138), size: 9, font: fontBold, color: black });

  return pdfDoc.save();
}

async function buildMultiBodyGaragePdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([mm(420), mm(297)]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const black = rgb(0.08, 0.1, 0.14);
  const gray = rgb(0.35, 0.4, 0.48);

  const box = (x: number, y: number, w: number, h: number) => {
    page.drawLine({ start: { x: mm(x), y: mm(y) }, end: { x: mm(x + w), y: mm(y) }, thickness: 1.5, color: black });
    page.drawLine({ start: { x: mm(x + w), y: mm(y) }, end: { x: mm(x + w), y: mm(y + h) }, thickness: 1.5, color: black });
    page.drawLine({ start: { x: mm(x + w), y: mm(y + h) }, end: { x: mm(x), y: mm(y + h) }, thickness: 1.5, color: black });
    page.drawLine({ start: { x: mm(x), y: mm(y + h) }, end: { x: mm(x), y: mm(y) }, thickness: 1.5, color: black });
  };

  // Title block
  page.drawText('ROOF PLAN - MAIN HOUSE & DETACHED GARAGE', { x: mm(250), y: mm(58), size: 9.5, font: fontBold, color: black });
  page.drawText('Scale: 1:100', { x: mm(250), y: mm(48), size: 9, font, color: black });
  page.drawText('Pitch: 22.5 degrees', { x: mm(250), y: mm(40), size: 9, font, color: black });
  page.drawText('Wind zone: Medium (M)', { x: mm(250), y: mm(32), size: 9, font, color: black });

  // Main house roof: 12m x 8m => 120mm x 80mm at [45, 130] .. [165, 210]
  box(45, 130, 120, 80);
  page.drawText('MAIN ROOF', { x: mm(92), y: mm(176), size: 9, font: fontBold, color: black });
  // Ridge line on main house
  page.drawLine({ start: { x: mm(45), y: mm(170) }, end: { x: mm(165), y: mm(170) }, thickness: 1.2, color: black });
  page.drawText('RIDGE', { x: mm(98), y: mm(164), size: 8, font, color: black });

  // Overall dims for main house
  page.drawLine({ start: { x: mm(45), y: mm(118) }, end: { x: mm(165), y: mm(118) }, thickness: 0.6, color: gray });
  page.drawText('12.000', { x: mm(98), y: mm(112), size: 9, font: fontBold, color: black });
  page.drawLine({ start: { x: mm(32), y: mm(130) }, end: { x: mm(32), y: mm(210) }, thickness: 0.6, color: gray });
  page.drawText('8.000', { x: mm(18), y: mm(168), size: 9, font: fontBold, color: black });

  // Detached Garage: 6m x 6m => 60mm x 60mm at [195, 130] .. [255, 190]
  box(195, 130, 60, 60);
  page.drawText('GARAGE', { x: mm(216), y: mm(164), size: 9, font: fontBold, color: black });
  page.drawLine({ start: { x: mm(195), y: mm(160) }, end: { x: mm(255), y: mm(160) }, thickness: 1.2, color: black });

  return pdfDoc.save();
}

async function buildConflictingScalesPdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([mm(420), mm(297)]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const black = rgb(0.08, 0.1, 0.14);
  const gray = rgb(0.35, 0.4, 0.48);

  // Title block has SCALE 1:100, detail note on sheet has SCALE 1:50
  page.drawText('A-201 ROOF PLAN', { x: mm(250), y: mm(60), size: 10, font: fontBold, color: black });
  page.drawText('SCALE 1:100 @ A3', { x: mm(250), y: mm(50), size: 9, font, color: black });
  page.drawText('DETAIL EAVE SECTION - SCALE 1:50', { x: mm(240), y: mm(210), size: 8.5, font, color: black });
  page.drawText('Pitch: 18 degrees', { x: mm(250), y: mm(42), size: 9, font, color: black });

  // 14m x 7m roof at 1:100 => 140mm x 70mm at [50, 120] .. [190, 190]
  page.drawLine({ start: { x: mm(50), y: mm(120) }, end: { x: mm(190), y: mm(120) }, thickness: 1.5, color: black });
  page.drawLine({ start: { x: mm(190), y: mm(120) }, end: { x: mm(190), y: mm(190) }, thickness: 1.5, color: black });
  page.drawLine({ start: { x: mm(190), y: mm(190) }, end: { x: mm(50), y: mm(190) }, thickness: 1.5, color: black });
  page.drawLine({ start: { x: mm(50), y: mm(190) }, end: { x: mm(50), y: mm(120) }, thickness: 1.5, color: black });

  page.drawLine({ start: { x: mm(50), y: mm(108) }, end: { x: mm(190), y: mm(108) }, thickness: 0.6, color: gray });
  page.drawText('14.000', { x: mm(112), y: mm(102), size: 9, font: fontBold, color: black });
  page.drawLine({ start: { x: mm(38), y: mm(120) }, end: { x: mm(38), y: mm(190) }, thickness: 0.6, color: gray });
  page.drawText('7.000', { x: mm(24), y: mm(153), size: 9, font: fontBold, color: black });

  return pdfDoc.save();
}

async function main() {
  console.log('--- Starting ApexMap Plan Triage Hard-Cases Suite ---');

  // 1. CAD Imperfections (0.8mm gaps + duplicate strokes) & Dense Hatch Immunity
  const cadBytes = await buildCadImperfectionsHatchPdf();
  const cadIntent = await readVectorPdf(cadBytes);
  assert.deepEqual(cadIntent.blockers, [], 'CAD gaps <= 1.2mm + hatch clutter must resolve with zero blockers');
  assert.equal(cadIntent.bodies.length, 1, 'Must extract 1 clean closed roof body');
  assert.equal(cadIntent.bodies[0].skeleton.length, 0, 'Dense 45-deg roof hatches must produce 0 false skeleton lines');
  const cadXs = cadIntent.bodies[0].outline.map((p) => p.x);
  const cadYs = cadIntent.bodies[0].outline.map((p) => p.y);
  const cadW = Math.max(...cadXs) - Math.min(...cadXs);
  const cadH = Math.max(...cadYs) - Math.min(...cadYs);
  assert.ok(Math.abs(cadW - 10) <= 0.05, `CAD body width expected 10m, got ${cadW}`);
  assert.ok(Math.abs(cadH - 6) <= 0.05, `CAD body height expected 6m, got ${cadH}`);
  assert.ok(
    cadIntent.bodies[0].sourceOriginMm && cadIntent.bodies[0].sourceOriginMm.mmPerMetre === 10,
    'Must expose body.sourceOriginMm for overlay calibration'
  );
  console.log('✓ Hard case 1: CAD gaps, overlapping strokes & dense hatch immunity verified');

  // 2. Multi-Body Detached Garage + R09 Opening Dimensions
  const multiBytes = await buildMultiBodyGaragePdf();
  const multiIntent = await readVectorPdf(multiBytes);
  assert.deepEqual(multiIntent.blockers, [], 'Multi-body sheet must resolve cleanly');
  assert.equal(multiIntent.bodies.length, 2, 'Corroborated detached garage must emit 2 bodies');
  assert.equal(multiIntent.bodies[0].id, 'body-1');
  assert.equal(multiIntent.bodies[1].id, 'body-2');
  assert.ok(
    /garage/i.test(multiIntent.bodies[1].label ?? ''),
    `Expected secondary body label to reference garage, got ${multiIntent.bodies[1].label}`
  );

  const multiImported = importEnvelopeIntent(multiIntent);
  assert.equal(multiImported.level.code, 'L1');
  assert.equal(multiImported.additionalLevels.length, 1, 'Secondary detached garage must map to additionalLevels[0]');
  assert.equal(multiImported.additionalLevels[0].code, 'L2');

  // Verify R09 opening dimensions (1.2m x 0.8m skylight) survive reader -> importEnvelopeIntent
  const r09Bytes = readFileSync(path.join(fixturesDir, 'ApexMap_TestPlan_R09.pdf'));
  const r09Intent = await readVectorPdf(r09Bytes);
  const r09Skylight = r09Intent.openings.find((op) => op.type === 'skylight');
  assert.ok(r09Skylight, 'R09 must contain skylight opening');
  assert.ok(Math.abs((r09Skylight.widthM ?? 0) - 1.2) <= 0.05, `R09 skylight width expected 1.2m, got ${r09Skylight.widthM}`);
  assert.ok(Math.abs((r09Skylight.depthM ?? 0) - 0.8) <= 0.05, `R09 skylight depth expected 0.8m, got ${r09Skylight.depthM}`);
  const r09Imported = importEnvelopeIntent(r09Intent);
  const r09ImpSky = r09Imported.openings.find((op) => op.type === 'skylight');
  assert.ok(r09ImpSky && Math.abs(r09ImpSky.widthM - 1.2) <= 0.05 && Math.abs(r09ImpSky.depthM - 0.8) <= 0.05);
  console.log('✓ Hard case 2: Multi-body detached garage & opening dimensions verified');

  // 3. Conflicting Scales Detection + Confidence Breakdown
  const conflictBytes = await buildConflictingScalesPdf();
  const conflictIntent = await readVectorPdf(conflictBytes);
  assert.deepEqual(conflictIntent.blockers, [], 'Conflicting printed scales should resolve via overall dimensions without blocking');
  assert.equal(conflictIntent.conflictingScales, true, 'Must flag conflictingScales when 1:100 and 1:50 both appear');
  assert.ok(
    (conflictIntent.scaleCandidates ?? []).includes(100) &&
      (conflictIntent.scaleCandidates ?? []).includes(50),
    'scaleCandidates must capture both 100 and 50'
  );
  assert.equal(conflictIntent.scale, '1:100', 'Dimension-matched 1:100 must win over 1:50');
  assert.ok(
    (conflictIntent.warnings ?? []).some((w) => /Multiple printed scales/i.test(w)),
    'Conflicting scales must emit scale verification warning'
  );
  assert.ok(conflictIntent.confidenceBreakdown, 'confidenceBreakdown must be populated');
  assert.ok(
    conflictIntent.confidenceBreakdown.overall >= 0 &&
      conflictIntent.confidenceBreakdown.overall <= 1 &&
      conflictIntent.confidenceBreakdown.scale <= 0.85,
    'Scale confidence must be penalized when conflicting scales are printed'
  );
  console.log('✓ Hard case 3: Conflicting printed scales & confidenceBreakdown verified');

  // 4. Multimodal Diagnosis Payload & Sanitizer
  const diagPayload = buildTriageDiagnosisPayload(r09Intent);
  assert.ok(Array.isArray(diagPayload.candidateBodies), 'Payload must include candidateBodies');
  assert.equal(diagPayload.holesCount, 1, 'Payload holesCount must reflect R09 courtyard void');
  assert.equal(diagPayload.openingsCount, 2, 'Payload openingsCount must reflect R09 skylight + penetration');
  assert.ok(diagPayload.edgeCounts && diagPayload.edgeCounts.eave === 4, 'Payload edgeCounts must summarize edges');
  assert.ok(diagPayload.confidenceBreakdown, 'Payload must forward confidenceBreakdown');

  const diagSanitized = sanitizeTriageDiagnosis(
    {
      recommendedPage: 1,
      recommendedRole: 'roof',
      pitchDeg: 15,
      pitchSource: 'Title block',
      windZone: 'M',
      skeletonPolicy: 'from_vectors',
      confidence: 0.88,
      summary: 'Verified courtyard roof and skylight dimensions.',
      actions: [],
      warnings: [],
      visualChecked: true
    },
    diagPayload
  );
  assert.equal(diagSanitized?.visualChecked, true, 'Sanitizer must preserve visualChecked boolean');
  console.log('✓ Hard case 4: Multimodal diagnosis payload & visualChecked sanitizer verified');

  // 5. Client Boundary Guarantee across UI & Plan Triage modules
  const triageDir = path.resolve(__dirname, '..');
  const stripComments = (src: string) =>
    src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const clientFiles = [
    'readVectorPdf.ts',
    'importToApexMap.ts',
    'diagnoseWithGemini.ts',
    'triageDiagnosisShared.ts',
    'PlanTriageModal.tsx',
    'PlanTriageOverlayEditor.tsx'
  ];
  for (const file of clientFiles) {
    const code = stripComments(readFileSync(path.join(triageDir, file), 'utf8'));
    assert.equal(code.includes('@google/genai'), false, `${file} must never import @google/genai`);
  }
  for (const coreFile of ['readVectorPdf.ts', 'importToApexMap.ts']) {
    const code = stripComments(readFileSync(path.join(triageDir, coreFile), 'utf8'));
    for (const banned of ['generateSkeletonLines', 'ensureFaces', 'runTakeoffPlaybook']) {
      assert.equal(code.includes(banned), false, `${coreFile} must not reference ${banned}`);
    }
  }
  console.log('✓ Hard case 5: Client boundary & solver isolation verified');

  console.log('✓ All Plan Triage Hard-Case tests passed!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
