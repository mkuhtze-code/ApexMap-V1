import assert from 'node:assert/strict';
import {
  applyFlashingAssignmentOnProject,
  autoAssignStructuralFlashingsOnProject,
  createAssignmentFromProfileAndLine,
  getMergedProjectFlashingLibrary,
  getProjectAssignableLines,
  removeFlashingAssignmentOnProject,
  resolveFlashingConflictOnProject
} from '../flashingConflictActions';
import { buildPresetPipelineState, ensureFaces } from '../roofPipeline';
import { recomputeJobGeometryState } from '../recomputeGeometry';
import { buildJobSignal } from '../../ops/signals';
import { Project } from '../../types/crm';

function makeModeledProject(): Project {
  const base = buildPresetPipelineState('straight_gable');
  const ensured = ensureFaces(base, { defaultPitchDeg: 18 });
  const lvl = ensured.state.levels[0];

  const baseProject: Project = {
    id: 'proj-flashing-actions-1',
    projectNumber: 'ARCH-FA-01',
    title: 'Gable Roof Flashing Stream Test',
    clientName: 'Test Owner',
    clientEmail: 'owner@example.co.nz',
    architect: 'Studio',
    headContractor: 'Builder',
    siteAddress: '22 Summit Road, Christchurch',
    region: 'Canterbury',
    roofAreaM2: 120,
    roofPitchDegrees: 18,
    profile: 'Archtech Super Seam 38mm',
    material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
    colorName: 'FlaxPod',
    windZone: 'High',
    exposureZone: 'Zone C (Medium)',
    contractValueNZD: 54000,
    startDate: '2026-10-01',
    targetCompletionDate: '2026-12-01',
    progressPercent: 0,
    status: 'pre_construction',
    jobStage: 'enquiry_measure',
    milestones: [],
    variations: [],
    photos: [],
    ps3Status: 'pending',
    roofPlanModel: {
      outline: lvl.outline,
      skeleton: lvl.skeleton,
      levels: ensured.state.levels,
      planes: ensured.state.planes,
      flashingAssignments: [],
      flashingConflicts: []
    }
  };

  return recomputeJobGeometryState({ project: baseProject, actorName: 'Test' }).project;
}

// 1. Assign + Auto-assign structural lines -> clears unassigned structural signal
{
  let project = makeModeledProject();
  const lines = getProjectAssignableLines(project);
  assert.ok(lines.length >= 3, 'Expected assignable lines on gable preset');

  const autoRes = autoAssignStructuralFlashingsOnProject(project, 'Detailer');
  assert.equal(autoRes.ok, true);
  assert.ok((autoRes.addedCount ?? 0) > 0, 'Expected rule-based auto-assignment to populate lines');
  project = autoRes.project;

  const afterAutoSignal = buildJobSignal(project, { quotes: [] });
  assert.equal(afterAutoSignal.flashingConflictCount, 0);
  assert.equal(afterAutoSignal.flashingsReady, true);
  assert.notEqual(afterAutoSignal.nextAction.code, 'open_flashings');
}

// 2. Manual assignment + Flashing conflict lifecycle (keep_excluded -> rebuild_from_rule -> remove)
{
  let project = makeModeledProject();
  const lines = getProjectAssignableLines(project);
  const ridgeLine = lines.find((l) => l.flashingKind === 'ridge') || lines[0];
  const lib = getMergedProjectFlashingLibrary(project);
  const chosenProfile = lib[0];

  const manualAssign = createAssignmentFromProfileAndLine(project, ridgeLine, chosenProfile);
  const assignRes = applyFlashingAssignmentOnProject(project, manualAssign, 'Detailer');
  assert.equal(assignRes.ok, true);
  project = assignRes.project;

  // Inject an edge-role conflict (e.g. geometry switched line role) and recompute
  project = {
    ...project,
    roofPlanModel: {
      ...(project.roofPlanModel as any),
      flashingAssignments: (project.roofPlanModel as any).flashingAssignments.filter(
        (a: any) => a.lineId !== ridgeLine.lineId
      ),
      flashingConflicts: [
        {
          id: `conflict-${ridgeLine.lineId}`,
          lineId: ridgeLine.lineId,
          lineLabel: ridgeLine.label,
          previousKind: 'barge',
          currentKind: ridgeLine.flashingKind,
          profileId: chosenProfile.id,
          profileName: chosenProfile.name,
          productCode: manualAssign.productCode,
          assignment: { ...manualAssign, flashingKind: 'barge' },
          keptOverride: false,
          message: `Line role changed from barge to ${ridgeLine.flashingKind}`
        }
      ]
    }
  };

  const blockedSig = buildJobSignal(project, { quotes: [] });
  assert.equal(blockedSig.severity, 'blocked');
  assert.equal(blockedSig.flashingConflictCount, 1);
  assert.equal(blockedSig.nextAction.code, 'resolve_conflicts');
  assert.equal(blockedSig.nextAction.targetTool, 'flashings');
  assert.equal(blockedSig.nextAction.flashingModeHint, 'assign');

  // Action A: Keep (excluded from BOM)
  const keepRes = resolveFlashingConflictOnProject(project, ridgeLine.lineId, 'keep_excluded', 'Detailer');
  assert.equal(keepRes.ok, true);
  assert.equal(keepRes.project.roofPlanModel?.flashingConflicts?.[0]?.keptOverride, true);
  assert.equal(
    keepRes.project.roofPlanModel?.flashingAssignments?.some((a: any) => a.lineId === ridgeLine.lineId),
    false
  );

  // Action B: Rebuild from active flashing rules -> clears conflict immediately
  const rebuildRes = resolveFlashingConflictOnProject(
    keepRes.project,
    ridgeLine.lineId,
    'rebuild_from_rule',
    'Detailer'
  );
  assert.equal(rebuildRes.ok, true);
  assert.equal(rebuildRes.project.roofPlanModel?.flashingConflicts?.length ?? 0, 0);
  assert.equal(
    rebuildRes.project.roofPlanModel?.flashingAssignments?.some((a: any) => a.lineId === ridgeLine.lineId),
    true
  );

  const clearedSig = buildJobSignal(rebuildRes.project, { quotes: [] });
  assert.equal(clearedSig.flashingConflictCount, 0);

  // Action C: Remove clears assignment cleanly
  const removeRes = removeFlashingAssignmentOnProject(rebuildRes.project, ridgeLine.lineId, 'Detailer');
  assert.equal(removeRes.ok, true);
  assert.equal(
    removeRes.project.roofPlanModel?.flashingAssignments?.some((a: any) => a.lineId === ridgeLine.lineId),
    false
  );
}

console.log('✓ flashingConflictActions.test.ts passed');
