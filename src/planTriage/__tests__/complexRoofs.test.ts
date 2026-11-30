import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { readVectorPdf } from '../readVectorPdf';
import { importEnvelopeIntent } from '../importToApexMap';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PT_PER_MM = 72 / 25.4;
const mm = (val: number) => val * PT_PER_MM;

/**
 * 1. Notes-heavy sheet: Large bordered GENERAL NOTES specification panel alongside an L-shaped roof
 */
async function buildNotesPanelVsLShapePdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([mm(420), mm(297)]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0.08, 0.1, 0.14);
  const gray = rgb(0.35, 0.4, 0.48);

  const line = (x1: number, y1: number, x2: number, y2: number, t = 1.4) =>
    page.drawLine({ start: { x: mm(x1), y: mm(y1) }, end: { x: mm(x2), y: mm(y2) }, thickness: t, color: black });

  // Title block
  page.drawText('A-201 ROOF PLAN', { x: mm(270), y: mm(46), size: 10, font: fontBold, color: black });
  page.drawText('Scale: 1:100 @ A3', { x: mm(270), y: mm(38), size: 9, font, color: black });
  page.drawText('Pitch: 22.5 degrees', { x: mm(270), y: mm(31), size: 9, font, color: black });
  page.drawText('Wind zone: High (H)', { x: mm(270), y: mm(24), size: 9, font, color: black });

  // Large bordered GENERAL NOTES box on right side: 140mm x 120mm at [250, 95]..[390, 215] (looks huge if unscored!)
  line(250, 95, 390, 95);
  line(390, 95, 390, 215);
  line(390, 215, 250, 215);
  line(250, 215, 250, 95);
  const notesLines = [
    'GENERAL NOTES & SPECIFICATION',
    '1. All roofing shall comply with NZBC E2/AS1 and NZMRM Code of Practice.',
    '2. Underlay: self-supporting synthetic breathable roof underlay.',
    '3. Fasteners: Class 4 stainless screws with EPDM sealing washers.',
    '4. Flashings: 0.55 BMT G550 Colorsteel Endura with 15mm return hems.',
    '5. All dimensions to be verified on site prior to sheet fabrication.',
    '6. Contractor to ensure minimum 50mm overhang into spouting.',
    '7. Refer to engineer details for wind zone uplift fixings and purlins.'
  ];
  notesLines.forEach((txt, i) => {
    page.drawText(txt, { x: mm(255), y: mm(204 - i * 11), size: 7.5, font: i === 0 ? fontBold : font, color: black });
  });

  // Real L-shape roof on left: 14m x 10m @ 1:100 => 140mm x 100mm at [45, 105]..[185, 205]
  // Notch at top-right [125, 165]..[185, 205] (area = 140 - 24 = 116 m²)
  const pts: Array<[number, number]> = [
    [45, 105],
    [185, 105],
    [185, 165],
    [125, 165],
    [125, 205],
    [45, 205]
  ];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    line(a[0], a[1], b[0], b[1]);
  }
  line(45, 135, 125, 135, 1.0);
  page.drawText('RIDGE', { x: mm(80), y: mm(138), size: 8, font, color: black });

  // Overall dims near roof
  page.drawLine({ start: { x: mm(45), y: mm(92) }, end: { x: mm(185), y: mm(92) }, thickness: 0.6, color: gray });
  page.drawText('14.000', { x: mm(106), y: mm(85), size: 9, font: fontBold, color: black });
  page.drawLine({ start: { x: mm(32), y: mm(105) }, end: { x: mm(32), y: mm(205) }, thickness: 0.6, color: gray });
  page.drawText('10.000', { x: mm(18), y: mm(153), size: 9, font: fontBold, color: black });

  return pdfDoc.save();
}

/**
 * 2. >35% area conflict (printed Roof Area 289 m² vs extracted 52 m² porch/wing)
 */
async function buildAreaMismatchConflictPdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([mm(420), mm(297)]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0.08, 0.1, 0.14);

  const box = (x: number, y: number, w: number, h: number) => {
    page.drawLine({ start: { x: mm(x), y: mm(y) }, end: { x: mm(x + w), y: mm(y) }, thickness: 1.5, color: black });
    page.drawLine({ start: { x: mm(x + w), y: mm(y) }, end: { x: mm(x + w), y: mm(y + h) }, thickness: 1.5, color: black });
    page.drawLine({ start: { x: mm(x + w), y: mm(y + h) }, end: { x: mm(x), y: mm(y + h) }, thickness: 1.5, color: black });
    page.drawLine({ start: { x: mm(x), y: mm(y + h) }, end: { x: mm(x), y: mm(y) }, thickness: 1.5, color: black });
  };

  page.drawText('A-202 ROOF PLAN', { x: mm(260), y: mm(52), size: 10, font: fontBold, color: black });
  page.drawText('Scale: 1:100', { x: mm(260), y: mm(44), size: 9, font, color: black });
  page.drawText('Roof Area: 289.0 m²', { x: mm(260), y: mm(36), size: 9, font: fontBold, color: black });
  page.drawText('Pitch: 20 degrees', { x: mm(260), y: mm(28), size: 9, font, color: black });

  // Only a small 8m x 6.5m (52 m²) closed porch loop survives intact
  box(70, 120, 80, 65);
  return pdfDoc.save();
}

/**
 * 3. Tiny loop (< 18 m²) on A3 sheet with printed 160 m² roof area
 */
async function buildTinyLoopSuspectPdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([mm(420), mm(297)]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0.08, 0.1, 0.14);

  const box = (x: number, y: number, w: number, h: number) => {
    page.drawLine({ start: { x: mm(x), y: mm(y) }, end: { x: mm(x + w), y: mm(y) }, thickness: 1.4, color: black });
    page.drawLine({ start: { x: mm(x + w), y: mm(y) }, end: { x: mm(x + w), y: mm(y + h) }, thickness: 1.4, color: black });
    page.drawLine({ start: { x: mm(x + w), y: mm(y + h) }, end: { x: mm(x), y: mm(y + h) }, thickness: 1.4, color: black });
    page.drawLine({ start: { x: mm(x), y: mm(y + h) }, end: { x: mm(x), y: mm(y) }, thickness: 1.4, color: black });
  };

  page.drawText('ROOF PLAN', { x: mm(260), y: mm(52), size: 10, font: fontBold, color: black });
  page.drawText('Scale: 1:100', { x: mm(260), y: mm(44), size: 9, font, color: black });
  page.drawText('Roof Area: 160.0 m²', { x: mm(260), y: mm(36), size: 9, font: fontBold, color: black });

  // 3m x 2m (6 m²) stamp/hatch rectangle
  box(90, 140, 30, 20);
  return pdfDoc.save();
}

/**
 * 4. Multiple large ambiguous candidates (120 m² vs 110 m², no dims, no area metric)
 */
async function buildAmbiguousTwoBodiesPdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([mm(420), mm(297)]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0.08, 0.1, 0.14);

  const box = (x: number, y: number, w: number, h: number) => {
    page.drawLine({ start: { x: mm(x), y: mm(y) }, end: { x: mm(x + w), y: mm(y) }, thickness: 1.5, color: black });
    page.drawLine({ start: { x: mm(x + w), y: mm(y) }, end: { x: mm(x + w), y: mm(y + h) }, thickness: 1.5, color: black });
    page.drawLine({ start: { x: mm(x + w), y: mm(y + h) }, end: { x: mm(x), y: mm(y + h) }, thickness: 1.5, color: black });
    page.drawLine({ start: { x: mm(x), y: mm(y + h) }, end: { x: mm(x), y: mm(y) }, thickness: 1.5, color: black });
  };

  page.drawText('ROOF PLAN - LOT 4 & LOT 5', { x: mm(260), y: mm(52), size: 10, font: fontBold, color: black });
  page.drawText('Scale: 1:100', { x: mm(260), y: mm(44), size: 9, font, color: black });
  page.drawText('Pitch: 20 degrees', { x: mm(260), y: mm(36), size: 9, font, color: black });

  // Candidate A: 12m x 10m (120 m²)
  box(35, 115, 120, 100);
  // Candidate B: 11m x 10m (110 m²)
  box(195, 115, 110, 100);
  return pdfDoc.save();
}

/**
 * 5. Broken CAD outline with 2.8 mm wall/corner gaps requiring Pass-2 stitching
 */
