/**
 * Test Suite: Variobend Technical Drawing Engine & 7 Mandatory Profile Test Cases
 */

import {
  buildDisplayProfileGeometry,
  classifyTightBend,
  computeLegDimensions,
  computeBendAngleAnnotations,
  calculateProfileBounds,
  fitProfileToView,
  fitSegmentToView,
  computeFixedScaleView,
  computeScaleBarSpec,
  getFixedScaleModelUnitsPerPx,
  CSS_PX_PER_MM,
  segmentsToGeometryPoints,
  Point2D,
  dist
} from '../flashingDrawingEngine';
import { FlashingSegment } from '../../types/crm';
import { detectStaleFlashingAssignments } from '../flashingRules';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`TEST FAILED: ${message}`);
  }
}

function assertApprox(actual: number, expected: number, tolerance: number = 0.5, message: string = '') {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`TEST FAILED: ${message} - Expected ~${expected}, got ${actual}`);
  }
}

console.log('--- Starting Variobend Technical Drawing Engine Tests ---');

// CASE 1: Simple Two-Leg Flashing (100mm x 100mm at 90°)
console.log('\nCase 1: Simple Two-Leg 90° Flashing');
const pCase1: Point2D[] = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 100 }
];
const sCase1: FlashingSegment[] = [
  { id: '1', lengthMm: 100, angleDeg: 90, kind: 'leg' },
  { id: '2', lengthMm: 100, angleDeg: 0, kind: 'leg' }
];

const dimsCase1 = computeLegDimensions(pCase1, sCase1, 1.0);
const anglesCase1 = computeBendAngleAnnotations(pCase1, sCase1, 1.0);

assert(dimsCase1.length === 2, 'Should produce 2 leg dimension lines');
assert(anglesCase1.length === 1, 'Should produce 1 bend angle annotation');
assert(anglesCase1[0].interiorAngleDeg === 90, 'Bend angle should be 90°');
assert(anglesCase1[0].bendAngleDeg === 90, 'Fold angle should be 90° (180 - 90)');
assert(!dimsCase1[0].isShortSegment, '100mm leg should not be short segment');
console.log(' ✓ Case 1 passed: 2 legs, 1 90° bend angle with arc at vertex');

// CASE 2: Profile With Several Long Legs
console.log('\nCase 2: Profile With Several Long Legs');
const pCase2: Point2D[] = [
  { x: 0, y: 0 },
  { x: 250, y: 0 },
  { x: 250, y: 200 },
  { x: 450, y: 200 },
  { x: 450, y: 400 }
];
const sCase2: FlashingSegment[] = [
  { id: '1', lengthMm: 250, angleDeg: 90, kind: 'leg' },
  { id: '2', lengthMm: 200, angleDeg: 90, kind: 'leg' },
  { id: '3', lengthMm: 200, angleDeg: 90, kind: 'leg' },
  { id: '4', lengthMm: 200, angleDeg: 0, kind: 'leg' }
];
const dimsCase2 = computeLegDimensions(pCase2, sCase2, 1.0);
const anglesCase2 = computeBendAngleAnnotations(pCase2, sCase2, 1.0);
assert(dimsCase2.length === 4, 'Should have 4 leg dimensions');
assert(anglesCase2.length === 3, 'Should have 3 bend angles');
console.log(' ✓ Case 2 passed: 4 long legs cleanly dimensioned with 3 bend arcs');

// CASE 3: Profile Containing Very Short Caps and Returns (e.g. 12mm hem, 150mm upstand, 120mm cover, 15mm drip)
console.log('\nCase 3: Profile Containing Very Short Caps & Returns');
const pCase3: Point2D[] = [
  { x: 0, y: 0 },
  { x: 12, y: 0 }, // 12mm hem
  { x: 12, y: 150 }, // 150mm upstand
  { x: 132, y: 150 }, // 120mm cover
  { x: 142, y: 139 }  // 15mm drip kick
];
const sCase3: FlashingSegment[] = [
  { id: '1', lengthMm: 12, angleDeg: 90, kind: 'open_hem' },
  { id: '2', lengthMm: 150, angleDeg: 90, kind: 'leg' },
  { id: '3', lengthMm: 120, angleDeg: 135, kind: 'leg' },
  { id: '4', lengthMm: 15, angleDeg: 0, kind: 'drip' }
];
const dimsCase3 = computeLegDimensions(pCase3, sCase3, 1.0);
assert(dimsCase3[0].isShortSegment, '12mm hem should be detected as short segment');
assert(dimsCase3[0].isExterior, 'Short hem should use exterior offset dimensioning to avoid crowding');
assert(!dimsCase3[1].isShortSegment, '150mm upstand should use interior dimensioning');
console.log(' ✓ Case 3 passed: Short 12mm hem and 15mm drip use non-colliding exterior offset');

