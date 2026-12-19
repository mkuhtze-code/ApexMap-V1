import assert from 'node:assert/strict';
import { generateCuttingLayout } from '../exactRoofingEngine';
import { getMultiLevelPreset } from '../roofPipeline';
import { buildRoofOffcutLayout } from '../offcutPlan/roofAdapter';
import { DEFAULT_OFFCUT_CONFIG, normalizeOffcutConfig } from '../offcutPlan/config';
import type { OffcutConfig } from '../../types/offcutPlan';
import type { RoofOutlinePresetKey, SheetOrderMode, SheetSpec } from '../../types/exactRoofing';

console.log('--- Offcut plan golden sheet-count regression tests ---');

const SPEC: SheetSpec = { coverWidth: 0.762, maxLength: 6.0, endLap: 0.15, overhang: 0.05 };

const GOLDEN_JOBS: RoofOutlinePresetKey[] = [
  'rectangle_14x10',
  'l_shape_standard',
  'straight_gable',
  't_shape',
  'two_storey_split',
  'cascading_terrace'
];
const MODES: SheetOrderMode[] = ['practical', 'optimized'];

let failures = 0;
const rows: string[] = [];

for (const preset of GOLDEN_JOBS) {
  const model = getMultiLevelPreset(preset, 22.5);
  for (const mode of MODES) {
    const oldLayout = generateCuttingLayout(model.planes, SPEC, { sheetOrderMode: mode });
    const oldCount = oldLayout.parents.length;
    const engineLayout = buildRoofOffcutLayout(oldLayout, model.planes, SPEC, {
      sheetOrderMode: mode,
      config: normalizeOffcutConfig(DEFAULT_OFFCUT_CONFIG) as OffcutConfig
    });
    const newCount = engineLayout.parents.length;
    const ok = newCount <= oldCount;
    rows.push(
      `${ok ? 'ok' : 'FAIL'} ${preset} ${mode}: old ${oldCount} -> new ${newCount} sheets`
    );
    if (!ok) failures += 1;
    assert.ok(
      ok,
      `Sheet count regression on ${preset} (${mode}): new engine uses ${newCount} sheets, old layout uses ${oldCount}`
    );
    assert.equal(
      engineLayout.offcutPlan?.mode,
      'engine',
      `Engine plan must be present on ${preset} (${mode})`
    );
    assert.equal(
      engineLayout.offcutPlan?.balance.ok,
      true,
      `Area balance must close on ${preset} (${mode})`
    );
    // Keep the hard rule even if an engine path ever loses: the built plan is
    // paired with the old count so the screens can compare them honestly.
    assert.equal(engineLayout.offcutPlan?.sheetsWithoutReuse, oldCount);
  }
}

rows.forEach((r) => console.log('  ' + r));
assert.equal(failures, 0, `${failures} golden job/mode pairs used more sheets than the old layout`);
console.log('✓ new engine uses no more sheets than the old layout on every golden job in both modes');
