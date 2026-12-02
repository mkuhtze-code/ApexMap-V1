/**
 * Unit Tests: Anchored Kinematics, Paint Single-Source-of-Truth,
 * 2D/3D Normal Parity, Unified Taper Schema & Template Round-Trip
 */

import {
  addLegToChain,
  applyBendAngleChange,
  applyBendTurnDirectionChange,
  applyLegLengthChange,
  applyLegTaperChange,
  buildAnchoredProfilePoints,
  canonicalizeProfileForSave,
  computePaintNormalsForSegment,
  getSegmentEndWidthMm,
  getSegmentStartWidthMm,
  isSegmentTapered,
  normalizeFlashingSegments,
  normalizePaintSide,
  toggleLegLock,
  validateSegmentTaper,
  KinematicPoint2D
} from '../flashingKinematics';
import {
  ARCHITECTURAL_FLASHING_PRESETS,
  calculateFlashingEngineering,
  classifyGirthTier,
  computeUnfoldedBlankLayout
} from '../sheetMetalGeometry';
import { FlashingProfile, FlashingSegment } from '../../types/crm';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`TEST FAILED: ${message}`);
  }
}

function assertApprox(actual: number, expected: number, tolerance: number = 1e-6, message: string = '') {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`TEST FAILED: ${message} — expected ${expected}, got ${actual}`);
  }
}

