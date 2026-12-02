import assert from 'node:assert/strict';
import {
  applyEaveHeightToEdges,
  applyEdgeType,
  buildOutlineFromPoints,
  clearEdgeEaveHeightPin,
  deriveRoofWallSegments,
  pinEdgeEaveHeight,
  resolveLevelSharedVertexElevations
} from '../exactRoofingEngine';
import {
  createRoofPipelineState,
  ensureFaces,
  upsertSinglePlaneViaPipeline
} from '../roofPipeline';
import {
  isEdgeEaveHeightPinned,
  solveLevelEaveHeightConstraints,
  solveMultiLevelEaveHeightConstraints,
  syncPlanesWithEaveHeightConstraints
} from '../eaveHeightSolver';
import { deriveWallPlanFromRoofLevels } from '../wallCladdingEngine';
import { evaluateTakeoffCompleteness } from '../takeoffCompleteness';
import { resolveTypologySeedForMetreBody } from '../../linzAerial/linzGeometry';
import type { RoofLevel, RoofPlane } from '../../types/exactRoofing';

console.log('--- Starting Per-Eave Height Constraints Solver Test Suite ---');

function makeGableRectModel(options?: {
  levelId?: string;
  levelCode?: string;
  defaultEaveHeightM?: number;
  offsetX?: number;
  offsetY?: number;
  width?: number;
  depth?: number;
  southPitchDeg?: number;
  northPitchDeg?: number;
}) {
  const levelId = options?.levelId ?? 'level-1';
  const levelCode = options?.levelCode ?? 'L1';
  const defaultEaveHeightM = options?.defaultEaveHeightM ?? 2.7;
  const ox = options?.offsetX ?? 0;
  const oy = options?.offsetY ?? 0;
  const w = options?.width ?? 12;
  const d = options?.depth ?? 10;
  const southPitchDeg = options?.southPitchDeg ?? 22.5;
  const northPitchDeg = options?.northPitchDeg ?? 15;

  let outline = buildOutlineFromPoints(
    [
      { x: ox, y: oy },
      { x: ox + w, y: oy },
      { x: ox + w, y: oy + d },
      { x: ox, y: oy + d }
    ],
    `${levelId}-out`,
    { levelId, idPrefix: `${levelId}-`, initialEdgeType: 'outline', defaultEaveHeightM }
  );
  // Make East (idx 1) and West (idx 3) gables so South (idx 0) and North (idx 2) are eaves
  outline = applyEdgeType(outline, [outline.edges[1].id, outline.edges[3].id], 'verge');

  const faceState = ensureFaces(
    createRoofPipelineState({
      levels: [
        {
          id: levelId,
          code: levelCode,
          name: 'Test Level',
          eaveHeightM: defaultEaveHeightM,
          outline,
          skeleton: []
        }
      ],
      planes: []
    }),
    { defaultPitchDeg: southPitchDeg, allowAutoSkeletonWhenEmpty: true }
  ).state;

  const southEdgeId = outline.edges[0].id;
  const northEdgeId = outline.edges[2].id;
  const planes: RoofPlane[] = faceState.planes.map((p) => {
    if (p.eaveEdgeId === northEdgeId) {
      return { ...p, pitchDeg: northPitchDeg };
    }
    return p;
  });

  return {
    level: faceState.levels[0],
    planes,
    southEdgeId,
    northEdgeId
  };
}

function makeHipRectModel(options?: {
  levelId?: string;
  defaultEaveHeightM?: number;
  width?: number;
  depth?: number;
  pitchDeg?: number;
}) {
  const levelId = options?.levelId ?? 'level-hip';
  const defaultEaveHeightM = options?.defaultEaveHeightM ?? 2.7;
  const w = options?.width ?? 12;
  const d = options?.depth ?? 8;
  const pitchDeg = options?.pitchDeg ?? 22.5;

  const outline = buildOutlineFromPoints(
    [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: d },
      { x: 0, y: d }
    ],
    `${levelId}-out`,
    { levelId, idPrefix: `${levelId}-`, initialEdgeType: 'outline', defaultEaveHeightM }
  );

  const faceState = ensureFaces(
    createRoofPipelineState({
      levels: [
        {
          id: levelId,
          code: 'L1',
          name: 'Hip Level',
          eaveHeightM: defaultEaveHeightM,
          outline,
          skeleton: []
        }
      ],
      planes: []
    }),
    { defaultPitchDeg: pitchDeg, allowAutoSkeletonWhenEmpty: true }
  ).state;

  return {
    level: faceState.levels[0],
    planes: faceState.planes,
    edgeIds: outline.edges.map((e) => e.id)
  };
}

