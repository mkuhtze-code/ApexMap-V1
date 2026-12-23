import assert from 'node:assert/strict';
import {
  fitPiece,
  newSheetPiece,
  pieceExtent,
  planOffcuts,
  polygonFitsInside,
  type OffcutNeedInput,
  type PiecePoly
} from '../offcutPlan/engine';
import {
  DEFAULT_OFFCUT_CONFIG,
  normalizeOffcutConfig,
  resolveProfileRule
} from '../offcutPlan/config';
import { createRoofPipelineState, ensureLayout, getMultiLevelPreset } from '../roofPipeline';
import {
  createPlaneFromEdge,
  generateCuttingLayout,
  generateSkeletonLines,
  getPresetOutline
} from '../exactRoofingEngine';
import { buildRoofOffcutLayout } from '../offcutPlan/roofAdapter';
import type { OffcutConfig } from '../../types/offcutPlan';
import type { SheetSpec } from '../../types/exactRoofing';

console.log('--- Offcut plan engine tests ---');

const SPEC: SheetSpec = { coverWidth: 0.762, maxLength: 6.0, endLap: 0.15, overhang: 0.05 };
const W = 762;

function rectNeed(
  id: string,
  faceId: string,
  lengthMm: number,
  widthMm = W,
  poolKey = 'mat|gauge|profile',
  colIndex = 1,
  faceSequence = 0
): OffcutNeedInput {
  const poly = newSheetPiece(lengthMm, widthMm);
  return {
    id,
    faceId,
    faceCode: faceId.toUpperCase(),
    faceName: faceId,
    faceColor: '#2563eb',
    faceSequence,
    colIndex,
    polygon: poly,
    drawing: poly,
    direction: 'LTR',
    poolKey,
    groupKey: 'roof'
  };
}

function baseConfig(over: Partial<OffcutConfig> = {}): OffcutConfig {
  return { ...normalizeOffcutConfig(DEFAULT_OFFCUT_CONFIG), ...over };
}

function run(needs: OffcutNeedInput[], over: Partial<OffcutConfig> = {}, extra: Record<string, unknown> = {}) {
  return planOffcuts(needs, {
    coverWidthMm: W,
    maxLengthMm: 6000,
    sheetOrderMode: 'practical',
    config: baseConfig(over),
    symmetric: true,
    ...extra
  });
}

// 1. Sensible defaults and profile rules.
{
  const cfg = normalizeOffcutConfig(undefined);
  assert.equal(cfg.enabled, true, 'Engine must default to on');
  assert.equal(cfg.priority, 'offcuts_first', 'Default priority is offcuts first');
  assert.equal(cfg.minKeepMm, 300, 'Default minimum keep length is 300 mm');
  assert.equal(cfg.kerfMm, 3, 'Default kerf is 3 mm');
  assert.equal(cfg.endLapMm, 150, 'Default end lap is 150 mm');
  assert.equal(cfg.overhangMm, 50, 'Default overhang is 50 mm');
  assert.equal(resolveProfileRule(cfg, 'corrugate_762').symmetric, true, 'Corrugate turns 180');
  assert.equal(resolveProfileRule(cfg, 'standing_seam').symmetric, false, 'Standing seam does not turn');
  assert.deepEqual(resolveProfileRule(cfg, 'corrugate_762').stockLengthsMm, [], 'Form to cut length by default');
  console.log('✓ defaults + profile rules');
}

// 2. Polygon fit test: clipped-end remnant.
{
  const remnant = [
    { u: 0, v: 0 },
    { u: 1000, v: 0 },
    { u: 1000, v: 800 },
    { u: 0, v: 200 }
  ];
  const inside = [
    { u: 100, v: 50 },
    { u: 900, v: 50 },
    { u: 900, v: 300 },
    { u: 100, v: 180 }
  ];
  assert.equal(polygonFitsInside(inside, remnant), true, 'Clipped piece fits inside the clipped remnant');
  const outside = inside.map((p) => ({ ...p, v: p.v + 500 }));
  assert.equal(polygonFitsInside(outside, remnant), false, 'Piece outside the remnant is rejected');
  console.log('✓ polygon fit test');
}