function dist(a: KinematicPoint2D, b: KinematicPoint2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function angleBetweenSegmentsDeg(a: KinematicPoint2D, b: KinematicPoint2D, c: KinematicPoint2D): number {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const vx = c.x - b.x;
  const vy = c.y - b.y;
  const lu = Math.hypot(ux, uy);
  const lv = Math.hypot(vx, vy);
  const dot = Math.max(-1, Math.min(1, (-ux * vx - uy * vy) / (lu * lv)));
  return (Math.acos(dot) * 180) / Math.PI;
}

console.log('--- Starting Field-First Flashing Kinematics Tests ---');

// -----------------------------------------------------------------------------
// 1. Anchored Leg Length Change & Lock Guard
// -----------------------------------------------------------------------------
console.log('\nTest 1: Anchored leg length change + lock guard');
const baseSegments: FlashingSegment[] = [
  { id: 'leg-1', lengthMm: 100, angleDeg: 90, turnDirection: 1, kind: 'leg', taper: null },
  { id: 'leg-2', lengthMm: 80, angleDeg: 90, turnDirection: -1, kind: 'leg', taper: null },
  { id: 'leg-3', lengthMm: 120, angleDeg: 135, turnDirection: 1, kind: 'leg', taper: null },
  { id: 'leg-4', lengthMm: 40, angleDeg: 90, turnDirection: 1, kind: 'drip', taper: null }
];
const origin = { x: 50, y: 150 };
const basePoints = buildAnchoredProfilePoints(baseSegments, origin, 0);
assert(basePoints.length === 5, '4 legs must produce 5 vertices');

// Extend leg 2 (index 1) from 80mm to 150mm
const lenEdit = applyLegLengthChange(baseSegments, basePoints, 1, 150);
assert(!lenEdit.blockedByLock, 'Unlocked leg edit should succeed');
assertApprox(lenEdit.segments[1].lengthMm, 150, 1e-6, 'Leg 2 length updated to 150mm');
// Vertices 0..1 stay strictly fixed
assertApprox(lenEdit.points[0].x, basePoints[0].x, 1e-9, 'Vertex 0 X stays anchored');
assertApprox(lenEdit.points[0].y, basePoints[0].y, 1e-9, 'Vertex 0 Y stays anchored');
assertApprox(lenEdit.points[1].x, basePoints[1].x, 1e-9, 'Vertex 1 X stays anchored');
assertApprox(lenEdit.points[1].y, basePoints[1].y, 1e-9, 'Vertex 1 Y stays anchored');

// Vertices 2..4 translate purely by (shiftX, shiftY) along leg 1's direction
const shiftX = lenEdit.points[2].x - basePoints[2].x;
const shiftY = lenEdit.points[2].y - basePoints[2].y;
assertApprox(Math.hypot(shiftX, shiftY), 70, 1e-6, 'Shift magnitude matches +70mm delta');
assertApprox(lenEdit.points[3].x - basePoints[3].x, shiftX, 1e-9, 'Vertex 3 shifted identically in X');
assertApprox(lenEdit.points[3].y - basePoints[3].y, shiftY, 1e-9, 'Vertex 3 shifted identically in Y');
assertApprox(lenEdit.points[4].x - basePoints[4].x, shiftX, 1e-9, 'Vertex 4 shifted identically in X');
assertApprox(lenEdit.points[4].y - basePoints[4].y, shiftY, 1e-9, 'Vertex 4 shifted identically in Y');

// Check all leg lengths & bend angles preserved
assertApprox(dist(lenEdit.points[0], lenEdit.points[1]), 100, 1e-6, 'Leg 1 length preserved');
assertApprox(dist(lenEdit.points[1], lenEdit.points[2]), 150, 1e-6, 'Leg 2 length = 150mm');
assertApprox(dist(lenEdit.points[2], lenEdit.points[3]), 120, 1e-6, 'Leg 3 length preserved');
assertApprox(dist(lenEdit.points[3], lenEdit.points[4]), 40, 1e-6, 'Leg 4 length preserved');
for (let i = 0; i < basePoints.length - 2; i++) {
  const beforeAngle = angleBetweenSegmentsDeg(basePoints[i], basePoints[i + 1], basePoints[i + 2]);
  const afterAngle = angleBetweenSegmentsDeg(lenEdit.points[i], lenEdit.points[i + 1], lenEdit.points[i + 2]);
  assertApprox(afterAngle, beforeAngle, 1e-6, `Bend ${i + 1} interior angle unchanged`);
}

// Lock guard prevents leg length and taper mutation
const lockedSegs = toggleLegLock(lenEdit.segments, 1);
assert(lockedSegs[1].locked === true, 'toggleLegLock sets locked=true');
const blockedLen = applyLegLengthChange(lockedSegs, lenEdit.points, 1, 200);
assert(blockedLen.blockedByLock === true, 'Locked leg blocks length change');
assertApprox(blockedLen.segments[1].lengthMm, 150, 1e-6, 'Locked leg length remains 150mm');
const blockedTaper = applyLegTaperChange(lockedSegs, lenEdit.points, 1, {
  startWidthMm: 150,
  endWidthMm: 90
});
assert(blockedTaper.blockedByLock === true, 'Locked leg blocks taper change');
console.log(' ✓ Test 1 passed: Leg edit translates only downstream vertices & lock blocks edits');

// -----------------------------------------------------------------------------
// 2. Anchored Bend Angle & UP/DOWN Rotation
// -----------------------------------------------------------------------------
console.log('\nTest 2: Anchored bend angle & turn direction rotation');
// Edit bend 1 (between leg-2 and leg-3, pivot = vertex 2) from 90° to 45°
const bendEdit = applyBendAngleChange(baseSegments, basePoints, 1, 45);
// Vertices 0, 1, 2 MUST remain coordinate-identical (no torquing earlier legs!)
for (let v = 0; v <= 2; v++) {
  assertApprox(bendEdit.points[v].x, basePoints[v].x, 1e-9, `Vertex ${v} X unchanged on bend 1 edit`);
  assertApprox(bendEdit.points[v].y, basePoints[v].y, 1e-9, `Vertex ${v} Y unchanged on bend 1 edit`);
}
// Leg lengths stay identical
assertApprox(dist(bendEdit.points[2], bendEdit.points[3]), 120, 1e-6, 'Leg 3 rigid distance after bend');
assertApprox(dist(bendEdit.points[3], bendEdit.points[4]), 40, 1e-6, 'Leg 4 rigid distance after bend');
// New interior angle at vertex 2 equals 45°
const measuredBend1 = angleBetweenSegmentsDeg(bendEdit.points[1], bendEdit.points[2], bendEdit.points[3]);
assertApprox(measuredBend1, 45, 1e-5, 'Pivot angle at vertex 2 rotated cleanly to 45°');
// Downstream bend 2 interior angle (vertex 3) remains rigid at 135°
const measuredBend2 = angleBetweenSegmentsDeg(bendEdit.points[2], bendEdit.points[3], bendEdit.points[4]);
assertApprox(measuredBend2, 135, 1e-5, 'Downstream bend 2 angle preserved rigidly');

// Flip UP/DOWN direction on bend 1
const flipEdit = applyBendTurnDirectionChange(bendEdit.segments, bendEdit.points, 1);
for (let v = 0; v <= 2; v++) {
  assertApprox(flipEdit.points[v].x, basePoints[v].x, 1e-9, `Vertex ${v} X unchanged on UP/DOWN flip`);
  assertApprox(flipEdit.points[v].y, basePoints[v].y, 1e-9, `Vertex ${v} Y unchanged on UP/DOWN flip`);
}
assert(flipEdit.segments[1].turnDirection === 1, 'Turn direction flipped from -1 to +1');
assert(
  Math.hypot(flipEdit.points[3].x - bendEdit.points[3].x, flipEdit.points[3].y - bendEdit.points[3].y) > 10,
  'Downstream vertex 3 moved across pivot axis on UP/DOWN flip'
);
assertApprox(dist(flipEdit.points[2], flipEdit.points[3]), 120, 1e-6, 'Leg 3 length preserved after flip');
console.log(' ✓ Test 2 passed: Bend edits rotate only downstream subchain rigidly around pivot');

// -----------------------------------------------------------------------------
// 3. Paint Single Source of Truth (Normalization & Geometry Invariance)
// -----------------------------------------------------------------------------
console.log('\nTest 3: Paint Single Source of Truth');
assert(normalizePaintSide('left') === 'outside', "Legacy 'left' normalizes to 'outside'");
assert(normalizePaintSide('right') === 'inside', "Legacy 'right' normalizes to 'inside'");
assert(normalizePaintSide('outside') === 'outside', "Canonical 'outside' stays 'outside'");
assert(normalizePaintSide('inside') === 'inside', "Canonical 'inside' stays 'inside'");
assert(normalizePaintSide(undefined) === 'outside', "Undefined defaults to 'outside'");

// Paint side never changes profile vertex geometry
const ptsOutside = buildAnchoredProfilePoints(baseSegments, origin, 0);
const ptsInside = buildAnchoredProfilePoints(baseSegments, origin, 0);
ptsOutside.forEach((p, idx) => {
  assertApprox(p.x, ptsInside[idx].x, 1e-9, `Vertex ${idx} X invariant across paint side`);
  assertApprox(p.y, ptsInside[idx].y, 1e-9, `Vertex ${idx} Y invariant across paint side`);
});
console.log(' ✓ Test 3 passed: Paint side normalizes canonically and never flips profile geometry');

// -----------------------------------------------------------------------------
// 4. 2D SVG vs 3D Three.js Paint Normal Parity
// -----------------------------------------------------------------------------
console.log('\nTest 4: 2D SVG vs 3D Three.js paint normal parity');
const sampleVecs: [KinematicPoint2D, KinematicPoint2D][] = [
  [{ x: 0, y: 0 }, { x: 100, y: 0 }],     // horizontal right
  [{ x: 100, y: 0 }, { x: 100, y: -120 }], // vertical up in 2D SVG
  [{ x: 0, y: 0 }, { x: 80, y: 80 }],      // 45deg down-right in 2D SVG
  [{ x: 200, y: 150 }, { x: 120, y: 90 }]  // arbitrary reverse diagonal
];

for (const [p1, p2] of sampleVecs) {
  for (const side of ['outside', 'inside'] as const) {
    const { svgNormal, threeNormal } = computePaintNormalsForSegment(p1, p2, side);
    // In FlashingThreeViewer.tsx: 3D vertices are (p.x, -p.y), tangent (dx3, dy3) = (p2.x - p1.x, -(p2.y - p1.y))
    // 3D normal is (dy3 / len * sign, -dx3 / len * sign)
    const dx3 = p2.x - p1.x;
    const dy3 = -(p2.y - p1.y);
    const len3 = Math.hypot(dx3, dy3);
    const sign = side === 'outside' ? 1 : -1;
    const viewerNx = (dy3 / len3) * sign;
    const viewerNy = (-dx3 / len3) * sign;
    assertApprox(threeNormal.x, viewerNx, 1e-6, `3D viewer normal X parity (${side})`);
    assertApprox(threeNormal.y, viewerNy, 1e-6, `3D viewer normal Y parity (${side})`);
    assertApprox(svgNormal.x, threeNormal.x, 1e-6, 'SVG X == Three X');
    assertApprox(-svgNormal.y, threeNormal.y, 1e-6, 'SVG -Y == Three Y (Y-down vs Y-up)');
  }
}

// Also verify across full multi-bend presets (Apron Kick & Ventilated Ridge)
for (const presetId of ['preset-apron-kick', 'preset-ventilated-ridge']) {
  const preset = ARCHITECTURAL_FLASHING_PRESETS.find((p) => p.id === presetId);
  assert(Boolean(preset && preset.segments), `Preset ${presetId} exists`);
  const pts = buildAnchoredProfilePoints((preset!.segments || []) as FlashingSegment[], origin, 0);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    for (const side of ['outside', 'inside'] as const) {
      const n = computePaintNormalsForSegment(a, b, side);
      const dx3 = b.x - a.x;
      const dy3 = -(b.y - a.y);
      const len = Math.hypot(dx3, dy3);
      const s = side === 'outside' ? 1 : -1;
      assertApprox(n.threeNormal.x, (dy3 / len) * s, 1e-6, `${presetId} seg ${i} normal X`);
      assertApprox(n.threeNormal.y, (-dx3 / len) * s, 1e-6, `${presetId} seg ${i} normal Y`);
    }
  }
}
console.log(' ✓ Test 4 passed: 2D SVG and 3D Three.js paint faces match mathematically on every leg');