// ---------------------------------------------------------------------------
// 1. ZERO PINS -> 100% baseline behaviour on hip & gable
// ---------------------------------------------------------------------------
{
  const gable = makeGableRectModel({ southPitchDeg: 22.5, northPitchDeg: 22.5 });
  assert.ok(gable.level.outline.edges.every((e) => !isEdgeEaveHeightPinned(e)));
  const sol = solveLevelEaveHeightConstraints(gable.level, gable.planes);
  assert.equal(sol.hasActivePins, false);
  assert.equal(sol.conflicts.length, 0);
  gable.planes.forEach((p) => {
    assert.ok(Math.abs((sol.planeHeightsById.get(p.id) ?? 0) - 2.7) < 0.005);
  });

  const hip = makeHipRectModel();
  const hipSol = solveLevelEaveHeightConstraints(hip.level, hip.planes);
  assert.equal(hipSol.hasActivePins, false);
  assert.equal(hipSol.conflicts.length, 0);
  hip.planes.forEach((p) => {
    assert.ok(Math.abs((hipSol.planeHeightsById.get(p.id) ?? 0) - 2.7) < 0.005);
  });
}

// ---------------------------------------------------------------------------
// 2. SINGLE PIN -> connected asymmetric gable eave follows shared ridge & pitch
// ---------------------------------------------------------------------------
{
  const gable = makeGableRectModel({
    defaultEaveHeightM: 2.7,
    width: 12,
    depth: 10,
    southPitchDeg: 22.5,
    northPitchDeg: 15
  });

  // Pin South eave (22.5 deg) explicitly to 2.70m
  const pinnedOutline = pinEdgeEaveHeight(gable.level.outline, gable.southEdgeId, 2.7);
  assert.equal(isEdgeEaveHeightPinned(pinnedOutline.edges[0]), true);
  assert.equal(isEdgeEaveHeightPinned(pinnedOutline.edges[2]), false);

  const pinnedLevel: RoofLevel = { ...gable.level, outline: pinnedOutline };
  const sol = solveLevelEaveHeightConstraints(pinnedLevel, gable.planes);
  assert.equal(sol.hasActivePins, true);
  assert.equal(sol.conflicts.length, 0, 'Single pin on asymmetric gable must not conflict');

  const southPlane = gable.planes.find((p) => p.eaveEdgeId === gable.southEdgeId)!;
  const northPlane = gable.planes.find((p) => p.eaveEdgeId === gable.northEdgeId)!;

  // Expected ridge at y=5: 2.7 + 5 * tan(22.5) = 4.7710678m
  // Expected north eave (15 deg over 5m): 4.7710678 - 5 * tan(15) = 3.4313m
  const expectedNorthZ = 2.7 + 5 * Math.tan((22.5 * Math.PI) / 180) - 5 * Math.tan((15 * Math.PI) / 180);

  assert.ok(
    Math.abs((sol.planeHeightsById.get(southPlane.id) ?? 0) - 2.7) < 0.01,
    `South pinned plane should stay 2.70m, got ${sol.planeHeightsById.get(southPlane.id)}`
  );
  assert.ok(
    Math.abs((sol.planeHeightsById.get(northPlane.id) ?? 0) - expectedNorthZ) < 0.02,
    `North unpinned plane should solve to ~${expectedNorthZ.toFixed(2)}m, got ${sol.planeHeightsById.get(northPlane.id)}`
  );
  assert.ok(
    Math.abs((sol.edgeHeightsById.get(gable.northEdgeId) ?? 0) - expectedNorthZ) < 0.02,
    'North unpinned edge should reflect solved eave Z'
  );

  // Sync planes + verify shared ridge has zero vertical shear conflict
  const synced = syncPlanesWithEaveHeightConstraints([pinnedLevel], gable.planes);
  assert.equal(synced.solution.conflicts.length, 0);
  const rv = resolveLevelSharedVertexElevations(
    synced.planes,
    pinnedLevel.outline,
    pinnedLevel.skeleton,
    pinnedLevel.eaveHeightM
  );
  assert.equal(rv.conflicts?.length ?? 0, 0);
  const ridgeEndpoint = rv.vertices.find((v) => Math.hypot(v.x - 0, v.y - 5) < 0.15);
  assert.ok(ridgeEndpoint, 'Shared ridge vertex must resolve');
  assert.ok(!ridgeEndpoint!.hasConflict, 'Compatible asymmetric ridge must have no conflict flag');
  const expectedRidgeZ = 2.7 + 5 * Math.tan((22.5 * Math.PI) / 180);
  assert.ok(
    Math.abs(ridgeEndpoint!.z - expectedRidgeZ) < 0.03,
    `Ridge Z should be ~${expectedRidgeZ.toFixed(2)}m, got ${ridgeEndpoint!.z}`
  );
}

