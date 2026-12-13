import { FlashingProfile, Project } from '../types/crm';
import {
  AssignableRoofLine,
  ExactRoofModelSnapshot,
  FlashingRebuildConflict,
  FlashingRuleContext,
  RoofFlashingAssignment,
  RoofLevel,
  RoofPlane
} from '../types/exactRoofing';
import {
  computeFlashingPieceBreakdown,
  getAssignableRoofLinesMultiLevel
} from './exactRoofingEngine';
import {
  extractAssignmentFlashingSpecs,
  getDefaultMitreNotes
} from './exactRoofingFlashingBridge';
import {
  assignStandardFlashings,
  loadFlashingRuleSet,
  normalizeProfileFamily,
  normalizeWindZoneCode
} from './flashingRules';
import { recomputeJobGeometryState } from './recomputeGeometry';
import { DEFAULT_ARCHITECTURAL_PROFILES } from './sheetMetalGeometry';

export interface FlashingActionOutcome {
  ok: boolean;
  project: Project;
  message: string;
  addedCount?: number;
}

export function getMergedProjectFlashingLibrary(project: Project): FlashingProfile[] {
  const projProfiles = Array.isArray(project.flashingProfiles) ? project.flashingProfiles : [];
  const byId = new Map<string, FlashingProfile>();
  projProfiles.forEach((p) => byId.set(p.id, p));
  DEFAULT_ARCHITECTURAL_PROFILES.forEach((p) => {
    if (!byId.has(p.id)) byId.set(p.id, p);
  });
  return Array.from(byId.values());
}

export function getProjectAssignableLines(project: Project): AssignableRoofLine[] {
  const model = project.roofPlanModel as ExactRoofModelSnapshot | undefined;
  if (!model || !Array.isArray(model.planes)) return [];
  const levels: RoofLevel[] =
    Array.isArray(model.levels) && model.levels.length > 0
      ? model.levels
      : model.outline
      ? [
          {
            id: model.outline.levelId || 'level-1',
            code: 'L1',
            name: 'Main Roof',
            eaveHeightM: model.planes[0]?.eaveHeightM ?? 2.7,
            outline: model.outline,
            skeleton: model.skeleton || []
          }
        ]
      : [];
  if (levels.length === 0) return [];
  return getAssignableRoofLinesMultiLevel(levels, model.planes as RoofPlane[], model.assets || []);
}

export function getProjectFlashingRuleContext(project: Project): FlashingRuleContext {
  const model = project.roofPlanModel as ExactRoofModelSnapshot | undefined;
  return {
    roofProfileFamily:
      model?.roofProfileFamily || normalizeProfileFamily(project.profile),
    windZone: model?.windZoneCode || normalizeWindZoneCode(project.windZone),
    ventedRidge: model?.ventedRidge || 'none',
    materialName: project.material,
    colorName: project.colorName,
    outOfScopeLineIds: model?.outOfScopeLineIds || [],
    outOfScopeKinds: model?.outOfScopeKinds || []
  };
}

export function createAssignmentFromProfileAndLine(
  project: Project,
  line: AssignableRoofLine,
  profile: FlashingProfile
): RoofFlashingAssignment {
  const breakdown = computeFlashingPieceBreakdown(line.trueSlopeLengthM, line.flashingKind);
  const specs = extractAssignmentFlashingSpecs(profile, line.flashingKind);
  const pieceLengthMm = Math.max(100, Math.round(breakdown.recommendedPieceLengthM * 1000));
  const pieceLengthLm = +(pieceLengthMm / 1000).toFixed(3);
  const avgPitchDeg =
    line.pitchesDeg.length > 0
      ? +(line.pitchesDeg.reduce((s, p) => s + p, 0) / line.pitchesDeg.length).toFixed(1)
      : undefined;

  return {
    id: `assign-${line.lineId}`,
    lineId: line.lineId,
    lineLabel: line.label,
    flashingKind: line.flashingKind,
    profileId: profile.id,
    profileName: profile.name,
    productCode: specs.productCode,
    developedBlankWidthMm: specs.developedBlankWidthMm,
    girthTier: specs.girthTier,
    bendCount: specs.bendCount,
    keyAnglesDeg: specs.keyAnglesDeg,
    hasHemCrush: specs.hasHemCrush,
    material: profile.material || project.material || '0.55mm ColorCote Vitor+',
    colorName: profile.colorName || project.colorName || 'FlaxPod',
    planLengthM: line.planLengthM,
    trueSlopeLengthM: line.trueSlopeLengthM,
    pieceLengthLm,
    pieceLengthMm,
    quantity: breakdown.recommendedQuantity,
    totalLinearMetres: +(breakdown.recommendedQuantity * pieceLengthLm).toFixed(3),
    notes: getDefaultMitreNotes(line.flashingKind),
    source: 'user',
    assignedAt: new Date().toISOString(),
    orderedToWorkshop: false,
    orderedToCrm: false,
    ...(typeof avgPitchDeg === 'number' ? { pitchDeg: avgPitchDeg } : {}),
    ...(typeof line.eaveHeightM === 'number' ? { eaveHeightM: line.eaveHeightM } : {})
  };
}