// 3. Lap edge: a piece that needs a left factory rib cannot use a right-rib strip.
{
  const strip = newSheetPiece(2000, W);
  const leftRibOnly: PiecePoly = { ...strip, ribL: true, ribR: false };
  const rightRibOnly: PiecePoly = { ...strip, ribL: false, ribR: true };
  assert.ok(fitPiece(leftRibOnly, strip), 'Left rib fits a full sheet');
  assert.equal(fitPiece(leftRibOnly, rightRibOnly), null, 'Wrong lap edge is rejected');
  const plain: PiecePoly = { ...strip, ribL: false, ribR: false };
  assert.ok(fitPiece(plain, leftRibOnly), 'Free cut on both edges fits any strip wide enough');
  console.log('✓ lap edge and rib rules');
}

// 4. Clipped-end remnant reuse: two tapered hip pieces share one sheet.
{
  const taper = (id: string, faceId: string, longMm: number, shortMm: number, seq: number): OffcutNeedInput => {
    const poly: PiecePoly = {
      u0: 0,
      u1: W,
      bot: [
        { u: 0, v: 0 },
        { u: W, v: 0 }
      ],
      top: [
        { u: 0, v: longMm },
        { u: W, v: shortMm }
      ],
      ribL: true,
      ribR: true
    };
    return {
      id,
      faceId,
      faceCode: faceId,
      faceName: faceId,
      faceColor: '#0d9488',
      faceSequence: seq,
      colIndex: 1,
      polygon: poly,
      drawing: poly,
      direction: 'LTR',
      poolKey: 'mat|gauge|profile',
      groupKey: 'roof'
    };
  };
  const long = taper('long', 'faceA', 5300, 4400, 0);
  // Small wedge: 800 mm on the left, 100 mm on the right. It only fits the
  // leftover wedge when it is turned 180 degrees.
  const small: OffcutNeedInput = {
    id: 'short',
    faceId: 'faceB',
    faceCode: 'FACE-B',
    faceName: 'faceB',
    faceColor: '#0d9488',
    faceSequence: 1,
    colIndex: 1,
    polygon: {
      u0: 0,
      u1: W,
      bot: [
        { u: 0, v: 0 },
        { u: W, v: 0 }
      ],
      top: [
        { u: 0, v: 800 },
        { u: W, v: 0 }
      ],
      ribL: true,
      ribR: true
    },
    drawing: newSheetPiece(800, W),
    direction: 'LTR',
    poolKey: 'mat|gauge|profile',
    groupKey: 'roof'
  };
  const res = run([long, small]);
  assert.equal(res.sheets.length, 1, 'Tapered remnant serves the later clipped piece on another face');
  assert.equal(res.reusedPieceCount, 1, 'Reused count is one');
  assert.equal(res.pieces.find((p) => p.need.id === 'short')!.rotated, true, 'The clipped piece is turned 180 degrees');
  assert.equal(res.balance.ok, true, 'Area balance holds for the clipped-end reuse');
  const locked = run([long, small], {}, { symmetric: false });
  assert.equal(locked.sheets.length, 2, 'A profile that cannot turn does not reuse the wedge');
  console.log('✓ clipped-end remnant reuse + 180 rotation');
}