// ---------------------------------------------------------------------------
// 3. LOCALITY: Disconnected level / component MUST NOT be forced to match pinned eave
// ---------------------------------------------------------------------------
{
  const mainHouse = makeGableRectModel({
    levelId: 'lvl-main',
    levelCode: 'L1',
    defaultEaveHeightM: 3.0,
    offsetX: 0,
    offsetY: 0,
    southPitchDeg: 22.5,
    northPitchDeg: 22.5
  });
  const garageWing = makeGableRectModel({
    levelId: 'lvl-garage',
    levelCode: 'L2',
    defaultEaveHeightM: 2.7,
    offsetX: 20,
    offsetY: 0,
    width: 6,
    depth: 6,
    southPitchDeg: 22.5,
    northPitchDeg: 22.5
  });

  // Pin garage wing South eave to 2.40m
  const pinnedGarageLevel: RoofLevel = {
    ...garageWing.level,
    outline: pinEdgeEaveHeight(garageWing.level.outline, garageWing.southEdgeId, 2.4)
  };
  const combinedLevels = [mainHouse.level, pinnedGarageLevel];
  const combinedPlanes = [...mainHouse.planes, ...garageWing.planes];

  const multiSol = solveMultiLevelEaveHeightConstraints(combinedLevels, combinedPlanes);
  assert.equal(multiSol.conflicts.length, 0);

  // Garage follows 2.40m pin; Main House MUST stay 3.00m
  garageWing.planes.forEach((gp) => {
    assert.ok(
      Math.abs((multiSol.planeHeightsById.get(gp.id) ?? 0) - 2.4) < 0.01,
      `Connected garage plane should follow 2.40m pin, got ${multiSol.planeHeightsById.get(gp.id)}`
    );
  });
  mainHouse.planes.forEach((mp) => {
    assert.ok(
      Math.abs((multiSol.planeHeightsById.get(mp.id) ?? 0) - 3.0) < 0.01,
      `Unrelated Main House plane MUST stay 3.00m (got ${multiSol.planeHeightsById.get(mp.id)})`
    );
  });

  // Same-level two components separated by explicit 'wall' step abutment edge also stay isolated
  const sharedLevelId = 'lvl-split';
  const wingAOut = buildOutlineFromPoints(
    [
      { x: 0, y: 0 },
      { x: 6, y: 0 },
      { x: 6, y: 6 },
      { x: 0, y: 6 }
    ],
    'split-out',
    { initialEdgeType: 'outline', defaultEaveHeightM: 3.0 }
  );
  const pinnedWingAOut = pinEdgeEaveHeight(
    applyEdgeType(wingAOut, [wingAOut.edges[1].id, wingAOut.edges[3].id], 'verge'),
    wingAOut.edges[0].id,
    2.4
  );
  const wingALevel: RoofLevel = {
    id: sharedLevelId,
    code: 'L1',
    name: 'Split',
    eaveHeightM: 3.0,
    outline: pinnedWingAOut,
    skeleton: []
  };
  const wingAFaces = ensureFaces(
    createRoofPipelineState({ levels: [wingALevel], planes: [] }),
    { defaultPitchDeg: 20, allowAutoSkeletonWhenEmpty: true }
  ).state;
  const syntheticUnconnectedPlane: RoofPlane = {
    ...wingAFaces.planes[0],
    id: 'plane-disconnected-wing',
    code: 'D1',
    eaveEdgeId: 'missing-disconnected-edge',
    eaveHeightM: 3.0,
    planPolygon: [
      { x: 30, y: 0 },
      { x: 36, y: 0 },
      { x: 36, y: 3 },
      { x: 30, y: 3 }
    ]
  };
  const splitSol = solveLevelEaveHeightConstraints(wingAFaces.levels[0], [
    ...wingAFaces.planes,
    syntheticUnconnectedPlane
  ]);
  assert.ok(
    Math.abs((splitSol.planeHeightsById.get('plane-disconnected-wing') ?? 0) - 3.0) < 0.01,
    'Disconnected component on same level must remain at 3.00m'
  );
}

