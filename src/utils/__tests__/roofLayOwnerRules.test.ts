import assert from 'node:assert/strict';
import {
  findLongestFacePlane,
  generateCuttingLayout
} from '../exactRoofingEngine';
import {
  createRoofPipelineState,
  ensureLayout,
  getMultiLevelPreset
} from '../roofPipeline';
import { buildRoofOffcutLayout } from '../offcutPlan/roofAdapter';
import { DEFAULT_OFFCUT_CONFIG, normalizeOffcutConfig } from '../offcutPlan/config';
import {
  newSheetPiece,
  planOffcuts,
  type OffcutNeedInput
} from '../offcutPlan/engine';
import type { OffcutConfig, OffcutSiteOverride } from '../../types/offcutPlan';
import type { RoofPlane, SheetSpec } from '../../types/exactRoofing';

console.log('--- Owner roof lay rules tests ---');

const SPEC: SheetSpec = { coverWidth: 0.762, maxLength: 5.8, endLap: 0.15, overhang: 0.05 };
const W = 762;
const CONFIG = normalizeOffcutConfig(DEFAULT_OFFCUT_CONFIG) as OffcutConfig;

const preset = getMultiLevelPreset('rectangle_14x10', 22.5);
// Fixed owner codes by physical face: South 14m, East 10m, North 14m, West 10m.
const OWNER_FACES = [
  { code: '1D', name: 'South Slope (14m)', color: '#2563eb' },
  { code: '4C', name: 'East Hip (10m)', color: '#16a34a' },
  { code: '3B', name: 'North Slope (14m)', color: '#ea580c' },
  { code: '2A', name: 'West Hip (10m)', color: '#9333ea' }
];
const planes: RoofPlane[] = preset.planes.map((p, i) => ({
  ...p,
  ...(OWNER_FACES[i] || {})
}));

function rectNeed(
  id: string,
  faceId: string,
  lengthMm: number,
  poolKey = 'mat|gauge|profile',
  faceSequence = 0
): OffcutNeedInput {
  const poly = newSheetPiece(lengthMm, W);
  return {
    id,
    faceId,
    faceCode: faceId.toUpperCase(),
    faceName: faceId,
    faceColor: '#2563eb',
    faceSequence,
    colIndex: 1,
    polygon: poly,
    drawing: poly,
    direction: 'LTR',
    poolKey,
    groupKey: 'roof'
  };
}

function runEngine(
  needs: OffcutNeedInput[],
  over: Partial<OffcutConfig> = {},
  extra: Record<string, unknown> = {}
) {
  return planOffcuts(needs, {
    coverWidthMm: W,
    maxLengthMm: 6000,
    sheetOrderMode: 'practical',
    config: { ...normalizeOffcutConfig(DEFAULT_OFFCUT_CONFIG), ...over },
    symmetric: true,
    ...extra
  });
}

// 1. Longest face is chosen first. A manual start override stays allowed.
{
  const longest = findLongestFacePlane(planes);
  assert.equal(longest?.id, planes[0].id, 'Longest face must be the 14m South face');
  const base = generateCuttingLayout(planes, SPEC, { sheetOrderMode: 'practical' });
  const first = base.sections.find((s) => s.sequenceIndex === 1);
  assert.equal(first?.code, '1D', 'Default start face must be 1D, the 14m South face');
  assert.equal(first?.eaveWidthM, 14, 'Start face must have the longest eave/run');

  const override = generateCuttingLayout(planes, SPEC, {
    sheetOrderMode: 'practical',
    startPlaneId: planes[3].id
  });
  const firstOverride = override.sections.find((s) => s.sequenceIndex === 1);
  assert.equal(firstOverride?.code, '2A', 'A manual site start override must still work');
  assert.equal(firstOverride?.eaveWidthM, 10, 'Override may choose the 10m West face');
  console.log('✓ longest face chosen first; manual start override still works');
}

// 2. Every face lays one way only. No LTR/RTL parity flip between faces.
{
  const base = generateCuttingLayout(planes, SPEC, { sheetOrderMode: 'practical' });
  const layout = buildRoofOffcutLayout(base, planes, SPEC, {
    sheetOrderMode: 'practical',
    config: CONFIG
  });
  const seq = layout.offcutPlan?.installSequence || [];
  assert.equal(seq.length, 4, 'Hip roof must list four faces');
  assert.ok(
    seq.every((s) => s.layDirection === 'LTR'),
    'Every face must lay one way (LTR), with no parity flip'
  );
  assert.equal(
    new Set(seq.map((s) => s.layDirection)).size,
    1,
    'Lay direction must not alternate between faces'
  );
  assert.ok(
    seq.every((s) => s.startSide === 'left'),
    'Every face starts from the same side for the one-way lay'
  );
  assert.ok(
    base.sections.every((s) => s.layDirection === 'LTR'),
    'Face sections must carry the one-way lay direction'
  );
  console.log('✓ every face lays one way only (no parity flip)');
}