// 5. Multi-face reuse through one shared pool, with stock length set.
{
  const a = rectNeed('a', 'faceA', 4200, W, 'mat|gauge|profile', 1, 0);
  const b = rectNeed('b', 'faceB', 700, W, 'mat|gauge|profile', 1, 1);
  const c = rectNeed('c', 'faceC', 700, W, 'other|gauge|profile', 1, 2);
  const res = run([a, b, c], { minKeepMm: 300 }, { stockLengthsMm: [5000] });
  assert.equal(res.sheets.length, 2, 'Two sheets: one shared by A and B, one for a different material');
  assert.equal(res.reusedPieceCount, 1, 'Only the matching material reuses the offcut');
  assert.ok(b && res.pieces.find((p) => p.need.id === 'b')!.fromOffcut, 'Face B piece comes from the shared pool');
  assert.equal(res.pieces.find((p) => p.need.id === 'c')!.fromOffcut, false, 'Different material does not reuse');
  assert.equal(res.balance.ok, true, 'Balance holds for shared pool');
  console.log('✓ multi-face shared pool + material match');
}

// 6. Scrap threshold and reasons.
{
  const a = rectNeed('a', 'faceA', 4800);
  const res = run([a], { minKeepMm: 300 }, { stockLengthsMm: [5000] });
  assert.equal(res.keptOffcutCount, 0, 'Remnant under keep length is scrap');
  assert.ok(res.scrapCount >= 1, 'Scrap recorded');
  assert.ok(res.offcuts.every((o) => o.reason && o.reason.length > 3), 'Every offcut has a reason');
  assert.ok(res.offcuts[0].reason.includes('Scrap'), 'Scrap reason is plain');
  const b = rectNeed('b', 'faceA', 3500);
  const res2 = run([b], { minKeepMm: 300 }, { stockLengthsMm: [5000] });
  assert.equal(res2.keptOffcutCount, 1, 'Remnant above the minimum keep size is kept');
  assert.ok(res2.offcuts[0].reason.includes('Kept'), 'Kept reason is plain');
  console.log('✓ keep length threshold + reasons');
}

// 7. Balance: used + kept + scrap + kerf = ordered for every sheet.
{
  const needs = [
    rectNeed('a', 'faceA', 4200, W, 'k', 1, 0),
    rectNeed('b', 'faceB', 700, W, 'k', 1, 1),
    rectNeed('c', 'faceC', 2300, W, 'k', 1, 2),
    rectNeed('d', 'faceD', 1200, W, 'k', 1, 3)
  ];
  const res = run(needs, { minKeepMm: 400 }, { stockLengthsMm: [4700, 5100] });
  for (const sh of res.sheets) {
    const sum = sh.usedAreaMm2 + sh.keptAreaMm2 + sh.scrapAreaMm2 + sh.kerfAreaMm2;
    assert.ok(Math.abs(sh.orderedAreaMm2 - sum) < 1, `Sheet ${sh.sheetNumber} balance drift ${Math.abs(sh.orderedAreaMm2 - sum)}`);
    assert.ok(sh.kerfAreaMm2 >= 0, 'Kerf area is not negative');
  }
  assert.equal(res.balance.ok, true, 'Overall balance holds');
  assert.equal(
    res.balance.orderedAreaMm2,
    res.balance.usedAreaMm2 + res.balance.keptAreaMm2 + res.balance.scrapAreaMm2 + res.balance.kerfAreaMm2,
    'Overall identity is exact'
  );
  console.log('✓ area balance');
}

// 8. Determinism.
{
  const needs = [
    rectNeed('a', 'faceA', 4200, W, 'k', 1, 0),
    rectNeed('b', 'faceB', 700, W, 'k', 1, 1),
    rectNeed('c', 'faceC', 2300, W, 'k', 1, 2)
  ];
  const r1 = run(needs, { minKeepMm: 400 }, { stockLengthsMm: [4700, 5100] });
  const r2 = run(needs, { minKeepMm: 400 }, { stockLengthsMm: [4700, 5100] });
  assert.equal(JSON.stringify(r1), JSON.stringify(r2), 'Same input gives same plan');
  console.log('✓ determinism');
}