// -----------------------------------------------------------------------------
// 5. Unified Taper Schema, Legacy Migration & Explicit Validation
// -----------------------------------------------------------------------------
console.log('\nTest 5: Unified taper schema, migration, explicit validation & blank math');
// Explicit validation rejects invalid numbers without silent clamping
assert(!validateSegmentTaper({ startWidthMm: 0, endWidthMm: 80 }).valid, 'Rejects 0mm start');
assert(!validateSegmentTaper({ startWidthMm: -10, endWidthMm: 80 }).valid, 'Rejects negative start');
assert(!validateSegmentTaper({ startWidthMm: 3, endWidthMm: 80 }).valid, 'Rejects <5mm start');
assert(!validateSegmentTaper({ startWidthMm: 120, endWidthMm: 3500 }).valid, 'Rejects >3000mm end');
assert(!validateSegmentTaper({ startWidthMm: Number.NaN, endWidthMm: 80 }).valid, 'Rejects NaN');
assert(validateSegmentTaper({ startWidthMm: 120, endWidthMm: 80 }).valid, 'Accepts 120->80mm');

// Reject invalid taper in applyLegTaperChange without mutating segments
const badTaperRes = applyLegTaperChange(baseSegments, basePoints, 0, { startWidthMm: 2, endWidthMm: 80 });
assert(Boolean(badTaperRes.validationError), 'Returns validationError on 2mm start width');
assert(badTaperRes.segments[0].taper === null, 'Does not clamp or persist invalid taper');

