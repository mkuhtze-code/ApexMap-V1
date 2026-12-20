import assert from 'node:assert/strict';
import { generateCuttingLayout } from '../exactRoofingEngine';
import { getMultiLevelPreset } from '../roofPipeline';
import { buildRoofOffcutLayout } from '../offcutPlan/roofAdapter';
import {
  DEFAULT_OFFCUT_CONFIG,
  normalizeOffcutConfig,
  resolveProfileRule,
  validateLayAttempt
} from '../offcutPlan/config';
import { resolveJobSiteOverride } from '../offcutPlan/settings';
import { recomputeRoofModelState } from '../recomputeGeometry';
import { getProjectRoofStorageKey } from '../roofModelState';
import { INITIAL_PROJECTS, MATAKANA_SITE_OVERRIDE } from '../../data/initialData';
import type { OffcutConfig } from '../../types/offcutPlan';
import type { RoofPlane } from '../../types/exactRoofing';

console.log('--- Owner profile lay rule and start face tests ---');

const CONFIG = normalizeOffcutConfig(DEFAULT_OFFCUT_CONFIG) as OffcutConfig;
const SPEC = { coverWidth: 0.762, maxLength: 5.8, endLap: 0.15, overhang: 0.05 };
const preset = getMultiLevelPreset('rectangle_14x10', 22.5);
const OWNER_CODES = ['1D', '4C', '3B', '2A'];
const planes: RoofPlane[] = preset.planes.map((p, i) => ({
  ...p,
  code: OWNER_CODES[i] ?? p.code
}));

function buildPlan(options: {
  profileKey: string;
  siteOverride?: typeof MATAKANA_SITE_OVERRIDE;
  layAttempt?: 'first_sheet' | 'mid_face' | 'back_lay';
  sourcePlanes?: RoofPlane[];
}) {
  const sourcePlanes = options.sourcePlanes || planes;
  const base = generateCuttingLayout(sourcePlanes, SPEC, {
    sheetOrderMode: 'practical',
    siteOverride: options.siteOverride
  });
  return buildRoofOffcutLayout(base, sourcePlanes, SPEC, {
    sheetOrderMode: 'practical',
    config: CONFIG,
    profileKey: options.profileKey,
    siteOverride: options.siteOverride,
    layAttempt: options.layAttempt
  }).offcutPlan!;
}

// 1. Real 88 Matakana starts on 2A with the owner's reason saved, and survives a rerun.
{
  const plan = buildPlan({ profileKey: 'standing_seam', siteOverride: MATAKANA_SITE_OVERRIDE });
  assert.equal(plan.startFaceCode, '2A', '88 Matakana must start on 2A West 10m');
  assert.equal(
    plan.startReason,
    MATAKANA_SITE_OVERRIDE.reason,
    'Plan must record the owner reason for starting on 2A'
  );
  assert.equal(plan.overrideReason, MATAKANA_SITE_OVERRIDE.reason, 'Override reason must be the owner reason');
  assert.match(plan.startReason || '', /full sheet/i, 'Start reason must mention a full sheet');
  assert.match(plan.startReason || '', /square/i, 'Start reason must mention starting square');
  assert.match(plan.startReason || '', /raking/i, 'Start reason must mention setting up for the raking');
  assert.deepEqual(
    (plan.installSequence || []).map((s) => s.faceCode),
    ['2A', '1D', '4C', '3B'],
    '2A start must run through the roof in install order'
  );
  assert.equal(plan.priority, 'offcuts_first', '2A override must keep offcuts-first priority');
  assert.equal(plan.layRule, 'hidden_fixing', 'Standing seam must use the hidden-fixing lay rule');

  const matakana = INITIAL_PROJECTS.find((p) => p.siteAddress.includes('88 Matakana Valley Road'));
  assert.ok(matakana?.siteOverride, '88 Matakana project must store its own site override');
  assert.equal(matakana!.siteOverride!.startFaceCode, '2A', 'Saved Matakana override must choose 2A');
  assert.equal(
    matakana!.siteOverride!.reason,
    MATAKANA_SITE_OVERRIDE.reason,
    'Saved Matakana override must keep the owner reason in his words'
  );

  const rerun = recomputeRoofModelState({
    levels: preset.levels,
    planes,
    sheetSpec: SPEC,
    siteOverride: MATAKANA_SITE_OVERRIDE,
    offcutConfig: CONFIG,
    offcutProfileKey: 'standing_seam',
    skipBom: false
  });
  assert.equal(rerun.layout?.offcutPlan?.startFaceCode, '2A', 'Rerun must keep the 2A start override');
  assert.equal(
    rerun.layout?.offcutPlan?.startReason,
    MATAKANA_SITE_OVERRIDE.reason,
    'Rerun must keep the owner start reason'
  );
  const secondRerun = recomputeRoofModelState({
    levels: rerun.levels,
    planes: rerun.planes,
    sheetSpec: SPEC,
    siteOverride: MATAKANA_SITE_OVERRIDE,
    offcutConfig: CONFIG,
    offcutProfileKey: 'standing_seam',
    skipBom: true
  });
  assert.equal(
    secondRerun.layout?.offcutPlan?.startFaceCode,
    '2A',
    'Second rerun must still start on 2A'
  );
  assert.equal(secondRerun.layout?.offcutPlan?.layRule, 'hidden_fixing', 'Rerun must keep the hidden-fixing rule');
  console.log('✓ 88 Matakana starts on 2A with the saved reason and survives a rerun');
}