// 9. Roof pipeline: engine is the path by default, works in both modes, and the
// settings switch falls back with a plain notice. Rotation rule matters.
{
  const preset = getMultiLevelPreset('rectangle_14x10', 22.5);
  const state = createRoofPipelineState({
    levels: preset.levels,
    planes: preset.planes,
    dirty: { faces: false, layout: false, bom: true }
  });
  const prac = ensureLayout(state, {
    sheetSpec: SPEC,
    sheetOrderMode: 'practical',
    offcutConfig: baseConfig()
  }).layout!;
  assert.equal(prac.offcutPlan?.mode, 'engine', 'Engine is on by default');
  assert.ok((prac.offcutPlan?.offcuts.length || 0) > 0, 'Plan lists offcuts and scrap');
  assert.ok(prac.offcutPlan!.balance.ok, 'Roof plan balance holds');
  assert.ok(prac.offcutPlan!.flashingNotice.includes('Flashings cannot come from profiled roof offcuts'), 'Flashing notice present');
  assert.ok(prac.pieces.every((pc) => pc.length > 0), 'Every cut piece has a length');

  const opt = ensureLayout(state, {
    sheetSpec: SPEC,
    sheetOrderMode: 'optimized',
    offcutConfig: baseConfig()
  }).layout!;
  assert.equal(opt.sheetOrderMode, 'optimized', 'Optimized mode is kept');
  assert.equal(opt.offcutPlan?.mode, 'engine', 'Engine works in optimized mode');
  assert.ok(opt.offcutPlan!.balance.ok, 'Optimized plan balance holds');

  const noTurn = ensureLayout(state, {
    sheetSpec: SPEC,
    sheetOrderMode: 'practical',
    offcutConfig: baseConfig({
      profiles: {
        ...DEFAULT_OFFCUT_CONFIG.profiles,
        corrugate_762: { symmetric: false, stockLengthsMm: [] }
      }
    })
  }).layout!;
  assert.equal(noTurn.offcutPlan?.mode, 'engine', 'Engine still runs when turning is off');
  assert.ok(
    (noTurn.offcutPlan?.reusedPieceCount || 0) <= (prac.offcutPlan?.reusedPieceCount || 0),
    'Turning off 180 rotation cannot increase reuse'
  );

  const off = ensureLayout(state, {
    sheetSpec: SPEC,
    sheetOrderMode: 'practical',
    offcutConfig: baseConfig({ enabled: false })
  }).layout!;
  assert.equal(off.offcutPlan?.mode, 'fallback', 'Switch off shows the fallback');
  assert.ok((off.offcutPlan?.fallbackReason || '').includes('switched off'), 'Fallback reason is plain');
  assert.equal(off.parents.length, 40, 'Switch off keeps today\'s 40-sheet layout for the golden rect job');
  assert.ok(
    prac.parents.length <= off.parents.length,
    'Golden rect job uses no more sheets than today\'s layout'
  );
  console.log('✓ roof pipeline modes, rotation rule, fallback');
}

