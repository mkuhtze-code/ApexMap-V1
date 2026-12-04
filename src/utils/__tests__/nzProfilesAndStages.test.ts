import assert from 'node:assert/strict';
import {
  evaluateRoofCompliance,
  NZ_ROOFING_PROFILES,
  resolveNzProfileSpec
} from '../../data/nzRoofingProfiles';
import {
  computeJobSummaryStats,
  JOB_STAGES,
  JOB_TOOLS,
  readRecentNav,
  recordRecentJob,
  recordRecentTool,
  resolveDefaultStageForJob,
  writeLastStageForJob
} from '../jobStages';
import { INITIAL_PROJECTS, INITIAL_QUOTES } from '../../data/initialData';

// Minimal localStorage polyfill for Node execution via tsx
const memStore = new Map<string, string>();
if (typeof (globalThis as any).localStorage === 'undefined') {
  (globalThis as any).localStorage = {
    getItem: (k: string) => (memStore.has(k) ? memStore.get(k)! : null),
    setItem: (k: string, v: string) => {
      memStore.set(k, String(v));
    },
    removeItem: (k: string) => {
      memStore.delete(k);
    },
    clear: () => memStore.clear()
  };
}

console.log('--- Running NZ Roofing Profiles & Job Stage Engine Tests ---');

// 1. Canonical NZ supplier profile specs
assert.equal(NZ_ROOFING_PROFILES.trs_corrugate.effectiveCoverMm, 762);
assert.equal(NZ_ROOFING_PROFILES.trs_corrugate.minPitchDeg, 8);
assert.equal(NZ_ROOFING_PROFILES.trs_5.effectiveCoverDisplay, '760–765 mm');
assert.equal(NZ_ROOFING_PROFILES.trs_5.minPitchDeg, 3);
assert.ok(NZ_ROOFING_PROFILES.trs_super_seam.effectiveCoverDisplay.includes('340–465 mm'));
assert.ok(NZ_ROOFING_PROFILES.trs_super_seam.seamOrRibHeightMm.includes('38–45 mm'));

// 2. Pitch conflict detection (< 8° for Corrugate vs >= 3° for TRS 5)
const corrugateLow = evaluateRoofCompliance({
  profileName: 'TRS Corrugate 0.40mm',
  windZone: 'High',
  pitchDeg: 5
});
assert.equal(corrugateLow.pitchConflict, true);
assert.equal(corrugateLow.spec.familyId, 'trs_corrugate');

const trs5Low = evaluateRoofCompliance({
  profileName: 'TRS Plumbdeck Trapezoidal 0.40mm',
  windZone: 'High',
  pitchDeg: 4
});
assert.equal(trs5Low.pitchConflict, false);
assert.equal(trs5Low.spec.familyId, 'trs_5');

// 3. 0.40mm default vs 0.55mm recommendation in Very High / Extra High wind zones
const residentialStd = evaluateRoofCompliance({
  profileName: 'TRS Corrugate 0.40mm',
  windZone: 'Medium',
  pitchDeg: 15,
  maxRunM: 5.5
});
assert.equal(residentialStd.recommendedGaugeMm, '0.40mm');
assert.equal(residentialStd.gaugeUpgradeSuggested, false);

const highWind = evaluateRoofCompliance({
  profileName: 'TRS Corrugate 0.40mm',
  windZone: 'Very High',
  pitchDeg: 15,
  maxRunM: 5.5
});
assert.equal(highWind.recommendedGaugeMm, '0.55mm');
assert.equal(highWind.gaugeUpgradeSuggested, true);

// 4. Standing seam resolution
assert.equal(resolveNzProfileSpec('Archtech Super Seam 38mm').familyId, 'trs_super_seam');

// 5. Ordered 6 job stages / tools & default stage persistence
assert.deepEqual(
  JOB_STAGES.map((s) => s.id),
  [
    'site_context',
    'measure_model',
    'flashings',
    'takeoff_order',
    'quote_proposal',
    'site_install'
  ]
);
assert.equal(JOB_TOOLS.find((t) => t.id === 'measure_model')?.shortcut, 'M');
assert.equal(JOB_TOOLS.find((t) => t.id === 'quote_proposal')?.shortcut, 'Q');

const project = INITIAL_PROJECTS[0];
const stats = computeJobSummaryStats(project, INITIAL_QUOTES);
assert.ok(stats.incompleteStageId);
assert.equal(resolveDefaultStageForJob(project, INITIAL_QUOTES), stats.incompleteStageId);

writeLastStageForJob(project.id, 'flashings');
assert.equal(resolveDefaultStageForJob(project, INITIAL_QUOTES), 'flashings');

// 6. Recent navigation tracking (jobs & tools)
recordRecentJob('proj-2');
recordRecentJob('proj-1');
recordRecentJob('proj-2');
recordRecentTool('flashings');
recordRecentTool('quote_proposal');
const nav = readRecentNav();
assert.deepEqual(nav.recentProjectIds.slice(0, 2), ['proj-2', 'proj-1']);
assert.deepEqual(nav.recentTools.slice(0, 2), ['quote_proposal', 'flashings']);

console.log('✓ All NZ Roofing Profiles & Two-Axis Tool Navigation tests passed.');
