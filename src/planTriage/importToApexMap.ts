import type {
  EdgeType,
  PlanEdge,
  RoofLevel,
  RoofOutline,
  RoofProfileFamily,
  SkeletonLine,
  VentedRidgeOption,
  WindZoneCode
} from '../types/exactRoofing';
import type { EnvelopeIntent, EnvelopeIntentBody, TriageEdgeType } from './types';

export interface ImportedOpeningItem {
  type: 'skylight' | 'penetration';
  center: { x: number; y: number };
  widthM: number;
  depthM: number;
  label?: string;
}

export interface ImportedEnvelopeModel {
  level: RoofLevel;
  additionalLevels: RoofLevel[];
  roofProfileFamily: Exclude<RoofProfileFamily, '*'>;
  windZone: WindZoneCode;
  ventedRidge: VentedRidgeOption;
  defaultPitchDeg: number;
  flashingHints: EnvelopeIntent['flashingHints'];
  openings: ImportedOpeningItem[];
  intakeSource?: EnvelopeIntent['intakeSource'];
  aerialProvenance?: EnvelopeIntent['aerialProvenance'];
  isBestEffortPartial?: boolean;
  importWarnings?: string[];
}

export interface ImportEnvelopeIntentOptions {
  allowBestEffortPartial?: boolean;
}

function mapTriageEdgeTypeToEngine(type: TriageEdgeType): EdgeType {
  switch (type) {
    case 'eave':
      return 'outline';
    case 'gable':
      return 'verge';
    case 'wall':
      return 'wall';
    case 'apron':
      return 'apron';
    case 'unclassified':
    default:
      return 'unclassified';
  }
}

function mapProfileFamily(raw: string | null): Exclude<RoofProfileFamily, '*'> {
  if (raw === 'trapezoidal') return 'trapezoidal';
  if (raw === 'standing_seam') return 'standing_seam';
  return 'corrugate';
}

function mapBodyToRoofLevel(
  body: EnvelopeIntentBody,
  index: number,
  intent: EnvelopeIntent
): RoofLevel {
  const levelId = `level-${index + 1}`;
  const defaultEaveHeightM = intent.eaveHeightM ?? 2.7;

  const edges: PlanEdge[] = body.outline.map((pt, idx) => {
    const next = body.outline[(idx + 1) % body.outline.length];
    const edgeMeta = body.edges[idx];
    const mappedType = mapTriageEdgeTypeToEngine(edgeMeta?.type ?? 'unclassified');
    const resolvedEaveH =
      edgeMeta?.eaveHeightM ??
      (mappedType === 'outline' ? defaultEaveHeightM : undefined);
    const isExplicitStepPin =
      typeof edgeMeta?.eaveHeightM === 'number' &&
      Number.isFinite(edgeMeta.eaveHeightM) &&
      Math.abs(edgeMeta.eaveHeightM - defaultEaveHeightM) > 0.015;

    return {
      id: `edge-${levelId}-out-${idx + 1}`,
      from: { x: pt.x, y: pt.y },
      to: { x: next.x, y: next.y },
      type: mappedType,
      levelId,
      ...(resolvedEaveH !== undefined ? { eaveHeightM: resolvedEaveH } : {}),
      ...(isExplicitStepPin ? { eaveHeightPinned: true } : {}),
      ...(mappedType === 'wall' ? { hasWall: true } : {})
    };
  });

  const holes = body.holes.map((ring, holeIdx) => {
    const holeEdges: PlanEdge[] = ring.map((pt, edgeIdx) => {
      const next = ring[(edgeIdx + 1) % ring.length];
      return {
        id: `edge-${levelId}-hole-${holeIdx + 1}-${edgeIdx + 1}`,
        from: { x: pt.x, y: pt.y },
        to: { x: next.x, y: next.y },
        type: 'outline',
        eaveHeightM: defaultEaveHeightM,
        levelId
      };
    });
    return {
      id: `${levelId}-hole-${holeIdx + 1}`,
      points: ring.map((p) => ({ x: p.x, y: p.y })),
      edges: holeEdges
    };
  });

  const outline: RoofOutline = {
    id: `outline-triage-${intent.fixtureId || 'imported'}-${index + 1}`,
    levelId,
    points: body.outline.map((p) => ({ x: p.x, y: p.y })),
    edges,
    ...(holes.length > 0 ? { holes } : {})
  };

  const skeleton: SkeletonLine[] = body.skeleton.map((s, idx) => ({
    id: `triage-${levelId}-skel-${idx + 1}`,
    from: { x: s.from.x, y: s.from.y },
    to: { x: s.to.x, y: s.to.y },
    suggestedType: s.type,
    levelId
  }));

  const fallbackName =
    body.label || (index === 0 ? 'Main Roof (Triage)' : `Secondary Roof ${index + 1}`);

  return {
    id: levelId,
    code: `L${index + 1}`,
    name: fallbackName,
    eaveHeightM: defaultEaveHeightM,
    outline,
    skeleton
  };
}

/**
 * Maps a confirmed EnvelopeIntent onto ApexMap's existing RoofLevel + PlanEdge + SkeletonLine model.
 * Supports multi-body detached roofs (additionalLevels), partial best-effort soft-fail, and openings metadata.
 * NEVER calls generateSkeletonLines, ensureFaces, or runTakeoffPlaybook.
 */
export function importEnvelopeIntent(
  intent: EnvelopeIntent,
  options?: ImportEnvelopeIntentOptions
): ImportedEnvelopeModel {
  const allowBestEffort = Boolean(options?.allowBestEffortPartial);
  if (!allowBestEffort && intent.blockers.length > 0) {
    throw new Error(`Cannot import EnvelopeIntent with blockers: ${intent.blockers.join(', ')}`);
  }
  if (allowBestEffort && (!intent.scale || intent.blockers.includes('missing scale'))) {
    throw new Error('Cannot import partial EnvelopeIntent without a scale.');
  }

  const activeBodies = intent.bodies.filter(
    (b) => b.included !== false && b.outline.length >= 3
  );
  const primaryBody = activeBodies[0];
  if (!primaryBody) {
    throw new Error('Cannot import EnvelopeIntent: missing primary roof body outline.');
  }

  const mappedLevels = activeBodies.map((b, idx) => mapBodyToRoofLevel(b, idx, intent));

  const level = mappedLevels[0];
  const additionalLevels = mappedLevels.slice(1);

  const openings: ImportedOpeningItem[] = (intent.openings ?? []).map((op) => ({
    type: op.type,
    center: { x: op.center.x, y: op.center.y },
    widthM: op.widthM ?? (op.type === 'skylight' ? 1.2 : 0.6),
    depthM: op.depthM ?? (op.type === 'skylight' ? 0.8 : 0.6),
    ...(op.label ? { label: op.label } : {})
  }));

  const importWarnings =
    allowBestEffort
      ? [...new Set([...intent.blockers, ...(intent.warnings ?? [])])]
      : undefined;

  return {
    level,
    additionalLevels,
    roofProfileFamily: mapProfileFamily(intent.profileFamily),
    windZone: intent.windZone ?? 'M',
    ventedRidge: intent.ventedRidge ?? 'none',
    defaultPitchDeg: primaryBody.pitchDeg ?? intent.pitchDeg ?? 22.5,
    flashingHints: intent.flashingHints,
    openings,
    ...(intent.intakeSource ? { intakeSource: intent.intakeSource } : {}),
    ...(intent.aerialProvenance ? { aerialProvenance: intent.aerialProvenance } : {}),
    ...(allowBestEffort ? { isBestEffortPartial: true, importWarnings } : {})
  };
}