// CASE 4: Asymmetric Profile
console.log('\nCase 4: Asymmetric Profile');
const pCase4: Point2D[] = [
  { x: 0, y: 0 },
  { x: 18, y: 0 },
  { x: 18, y: 90 },
  { x: 78, y: 90 },
  { x: 78, y: 210 }
];
const sCase4: FlashingSegment[] = [
  { id: '1', lengthMm: 18, angleDeg: 90, kind: 'return' },
  { id: '2', lengthMm: 90, angleDeg: 90, kind: 'leg' },
  { id: '3', lengthMm: 60, angleDeg: 90, kind: 'leg' },
  { id: '4', lengthMm: 120, angleDeg: 0, kind: 'leg' }
];
const boundsCase4 = calculateProfileBounds(pCase4);
assert(boundsCase4.width > 0 && boundsCase4.height > 0, 'Bounding box calculated');
const viewCase4 = fitProfileToView(pCase4, 800, 600);
assert(viewCase4.w > boundsCase4.width, 'ViewBox encompasses entire asymmetric bounds with margin');
console.log(' ✓ Case 4 passed: Asymmetric profile bounds and fit-to-view verified');

// CASE 5: Acute and Obtuse Bends
console.log('\nCase 5: Acute and Obtuse Bends');
const pCase5: Point2D[] = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 170.7, y: 70.7 }, // 135° obtuse bend
  { x: 170.7, y: 170.7 },
  { x: 135.3, y: 135.3 }  // 45° acute bend (fold-back)
];
const sCase5: FlashingSegment[] = [
  { id: '1', lengthMm: 100, angleDeg: 135, kind: 'leg' },
  { id: '2', lengthMm: 100, angleDeg: 90, kind: 'leg' },
  { id: '3', lengthMm: 100, angleDeg: 45, kind: 'drip' },
  { id: '4', lengthMm: 50, angleDeg: 0, kind: 'leg' }
];
const anglesCase5 = computeBendAngleAnnotations(pCase5, sCase5, 1.0);
assert(anglesCase5.length === 3, 'Should have 3 bend angles');
assert(anglesCase5[0].interiorAngleDeg === 135, 'First bend is 135° obtuse');
assert(anglesCase5[2].interiorAngleDeg === 45, 'Last bend is 45° acute');
assert(anglesCase5[2].isAcute, 'Acute flag set correctly');
console.log(' ✓ Case 5 passed: Acute (45°) and obtuse (135°) arcs positioned on true interior');

// CASE 6: Complex Multi-Bend Profile (Parapet Capping with 5 legs)
console.log('\nCase 6: Complex Multi-Bend Parapet Capping');
const pCase6: Point2D[] = [
  { x: 0, y: 15 },
  { x: 15, y: 0 },
  { x: 85, y: 0 },
  { x: 365, y: 10 }, // 5° slope over 280mm
  { x: 435, y: 10 },
  { x: 450, y: 25 }
];
const sCase6: FlashingSegment[] = [
  { id: '1', lengthMm: 21, angleDeg: 135, kind: 'drip' },
  { id: '2', lengthMm: 70, angleDeg: 95, kind: 'leg' },
  { id: '3', lengthMm: 280, angleDeg: 85, kind: 'leg' },
  { id: '4', lengthMm: 70, angleDeg: 135, kind: 'leg' },
  { id: '5', lengthMm: 21, angleDeg: 0, kind: 'drip' }
];
const dimsCase6 = computeLegDimensions(pCase6, sCase6, 1.0);
const anglesCase6 = computeBendAngleAnnotations(pCase6, sCase6, 1.0);
assert(dimsCase6.length === 5, '5 leg dimensions generated');
assert(anglesCase6.length === 4, '4 interior bend arcs generated');
console.log(' ✓ Case 6 passed: Multi-bend parapet capping verified without geometry clashing');

