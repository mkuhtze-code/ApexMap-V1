import {
  EaveHeightConstraintConflict,
  PlanEdge,
  Point2D,
  RoofLevel,
  RoofOutline,
  RoofPlane,
  SkeletonLine
} from '../types/exactRoofing';

export interface LevelEaveHeightConstraintSolution {
  levelId: string;
  pinnedEdgeIds: Set<string>;
  pinnedEdgeHeights: Map<string, number>;
  planeHeightsById: Map<string, number>;
  edgeHeightsById: Map<string, number>;
  conflictPoints: Point2D[];
  conflicts: EaveHeightConstraintConflict[];
  hasActivePins: boolean;
}

export interface MultiLevelEaveHeightSolution {
  byLevelId: Map<string, LevelEaveHeightConstraintSolution>;
  planeHeightsById: Map<string, number>;
  conflicts: EaveHeightConstraintConflict[];
}

const PIN_TOL_M = 0.04;
const CORNER_PIN_TOL_M = 0.03;
const SEAM_TWIST_TOL_M = 0.05;

function pDist(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pDistToSeg(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-9) return pDist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function collectAllOutlineEdges(outline?: RoofOutline): PlanEdge[] {
  if (!outline) return [];
  const holesEdges = (outline.holes || []).flatMap((h) => h.edges || []);
  return [...(outline.edges || []), ...holesEdges];
}

/**
 * Returns true if the edge carries an explicit user/verified pin.
 * Baseline uniform level plate stamps (`eaveHeightPinned` undefined/false) return false
 * so default facets + pitch behaviour remains untouched.
 */
export function isEdgeEaveHeightPinned(
  edge: Pick<PlanEdge, 'eaveHeightPinned' | 'eaveHeightM'> | undefined | null
): boolean {
  return getPinnedEdgeHeightM(edge) !== null;
}

/**
 * Returns the explicit pinned eave height (m) on a PlanEdge, or null if unpinned.
 */
export function getPinnedEdgeHeightM(
  edge: Pick<PlanEdge, 'eaveHeightPinned' | 'eaveHeightM'> | undefined | null
): number | null {
  if (!edge) return null;
  if (edge.eaveHeightPinned !== true) return null;
  if (typeof edge.eaveHeightM !== 'number' || !Number.isFinite(edge.eaveHeightM)) return null;
  return +edge.eaveHeightM.toFixed(3);
}

/**
 * Computes the vertical rise (metres above its own eave plate) of `plane` at horizontal point `pt`.
 * Matches `getPlaneElevationAtPoint` rise math bit-for-bit.
 */
export function computePlaneRiseAtPoint(
  pt: Point2D,
  plane: RoofPlane,
  outline?: RoofOutline
): number {
  const allEdges = collectAllOutlineEdges(outline);
  const baseEdgeId = plane.eaveEdgeId.includes('__sub')
    ? plane.eaveEdgeId.split('__sub')[0]
    : plane.eaveEdgeId;
  const eaveEdge =
    allEdges.find((e) => e.id === plane.eaveEdgeId) ||
    allEdges.find((e) => e.id === baseEdgeId);

  const pA = eaveEdge?.from || plane.planPolygon[0] || { x: 0, y: 0 };
  const pB = eaveEdge?.to || plane.planPolygon[1] || pA;
  const dx = pB.x - pA.x;
  const dy = pB.y - pA.y;
  const len = Math.hypot(dx, dy) || 1;
  const uVec = { x: dx / len, y: dy / len };
  const vVec = { x: -uVec.y, y: uVec.x };

  const cx =
    plane.planPolygon.length > 0
      ? plane.planPolygon.reduce((a, b) => a + b.x, 0) / plane.planPolygon.length
      : pA.x;
  const cy =
    plane.planPolygon.length > 0
      ? plane.planPolygon.reduce((a, b) => a + b.y, 0) / plane.planPolygon.length
      : pA.y;
  const dot = (cx - pA.x) * vVec.x + (cy - pA.y) * vVec.y;
  let vInward = vVec;
  if (plane.runDirection && Math.hypot(plane.runDirection.x, plane.runDirection.y) > 0.1) {
    const rLen = Math.hypot(plane.runDirection.x, plane.runDirection.y);
    vInward = { x: plane.runDirection.x / rLen, y: plane.runDirection.y / rLen };
  } else if (dot < 0) {
    vInward = { x: -vVec.x, y: -vVec.y };
  }

  const vDist = Math.max(0, (pt.x - pA.x) * vInward.x + (pt.y - pA.y) * vInward.y);
  const pitchRad = (Math.max(0, Math.min(80, plane.pitchDeg ?? 22.5)) * Math.PI) / 180;
  return vDist * Math.tan(pitchRad);
}

interface PlaneCoupleEdge {
  neighborIdx: number;
  /** h_neighbor = h_current + offset */
  offset: number;
  seamTwistM: number;
  sharedPts: Point2D[];
}

function collectSharedContacts(polyA: Point2D[], polyB: Point2D[]): Point2D[] {
  const contacts: Point2D[] = [];
  const pushUnique = (pt: Point2D) => {
    if (!contacts.some((c) => pDist(c, pt) <= 0.12)) {
      contacts.push({ x: +pt.x.toFixed(4), y: +pt.y.toFixed(4) });
    }
  };

  for (const va of polyA) {
    if (
      polyB.some((vb, idx) => pDistToSeg(va, vb, polyB[(idx + 1) % polyB.length]) <= 0.14)
    ) {
      pushUnique(va);
    }
  }
  for (const vb of polyB) {
    if (
      polyA.some((va, idx) => pDistToSeg(vb, va, polyA[(idx + 1) % polyA.length]) <= 0.14)
    ) {
      pushUnique(vb);
    }
  }
  return contacts;
}

function isStepAbutmentOnlyContact(
  contacts: Point2D[],
  abutmentLines: { from: Point2D; to: Point2D }[]
): boolean {
  if (contacts.length === 0 || abutmentLines.length === 0) return false;
  const allPointsOnAbutment = contacts.every((pt) =>
    abutmentLines.some((ab) => pDistToSeg(pt, ab.from, ab.to) <= 0.16)
  );
  if (!allPointsOnAbutment) return false;
  if (contacts.length === 1) return true;
  // Also ensure the contact midpoint rests on the wall/apron seam rather than bridging an interior ridge
  const mid = {
    x: contacts.reduce((s, p) => s + p.x, 0) / contacts.length,
    y: contacts.reduce((s, p) => s + p.y, 0) / contacts.length
  };
  return abutmentLines.some((ab) => pDistToSeg(mid, ab.from, ab.to) <= 0.2);
}

/**
 * Solves per-eave height hard constraints within a single roof level strictly along connected
 * structural components. Unpinned components retain baseline behaviour with zero mutation.
 */
export function solveLevelEaveHeightConstraints(
  level: RoofLevel,
  levelPlanes: RoofPlane[]
): LevelEaveHeightConstraintSolution {
  const levelId = level.id || 'level-1';
  const levelDefaultH = Number.isFinite(level.eaveHeightM) ? +level.eaveHeightM.toFixed(3) : 2.7;
  const allEdges = collectAllOutlineEdges(level.outline);
  const pinnedEdgeHeights = new Map<string, number>();
  const pinnedEdgeIds = new Set<string>();

  allEdges.forEach((e) => {
    const pinH = getPinnedEdgeHeightM(e);
    if (pinH !== null) {
      pinnedEdgeHeights.set(e.id, pinH);
      pinnedEdgeIds.add(e.id);
    }
  });

  const structuralPlanes = levelPlanes.filter(
    (p) => !p.isVirtualAssetPlane && p.planPolygon.length >= 3
  );
  const planeHeightsById = new Map<string, number>();
  const edgeHeightsById = new Map<string, number>();
  const conflicts: EaveHeightConstraintConflict[] = [];
  const conflictPoints: Point2D[] = [];

  const pushConflictPoint = (pt: Point2D) => {
    if (!conflictPoints.some((c) => pDist(c, pt) <= 0.12)) {
      conflictPoints.push({ x: +pt.x.toFixed(4), y: +pt.y.toFixed(4) });
    }
  };

  // Helper to resolve explicit pinned height for a structural plane (supports split __sub edges)
  const getPlanePinnedHeight = (plane: RoofPlane): { edgeId: string; z: number } | null => {
    if (pinnedEdgeHeights.has(plane.eaveEdgeId)) {
      return { edgeId: plane.eaveEdgeId, z: pinnedEdgeHeights.get(plane.eaveEdgeId)! };
    }
    if (plane.eaveEdgeId.includes('__sub')) {
      const parentId = plane.eaveEdgeId.split('__sub')[0];
      if (pinnedEdgeHeights.has(parentId)) {
        return { edgeId: parentId, z: pinnedEdgeHeights.get(parentId)! };
      }
    }
    return null;
  };

  // Fast path: ZERO pinned edges on this level -> 100% baseline behaviour
  if (pinnedEdgeIds.size === 0) {
    structuralPlanes.forEach((p) => {
      const matchingEdge = allEdges.find((e) => e.id === p.eaveEdgeId);
      const baseH = p.eaveHeightM ?? matchingEdge?.eaveHeightM ?? levelDefaultH;
      planeHeightsById.set(p.id, +baseH.toFixed(3));
    });
    allEdges.forEach((e) => {
      const matchingPlane = structuralPlanes.find(
        (p) => p.eaveEdgeId === e.id || p.eaveEdgeId.startsWith(`${e.id}__sub`)
      );
      edgeHeightsById.set(e.id, +(matchingPlane?.eaveHeightM ?? e.eaveHeightM ?? levelDefaultH).toFixed(3));
    });
    return {
      levelId,
      pinnedEdgeIds,
      pinnedEdgeHeights,
      planeHeightsById,
      edgeHeightsById,
      conflictPoints,
      conflicts,
      hasActivePins: false
    };
  }

  // 1. Direct corner-to-corner conflicts between two pinned eave edges sharing an outline corner
  const pinnedOutlineEaves = allEdges.filter(
    (e) => e.type === 'outline' && pinnedEdgeHeights.has(e.id)
  );
  for (let i = 0; i < pinnedOutlineEaves.length; i++) {
    for (let j = i + 1; j < pinnedOutlineEaves.length; j++) {
      const eA = pinnedOutlineEaves[i];
      const eB = pinnedOutlineEaves[j];
      const zA = pinnedEdgeHeights.get(eA.id)!;
      const zB = pinnedEdgeHeights.get(eB.id)!;
      const diff = Math.abs(zA - zB);
      if (diff <= CORNER_PIN_TOL_M) continue;

      const cornersA = [eA.from, eA.to];
      const cornersB = [eB.from, eB.to];
      let sharedCorner: Point2D | null = null;
      for (const ca of cornersA) {
        if (cornersB.some((cb) => pDist(ca, cb) <= 0.12)) {
          sharedCorner = ca;
          break;
        }
      }
      if (sharedCorner) {
        pushConflictPoint(sharedCorner);
        conflicts.push({
          id: `eave-corner-conflict-${levelId}-${eA.id}-${eB.id}`,
          levelId,
          levelCode: level.code,
          reason: 'corner_pin_mismatch',
          message: `Pinned eaves meet at a corner with conflicting heights (${zA.toFixed(2)} m vs ${zB.toFixed(2)} m).`,
          edgeIds: [eA.id, eB.id],
          planeIds: structuralPlanes
            .filter((p) => p.eaveEdgeId === eA.id || p.eaveEdgeId === eB.id)
            .map((p) => p.id),
          discrepancyM: +diff.toFixed(3),
          conflictPoints: [{ ...sharedCorner }]
        });
      }
    }
  }

  // 2. Build planar continuity graph across structural planes (excluding explicit wall/apron steps)
  const abutmentLines: { from: Point2D; to: Point2D }[] = [];
  allEdges.forEach((e) => {
    if (e.type === 'wall' || e.type === 'apron') {
      abutmentLines.push({ from: e.from, to: e.to });
    }
  });
  (level.skeleton || []).forEach((s) => {
    if (s.suggestedType === 'wall' || s.suggestedType === 'apron') {
      abutmentLines.push({ from: s.from, to: s.to });
    }
  });

  const adj = new Map<number, PlaneCoupleEdge[]>();
  for (let i = 0; i < structuralPlanes.length; i++) adj.set(i, []);

  for (let i = 0; i < structuralPlanes.length; i++) {
    for (let j = i + 1; j < structuralPlanes.length; j++) {
      const pI = structuralPlanes[i];
      const pJ = structuralPlanes[j];
      const contacts = collectSharedContacts(pI.planPolygon, pJ.planPolygon);
      if (contacts.length === 0) continue;
      if (isStepAbutmentOnlyContact(contacts, abutmentLines)) continue;

      const deltas = contacts.map(
        (pt) => computePlaneRiseAtPoint(pt, pJ, level.outline) - computePlaneRiseAtPoint(pt, pI, level.outline)
      );
      const meanDelta = deltas.reduce((s, d) => s + d, 0) / deltas.length;
      const seamTwistM = Math.max(...deltas) - Math.min(...deltas);

      adj.get(i)!.push({
        neighborIdx: j,
        offset: -meanDelta,
        seamTwistM,
        sharedPts: contacts
      });
      adj.get(j)!.push({
        neighborIdx: i,
        offset: +meanDelta,
        seamTwistM,
        sharedPts: contacts
      });
    }
  }

  // 3. Partition into connected components & solve each component independently
  const visitedComp = new Set<number>();
  const recordedPairConflicts = new Set<string>();

  for (let startIdx = 0; startIdx < structuralPlanes.length; startIdx++) {
    if (visitedComp.has(startIdx)) continue;
    const compIndices: number[] = [];
    const stack = [startIdx];
    visitedComp.add(startIdx);
    while (stack.length > 0) {
      const cur = stack.pop()!;
      compIndices.push(cur);
      for (const edge of adj.get(cur) || []) {
        if (!visitedComp.has(edge.neighborIdx)) {
          visitedComp.add(edge.neighborIdx);
          stack.push(edge.neighborIdx);
        }
      }
    }

    // Identify pinned seeds within THIS connected component only
    const compPins = new Map<number, { edgeId: string; z: number }>();
    compIndices.forEach((idx) => {
      const pin = getPlanePinnedHeight(structuralPlanes[idx]);
      if (pin) compPins.set(idx, pin);
    });

    if (compPins.size === 0) {
      // Unpinned component: MUST NOT be forced to match any pinned edge elsewhere on the job
      compIndices.forEach((idx) => {
        const pl = structuralPlanes[idx];
        const matchingEdge = allEdges.find((e) => e.id === pl.eaveEdgeId);
        // Only preserve edge explicit baseline or level default; never preserve stale propagated heights
        const baseH = matchingEdge?.eaveHeightM ?? levelDefaultH;
        planeHeightsById.set(pl.id, +baseH.toFixed(3));
      });
      continue;
    }

    // Connected component has >= 1 pinned edges -> seed with pins and propagate via facets + pitch
    const solvedCompH = new Map<number, number>();
    const queue: number[] = [];
    const sortedPinIndices = Array.from(compPins.keys()).sort((a, b) =>
      structuralPlanes[a].id.localeCompare(structuralPlanes[b].id)
    );
    sortedPinIndices.forEach((idx) => {
      solvedCompH.set(idx, compPins.get(idx)!.z);
      queue.push(idx);
    });

    let qHead = 0;
    while (qHead < queue.length) {
      const u = queue[qHead++];
      const hu = solvedCompH.get(u)!;
      const pU = structuralPlanes[u];

      for (const link of adj.get(u) || []) {
        const v = link.neighborIdx;
        const pV = structuralPlanes[v];
        const pairKey = u < v ? `${u}:${v}` : `${v}:${u}`;

        if (link.seamTwistM > SEAM_TWIST_TOL_M && !recordedPairConflicts.has(`twist:${pairKey}`)) {
          recordedPairConflicts.add(`twist:${pairKey}`);
          link.sharedPts.forEach(pushConflictPoint);
          conflicts.push({
            id: `eave-seam-twist-${levelId}-${pU.id}-${pV.id}`,
            levelId,
            levelCode: level.code,
            reason: 'pin_seam_twist',
            message: `Pinned slope on ${pU.code} (${pU.pitchDeg} °) twists against ${pV.code} (${pV.pitchDeg} °) by ${link.seamTwistM.toFixed(2)} m along shared hip/valley.`,
            edgeIds: Array.from(new Set([pU.eaveEdgeId, pV.eaveEdgeId])),
            planeIds: [pU.id, pV.id],
            discrepancyM: +link.seamTwistM.toFixed(3),
            conflictPoints: link.sharedPts
          });
        }

        const candidateHv = hu + link.offset;

        if (solvedCompH.has(v)) {
          const existingHv = solvedCompH.get(v)!;
          const diff = Math.abs(candidateHv - existingHv);
          if (diff > PIN_TOL_M && !recordedPairConflicts.has(`loop:${pairKey}`)) {
            recordedPairConflicts.add(`loop:${pairKey}`);
            link.sharedPts.forEach(pushConflictPoint);
            conflicts.push({
              id: `eave-loop-conflict-${levelId}-${pU.id}-${pV.id}`,
              levelId,
              levelCode: level.code,
              reason: 'pin_pitch_loop_conflict',
              message: `Pinned eave height (${existingHv.toFixed(2)} m on ${pV.code}) conflicts with connected slope from ${pU.code} (expects ${candidateHv.toFixed(2)} m, Δ ${diff.toFixed(2)} m).`,
              edgeIds: Array.from(new Set([pU.eaveEdgeId, pV.eaveEdgeId])),
              planeIds: [pU.id, pV.id],
              discrepancyM: +diff.toFixed(3),
              conflictPoints: link.sharedPts
            });
          }
          continue;
        }

        const clampedDerived = +candidateHv.toFixed(3);
        solvedCompH.set(v, clampedDerived);
        if (clampedDerived < 0.2) {
          conflicts.push({
            id: `eave-subfloor-${levelId}-${pV.id}`,
            levelId,
            levelCode: level.code,
            reason: 'subfloor_eave_derived',
            message: `${pV.code} eave height would drop to ${clampedDerived.toFixed(2)} m under current pin & pitch.`,
            edgeIds: [pV.eaveEdgeId],
            planeIds: [pV.id],
            discrepancyM: +(0.2 - clampedDerived).toFixed(3)
          });
        }
        queue.push(v);
      }
    }

    compIndices.forEach((idx) => {
      const pl = structuralPlanes[idx];
      const h = solvedCompH.get(idx) ?? levelDefaultH;
      planeHeightsById.set(pl.id, +h.toFixed(3));
    });
  }

  // 4. Resolve final live eave Z per edge (pinned wins, else connected solved plane, else adjacent polygon plane, else level default)
  allEdges.forEach((e) => {
    const pinH = pinnedEdgeHeights.get(e.id);
    if (pinH !== undefined) {
      edgeHeightsById.set(e.id, pinH);
      return;
    }
    const matchingPlane = structuralPlanes.find(
      (p) => p.eaveEdgeId === e.id || p.eaveEdgeId.startsWith(`${e.id}__sub`)
    );
    if (matchingPlane && planeHeightsById.has(matchingPlane.id)) {
      edgeHeightsById.set(e.id, planeHeightsById.get(matchingPlane.id)!);
      return;
    }
    const eMid: Point2D = { x: (e.from.x + e.to.x) / 2, y: (e.from.y + e.to.y) / 2 };
    const adjacentHeights = structuralPlanes
      .filter((p) =>
        p.planPolygon.some((v, idx) =>
          pDistToSeg(eMid, v, p.planPolygon[(idx + 1) % p.planPolygon.length]) <= 0.25
        )
      )
      .map((p) => planeHeightsById.get(p.id))
      .filter((h): h is number => typeof h === 'number' && Number.isFinite(h));
    if (adjacentHeights.length > 0) {
      const avgAdjH = adjacentHeights.reduce((s, h) => s + h, 0) / adjacentHeights.length;
      edgeHeightsById.set(e.id, +avgAdjH.toFixed(3));
      return;
    }
    edgeHeightsById.set(e.id, +(e.eaveHeightM ?? levelDefaultH).toFixed(3));
  });

  return {
    levelId,
    pinnedEdgeIds,
    pinnedEdgeHeights,
    planeHeightsById,
    edgeHeightsById,
    conflictPoints,
    conflicts,
    hasActivePins: true
  };
}

/**
 * Solves eave height constraints across all roof levels independently (cross-level separation
 * guarantees a pin on one body/level never forces another disconnected body/level).
 */
export function solveMultiLevelEaveHeightConstraints(
  levels: RoofLevel[],
  planes: RoofPlane[]
): MultiLevelEaveHeightSolution {
  const byLevelId = new Map<string, LevelEaveHeightConstraintSolution>();
  const planeHeightsById = new Map<string, number>();
  const conflicts: EaveHeightConstraintConflict[] = [];

  levels.forEach((lvl) => {
    const lvlPlanes = planes.filter((p) => (p.levelId || 'level-1') === lvl.id);
    const sol = solveLevelEaveHeightConstraints(lvl, lvlPlanes);
    byLevelId.set(lvl.id, sol);
    sol.planeHeightsById.forEach((h, pId) => planeHeightsById.set(pId, h));
    conflicts.push(...sol.conflicts);
  });

  return {
    byLevelId,
    planeHeightsById,
    conflicts
  };
}

/**
 * Updates structural planes' `eaveHeightM` AND level outline edges' `eaveHeightM` to match
 * the solved connected-component heights (or reverts cleared/unpinned components back to level
 * baseline when `resetUnpinnedToLevelDefault` is true).
 */
export function syncPlanesWithEaveHeightConstraints(
  levels: RoofLevel[],
  planes: RoofPlane[],
  options?: { resetUnpinnedToLevelDefault?: boolean }
): { levels: RoofLevel[]; planes: RoofPlane[]; solution: MultiLevelEaveHeightSolution } {
  const solution = solveMultiLevelEaveHeightConstraints(levels, planes);
  const levelById = new Map(levels.map((l) => [l.id, l]));

  const nextLevels = levels.map((lvl) => {
    const levelDefaultH = Number.isFinite(lvl.eaveHeightM) ? +lvl.eaveHeightM.toFixed(2) : 2.7;
    const sol = solution.byLevelId.get(lvl.id);

    const syncEdge = (edge: PlanEdge): PlanEdge => {
      if (isEdgeEaveHeightPinned(edge)) return edge;

      if (sol?.hasActivePins) {
        const solvedEdgeH = sol.edgeHeightsById.get(edge.id);
        if (solvedEdgeH === undefined) return edge;
        const roundedH = +solvedEdgeH.toFixed(2);
        if (edge.type === 'outline' || typeof edge.eaveHeightM === 'number') {
          const prevH = edge.eaveHeightM;
          if (prevH === undefined || prevH === null || Math.abs(prevH - roundedH) > 0.002 || edge.eaveHeightPinned) {
            return { ...edge, eaveHeightM: roundedH, eaveHeightPinned: false };
          }
        }
        return edge;
      }

      if (options?.resetUnpinnedToLevelDefault) {
        if (edge.type === 'outline') {
          if (edge.eaveHeightM !== levelDefaultH || edge.eaveHeightPinned) {
            return { ...edge, eaveHeightM: levelDefaultH, eaveHeightPinned: false };
          }
        } else {
          const targetH = typeof edge.eaveHeightM === 'number' ? levelDefaultH : undefined;
          if (edge.eaveHeightPinned || edge.eaveHeightM !== targetH) {
            return {
              ...edge,
              eaveHeightM: targetH,
              eaveHeightPinned: false
            };
          }
        }
      }

      return edge;
    };

    const nextEdges = lvl.outline.edges.map(syncEdge);
    const edgesChanged = nextEdges.some((e, idx) => e !== lvl.outline.edges[idx]);
    const nextHoles = lvl.outline.holes?.map((hole) => {
      const holeEdges = hole.edges.map(syncEdge);
      const holeChanged = holeEdges.some((e, idx) => e !== hole.edges[idx]);
      return holeChanged ? { ...hole, edges: holeEdges } : hole;
    });
    const holesChanged = Boolean(nextHoles?.some((h, idx) => h !== lvl.outline.holes?.[idx]));

    if (!edgesChanged && !holesChanged) return lvl;
    return {
      ...lvl,
      outline: {
        ...lvl.outline,
        edges: nextEdges,
        ...(nextHoles ? { holes: nextHoles } : {})
      }
    };
  });

  const syncedLevelById = new Map(nextLevels.map((l) => [l.id, l]));

  const nextPlanes = planes.map((p) => {
    if (p.isVirtualAssetPlane) return p;
    const lvlId = p.levelId || 'level-1';
    const sol = solution.byLevelId.get(lvlId);
    const lvl = syncedLevelById.get(lvlId) || levelById.get(lvlId);
    const solvedH = solution.planeHeightsById.get(p.id);

    if (sol?.hasActivePins && solvedH !== undefined) {
      return Math.abs((p.eaveHeightM ?? 2.7) - solvedH) > 0.002
        ? { ...p, eaveHeightM: +solvedH.toFixed(2) }
        : p;
    }

    if (options?.resetUnpinnedToLevelDefault && lvl) {
      const levelDefaultH = Number.isFinite(lvl.eaveHeightM) ? +lvl.eaveHeightM.toFixed(2) : 2.7;
      return Math.abs((p.eaveHeightM ?? levelDefaultH) - levelDefaultH) > 0.002
        ? { ...p, eaveHeightM: levelDefaultH }
        : p;
    }

    return p;
  });

  return { levels: nextLevels, planes: nextPlanes, solution };
}