// 3. 300 mm keep default applies to all three stock lengths and stays editable.
{
  const cfg = normalizeOffcutConfig(undefined);
  assert.equal(cfg.minKeepMm, 300, 'Default minimum keep length is 300 mm');
  assert.equal(cfg.priority, 'offcuts_first', 'Default priority is offcuts first');
  assert.equal(
    normalizeOffcutConfig({ priority: 'site_first', minKeepMm: 450 }).priority,
    'site_first',
    'Priority setting is editable'
  );
  assert.equal(
    normalizeOffcutConfig({ minKeepMm: 450 }).minKeepMm,
    450,
    'Minimum keep size is editable'
  );

  const stockNeeds = [
    rectNeed('s1', 'faceA', 4390, 'mat|gauge|profile', 0),
    rectNeed('s2', 'faceB', 5390, 'mat|gauge|profile', 1),
    rectNeed('s3', 'faceC', 6390, 'mat|gauge|profile', 2)
  ];
  const kept = runEngine(
    stockNeeds,
    { minKeepMm: 300 },
    { stockLengthsMm: [4700, 5700, 6700], maxLengthMm: 7000 }
  );
  assert.equal(kept.sheets.length, 3, 'Each stock length opens one sheet');
  assert.equal(kept.keptOffcutCount, 3, '300 mm keep must apply to all three stock lengths');
  assert.ok(
    kept.offcuts.every((o) => o.outcome === 'kept' && /at or above the 300 mm minimum/i.test(o.reason)),
    'A 307 mm remnant on each stock length must be kept'
  );

  const scrapped = runEngine(
    stockNeeds,
    { minKeepMm: 310 },
    { stockLengthsMm: [4700, 5700, 6700], maxLengthMm: 7000 }
  );
  assert.equal(scrapped.keptOffcutCount, 0, 'Changing keep length to 310 mm scraps the 307 mm remnants');
  console.log('✓ 300 mm keep default applies to all three stock lengths and stays editable');
}

// 4. Offcuts first is the default. A per-job site override wins and records its reason.
{
  const first = runEngine(
    [
      rectNeed('a', 'faceA', 4400, 'k', 0),
      rectNeed('b', 'faceB', 500, 'k', 1)
    ],
    { minKeepMm: 300 },
    { stockLengthsMm: [5000] }
  );
  assert.equal(first.sheets.length, 1, 'The second piece must reuse the first offcut before a new sheet');
  assert.equal(first.pieces.find((p) => p.need.id === 'b')?.fromOffcut, true, 'Second piece comes from an offcut');

  const base = generateCuttingLayout(planes, SPEC, { sheetOrderMode: 'practical' });
  const layout = buildRoofOffcutLayout(base, planes, SPEC, {
    sheetOrderMode: 'practical',
    config: CONFIG
  });
  const plan = layout.offcutPlan!;
  assert.equal(plan.priority, 'offcuts_first', 'Default plan priority is offcuts first');
  assert.equal(plan.startFaceCode, '1D', 'Default plan starts on the longest face');
  assert.ok(plan.reusedPieceCount > 0, 'Default plan reuses offcuts');
  assert.equal(plan.overrideReason, undefined, 'No override reason when the default runs');

  const siteOverride: OffcutSiteOverride = {
    priority: 'site_first',
    startFaceId: planes[3].id,
    accessSide: 'west scaffold',
    weather: 'rain from the north',
    wind: 'nor-west',
    reason: 'Hoist on west side; start there for access'
  };
  const overrideBase = generateCuttingLayout(planes, SPEC, {
    sheetOrderMode: 'practical',
    siteOverride
  });
  const overrideLayout = buildRoofOffcutLayout(overrideBase, planes, SPEC, {
    sheetOrderMode: 'practical',
    config: CONFIG,
    siteOverride
  });
  const overridePlan = overrideLayout.offcutPlan!;
  assert.equal(overridePlan.startFaceCode, '2A', 'Site override must choose the 10m West face for access');
  assert.equal(overridePlan.priority, 'site_first', 'Site override must set site-first priority');
  assert.equal(overridePlan.overrideReason, siteOverride.reason, 'Plan must record the override reason');
  assert.equal(overridePlan.startReason, siteOverride.reason, 'Plan must record the start face reason');
  assert.ok(
    (overridePlan.installSequence || []).every((s) => s.layDirection === 'LTR'),
    'Site override must still lay every face one way'
  );
  assert.ok(overridePlan.reusedPieceCount > 0, 'Offcuts are still reused before new sheets within the site order');

  const state = createRoofPipelineState({
    levels: preset.levels,
    planes,
    dirty: { faces: false, layout: false, bom: true }
  });
  const ensured = ensureLayout(state, {
    sheetSpec: SPEC,
    sheetOrderMode: 'practical',
    offcutConfig: CONFIG,
    siteOverride
  });
  assert.equal(ensured.layout?.offcutPlan?.mode, 'engine', 'Site override must pass through the roof pipeline');
  assert.equal(ensured.layout?.offcutPlan?.startFaceCode, '2A', 'Pipeline must keep the site start face');
  assert.equal(ensured.layout?.offcutPlan?.overrideReason, siteOverride.reason, 'Pipeline must keep the recorded reason');
  console.log('✓ offcuts first by default; site override wins and records its reason');
}

console.log('roofLayOwnerRules: ok');