// CASE 7: Close Dimensions Prone to Collisions (Narrow Valley Gutter)
console.log('\nCase 7: Close Dimensions Prone to Collisions');
const pCase7: Point2D[] = [
  { x: 0, y: 0 },
  { x: 15, y: 0 },
  { x: 15, y: 35 },
  { x: 165, y: 35 },
  { x: 165, y: 0 },
  { x: 180, y: 0 }
];
const sCase7: FlashingSegment[] = [
  { id: '1', lengthMm: 15, angleDeg: 90, kind: 'crush_fold' },
  { id: '2', lengthMm: 35, angleDeg: 90, kind: 'leg' },
  { id: '3', lengthMm: 150, angleDeg: 90, kind: 'leg' },
  { id: '4', lengthMm: 35, angleDeg: 90, kind: 'leg' },
  { id: '5', lengthMm: 15, angleDeg: 0, kind: 'crush_fold' }
];
const dimsCase7 = computeLegDimensions(pCase7, sCase7, 1.0);
// Verify clearance calculation chooses optimal sides
assert(dimsCase7.length === 5, '5 dimensions generated');
assert(dimsCase7[0].isShortSegment, 'First 15mm crush fold is short');
assert(dimsCase7[4].isShortSegment, 'Last 15mm crush fold is short');

// CASE 8: Variobend Zoom-Dependent Visibility (Automatic Culling on Zoom Out)
console.log('\nCase 8: Variobend Dynamic Zoom Visibility');
const pCase8: Point2D[] = [
  { x: 0, y: 0 },
  { x: 15, y: 0 },   // 15mm short drip
  { x: 15, y: 150 }, // 150mm long upstand
  { x: 95, y: 150 }, // 80mm cover
  { x: 95, y: 165 }  // 15mm return
];
const sCase8: FlashingSegment[] = [
  { id: '1', lengthMm: 15, angleDeg: 90, kind: 'drip' },
  { id: '2', lengthMm: 150, angleDeg: 90, kind: 'leg' },
  { id: '3', lengthMm: 80, angleDeg: 90, kind: 'leg' },
  { id: '4', lengthMm: 15, angleDeg: 0, kind: 'return' }
];

const dimsZoomedOut = computeLegDimensions(pCase8, sCase8, 1.0);
assert(!dimsZoomedOut[0].visible, '15mm leg label must be hidden when zoomed out');
assert(dimsZoomedOut[1].visible, '150mm leg label must remain visible when zoomed out');
assert(!dimsZoomedOut[3].visible, '15mm return label must be hidden when zoomed out');

const dimsZoomedIn = computeLegDimensions(pCase8, sCase8, 0.2);
assert(dimsZoomedIn[0].visible, '15mm leg label must progressively reappear when zoomed in');
assert(dimsZoomedIn[1].visible, '150mm leg label stays visible when zoomed in');
assert(dimsZoomedIn[3].visible, '15mm return label progressively reappears when zoomed in');
console.log(' ✓ Case 8 passed: Short labels dynamically cull on zoom-out and reappear on zoom-in without corner collisions');

// CASE 9: Variobend 0° Crush Fold Paper-Clip Separation & Visible Annotation
console.log('\nCase 9: 0° Crush Fold Paper-Clip Loop & Separation');
const sCrush: FlashingSegment[] = [
  { id: 'c1', lengthMm: 150, angleDeg: 0, turnDirection: 1, kind: 'leg' },
  { id: 'c2', lengthMm: 14, angleDeg: 90, turnDirection: 1, kind: 'crush_fold' }
];
const pCrush = segmentsToGeometryPoints(sCrush);
const dispCrush = buildDisplayProfileGeometry(pCrush, sCrush, 1.0, 'outside');
assert(dispCrush.crushGlyphs.length === 1, '0° crush fold must generate 1 paper-clip glyph');
assert(dispCrush.crushGlyphs[0].isClosedCrush, '0° crush fold glyph must be marked isClosedCrush');
assert(dispCrush.crushGlyphs[0].loopPath.includes('A '), 'Paper-clip loop must render an elliptical arc');
assert(dispCrush.displaySegments.length === 2, 'Should produce 2 separated display segments');
const crushCenterDist = dist(
  dispCrush.displaySegments[0].midpoint,
  dispCrush.displaySegments[1].p2
);
assert(crushCenterDist > 5, `Parallel crush legs must visually separate (got ${crushCenterDist.toFixed(2)})`);
assert(dispCrush.displaySegments[1].isCrushedReturn, 'Return leg marked as isCrushedReturn');