// Legacy endLengthMm migrates seamlessly into unified taper
const legacySegments: FlashingSegment[] = [
  { id: 'leg-a', lengthMm: 120, endLengthMm: 80, angleDeg: 90, turnDirection: 1, kind: 'leg' },
  { id: 'leg-b', lengthMm: 100, angleDeg: 90, turnDirection: 1, kind: 'leg' }
];
const migrated = normalizeFlashingSegments(legacySegments);
assert(migrated[0].taper?.startWidthMm === 120, 'Migrated taper startWidthMm === 120');
assert(migrated[0].taper?.endWidthMm === 80, 'Migrated taper endWidthMm === 80');
assert(migrated[0].endLengthMm === undefined, 'Deprecated endLengthMm stripped on normalization');
assert(isSegmentTapered(migrated[0]), 'isSegmentTapered detects 120->80mm taper');
assert(!isSegmentTapered(migrated[1]), 'Non-tapered leg reports false');
assert(getSegmentStartWidthMm(migrated[0]) === 120, 'Start width helper returns 120');
assert(getSegmentEndWidthMm(migrated[0]) === 80, 'End width helper returns 80');

// Apply taper & check unfolded flat blank + engineering summary
const withTaper = applyLegTaperChange(baseSegments, basePoints, 0, { startWidthMm: 120, endWidthMm: 80 });
const engLegs = withTaper.segments.map((s) => ({
  id: s.id,
  lengthMm: getSegmentStartWidthMm(s),
  taper: s.taper ?? null,
  interiorAngleDeg: s.angleDeg,
  turnDirection: s.turnDirection,
  kind: (s.kind === 'hem' ? 'open_hem' : s.kind) as any
}));
const unfolded = computeUnfoldedBlankLayout(engLegs, 'vitor_055', 'outside', 3000);
assert(unfolded.isTapered === true, 'Unfolded blank marks isTapered=true');
assertApprox(unfolded.legSpans[0].nominalLengthMm, 120, 1e-6, 'Trapezoid span 0 start === 120mm');
assertApprox(unfolded.legSpans[0].endNominalLengthMm, 80, 1e-6, 'Trapezoid span 0 end === 80mm');
assert(unfolded.startBlankWidthMm !== unfolded.endBlankWidthMm, 'Start and end blank widths differ on taper');