async function buildBrokenCadPass2Pdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([mm(420), mm(297)]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0.08, 0.1, 0.14);
  const gray = rgb(0.35, 0.4, 0.48);

  const line = (x1: number, y1: number, x2: number, y2: number) =>
    page.drawLine({ start: { x: mm(x1), y: mm(y1) }, end: { x: mm(x2), y: mm(y2) }, thickness: 1.5, color: black });

  page.drawText('ROOF PLAN - BROKEN CAD', { x: mm(250), y: mm(56), size: 10, font: fontBold, color: black });
  page.drawText('Scale: 1:100', { x: mm(250), y: mm(46), size: 9, font, color: black });
  page.drawText('Pitch: 22.5 degrees', { x: mm(250), y: mm(38), size: 9, font, color: black });

  // 12m x 7m box [50, 120]..[170, 190] with 2.8mm gaps! (Exceeds Pass-1 1.5mm threshold, solved by Pass-2 3.2/4.5mm)
  line(50, 120, 108.6, 120);
  line(111.4, 120, 167.2, 120); // 2.8mm mid gap + 2.8mm corner gap at bottom-right
  line(170, 122.8, 170, 187.2); // 2.8mm top-right corner gap
  line(167.2, 190, 52.8, 190); // 2.8mm top-left corner gap
  line(50, 187.2, 50, 122.8); // 2.8mm bottom-left corner gap

  page.drawLine({ start: { x: mm(50), y: mm(106) }, end: { x: mm(170), y: mm(106) }, thickness: 0.6, color: gray });
  page.drawText('12.000', { x: mm(103), y: mm(99), size: 9, font: fontBold, color: black });
  page.drawLine({ start: { x: mm(36), y: mm(120) }, end: { x: mm(36), y: mm(190) }, thickness: 0.6, color: gray });
  page.drawText('7.000', { x: mm(22), y: mm(153), size: 9, font: fontBold, color: black });

  return pdfDoc.save();
}

/**
 * 6. Compound multi-ridge T/L roof with shorter wing ridge T-junction, hips, valleys & courtyard void
 */
async function buildCompoundMultiRidgeCourtyardPdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([mm(420), mm(297)]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0.08, 0.1, 0.14);
  const gray = rgb(0.35, 0.4, 0.48);

  const line = (x1: number, y1: number, x2: number, y2: number, t = 1.4) =>
    page.drawLine({ start: { x: mm(x1), y: mm(y1) }, end: { x: mm(x2), y: mm(y2) }, thickness: t, color: black });

  page.drawText('ROOF PLAN - COMPOUND WING & COURTYARD', { x: mm(240), y: mm(56), size: 9.5, font: fontBold, color: black });
  page.drawText('Scale: 1:100', { x: mm(240), y: mm(46), size: 9, font, color: black });
  page.drawText('Pitch: 25 degrees', { x: mm(240), y: mm(38), size: 9, font, color: black });
  page.drawText('Wind zone: High (H)', { x: mm(240), y: mm(30), size: 9, font, color: black });

  // Outer T-shape: 18m x 14m [40, 100]..[220, 240]
  // Main top bar [40, 170]..[220, 240] (18m x 7m), South wing [95, 100]..[165, 170] (7m x 7m)
  const poly: Array<[number, number]> = [
    [40, 170],
    [95, 170],
    [95, 100],
    [165, 100],
    [165, 170],
    [220, 170],
    [220, 240],
    [40, 240]
  ];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    line(a[0], a[1], b[0], b[1]);
  }

  // Main horizontal ridge (11m long: x=75..185 at y=205) — unlabeled!
  line(75, 205, 185, 205, 1.1);
  // Shorter vertical wing ridge forming T-junction onto main ridge (7m long: x=130, y=135..205 — < 50% of 14m total height!)
  line(130, 135, 130, 205, 1.1);
  // Hips & valleys connecting corners to ridges
  line(40, 170, 75, 205, 1.0);
  line(40, 240, 75, 205, 1.0);
  line(220, 170, 185, 205, 1.0);
  line(220, 240, 185, 205, 1.0);
  line(95, 100, 130, 135, 1.0);
  line(165, 100, 130, 135, 1.0);
  // Concave corner valleys
  line(95, 170, 130, 205, 1.0);
  line(165, 170, 130, 205, 1.0);

  // Courtyard void inside top-left lobe [55, 212]..[80, 232] (2.5m x 2.0m = 5 m²)
  line(55, 212, 80, 212, 1.1);
  line(80, 212, 80, 232, 1.1);
  line(80, 232, 55, 232, 1.1);
  line(55, 232, 55, 212, 1.1);
  page.drawText('COURTYARD', { x: mm(57), y: mm(221), size: 6.5, font, color: black });

  page.drawLine({ start: { x: mm(40), y: mm(86) }, end: { x: mm(220), y: mm(86) }, thickness: 0.6, color: gray });
  page.drawText('18.000', { x: mm(122), y: mm(79), size: 9, font: fontBold, color: black });
  page.drawLine({ start: { x: mm(26), y: mm(100) }, end: { x: mm(26), y: mm(240) }, thickness: 0.6, color: gray });
  page.drawText('14.000', { x: mm(12), y: mm(168), size: 9, font: fontBold, color: black });

  return pdfDoc.save();
}