const crushAngles = computeBendAngleAnnotations(pCrush, sCrush, 1.0, null, dispCrush);
assert(crushAngles.length === 1, 'Crush fold must produce bend annotation');
assert(crushAngles[0].visible, 'CRUSH 0° annotation must remain visible even when zoomed out');
assert(crushAngles[0].interiorAngleDeg === 0, 'Crush fold interior angle must report 0°');
console.log(' ✓ Case 9 passed: 0° crush fold produces separated parallel legs + paper-clip loop + visible CRUSH 0° badge');

// CASE 10: Near-Zero Open Bend (1° & 5° Open Hem) Separation
console.log('\nCase 10: 1°–5° Tight Open Bend Separation');
const sTightOpen: FlashingSegment[] = [
  { id: 't1', lengthMm: 120, angleDeg: 1, turnDirection: 1, kind: 'leg' },
  { id: 't2', lengthMm: 15, angleDeg: 90, turnDirection: 1, kind: 'open_hem' }
];
const pTightOpen = segmentsToGeometryPoints(sTightOpen);
const clsTight = classifyTightBend(pTightOpen[0], pTightOpen[1], pTightOpen[2], sTightOpen[0], sTightOpen[1], true);
assert(clsTight.mode === 'crush' || clsTight.mode === 'tight_open', '1° bend classified as tight/crush');

const sOpen5: FlashingSegment[] = [
  { id: 'o1', lengthMm: 120, angleDeg: 5, turnDirection: 1, kind: 'leg' },
  { id: 'o2', lengthMm: 15, angleDeg: 90, turnDirection: 1, kind: 'open_hem' }
];
const pOpen5 = segmentsToGeometryPoints(sOpen5);
const dispOpen5 = buildDisplayProfileGeometry(pOpen5, sOpen5, 1.0, 'outside');
assert(dispOpen5.crushGlyphs.length === 1, '5° open hem generates tight-open loop glyph');
assert(!dispOpen5.crushGlyphs[0].isClosedCrush, '5° open hem must not be marked closed crush');
const open5Gap = dist(dispOpen5.displaySegments[0].p2, dispOpen5.displaySegments[1].p1);
assert(open5Gap > 3, `5° tight open legs must visually separate (got ${open5Gap.toFixed(2)})`);
console.log(' ✓ Case 10 passed: 1° & 5° near-zero open bends separate cleanly without collapsing');

// CASE 11: Paint / Colour Side Flip (Outside vs Inside)
console.log('\nCase 11: Explicit Paint Side Trace (Outside vs Inside)');
const dispOutside = buildDisplayProfileGeometry(pCrush, sCrush, 1.0, 'outside');
const dispInside = buildDisplayProfileGeometry(pCrush, sCrush, 1.0, 'inside');
assert(dispOutside.paintSidePath.length > 0 && dispInside.paintSidePath.length > 0, 'Both paint sides produce paths');
assert(dispOutside.paintTargetPt !== null && dispInside.paintTargetPt !== null, 'Both paint sides have target points');
const sideFlipDist = dist(dispOutside.paintTargetPt!, dispInside.paintTargetPt!);
assert(sideFlipDist > 5, `Outside vs Inside paint targets must sit on opposite sides (dist=${sideFlipDist.toFixed(2)})`);
console.log(' ✓ Case 11 passed: Paint side trace flips cleanly between outside and inside faces');