// ---------------------------------------------------------------------------
// 4. MULTIPLE COMPATIBLE PINS (Asymmetric gable + 4-sided hip propagation)
// ---------------------------------------------------------------------------
{
  const asym = makeGableRectModel({
    width: 12,
    depth: 10,
    southPitchDeg: 22.5,
    northPitchDeg: 15
  });
  const northCompatibleZ = +(
    2.7 +
    5 * Math.tan((22.5 * Math.PI) / 180) -
    5 * Math.tan((15 * Math.PI) / 180)
  ).toFixed(2);

  let bothPinnedOut = pinEdgeEaveHeight(asym.level.outline, asym.southEdgeId, 2.7);
  bothPinnedOut = pinEdgeEaveHeight(bothPinnedOut, asym.northEdgeId, northCompatibleZ);
  const sol = solveLevelEaveHeightConstraints({ ...asym.level, outline: bothPinnedOut }, asym.planes);
  assert.equal(sol.conflicts.length, 0, 'Two mathematically compatible pins must produce 0 conflicts');

  const southPlane = asym.planes.find((p) => p.eaveEdgeId === asym.southEdgeId)!;
  const northPlane = asym.planes.find((p) => p.eaveEdgeId === asym.northEdgeId)!;
  assert.ok(Math.abs((sol.planeHeightsById.get(southPlane.id) ?? 0) - 2.7) < 0.01);
  assert.ok(Math.abs((sol.planeHeightsById.get(northPlane.id) ?? 0) - northCompatibleZ) < 0.01);

  // 4-sided Hip with 1 pinned eave propagates 3.10m cleanly around all 4 connected slopes
  const hip = makeHipRectModel({ pitchDeg: 22.5 });
  const pinnedHipLevel: RoofLevel = {
    ...hip.level,
    outline: pinEdgeEaveHeight(hip.level.outline, hip.edgeIds[0], 3.1)
  };
  const hipSol = solveLevelEaveHeightConstraints(pinnedHipLevel, hip.planes);
  assert.equal(hipSol.conflicts.length, 0);
  hip.planes.forEach((p) => {
    assert.ok(
      Math.abs((hipSol.planeHeightsById.get(p.id) ?? 0) - 3.1) < 0.02,
      `Connected equal-pitch hip plane ${p.code} should solve to 3.10m, got ${hipSol.planeHeightsById.get(p.id)}`
    );
  });
}