function commitWithSnapshotRecompute(
  project: Project,
  nextSnapshot: ExactRoofModelSnapshot,
  actorName: string
): Project {
  const recomputed = recomputeJobGeometryState({
    project: {
      ...project,
      roofPlanModel: nextSnapshot
    },
    snapshot: nextSnapshot,
    actorName
  });
  return recomputed.project;
}

export function applyFlashingAssignmentOnProject(
  project: Project,
  assignment: RoofFlashingAssignment,
  actorName = 'Operator'
): FlashingActionOutcome {
  const model = project.roofPlanModel as ExactRoofModelSnapshot | undefined;
  if (!model) {
    return { ok: false, project, message: 'No roof model found on job.' };
  }
  const lines = getProjectAssignableLines(project);
  const matchedLine = lines.find((l) => l.lineId === assignment.lineId);
  const enriched: RoofFlashingAssignment = {
    ...assignment,
    ...(assignment.pitchDeg === undefined && matchedLine?.pitchesDeg?.[0] !== undefined
      ? { pitchDeg: matchedLine.pitchesDeg[0] }
      : {}),
    ...(assignment.eaveHeightM === undefined && matchedLine?.eaveHeightM !== undefined
      ? { eaveHeightM: matchedLine.eaveHeightM }
      : {})
  };
  const existing = Array.isArray(model.flashingAssignments) ? model.flashingAssignments : [];
  const prevConflicts = Array.isArray(model.flashingConflicts) ? model.flashingConflicts : [];

  const nextSnapshot: ExactRoofModelSnapshot = {
    ...model,
    flashingAssignments: [...existing.filter((a) => a.lineId !== enriched.lineId), enriched],
    flashingConflicts: prevConflicts.filter((c) => c.lineId !== enriched.lineId)
  };
  const nextProject = commitWithSnapshotRecompute(project, nextSnapshot, actorName);
  return {
    ok: true,
    project: nextProject,
    message: `Assigned ${enriched.profileName} to ${enriched.lineLabel}`
  };
}

export function removeFlashingAssignmentOnProject(
  project: Project,
  lineId: string,
  actorName = 'Operator'
): FlashingActionOutcome {
  const model = project.roofPlanModel as ExactRoofModelSnapshot | undefined;
  if (!model) {
    return { ok: false, project, message: 'No roof model found on job.' };
  }
  const existing = Array.isArray(model.flashingAssignments) ? model.flashingAssignments : [];
  const prevConflicts = Array.isArray(model.flashingConflicts) ? model.flashingConflicts : [];
  const nextSnapshot: ExactRoofModelSnapshot = {
    ...model,
    flashingAssignments: existing.filter((a) => a.lineId !== lineId),
    flashingConflicts: prevConflicts.filter((c) => c.lineId !== lineId)
  };
  const nextProject = commitWithSnapshotRecompute(project, nextSnapshot, actorName);
  return {
    ok: true,
    project: nextProject,
    message: 'Removed flashing assignment'
  };
}