async function main() {
  console.log('--- Starting Plan Triage Real Complex Roofs Suite ---');

  // 1. Notes Panel Immunity + Manual Region Ignore
  const notesPdf = await buildNotesPanelVsLShapePdf();
  const notesIntent = await readVectorPdf(notesPdf);
  assert.deepEqual(notesIntent.blockers, [], 'L-shape roof beside GENERAL NOTES box must resolve cleanly');
  assert.equal(notesIntent.bodies[0].outline.length, 6, 'Primary body must be the 6-vertex L-shape, not the 4-vertex notes rectangle');
  const notesCand = notesIntent.candidateOutlines?.find((c) => c.rubric?.isNotesLike);
  assert.ok(notesCand, 'Notes rectangle must be flagged isNotesLike in candidateOutlines');
  assert.ok((notesCand.score ?? 1) < (notesIntent.candidateOutlines?.[0]?.score ?? 0), 'Notes panel must score lower than roof body');

  // Verify ignoredRegionsMm excludes the notes panel completely on re-read
  const afterIgnore = await readVectorPdf(notesPdf, {
    ignoredRegionsMm: notesCand.boundsMm ? [notesCand.boundsMm] : []
  });
  assert.equal(
    afterIgnore.candidateOutlines?.some((c) => c.rubric?.isNotesLike),
    false,
    'Ignoring notes boundsMm must exclude the notes box from candidateOutlines'
  );
  console.log('✓ Complex case 1: Notes-heavy panel demoted + region ignore verified');

  // 2. >35% Area Conflict Blocking + Best-Effort Soft-Fail + Override
  const conflictPdf = await buildAreaMismatchConflictPdf();
  const conflictIntent = await readVectorPdf(conflictPdf);
  assert.equal(conflictIntent.confidenceTier, 'blocked', '52 m² vs 289 m² must set confidenceTier = blocked');
  assert.ok(conflictIntent.diagnostics?.areaConflict?.blocked, 'areaConflict.blocked must be true');
  assert.ok(
    conflictIntent.blockers.some((b) => /289\.0 m²/i.test(b) && /52\.0 m²/i.test(b)),
    'Blocker message must cite both printed and extracted areas'
  );
  assert.throws(() => importEnvelopeIntent(conflictIntent), /blockers/i);

  const partialImported = importEnvelopeIntent(conflictIntent, { allowBestEffortPartial: true });
  assert.equal(partialImported.isBestEffortPartial, true, 'Best-effort partial import must succeed');
  assert.ok((partialImported.importWarnings?.length ?? 0) >= 1, 'Best-effort import must attach warnings');

  const overriddenIntent = await readVectorPdf(conflictPdf, { allowAreaMismatchOverride: true });
  assert.deepEqual(overriddenIntent.blockers, [], 'Area mismatch override must unblock intent');
  console.log('✓ Complex case 2: >35% area conflict gate, best-effort partial import, and override verified');

  // 3. Tiny Loop (< 18 m²) Suspect Gate
  const tinyPdf = await buildTinyLoopSuspectPdf();
  const tinyIntent = await readVectorPdf(tinyPdf);
  assert.equal(tinyIntent.diagnostics?.tinyLoopSuspect, true, '6 m² loop against 160 m² roof area must flag tinyLoopSuspect');
  assert.equal(tinyIntent.confidenceTier, 'blocked', 'Tiny suspect loop must block auto-confirm');
  console.log('✓ Complex case 3: Tiny loop suspect detection verified');

  // 4. Ambiguous Multi-Candidate Low Tier + Candidate Pick + Secondary Body Toggle
  const ambigPdf = await buildAmbiguousTwoBodiesPdf();
  const ambigIntent = await readVectorPdf(ambigPdf);
  assert.equal(ambigIntent.confidenceTier, 'low', 'Two similar 120m²/110m² candidates without dims must be confidenceTier = low');
  assert.equal(ambigIntent.diagnostics?.ambiguousCandidates, true);

  const secondCand = ambigIntent.candidateOutlines?.find((c) => !c.isPrimary && c.isSecondaryEligible);
  assert.ok(secondCand, 'Second plausible roof must be marked isSecondaryEligible');

  const pickedIntent = await readVectorPdf(ambigPdf, { selectedCandidateId: secondCand.id });
  assert.notEqual(pickedIntent.confidenceTier, 'low', 'Explicit user candidate pick must resolve low ambiguity');
  assert.ok(
    Math.abs((pickedIntent.bodies[0].areaM2 ?? 0) - secondCand.areaM2) <= 0.5,
    'Picking candidate 2 must make it body-1'
  );

  const twoBodiesIntent = await readVectorPdf(ambigPdf, { includedSecondaryIds: [secondCand.id] });
  assert.equal(twoBodiesIntent.bodies.length, 2, 'Toggling secondary candidate on must emit 2 bodies');
  const twoBodiesModel = importEnvelopeIntent(twoBodiesIntent, { allowBestEffortPartial: true });
  assert.equal(twoBodiesModel.additionalLevels.length, 1, 'Secondary body must map to additionalLevels');
  console.log('✓ Complex case 4: Ambiguous candidates, user pick, and secondary body toggle verified');

  // 5. Broken CAD Pass-2 Near-Loop Stitching (2.8mm gaps)
  const brokenPdf = await buildBrokenCadPass2Pdf();
  const brokenIntent = await readVectorPdf(brokenPdf);
  assert.deepEqual(brokenIntent.blockers, [], '2.8mm broken CAD outline must stitch cleanly via Pass-2');
  assert.ok((brokenIntent.diagnostics?.stitchedGapsCount ?? 0) >= 1, 'Must report stitchedGapsCount >= 1');
  const bXs = brokenIntent.bodies[0].outline.map((p) => p.x);
  const bYs = brokenIntent.bodies[0].outline.map((p) => p.y);
  assert.ok(Math.abs(Math.max(...bXs) - Math.min(...bXs) - 12) <= 0.1);
  assert.ok(Math.abs(Math.max(...bYs) - Math.min(...bYs) - 7) <= 0.1);
  console.log('✓ Complex case 5: Broken CAD Pass-2 near-loop stitching verified');

  // 6. Compound Multi-Ridge T-Junction + Hips + Valleys + Courtyard Hole
  const compoundPdf = await buildCompoundMultiRidgeCourtyardPdf();
  const compoundIntent = await readVectorPdf(compoundPdf);
  assert.deepEqual(compoundIntent.blockers, [], 'Compound multi-ridge courtyard roof must resolve cleanly');
  const skel = compoundIntent.bodies[0].skeleton;
  const ridges = skel.filter((s) => s.type === 'ridge');
  const hips = skel.filter((s) => s.type === 'hip');
  const valleys = skel.filter((s) => s.type === 'valley');
  assert.ok(ridges.length >= 2, `Expected >= 2 ridges (main + shorter wing T-junction), got ${ridges.length}`);
  assert.ok(hips.length >= 4, `Expected >= 4 hips, got ${hips.length}`);
  assert.ok(valleys.length >= 2, `Expected >= 2 concave valleys, got ${valleys.length}`);
  assert.equal(compoundIntent.bodies[0].holes.length, 1, 'Must preserve 1 courtyard void hole');
  console.log('✓ Complex case 6: Compound multi-ridge T-junction, hips, valleys & courtyard hole verified');

  // 7. Client Boundary Check across all Plan Triage modules including triageScoring.ts
  const triageDir = path.resolve(__dirname, '..');
  const stripComments = (src: string) =>
    src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const file of [
    'readVectorPdf.ts',
    'triageScoring.ts',
    'importToApexMap.ts',
    'diagnoseWithGemini.ts',
    'triageDiagnosisShared.ts',
    'PlanTriageModal.tsx',
    'PlanTriageOverlayEditor.tsx'
  ]) {
    const code = stripComments(readFileSync(path.join(triageDir, file), 'utf8'));
    assert.equal(code.includes('@google/genai'), false, `${file} must never import @google/genai`);
  }
  for (const coreFile of ['readVectorPdf.ts', 'triageScoring.ts', 'importToApexMap.ts']) {
    const code = stripComments(readFileSync(path.join(triageDir, coreFile), 'utf8'));
    for (const banned of ['generateSkeletonLines', 'ensureFaces', 'runTakeoffPlaybook']) {
      assert.equal(code.includes(banned), false, `${coreFile} must not reference ${banned}`);
    }
  }
  console.log('✓ Complex case 7: Client boundary & solver isolation verified across all Plan Triage modules');

  console.log('✓ All Plan Triage Complex Roofs tests passed!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