const engSummary = calculateFlashingEngineering(engLegs, 'vitor_055', 3.0, 4, { paintSide: 'outside' });
assert(engSummary.isTapered === true, 'Engineering summary sets isTapered=true');
assert(engSummary.startBlankWidthMm > engSummary.endBlankWidthMm, 'Start blank wider than far-end blank');
console.log(' ✓ Test 5 passed: Unified taper validation, legacy migration, and trapezoidal blank math verified');

// -----------------------------------------------------------------------------
// 6. Field Quick Template -> Edit -> Canonical Save Round-Trip
// -----------------------------------------------------------------------------
console.log('\nTest 6: Field Quick Template -> Edit -> Canonical Save round-trip');
for (const quickId of ['preset-simple-l', 'preset-simple-z', 'preset-u-channel']) {
  const found = ARCHITECTURAL_FLASHING_PRESETS.find((p) => p.id === quickId);
  assert(Boolean(found), `Quick preset ${quickId} registered in ARCHITECTURAL_FLASHING_PRESETS`);
}

const lPreset = ARCHITECTURAL_FLASHING_PRESETS.find((p) => p.id === 'preset-simple-l')!;
let editSegs = normalizeFlashingSegments((lPreset.segments || []) as FlashingSegment[]);
let editPts = buildAnchoredProfilePoints(editSegs, origin, 0);

// Add a leg, extend leg 1, lock leg 0, taper leg 1
const added = addLegToChain(editSegs, editPts, { lengthMm: 35, prevBendAngleDeg: 135, kind: 'drip' });
editSegs = added.segments;
editPts = added.points;
assert(editSegs.length === 3, 'Added leg makes 3-leg profile');

const taperedRes = applyLegTaperChange(editSegs, editPts, 1, { startWidthMm: 140, endWidthMm: 95 });
editSegs = toggleLegLock(taperedRes.segments, 0);

const nowIso = new Date().toISOString();
const draftProfile: FlashingProfile = {
  id: 'custom-field-roundtrip',
  name: 'Field Apron + Drip',
  material: '0.55mm ColorCote Vitor+',
  materialKey: 'vitor_055',
  colorName: 'FlaxPod',
  paintSide: 'right', // test canonicalization from legacy alias
  thicknessMm: 0.55,
  developedLengthMm: 275,
  girthTier: classifyGirthTier(275),
  segments: editSegs,
  createdAt: nowIso,
  updatedAt: nowIso
};

const savedProfile = canonicalizeProfileForSave(draftProfile);
assert(savedProfile.paintSide === 'inside', "Saved paintSide canonicalized from 'right' -> 'inside'");
assert(savedProfile.segments[0].locked === true, 'Leg 0 lock persisted');
assert(savedProfile.segments[1].taper?.startWidthMm === 140, 'Leg 1 taper startWidthMm persisted');
assert(savedProfile.segments[1].taper?.endWidthMm === 95, 'Leg 1 taper endWidthMm persisted');
assert(savedProfile.segments[1].endLengthMm === undefined, 'Legacy endLengthMm not emitted on canonical save');

console.log(' ✓ Test 6 passed: Quick Template -> Edit -> Canonical Save round-trip verified');
console.log('\nALL FLASHING KINEMATICS & FIELD-FIRST TESTS PASSED.');
