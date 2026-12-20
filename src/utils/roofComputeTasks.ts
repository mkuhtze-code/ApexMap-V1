import type {
  AssignableRoofLine,
  LayoutResult,
  RoofAsset,
  RoofFlashingAssignment,
  RoofLevel,
  RoofPlane,
  SheetOrderComparisonSummary,
  SheetOrderMode,
  SheetSpec,
  PitchBreakLine
} from '../types/exactRoofing';
import type { OffcutConfig, OffcutSiteOverride } from '../types/offcutPlan';
import { createRoofPipelineState, ensureLayout, computeSheetOrderComparisonViaPipeline } from './roofPipeline';
import { runDeterministicRoofAudit, type DeterministicRoofAuditReport } from './exactRoofingAiBridge';

export type RoofLayoutRequest = {
  levels: RoofLevel[];
  planes: RoofPlane[];
  sheetSpec: SheetSpec;
  sheetOrderMode?: SheetOrderMode;
  startPlaneId?: string;
  siteOverride?: OffcutSiteOverride;
  offcutConfig?: OffcutConfig;
  offcutProfileKey?: string;
  assets?: RoofAsset[];
  pitchBreaks?: PitchBreakLine[];
  defaultPitchDeg?: number;
  preserveUserDeleted?: boolean;
  allowFaceRebuild?: boolean;
};

export type RoofLayoutResult = {
  layout: LayoutResult | null;
  areaSanity: { ok: boolean; warning?: string };
  levels?: RoofLevel[];
  planes?: RoofPlane[];
};

export type RoofComparisonRequest = {
  levels: RoofLevel[];
  planes: RoofPlane[];
  sheetSpec: SheetSpec;
  currentLayout?: LayoutResult | null;
  startPlaneId?: string;
  siteOverride?: OffcutSiteOverride;
  offcutConfig?: OffcutConfig;
  offcutProfileKey?: string;
  assets?: RoofAsset[];
  pitchBreaks?: PitchBreakLine[];
};

export type RoofAuditRequest = {
  planes: RoofPlane[];
  levels: RoofLevel[];
  layout: LayoutResult | null;
  sheetSpec: SheetSpec;
  assignableLines: AssignableRoofLine[];
  flashingAssignments: RoofFlashingAssignment[];
  assets?: RoofAsset[];
  pitchBreaks?: PitchBreakLine[];
  profileName?: string;
  windZone?: string;
  prevailingWind?: string;
  offcutConfig?: OffcutConfig;
  offcutProfileKey?: string;
  siteOverride?: OffcutSiteOverride;
};

export type RoofComputeAction = 'layout' | 'comparison' | 'audit';

export type RoofComputeRequest =
  | { id: number; action: 'layout'; payload: RoofLayoutRequest }
  | { id: number; action: 'comparison'; payload: RoofComparisonRequest }
  | { id: number; action: 'audit'; payload: RoofAuditRequest };

export type RoofComputeResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

export function runRoofLayout(payload: RoofLayoutRequest): RoofLayoutResult {
  const allowFaceRebuild = Boolean(payload.allowFaceRebuild && payload.planes.length === 0);
  const state = createRoofPipelineState({
    levels: payload.levels,
    planes: payload.planes,
    dirty: { faces: allowFaceRebuild, layout: true }
  });
  const ensured = ensureLayout(state, {
    sheetSpec: payload.sheetSpec,
    sheetOrderMode: payload.sheetOrderMode,
    startPlaneId: payload.startPlaneId,
    siteOverride: payload.siteOverride,
    offcutConfig: payload.offcutConfig,
    offcutProfileKey: payload.offcutProfileKey,
    assets: payload.assets,
    pitchBreaks: payload.pitchBreaks,
    defaultPitchDeg: payload.defaultPitchDeg,
    preserveUserDeleted: payload.preserveUserDeleted,
    strictDirtyCheck: !allowFaceRebuild
  });
  return {
    layout: ensured.layout,
    areaSanity: ensured.areaSanity,
    ...(allowFaceRebuild
      ? { levels: ensured.state.levels, planes: ensured.state.planes }
      : {})
  };
}

export function runRoofComparison(payload: RoofComparisonRequest): SheetOrderComparisonSummary | undefined {
  return computeSheetOrderComparisonViaPipeline({
    levels: payload.levels,
    planes: payload.planes,
    sheetSpec: payload.sheetSpec,
    currentLayout: payload.currentLayout,
    startPlaneId: payload.startPlaneId,
    siteOverride: payload.siteOverride,
    offcutConfig: payload.offcutConfig,
    offcutProfileKey: payload.offcutProfileKey,
    assets: payload.assets,
    pitchBreaks: payload.pitchBreaks
  });
}

export function runRoofAudit(payload: RoofAuditRequest): DeterministicRoofAuditReport {
  return runDeterministicRoofAudit({
    planes: payload.planes,
    levels: payload.levels,
    layout: payload.layout,
    sheetSpec: payload.sheetSpec,
    assignableLines: payload.assignableLines,
    flashingAssignments: payload.flashingAssignments,
    assets: payload.assets,
    pitchBreaks: payload.pitchBreaks,
    profileName: payload.profileName,
    windZone: payload.windZone,
    prevailingWind: payload.prevailingWind,
    offcutConfig: payload.offcutConfig,
    offcutProfileKey: payload.offcutProfileKey,
    siteOverride: payload.siteOverride
  });
}