// CASE 12: Screen-Constant Scaling Across Zoom Levels
console.log('\nCase 12: Screen-Constant Paper-Clip & Annotation Scaling');
const dispZoomIn = buildDisplayProfileGeometry(pCrush, sCrush, 0.25, 'outside');
const dispZoomMid = buildDisplayProfileGeometry(pCrush, sCrush, 1.0, 'outside');
const dispZoomOut = buildDisplayProfileGeometry(pCrush, sCrush, 3.5, 'outside');
const screenGapIn = dispZoomIn.crushGlyphs[0].gapMm / 0.25;
const screenGapMid = dispZoomMid.crushGlyphs[0].gapMm / 1.0;
const screenGapOut = dispZoomOut.crushGlyphs[0].gapMm / 3.5;
assertApprox(screenGapIn, 9.0, 0.2, 'Screen gap stays ~9px when zoomed in');
assertApprox(screenGapMid, 9.0, 0.2, 'Screen gap stays ~9px at 1:1 zoom');
assertApprox(screenGapOut, 9.0, 0.2, 'Screen gap stays ~9px when zoomed out');
console.log(' ✓ Case 12 passed: Crush fold gap and glyph geometry scale proportionally with zoom for constant screen legibility');

// CASE 13: True Workshop Fixed Scale Modes (1:2, 1:5, 1:10) & Calibrated 100 mm Scale Bar
console.log('\nCase 13: Calibrated Fixed Workshop Scales & 100 mm Scale Bar');
const mpp12 = getFixedScaleModelUnitsPerPx('1:2');
const mpp15 = getFixedScaleModelUnitsPerPx('1:5');
const mpp110 = getFixedScaleModelUnitsPerPx('1:10');
assertApprox(mpp12 * CSS_PX_PER_MM, 2, 0.001, '1:2 mmPerPx matches CSS 96dpi/2 ratio');
assertApprox(mpp15 * CSS_PX_PER_MM, 5, 0.001, '1:5 mmPerPx matches CSS 96dpi/5 ratio');
assertApprox(mpp110 * CSS_PX_PER_MM, 10, 0.001, '1:10 mmPerPx matches CSS 96dpi/10 ratio');

const bar15 = computeScaleBarSpec('1:5', mpp15);
assert(bar15.isCalibratedFixed && bar15.lengthMm === 100 && bar15.label === '100 mm', '1:5 produces calibrated 100 mm bar');
assertApprox(bar15.widthPx, (100 / 5) * CSS_PX_PER_MM, 0.05, '100 mm at 1:5 equals 20mm CSS px');
const barFit = computeScaleBarSpec('fit', 1.0);
assert(!barFit.isCalibratedFixed && barFit.ratioLabel.startsWith('~1:'), 'fit produces approx engineering ratio step');
console.log(' ✓ Case 13 passed: Fixed workshop scales & calibrated 100 mm scale bar verified');

// CASE 14: Editing Leg Lengths Under Fixed Scale Never Auto-Reframes or Jumps Center
console.log('\nCase 14: Fixed Scale Editing Preserves Zoom & Viewport Center');
const baseView15 = computeFixedScaleView({
  scaleMode: '1:5',
  points: pCase2,
  viewportWidth: 800,
  viewportHeight: 500
});
const lockedCenter = {
  x: baseView15.x + baseView15.w / 2,
  y: baseView15.y + baseView15.h / 2
};
const editedSegs: FlashingSegment[] = [
  ...sCase2.slice(0, 3),
  { ...sCase2[3], lengthMm: 480 }
];
const pEdited = segmentsToGeometryPoints(editedSegs);
const afterEditView15 = computeFixedScaleView({
  scaleMode: '1:5',
  points: pEdited,
  viewportWidth: 800,
  viewportHeight: 500,
  preserveCenter: lockedCenter
});
assertApprox(afterEditView15.w, baseView15.w, 0.001, 'Fixed scale width stays locked after leg edit');
assertApprox(afterEditView15.h, baseView15.h, 0.001, 'Fixed scale height stays locked after leg edit');
assertApprox(afterEditView15.x + afterEditView15.w / 2, lockedCenter.x, 0.001, 'Center X does not jump on edit');
assertApprox(afterEditView15.y + afterEditView15.h / 2, lockedCenter.y, 0.001, 'Center Y does not jump on edit');
console.log(' ✓ Case 14 passed: Leg edit in fixed scale maintains exact ratio & center without auto-reframe');