// 10. Long runs: a run over stock gets an end lap and every piece is listed.
{
  const rect = getPresetOutline('rectangle_14x10');
  const skel = generateSkeletonLines(rect);
  const basePlane = rect.edges
    .map((e, i) => createPlaneFromEdge(rect, skel, e, { pitchDeg: 22.5, underlapSide: i % 2 ? 'right' : 'left' }))[0];
  assert.ok(basePlane, 'Base plane exists');
  const baseSlope = basePlane.slopeLength || 1;
  const baseArea = basePlane.area || 1;
  const longPlane = {
    ...basePlane,
    name: 'Long Run',
    slopeLength: baseSlope * 1.7,
    developedPolygon: (basePlane.developedPolygon || []).map((q) => ({ x: q.x, y: q.y * 1.7 })),
    area: baseArea * 1.7
  };
  const spec = { ...SPEC, maxLength: 6.0, endLap: 0.15, overhang: 0.05 };
  const layout = generateCuttingLayout([longPlane], spec);
  const byCol = new Map<number, typeof layout.pieces>();
  layout.pieces.forEach((pc) => {
    const list = byCol.get(pc.colIndex || 0) || [];
    list.push(pc);
    byCol.set(pc.colIndex || 0, list);
  });
  const totals = Array.from(byCol.values()).map((list) => ({
    list,
    total: list.reduce((sum, pc) => sum + pc.length, 0)
  }));
  const longest = totals.sort((a, b) => b.total - a.total)[0];
  assert.ok(longest.list.length >= 2, 'A run over 6.0 m is split into at least two pieces');
  for (const pc of longest.list) {
    assert.ok(pc.length <= 6.0 + 1e-6, 'Every split piece fits stock length');
    assert.ok(pc.length > 0.2, 'No sliver piece');
    assert.match(pc.note || '', /piece \d+ of \d+ .*end lap/i, 'Cut list marks each piece of a split run');
  }
  const covered = longest.total - (longest.list.length - 1) * 0.15;
  const expectedRun = +(longPlane.slopeLength + spec.overhang).toFixed(2);
  assert.ok(
    Math.abs(covered - expectedRun) <= 0.02,
    `Covered length ${covered.toFixed(3)} m must match run ${expectedRun} m (pieces ${longest.list.map((p) => p.length).join(' + ')})`
  );
  const engineLayout = buildRoofOffcutLayout(layout, [longPlane], spec, {
    sheetOrderMode: 'practical',
    config: baseConfig()
  });
  assert.equal(engineLayout.offcutPlan?.mode, 'engine', 'Long run gets a shared offcut plan');
  assert.ok(engineLayout.offcutPlan?.balance.ok, 'Long run area balance holds');
  assert.ok(
    engineLayout.offcutPlan!.wastePercent < 35,
    `Long run true waste stays sensible (${engineLayout.offcutPlan!.wastePercent}%)`
  );
  console.log('✓ long run end lap and cut list pieces');
}

// 11. Kept spares are separate from true waste.
{
  const preset = getMultiLevelPreset('rectangle_14x10', 22.5);
  const state = createRoofPipelineState({
    levels: preset.levels,
    planes: preset.planes,
    dirty: { faces: false, layout: false, bom: true }
  });
  const layout = ensureLayout(state, {
    sheetSpec: SPEC,
    sheetOrderMode: 'practical',
    offcutConfig: baseConfig()
  }).layout!;
  const plan = layout.offcutPlan!;
  const inclusiveWaste = +(((plan.orderedAreaM2 - plan.roofAreaM2) / plan.orderedAreaM2) * 100).toFixed(1);
  const trueWaste = +(
    ((plan.balance.scrapAreaMm2 + plan.balance.kerfAreaMm2) /
      Math.max(1, plan.balance.orderedAreaMm2)) *
    100
  ).toFixed(1);
  assert.equal(plan.wastePercent, trueWaste, 'Plan waste percent is scrap plus kerf only');
  assert.ok(plan.wastePercent < inclusiveWaste, 'True waste is lower than ordered minus roof');
  assert.ok((plan.keptSpareCount || 0) > 0, 'Plan still reports kept spares');
  assert.ok((plan.keptSpareLm || 0) > 0, 'Plan reports spare length separately');
  assert.equal(layout.wastePercent, plan.wastePercent, 'Layout waste percent matches the plan');
  assert.equal(layout.keptSpareCount, plan.keptSpareCount, 'Layout exposes kept spares separately');
  assert.ok(
    Math.abs((plan.orderedAreaM2 - plan.roofAreaM2) / plan.orderedAreaM2 * 100 - inclusiveWaste) < 0.06,
    'Old inclusive waste can still be derived for comparison'
  );
  console.log(`✓ kept spares (${plan.keptSpareLm} lm) separate from true waste (${plan.wastePercent}% vs ${inclusiveWaste}% inclusive)`);
}

console.log('offcutPlanEngine: ok');