export function resolveFlashingConflictOnProject(
  project: Project,
  lineId: string,
  action: 'keep_excluded' | 'rebuild_from_rule' | 'remove',
  actorName = 'Operator'
): FlashingActionOutcome {
  const model = project.roofPlanModel as ExactRoofModelSnapshot | undefined;
  if (!model) {
    return { ok: false, project, message: 'No roof model found on job.' };
  }
  const existingAssignments = Array.isArray(model.flashingAssignments)
    ? model.flashingAssignments
    : [];
  const prevConflicts: FlashingRebuildConflict[] = Array.isArray(model.flashingConflicts)
    ? model.flashingConflicts
    : [];

  if (action === 'remove') {
    return removeFlashingAssignmentOnProject(project, lineId, actorName);
  }

  if (action === 'keep_excluded') {
    const nextConflicts = prevConflicts.map((c) =>
      c.lineId === lineId ? { ...c, keptOverride: true } : c
    );
    const nextSnapshot: ExactRoofModelSnapshot = {
      ...model,
      flashingConflicts: nextConflicts
    };
    const nextProject = commitWithSnapshotRecompute(project, nextSnapshot, actorName);
    return {
      ok: true,
      project: nextProject,
      message: 'Kept manual override (excluded from BOM until reassigned or rebuilt)'
    };
  }

  // action === 'rebuild_from_rule'
  const lines = getProjectAssignableLines(project);
  const targetLine = lines.find((l) => l.lineId === lineId);
  if (!targetLine) {
    return {
      ok: false,
      project,
      message: 'Cannot rebuild from rule: roof edge no longer exists on model.'
    };
  }
  const libraryProfiles = getMergedProjectFlashingLibrary(project);
  const ruleSet = model.appliedRulesSnapshot || loadFlashingRuleSet();
  const context = getProjectFlashingRuleContext(project);
  const rebuilt = assignStandardFlashings([targetLine], context, libraryProfiles, ruleSet, []);
  const rebuiltAssign = rebuilt.assignments[0];
  if (!rebuiltAssign) {
    return {
      ok: false,
      project,
      message: `No active flashing rule matches ${targetLine.flashingKind} on "${targetLine.label}".`
    };
  }

  const nextSnapshot: ExactRoofModelSnapshot = {
    ...model,
    flashingAssignments: [...existingAssignments.filter((a) => a.lineId !== lineId), rebuiltAssign],
    flashingConflicts: prevConflicts.filter((c) => c.lineId !== lineId)
  };
  const nextProject = commitWithSnapshotRecompute(project, nextSnapshot, actorName);
  return {
    ok: true,
    project: nextProject,
    message: `Rebuilt "${targetLine.label}" from ${rebuiltAssign.profileName} rule`
  };
}

export function autoAssignStructuralFlashingsOnProject(
  project: Project,
  actorName = 'Operator'
): FlashingActionOutcome {
  const model = project.roofPlanModel as ExactRoofModelSnapshot | undefined;
  if (!model) {
    return { ok: false, project, message: 'No roof model found on job.' };
  }
  const lines = getProjectAssignableLines(project);
  if (lines.length === 0) {
    return { ok: false, project, message: 'No assignable roof lines on model yet.' };
  }
  const existing = Array.isArray(model.flashingAssignments) ? model.flashingAssignments : [];
  const prevConflicts = Array.isArray(model.flashingConflicts) ? model.flashingConflicts : [];
  const libraryProfiles = getMergedProjectFlashingLibrary(project);
  const ruleSet = model.appliedRulesSnapshot || loadFlashingRuleSet();
  const context = getProjectFlashingRuleContext(project);

  const res = assignStandardFlashings(lines, context, libraryProfiles, ruleSet, existing);
  const existingIds = new Set(existing.map((a) => a.lineId));
  const conflictIds = new Set(prevConflicts.map((c) => c.lineId));
  const added = res.assignments.filter((a) => !existingIds.has(a.lineId) && !conflictIds.has(a.lineId));

  if (added.length === 0) {
    return {
      ok: true,
      project,
      addedCount: 0,
      message: 'All rule-matched roof edges already have flashing assignments.'
    };
  }

  const nextSnapshot: ExactRoofModelSnapshot = {
    ...model,
    flashingAssignments: [...existing, ...added]
  };
  const nextProject = commitWithSnapshotRecompute(project, nextSnapshot, actorName);
  return {
    ok: true,
    project: nextProject,
    addedCount: added.length,
    message: `Auto-assigned ${added.length} structural flashing${added.length === 1 ? '' : 's'} from rules.`
  };
}
