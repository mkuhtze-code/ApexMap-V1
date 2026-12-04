import type { Project } from '../types/crm';
import type {
  AssignableRoofLine,
  EaveHeightConstraintConflict,
  ExactRoofModelSnapshot,
  LayoutResult,
  OrderPack,
  RoofBomSummary,
  RoofLevel,
  RoofPlane,
  SheetOrderMode,
  SheetSpec,
  TakeoffCompletenessReport
} from '../types/exactRoofing';
import { syncPlanesWithEaveHeightConstraints } from '../utils/eaveHeightSolver';
import {
  computeTruthfulRoofAreaM2,
  deduplicateRoofPlanes,
  getAssignableRoofLinesMultiLevel
} from '../utils/exactRoofingEngine';
import { createRoofPipelineState, ensureBom, ensureLayout } from '../utils/roofPipeline';
import { detectStaleFlashingAssignments, type StaleFlashingReport } from '../utils/flashingRules';
import { evaluateTakeoffCompleteness } from '../utils/takeoffCompleteness';
import { DEFAULT_ARCHITECTURAL_PROFILES } from '../utils/sheetMetalGeometry';
import { syncWallPlanWithRoof } from '../utils/wallCladdingEngine';

export const DEFAULT_MCP_SHEET_SPEC: SheetSpec = {
  coverWidth: 0.762,
  maxLength: 6.0,
  endLap: 0.15,
  overhang: 0.05
};

export function extractLevelsFromSnapshot(
  snapshot: ExactRoofModelSnapshot | undefined | null
): RoofLevel[] {
  if (!snapshot) return [];
  if (Array.isArray(snapshot.levels) && snapshot.levels.length > 0) {
    return snapshot.levels;
  }
  if (snapshot.outline && Array.isArray(snapshot.outline.points) && snapshot.outline.points.length >= 3) {
    return [
      {
        id: snapshot.activeLevelId || snapshot.outline.levelId || 'level-1',
        code: 'L1',
        name: 'Main Roof',
        eaveHeightM: snapshot.outline.edges[0]?.eaveHeightM ?? 2.7,
        outline: {
          ...snapshot.outline,
          levelId: snapshot.activeLevelId || snapshot.outline.levelId || 'level-1'
        },
        skeleton: snapshot.skeleton || []
      }
    ];
  }
  return [];
}

export interface RecomputeJobGeometryResult {
  project: Project;
  snapshot: ExactRoofModelSnapshot;
  levels: RoofLevel[];
  planes: RoofPlane[];
  conflicts: EaveHeightConstraintConflict[];
  warnings: string[];
  assignableLines: AssignableRoofLine[];
  staleFlashingReport: StaleFlashingReport;
  layout: LayoutResult | null;
  bom: RoofBomSummary;
  orderPack: OrderPack;
  completenessReport: TakeoffCompletenessReport;
}

/**
 * Recomputes dependent roof state through the exact same domain pipeline as ExactRoofingHub:
 * eave constraints -> planes -> assignable lines -> flashing assignment sync -> wallPlan sync -> layout -> BOM -> OrderPack -> completeness.
 */