// ---------------------------------------------------------------------------
// 5. CONFLICTS: Impossible pins / pitches warn explicitly & never silently shear
// ---------------------------------------------------------------------------
{
  // 5a. Symmetric 22.5 deg gable with South pinned 2.70m and North pinned 3.50m
  const sym = makeGableRectModel({ southPitchDeg: 22.5, northPitchDeg: 22.5 });
  let conflictOut = pinEdgeEaveHeight(sym.level.outline, sym.southEdgeId, 2.7);
  conflictOut = pinEdgeEaveHeight(conflictOut, sym.northEdgeId, 3.5);
  const conflictLevel: RoofLevel = { ...sym.level, outline: conflictOut };

  const sol = solveLevelEaveHeightConstraints(conflictLevel, sym.planes);
  assert.ok(
    sol.conflicts.some((c) => c.reason === 'pin_pitch_loop_conflict'),
    'Conflicting opposing gable pins must emit pin_pitch_loop_conflict'
  );

  // Verify explicit pins remain intact (never silently averaged)
  const southPlane = sym.planes.find((p) => p.eaveEdgeId === sym.southEdgeId)!;
  const northPlane = sym.planes.find((p) => p.eaveEdgeId === sym.northEdgeId)!;
  assert.ok(Math.abs((sol.planeHeightsById.get(southPlane.id) ?? 0) - 2.7) < 0.01);
  assert.ok(Math.abs((sol.planeHeightsById.get(northPlane.id) ?? 0) - 3.5) < 0.01);

  const rv = resolveLevelSharedVertexElevations(
    sym.planes,
    conflictLevel.outline,
    conflictLevel.skeleton,
    conflictLevel.eaveHeightM
  );
  assert.ok(rv.vertices.some((v) => v.hasConflict), 'Shared ridge vertices must carry hasConflict=true');

  // Completeness report surfaces warning
  const completeness = evaluateTakeoffCompleteness({
    levels: [conflictLevel],
    planes: sym.planes,
    assignableLines: [],
    flashingAssignments: [],
    wallPlan: null,
    assets: []
  });
  assert.ok(
    completeness.issues.some((i) => i.category === 'eave_height_conflict' && i.severity === 'warning'),
    'Takeoff completeness should report eave_height_conflict warning'
  );

  // 5b. Corner mismatch on Hip roof: edge 0 pinned 2.70m, adjacent edge 1 pinned 3.20m
  const hip = makeHipRectModel({ pitchDeg: 22.5 });
  let cornerOut = pinEdgeEaveHeight(hip.level.outline, hip.edgeIds[0], 2.7);
  cornerOut = pinEdgeEaveHeight(cornerOut, hip.edgeIds[1], 3.2);
  const cornerSol = solveLevelEaveHeightConstraints({ ...hip.level, outline: cornerOut }, hip.planes);
  assert.ok(
    cornerSol.conflicts.some((c) => c.reason === 'corner_pin_mismatch'),
    'Conflicting adjacent pinned eaves at a corner must emit corner_pin_mismatch'
  );

  // 5c. Hip seam twist: South eave pinned 2.70m at 22.5 deg meeting East hip at 35 deg
  const hipTwistPlanes = hip.planes.map((p) =>
    p.eaveEdgeId === hip.edgeIds[1] ? { ...p, pitchDeg: 35 } : p
  );
  const twistLevel: RoofLevel = {
    ...hip.level,
    outline: pinEdgeEaveHeight(hip.level.outline, hip.edgeIds[0], 2.7)
  };
  const twistSol = solveLevelEaveHeightConstraints(twistLevel, hipTwistPlanes);
  assert.ok(
    twistSol.conflicts.some((c) => c.reason === 'pin_seam_twist'),
    'Unequal hip pitches along shared pinned diagonal hip seam must emit pin_seam_twist'
  );
}

// ---------------------------------------------------------------------------
// 6. CLEAR PIN + PIPELINE PITCH CHANGE RE-SOLVE
// ---------------------------------------------------------------------------
{
  const asym = makeGableRectModel({
    defaultEaveHeightM: 2.7,
    southPitchDeg: 22.5,
    northPitchDeg: 15
  });
  const pinnedLevel: RoofLevel = {
    ...asym.level,
    outline: pinEdgeEaveHeight(asym.level.outline, asym.southEdgeId, 2.7)
  };

  // Upserting pitch on North plane via pipeline immediately re-solves North eave Z
  const northPlane = asym.planes.find((p) => p.eaveEdgeId === asym.northEdgeId)!;
  const northEdge = pinnedLevel.outline.edges.find((e) => e.id === asym.northEdgeId)!;
  const pipeRes = upsertSinglePlaneViaPipeline({
    levels: [pinnedLevel],
    planes: asym.planes,
    owningLevelId: pinnedLevel.id,
    eaveEdge: northEdge,
    pitchDeg: 30,
    underlapSide: northPlane.underlapSide,
    existingId: northPlane.id,
    matchBy: 'planeId'
  });
  const expectedNorthAt30 = 2.7 + 5 * Math.tan((22.5 * Math.PI) / 180) - 5 * Math.tan((30 * Math.PI) / 180);
  const updatedNorth = pipeRes.state.planes.find((p) => p.id === northPlane.id)!;
  assert.ok(
    Math.abs((updatedNorth.eaveHeightM ?? 0) - expectedNorthAt30) < 0.03,
    `Changing unpinned plane pitch to 30deg should re-solve eave Z to ~${expectedNorthAt30.toFixed(2)}m, got ${updatedNorth.eaveHeightM}`
  );

  // Clearing the pin returns level cleanly to baseline 2.70m
  const clearedOut = clearEdgeEaveHeightPin(pinnedLevel.outline, asym.southEdgeId);
  assert.equal(isEdgeEaveHeightPinned(clearedOut.edges[0]), false);
  const clearedByNullOut = applyEaveHeightToEdges(pinnedLevel.outline, [asym.southEdgeId], null);
  assert.equal(isEdgeEaveHeightPinned(clearedByNullOut.edges[0]), false);

  const clearedSynced = syncPlanesWithEaveHeightConstraints(
    [{ ...pinnedLevel, outline: clearedByNullOut }],
    pipeRes.state.planes,
    { resetUnpinnedToLevelDefault: true }
  );
  assert.equal(clearedSynced.solution.conflicts.length, 0);
  clearedSynced.planes.forEach((p) => {
    assert.ok(
      Math.abs((p.eaveHeightM ?? 0) - 2.7) < 0.01,
      `Cleared level should revert plane ${p.code} to 2.70m, got ${p.eaveHeightM}`
    );
  });
}