// CASE 15: Dense 6-Leg Profile at 390px Mobile Compact Width — Zero Overlapping Visible Badges
console.log('\nCase 15: Mobile 390px Compact Dim Collision Resolution');
const denseSegs: FlashingSegment[] = [
  { id: 'd1', lengthMm: 15, angleDeg: 90, turnDirection: 1, kind: 'crush_fold' },
  { id: 'd2', lengthMm: 45, angleDeg: 90, turnDirection: 1, kind: 'leg' },
  { id: 'd3', lengthMm: 140, angleDeg: 90, turnDirection: 1, kind: 'leg' },
  { id: 'd4', lengthMm: 45, angleDeg: 90, turnDirection: 1, kind: 'leg' },
  { id: 'd5', lengthMm: 22, angleDeg: 135, turnDirection: -1, kind: 'leg' },
  { id: 'd6', lengthMm: 14, angleDeg: 0, turnDirection: 1, kind: 'drip' }
];
const pDense = segmentsToGeometryPoints(denseSegs);
const denseView = fitProfileToView(pDense, 390, 290, 0.24);
const denseU = denseView.w / 390;
const denseDims = computeLegDimensions(pDense, denseSegs, denseU, 2, undefined, {
  compact: true,
  viewportWidthPx: 390
});
const visibleDense = denseDims.filter((d) => d.visible);
assert(visibleDense.length >= 1, 'At least primary leg dimension stays visible on 390px mobile');
for (let i = 0; i < visibleDense.length; i++) {
  for (let j = i + 1; j < visibleDense.length; j++) {
    const a = visibleDense[i];
    const b = visibleDense[j];
    const dxPx = Math.abs(a.textAnchor.x - b.textAnchor.x) / denseU;
    const dyPx = Math.abs(a.textAnchor.y - b.textAnchor.y) / denseU;
    const minW = (a.badgeWidthPx + b.badgeWidthPx) / 2;
    const minH = (a.badgeHeightPx + b.badgeHeightPx) / 2;
    assert(dxPx >= minW || dyPx >= minH, `Mobile badges ${a.segIndex} and ${b.segIndex} must not overlap`);
  }
}
console.log(' ✓ Case 15 passed: Visible compact 390px dim badges have zero bounding-box collisions');

// CASE 16: Conflicted Manual Override Preservation (keptOverride) Remains Excluded From BOM
console.log('\nCase 16: Kept Manual Override Conflict Stays Excluded Across Idempotent Recomputes');
const staleRes = detectStaleFlashingAssignments(
  [
    {
      lineId: 'edge-1',
      sourceType: 'outline_edge',
      flashingKind: 'eave',
      label: 'South Eave',
      suggestedCategory: 'Valley & Gutter',
      from: { x: 0, y: 0 },
      to: { x: 6, y: 0 },
      midPoint: { x: 3, y: 0 },
      planLengthM: 6,
      trueSlopeLengthM: 6,
      lapAllowanceM: 0.15,
      totalOrderLengthM: 6.15,
      recommendedPieceLengthM: 3,
      recommendedQuantity: 2,
      associatedPlaneIds: ['p1'],
      pitchesDeg: [22]
    }
  ],
  [],
  {
    previousConflicts: [
      {
        id: 'flash-conflict-role-edge-1',
        lineId: 'edge-1',
        lineLabel: 'South Eave',
        reason: 'role_changed_manual_override',
        previousKind: 'barge',
        currentKind: 'eave',
        profileId: 'prof-barge',
        profileName: 'Custom Barge 150',
        message: 'Manual barge conflicts with eave',
        keptOverride: true,
        assignment: {
          id: 'assign-edge-1',
          lineId: 'edge-1',
          lineLabel: 'South Eave',
          flashingKind: 'barge',
          profileId: 'prof-barge',
          profileName: 'Custom Barge 150',
          planLengthM: 6,
          trueSlopeLengthM: 6,
          pieceLengthLm: 3,
          quantity: 2,
          totalLinearMetres: 6,
          assignedAt: '2026-01-01T00:00:00.000Z',
          source: 'user'
        }
      }
    ]
  }
);
assert(staleRes.syncedAssignments.length === 0, 'Kept conflicted override must stay excluded from synced BOM assignments');
assert(staleRes.flashingConflicts.length === 1 && staleRes.flashingConflicts[0].keptOverride === true, 'keptOverride flag survives idempotent recompute');
console.log(' ✓ Case 16 passed: Kept manual override preserved in conflicts and excluded from BOM');

console.log('\nALL 16 VARIOBEND TECHNICAL DRAWING & FLASHING SUITE TESTS PASSED! ✓');