export function recomputeJobGeometryState(params: {
  project: Project;
  snapshot?: ExactRoofModelSnapshot;
  sheetOrderMode?: SheetOrderMode;
  resetUnpinnedToLevelDefault?: boolean;
  actorName?: string;
}): RecomputeJobGeometryResult {
  const baseSnapshot: ExactRoofModelSnapshot | undefined =
    params.snapshot ?? (params.project.roofPlanModel as ExactRoofModelSnapshot | undefined);

  if (!baseSnapshot) {
    throw new Error('Job does not have an ExactRoofing roofPlanModel to recompute.');
  }

  const levels = extractLevelsFromSnapshot(baseSnapshot);
  const rawPlanes = deduplicateRoofPlanes(baseSnapshot.planes || []);

  // 1. Eave constraint solver & plane Z synchronization
  const { planes: syncedPlanes, solution: eaveSolution } = syncPlanesWithEaveHeightConstraints(
    levels,
    rawPlanes,
    {
      resetUnpinnedToLevelDefault: params.resetUnpinnedToLevelDefault
    }
  );

  // 2. Refresh assignable roof lines & sync flashing assignments whose length/kind/pitch drifted
  const assets = baseSnapshot.assets || [];
  const pitchBreaks = baseSnapshot.pitchBreaks || [];
  const assignableLines = getAssignableRoofLinesMultiLevel(
    levels,
    syncedPlanes,
    assets,
    pitchBreaks
  );
  const existingAssignments = baseSnapshot.flashingAssignments || [];
  const staleFlashingReport = detectStaleFlashingAssignments(assignableLines, existingAssignments);

  const warnings: string[] = [];
  if (staleFlashingReport.staleItems.length > 0) {
    warnings.push(
      `Synchronized ${staleFlashingReport.staleItems.length} flashing assignment(s) after geometry changes.`
    );
  }
  if (staleFlashingReport.orphanAssignments.length > 0) {
    warnings.push(
      `${staleFlashingReport.orphanAssignments.length} orphaned flashing assignment(s) no longer match an active roof line and were removed.`
    );
  }

  // 3. Synchronize wall plan if present
  const syncedWallPlan = baseSnapshot.wallPlan
    ? syncWallPlanWithRoof(baseSnapshot.wallPlan, levels, syncedPlanes)
    : baseSnapshot.wallPlan ?? null;

  // 4. Rebuild cutting layout, BOM, and OrderPack via RoofPipeline
  const sheetOrderMode: SheetOrderMode =
    params.sheetOrderMode ?? baseSnapshot.sheetOrderMode ?? 'practical';

  let pipe = createRoofPipelineState({
    levels,
    planes: syncedPlanes,
    dirty: { skeleton: false, faces: false, layout: syncedPlanes.length > 0, bom: true }
  });

  if (syncedPlanes.length > 0) {
    pipe = ensureLayout(pipe, {
      sheetSpec: DEFAULT_MCP_SHEET_SPEC,
      sheetOrderMode,
      startPlaneId: baseSnapshot.startPlaneId ?? undefined,
      assets,
      pitchBreaks,
      strictDirtyCheck: true
    }).state;
  }

  const completenessBeforePack = evaluateTakeoffCompleteness({
    levels,
    planes: syncedPlanes,
    assignableLines,
    flashingAssignments: staleFlashingReport.syncedAssignments,
    wallPlan: syncedWallPlan,
    assets,
    areaSanity: pipe.areaSanity,
    outOfScopeLineIds: baseSnapshot.outOfScopeLineIds,
    outOfScopeKinds: baseSnapshot.outOfScopeKinds
  });

  const libraryProfiles = [
    ...(params.project.flashingProfiles || []),
    ...DEFAULT_ARCHITECTURAL_PROFILES
  ];

  const bomRes = ensureBom(pipe, {
    sheetSpec: DEFAULT_MCP_SHEET_SPEC,
    sheetOrderMode,
    startPlaneId: baseSnapshot.startPlaneId ?? undefined,
    assets,
    pitchBreaks,
    assignments: staleFlashingReport.syncedAssignments,
    assignableLines,
    strictDirtyCheck: syncedPlanes.length > 0,
    strictAreaSanity: false,
    project: params.project,
    libraryProfiles,
    wallPlan: syncedWallPlan,
    completenessReport: completenessBeforePack,
    locked: baseSnapshot.measureLocked,
    confirmedAt: baseSnapshot.measureConfirmedAt,
    confirmedBy: baseSnapshot.measureConfirmedBy,
    roofProfileFamily: baseSnapshot.roofProfileFamily,
    ventedRidge: baseSnapshot.ventedRidge,
    ruleSetVersion: baseSnapshot.ruleSetVersion,
    ruleSetCapturedAt: baseSnapshot.ruleSetCapturedAt,
    ruleSetRevision: baseSnapshot.ruleSetRevision
  });

  const primaryLevel = levels[0];
  const modeledArea = computeTruthfulRoofAreaM2(syncedPlanes);
  const nowIso = new Date().toISOString();

  const updatedSnapshot: ExactRoofModelSnapshot = {
    ...baseSnapshot,
    sheetOrderMode,
    outline: primaryLevel?.outline ?? baseSnapshot.outline,
    skeleton: primaryLevel?.skeleton ?? baseSnapshot.skeleton,
    planes: syncedPlanes,
    levels,
    activeLevelId: baseSnapshot.activeLevelId || primaryLevel?.id || 'level-1',
    flashingAssignments: staleFlashingReport.syncedAssignments,
    wallPlan: syncedWallPlan,
    layout: bomRes.state.layout ?? undefined,
    bom: bomRes.bom,
    orderPack: bomRes.orderPack,
    lastUpdatedAt: nowIso,
    updatedBy: params.actorName || baseSnapshot.updatedBy || 'MCP Agent'
  };

  const updatedProject: Project = {
    ...params.project,
    roofAreaM2: modeledArea > 0 ? modeledArea : params.project.roofAreaM2,
    roofPlanModel: updatedSnapshot
  };

  return {
    project: updatedProject,
    snapshot: updatedSnapshot,
    levels,
    planes: syncedPlanes,
    conflicts: eaveSolution.conflicts,
    warnings,
    assignableLines,
    staleFlashingReport,
    layout: bomRes.state.layout,
    bom: bomRes.bom,
    orderPack: bomRes.orderPack!,
    completenessReport: completenessBeforePack
  };
}