// ---------------------------------------------------------------------------
// 7. WALLS FOLLOW PINNED / SOLVED EAVES & DISCONNECTED WALLS STAY UNFORCED
// ---------------------------------------------------------------------------
{
  const asym = makeGableRectModel({
    levelId: 'lvl-wall-main',
    levelCode: 'L1',
    defaultEaveHeightM: 2.7,
    southPitchDeg: 22.5,
    northPitchDeg: 15
  });
  const garage = makeGableRectModel({
    levelId: 'lvl-wall-gar',
    levelCode: 'L2',
    defaultEaveHeightM: 3.2,
    offsetX: 25,
    offsetY: 0,
    southPitchDeg: 22.5,
    northPitchDeg: 22.5
  });

  const pinnedMain: RoofLevel = {
    ...asym.level,
    outline: pinEdgeEaveHeight(asym.level.outline, asym.southEdgeId, 2.5)
  };
  const levels = [pinnedMain, garage.level];
  const planes = [...asym.planes, ...garage.planes];

  const wallSegments = deriveRoofWallSegments(levels, planes);
  const southSeg = wallSegments.find(
    (s) => s.levelId === pinnedMain.id && s.edgeId === asym.southEdgeId
  )!;
  const northSeg = wallSegments.find(
    (s) => s.levelId === pinnedMain.id && s.edgeId === asym.northEdgeId
  )!;
  const garageSeg = wallSegments.find(
    (s) => s.levelId === garage.level.id && s.edgeId === garage.southEdgeId
  )!;

  const expectedNorthWallZ =
    2.5 + 5 * Math.tan((22.5 * Math.PI) / 180) - 5 * Math.tan((15 * Math.PI) / 180);

  assert.ok(southSeg && northSeg && garageSeg);
  assert.ok(Math.abs(southSeg.topZ - 2.5) < 0.02, `Pinned South wall topZ=${southSeg.topZ}`);
  assert.ok(
    Math.abs(northSeg.topZ - expectedNorthWallZ) < 0.03,
    `Solved unpinned North wall topZ=${northSeg.topZ} (expected ~${expectedNorthWallZ.toFixed(2)})`
  );
  assert.ok(
    Math.abs(garageSeg.topZ - 3.2) < 0.02,
    `Disconnected garage wall must stay 3.20m, got ${garageSeg.topZ}`
  );

  const wallPlan = deriveWallPlanFromRoofLevels(levels, 2.7, undefined, planes);
  assert.ok(wallPlan, 'Wall plan should be derived');
  const southFacet = wallPlan!.facets.find(
    (f) => f.levelId === pinnedMain.id && f.roofEdgeId === asym.southEdgeId
  )!;
  assert.ok(southFacet, 'Wall facet should exist for South eave');
  assert.ok(
    Math.abs(southFacet.topZ - 2.475) < 0.05,
    `Wall facet topZ (~2.475m fascia deduct) should follow 2.50m pin, got ${southFacet.topZ}`
  );
}

// ---------------------------------------------------------------------------
// 8. AERIAL IMPORT TYPOLOGY SEED DEFAULTS TO UNPINNED
// ---------------------------------------------------------------------------
{
  const seed = resolveTypologySeedForMetreBody({
    outline: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 8 },
      { x: 0, y: 8 }
    ],
    typology: 'hipped',
    pitchDeg: 22.5
  });
  assert.ok(
    seed.edges.every((e) => e.eaveHeightM === undefined),
    'Aerial typology seed without explicit stepped eaveHeightM must stay unpinned/facets+pitch ruled'
  );
}

console.log('PASSED: All Per-Eave Height Constraints Solver tests passed!');