// 2. A tray / hidden-fixing profile starts at the first sheet on one end.
{
  assert.equal(resolveProfileRule(CONFIG, 'standing_seam').layRule, 'hidden_fixing', 'Tray / standing seam is hidden fixing');
  const plan = buildPlan({ profileKey: 'standing_seam' });
  assert.equal(plan.layRule, 'hidden_fixing', 'Plan must state the hidden-fixing rule');
  assert.match(plan.layRuleReason || '', /first sheet/i, 'Plan must state start at the first sheet');
  assert.match(plan.layRuleReason || '', /one direction/i, 'Plan must state one direction');
  assert.match(plan.layRuleReason || '', /first sheet sets the line/i, 'Plan must state the first sheet sets the face line');
  for (const step of plan.installSequence || []) {
    assert.equal(step.startAtFirstSheet, true, `${step.faceCode} must start at the first sheet`);
    assert.equal(step.backLayAllowed, false, `${step.faceCode} must not allow back-lay`);
    assert.ok(step.startSide === 'left' || step.startSide === 'right', `${step.faceCode} must start at one end`);
    assert.match(step.note, /first sheet/i, `${step.faceCode} note must state first sheet`);
    assert.match(step.note, /one direction/i, `${step.faceCode} note must state one direction`);
  }
  console.log('✓ tray / hidden-fixing profile starts at the first sheet on one end');
}

// 3. Hidden fixing refuses or flags mid-face starts and back-lay.
{
  const backLay = validateLayAttempt('hidden_fixing', 'back_lay', 'standing_seam');
  assert.equal(backLay.allowed, false, 'Hidden fixing must refuse back-lay');
  assert.match(backLay.warning || '', /refused back-lay/i, 'Back-lay refusal must be flagged');
  const midFace = validateLayAttempt('hidden_fixing', 'mid_face', 'standing_seam');
  assert.equal(midFace.allowed, false, 'Hidden fixing must refuse a mid-face start');
  assert.match(midFace.warning || '', /refused mid-face/i, 'Mid-face refusal must be flagged');

  const plan = buildPlan({ profileKey: 'standing_seam', layAttempt: 'back_lay' });
  assert.equal(plan.layWarnings?.length, 1, 'Plan must flag the refused back-lay attempt');
  assert.match(plan.layWarnings![0], /refused back-lay/i, 'Plan warning must name the refused back-lay');
  assert.equal(plan.layRule, 'hidden_fixing', 'Refused attempt must keep the hidden-fixing rule');
  assert.equal(plan.installSequence?.[0]?.startAtFirstSheet, true, 'Plan must still start at the first sheet');
  assert.equal(plan.installSequence?.[0]?.backLayAllowed, false, 'Plan must not allow back-lay after refusal');
  assert.ok(
    plan.limits.some((l) => /refused back-lay/i.test(l)),
    'Plan limits must include the refused lay warning'
  );
  console.log('✓ hidden-fixing profile flags and refuses mid-face start and back-lay');
}

// 4. A long-run profile can back-lay from a full sheet.
{
  assert.equal(resolveProfileRule(CONFIG, 'corrugate_762').layRule, 'long_run', 'Corrugate is long-run');
  const check = validateLayAttempt('long_run', 'back_lay', 'corrugate_762');
  assert.equal(check.allowed, true, 'Long-run may back-lay');
  assert.equal(check.warning, undefined, 'Allowed back-lay must not warn');

  const plan = buildPlan({ profileKey: 'corrugate_762', layAttempt: 'back_lay' });
  assert.equal(plan.layRule, 'long_run', 'Plan must state the long-run rule');
  assert.match(plan.layRuleReason || '', /back-lay from a full sheet/i, 'Plan must allow back-lay from a full sheet');
  assert.deepEqual(plan.layWarnings, [], 'Allowed long-run back-lay must not flag a warning');
  assert.equal(plan.installSequence?.[0]?.startAtFirstSheet, false, 'Long-run is not forced to the first sheet');
  assert.equal(plan.installSequence?.[0]?.backLayAllowed, true, 'Long-run must allow back-lay');
  console.log('✓ long-run profile can back-lay from a full sheet');
}

// 5. The 2A override does not leak to another job.
{
  const matakana = INITIAL_PROJECTS.find((p) => p.siteAddress.includes('88 Matakana Valley Road'));
  const otherProject = INITIAL_PROJECTS.find((p) => p.id !== matakana?.id && !p.siteOverride);
  assert.ok(matakana, 'Matakana project must exist');
  assert.ok(otherProject, 'A second job with no override must exist');

  assert.equal(
    resolveJobSiteOverride({ projectOverride: matakana!.siteOverride })?.startFaceCode,
    '2A',
    'Matakana job must resolve its own override'
  );
  assert.equal(
    resolveJobSiteOverride({
      snapshotOverride: undefined,
      storedOverride: undefined,
      projectOverride: otherProject!.siteOverride
    }),
    undefined,
    'Another job must not inherit the Matakana override'
  );
  assert.notEqual(
    getProjectRoofStorageKey(matakana!.id),
    getProjectRoofStorageKey(otherProject!.id),
    'Each job must use its own roof state storage key'
  );

  const otherPlan = buildPlan({ profileKey: 'corrugate_762' });
  assert.equal(otherPlan.startFaceCode, '1D', 'A job with no override must keep the default longest-face start');
  assert.equal(otherPlan.startReason, undefined, 'A job with no override must have no start reason');
  assert.equal(otherPlan.overrideReason, undefined, 'A job with no override must have no override reason');
  console.log('✓ 2A override does not leak to another job');
}

console.log('roofProfileLayRule: ok');
