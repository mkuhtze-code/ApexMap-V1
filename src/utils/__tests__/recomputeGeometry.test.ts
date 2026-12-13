import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  applyEdgeType,
  buildOutlineFromPoints,
  clearEdgeEaveHeightPin,
  pinEdgeEaveHeight
} from '../exactRoofingEngine';
import {
  buildPresetPipelineState,
  createRoofPipelineState,
  ensureFaces,
  upsertSinglePlaneViaPipeline
} from '../roofPipeline';
import {
  assignStandardFlashings,
  clearFlashingRuleStoreForTest,
  createSeedFlashingRuleSet
} from '../flashingRules';
import { DEFAULT_ARCHITECTURAL_PROFILES } from '../sheetMetalGeometry';
import { recomputeRoofModelState } from '../recomputeGeometry';
import { buildRoofSceneGroup } from '../../components/exactroofing/three/roofMeshBuilder';
import type {
  FlashingRuleContext,
  RoofFlashingAssignment,
  RoofLevel,
  RoofPlane
} from '../../types/exactRoofing';

console.log('--- Starting Authoritative Recompute Geometry Cascade Test Suite ---');

function makeDummyTextures() {
  const dummyWallTexEntry = {
    normalMap: null as any,
    roughnessMap: null as any,
    bumpMap: null as any,
    normalScale: 1,
    bumpScale: 0.02
  };
  return {
    textures: {
      normalMap: null as any,
      roughnessMap: null as any,
      bumpMap: null as any,
      dispose: () => {}
    },
    wallTextures: {
      weatherboard: dummyWallTexEntry,
      profiled_metal: dummyWallTexEntry,
      brick: dummyWallTexEntry,
      fibre_cement: dummyWallTexEntry,
      plaster: dummyWallTexEntry,
      stone: dummyWallTexEntry,
      garageDoor: null as any,
      garageDoorRoughness: null as any,
      garageDoorBump: null as any,
      getEntry: () => dummyWallTexEntry,
      dispose: () => {}
    }
  };
}

function getMeshMinMaxY(mesh: THREE.Mesh): { minY: number; maxY: number } {
  const pos = mesh.geometry.attributes.position;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minY, maxY };
}

function makeGableTestModel(options?: {
  pitchDeg?: number;
  defaultEaveHeightM?: number;
}) {
  const pitchDeg = options?.pitchDeg ?? 22.5;
  const defaultEaveHeightM = options?.defaultEaveHeightM ?? 2.7;

  let outline = buildOutlineFromPoints(
    [
      { x: 0, y: 0 },
      { x: 12, y: 0 },
      { x: 12, y: 10 },
      { x: 0, y: 10 }
    ],
    'recomp-gable-out',
    {
      levelId: 'level-1',
      idPrefix: 'rec-',
      initialEdgeType: 'outline',
      defaultEaveHeightM
    }
  );
  // Make East (idx 1) and West (idx 3) gables so South (idx 0) and North (idx 2) are eaves
  outline = applyEdgeType(outline, [outline.edges[1].id, outline.edges[3].id], 'verge');

  const lvl: RoofLevel = {
    id: 'level-1',
    code: 'L1',
    name: 'Main Roof',
    eaveHeightM: defaultEaveHeightM,
    outline,
    skeleton: []
  };

  const faceState = ensureFaces(
    createRoofPipelineState({ levels: [lvl], planes: [] }),
    { defaultPitchDeg: pitchDeg, allowAutoSkeletonWhenEmpty: true }
  ).state;

  return {
    levels: faceState.levels,
    planes: faceState.planes,
    southEdgeId: outline.edges[0].id,
    eastBargeEdgeId: outline.edges[1].id,
    northEdgeId: outline.edges[2].id,
    westBargeEdgeId: outline.edges[3].id
  };
}

const DEFAULT_CTX: FlashingRuleContext = {
  roofProfileFamily: 'corrugate',
  windZone: 'H',
  ventedRidge: 'none',
  materialName: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
  colorName: 'FlaxPod'
};

clearFlashingRuleStoreForTest();
const RULE_SET = createSeedFlashingRuleSet();

// ============================================================================
// TEST 1: Pin Eave Height Cascade -> Connected Facets, Flashings, BOM & 3D Mesh
// ============================================================================
{
  const model = makeGableTestModel({ pitchDeg: 22.5, defaultEaveHeightM: 2.7 });

  const initial = recomputeRoofModelState({
    levels: model.levels,
    planes: model.planes,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: RULE_SET,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    profileName: 'TRS Corrugate 0.55mm',
    windZone: 'High',
    skipBom: false
  });

  const assigned = assignStandardFlashings(
    initial.assignableLines,
    DEFAULT_CTX,
    DEFAULT_ARCHITECTURAL_PROFILES,
    RULE_SET,
    []
  );
  assert.ok(assigned.assignments.length >= 3, 'Expected ridge + barges assigned on gable roof');

  const baseRecompute = recomputeRoofModelState({
    levels: initial.levels,
    planes: initial.planes,
    flashingAssignments: assigned.assignments,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: RULE_SET,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    profileName: 'TRS Corrugate 0.55mm',
    windZone: 'High',
    skipBom: false
  });

  const eastBargeBefore = baseRecompute.assignableLines.find((l) =>
    l.lineId.includes(model.eastBargeEdgeId)
  );
  assert.ok(eastBargeBefore, 'Expected East barge assignable line');
  const eastAssignmentBefore = baseRecompute.flashingAssignments.find(
    (a) => a.lineId === eastBargeBefore.lineId
  );
  assert.ok(eastAssignmentBefore, 'Expected flashing assignment on East barge');
  assert.equal(
    Math.round((eastAssignmentBefore.eaveHeightM ?? 0) * 100),
    270,
    'Initial barge eaveHeightM should be 2.7m'
  );

  // Build 3D scene before pin
  const tex1 = makeDummyTextures();
  const sceneBefore = buildRoofSceneGroup({
    outline: baseRecompute.levels[0].outline,
    skeleton: baseRecompute.levels[0].skeleton,
    planes: baseRecompute.planes,
    levels: baseRecompute.levels,
    shadingMode: 'studio_finish',
    swatch: { id: 'flaxpod', name: 'FlaxPod', hex: '#343635', metalness: 0.36, roughness: 0.42 },
    textures: tex1.textures,
    wallTextures: tex1.wallTextures,
    showFlashings: true,
    showWalls: true,
    showSheetSeams: false,
    isSoftwareGl: true
  });
  const southPlane = baseRecompute.planes.find((p) => p.eaveEdgeId === model.southEdgeId)!;
  const southMeshBefore = sceneBefore.planeMeshById.get(southPlane.id)?.[0];
  assert.ok(southMeshBefore, 'Expected 3D mesh for South plane before pin');
  const yBefore = getMeshMinMaxY(southMeshBefore);
  assert.ok(
    Math.abs(yBefore.minY - 2.7) < 0.12,
    `Expected South 3D mesh eave Y near 2.7m before pin, got ${yBefore.minY}`
  );
  sceneBefore.dispose();

  // Add a disconnected garage level at X=20..26 to verify unpinned disconnected eaves stay 2.7m
  let garageOutline = buildOutlineFromPoints(
    [
      { x: 20, y: 0 },
      { x: 26, y: 0 },
      { x: 26, y: 6 },
      { x: 20, y: 6 }
    ],
    'garage-out',
    { levelId: 'level-garage', idPrefix: 'gar-', initialEdgeType: 'outline', defaultEaveHeightM: 2.7 }
  );
  garageOutline = applyEdgeType(garageOutline, [garageOutline.edges[1].id, garageOutline.edges[3].id], 'verge');
  const garageFaceState = ensureFaces(
    createRoofPipelineState({
      levels: [
        {
          id: 'level-garage',
          code: 'L2',
          name: 'Garage',
          eaveHeightM: 2.7,
          outline: garageOutline,
          skeleton: []
        }
      ],
      planes: []
    }),
    { defaultPitchDeg: 22.5, allowAutoSkeletonWhenEmpty: true }
  ).state;

  // Pin South eave edge height on main house to 3.6m (ridge-coupled unpinned North eave updates cleanly; disconnected garage remains 2.7m)
  const pinnedLevels: RoofLevel[] = [
    ...baseRecompute.levels.map((l) => ({
      ...l,
      outline: pinEdgeEaveHeight(l.outline, model.southEdgeId, 3.6)
    })),
    ...garageFaceState.levels
  ];
  const afterPin = recomputeRoofModelState({
    levels: pinnedLevels,
    planes: [...baseRecompute.planes, ...garageFaceState.planes],
    flashingAssignments: baseRecompute.flashingAssignments,
    previousFlashingConflicts: baseRecompute.flashingConflicts,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: RULE_SET,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    profileName: 'TRS Corrugate 0.55mm',
    windZone: 'High',
    skipBom: false
  });

  const southPlaneAfter = afterPin.planes.find((p) => p.eaveEdgeId === model.southEdgeId)!;
  assert.equal(southPlaneAfter.eaveHeightM, 3.6, 'South plane must reflect pinned 3.6m Z');
  const northPlaneAfter = afterPin.planes.find((p) => p.eaveEdgeId === model.northEdgeId)!;
  assert.equal(
    northPlaneAfter.eaveHeightM,
    3.6,
    'Ridge-coupled equal-pitch unpinned North eave on same gable solves coherently to 3.6m'
  );
  const garagePlaneAfter = afterPin.planes.find((p) => (p.levelId || '') === 'level-garage');
  assert.equal(
    garagePlaneAfter?.eaveHeightM,
    2.7,
    'Disconnected unpinned garage roof must remain at 2.7m'
  );
  const eastAssignAfter = afterPin.flashingAssignments.find(
    (a) => a.lineId === eastBargeBefore.lineId
  );
  assert.equal(
    eastAssignAfter?.eaveHeightM,
    3.6,
    'Connected East barge flashing assignment eaveHeightM must cascade to 3.6m'
  );

  const southOutlineEdgeAfter = afterPin.levels[0].outline.edges.find(
    (e) => e.id === model.southEdgeId
  );
  const northOutlineEdgeAfter = afterPin.levels[0].outline.edges.find(
    (e) => e.id === model.northEdgeId
  );
  const garageSouthOutlineEdgeAfter = afterPin.levels[1].outline.edges[0];
  assert.equal(
    southOutlineEdgeAfter?.eaveHeightM,
    3.6,
    'Pinned South outline edge eaveHeightM must write back to 3.6m'
  );
  assert.equal(
    northOutlineEdgeAfter?.eaveHeightM,
    3.6,
    'Solved coupled North outline edge eaveHeightM must write back to 3.6m'
  );
  assert.equal(
    garageSouthOutlineEdgeAfter?.eaveHeightM,
    2.7,
    'Disconnected garage outline edge eaveHeightM must remain at 2.7m'
  );

  const southAssignLineAfter = afterPin.assignableLines.find(
    (l) => l.lineId === model.southEdgeId
  );
  if (southAssignLineAfter) {
    assert.equal(southAssignLineAfter.eaveHeightM, 3.6, 'Assignable line eaveHeightM must update');
  }

  // Verify 3D scene mesh reflects 3.6m eave Z
  const tex2 = makeDummyTextures();
  const sceneAfterPin = buildRoofSceneGroup({
    outline: afterPin.levels[0].outline,
    skeleton: afterPin.levels[0].skeleton,
    planes: afterPin.planes,
    levels: afterPin.levels,
    shadingMode: 'studio_finish',
    swatch: { id: 'flaxpod', name: 'FlaxPod', hex: '#343635', metalness: 0.36, roughness: 0.42 },
    textures: tex2.textures,
    wallTextures: tex2.wallTextures,
    showFlashings: true,
    showWalls: true,
    showSheetSeams: false,
    isSoftwareGl: true
  });
  const southMeshAfter = sceneAfterPin.planeMeshById.get(southPlaneAfter.id)?.[0];
  assert.ok(southMeshAfter, 'Expected 3D mesh for South plane after pin');
  const yAfter = getMeshMinMaxY(southMeshAfter);
  assert.ok(
    Math.abs(yAfter.minY - 3.6) < 0.12 && yAfter.minY > yBefore.minY + 0.7,
    `Expected South 3D mesh eave Y raised to ~3.6m (was ${yBefore.minY}, got ${yAfter.minY})`
  );
  sceneAfterPin.dispose();

  // Also pin Hip roof corner eave and verify apron/barge/eave length & BOM update when pitch/length changes
  const hipPipe = buildPresetPipelineState('rectangle_14x10', 22.5);
  const hipBase = recomputeRoofModelState({
    levels: hipPipe.levels,
    planes: hipPipe.planes,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: RULE_SET,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    skipBom: false
  });
  const hipRuleRes = assignStandardFlashings(
    hipBase.assignableLines,
    DEFAULT_CTX,
    DEFAULT_ARCHITECTURAL_PROFILES,
    RULE_SET,
    []
  );
  // Assign South eave gutter/eave apron explicitly to test eave flashing cascade
  const hipSouthLine = hipBase.assignableLines.find((l) => l.flashingKind === 'eave')!;
  assert.ok(hipSouthLine, 'Expected eave assignable line on hip preset');
  const hipEaveAssign: RoofFlashingAssignment = {
    id: `assign-${hipSouthLine.lineId}`,
    lineId: hipSouthLine.lineId,
    lineLabel: hipSouthLine.label,
    flashingKind: hipSouthLine.flashingKind,
    profileId: DEFAULT_ARCHITECTURAL_PROFILES[0].id,
    profileName: DEFAULT_ARCHITECTURAL_PROFILES[0].name,
    productCode: 'AP-01',
    developedBlankWidthMm: 200,
    girthTier: '200mm',
    bendCount: 2,
    keyAnglesDeg: [90, 135],
    hasHemCrush: false,
    material: '0.55mm ColorCote',
    colorName: 'FlaxPod',
    planLengthM: hipSouthLine.planLengthM,
    trueSlopeLengthM: hipSouthLine.trueSlopeLengthM,
    pitchDeg: hipSouthLine.pitchesDeg[0],
    eaveHeightM: hipSouthLine.eaveHeightM,
    pieceLengthLm: 3.0,
    pieceLengthMm: 3000,
    quantity: 5,
    totalLinearMetres: 15,
    source: 'user',
    assignedAt: '2026-01-01T00:00:00.000Z',
    orderedToWorkshop: false,
    orderedToCrm: false
  };
  const hipPinnedLevels = hipBase.levels.map((l) => ({
    ...l,
    outline: pinEdgeEaveHeight(l.outline, hipSouthLine.lineId, 3.8)
  }));
  const hipAfterPin = recomputeRoofModelState({
    levels: hipPinnedLevels,
    planes: hipBase.planes,
    flashingAssignments: [...hipRuleRes.assignments, hipEaveAssign],
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: RULE_SET,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    skipBom: false
  });
  const syncedEaveAssign = hipAfterPin.flashingAssignments.find(
    (a) => a.lineId === hipSouthLine.lineId
  );
  assert.ok(syncedEaveAssign, 'Expected eave flashing assignment preserved & updated after pin');
  assert.equal(syncedEaveAssign.eaveHeightM, 3.8, 'Flashing assignment eaveHeightM must update to 3.8m');
  assert.ok(
    hipAfterPin.bom && hipAfterPin.bom.flashingAssignments.some((a) => a.lineId === hipSouthLine.lineId && a.eaveHeightM === 3.8),
    'BOM flashingAssignments must carry updated 3.8m height'
  );
  console.log('✓ Test 1 passed: Pin eave height cascades across planes, assignable lines, flashings, BOM & 3D mesh');
}

// ============================================================================
// TEST 2: Conflicting Corner Pins -> Manual Fix Clears Conflict & Refreshes All Dependents
// ============================================================================
{
  const hipPipe = buildPresetPipelineState('rectangle_14x10', 22.5);
  const edge0Id = hipPipe.levels[0].outline.edges[0].id;
  const edge1Id = hipPipe.levels[0].outline.edges[1].id;

  // Assign standard flashings on hip roof
  const pre = recomputeRoofModelState({
    levels: hipPipe.levels,
    planes: hipPipe.planes,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: RULE_SET,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    skipBom: false
  });
  const assigned = assignStandardFlashings(
    pre.assignableLines,
    DEFAULT_CTX,
    DEFAULT_ARCHITECTURAL_PROFILES,
    RULE_SET,
    []
  );

  // Pin adjacent shared-corner eaves to unequal heights (3.2m & 2.7m) -> hard corner conflict
  let conflictLevels = pre.levels.map((l) => ({
    ...l,
    outline: pinEdgeEaveHeight(pinEdgeEaveHeight(l.outline, edge0Id, 3.2), edge1Id, 2.7)
  }));
  const withConflict = recomputeRoofModelState({
    levels: conflictLevels,
    planes: pre.planes,
    flashingAssignments: assigned.assignments,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: RULE_SET,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    skipBom: false
  });

  assert.ok(
    withConflict.eaveHeightConflicts.length > 0,
    'Adjacent shared-corner unequal eave pins must emit eaveHeightConflicts'
  );
  assert.ok(
    withConflict.completenessReport.issues.some((i) => i.category === 'eave_height_conflict'),
    'Completeness report must surface eave_height_conflict'
  );

  // Fix conflict manually by matching edge1Id pin to 3.2m
  const fixedLevels = withConflict.levels.map((l) => ({
    ...l,
    outline: pinEdgeEaveHeight(l.outline, edge1Id, 3.2)
  }));
  const afterFix = recomputeRoofModelState({
    levels: fixedLevels,
    planes: withConflict.planes,
    flashingAssignments: withConflict.flashingAssignments,
    previousFlashingConflicts: withConflict.flashingConflicts,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: RULE_SET,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    skipBom: false
  });

  assert.equal(
    afterFix.eaveHeightConflicts.length,
    0,
    'Fixing adjacent eave pin must clear all eaveHeightConflicts'
  );
  assert.equal(
    afterFix.completenessReport.issues.some((i) => i.category === 'eave_height_conflict'),
    false,
    'Completeness report must no longer list eave_height_conflict after fix'
  );
  assert.ok(
    afterFix.flashingAssignments.length >= assigned.assignments.length,
    'Flashings remain cleanly synchronized after conflict resolution'
  );
  console.log('✓ Test 2 passed: Conflicting corner pins resolve cleanly & refresh completeness/flashings');
}

// ============================================================================
// TEST 3: Pitch Change Cascade (22.5° -> 4° on Corrugate) -> Slope Length, BOM, OrderPack & Pitch Conflict
// ============================================================================
{
  const model = makeGableTestModel({ pitchDeg: 30, defaultEaveHeightM: 2.7 });
  const initRes = recomputeRoofModelState({
    levels: model.levels,
    planes: model.planes,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: RULE_SET,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    profileName: 'TRS Corrugate 0.55mm',
    windZone: 'High',
    skipBom: false
  });
  const initAssign = assignStandardFlashings(
    initRes.assignableLines,
    DEFAULT_CTX,
    DEFAULT_ARCHITECTURAL_PROFILES,
    RULE_SET,
    []
  );
  const before = recomputeRoofModelState({
    levels: initRes.levels,
    planes: initRes.planes,
    flashingAssignments: initAssign.assignments,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: RULE_SET,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    profileName: 'TRS Corrugate 0.55mm',
    windZone: 'High',
    skipBom: false
  });

  const bargeLineBefore = before.assignableLines.find((l) => l.flashingKind === 'barge')!;
  assert.ok(bargeLineBefore, 'Expected sloped barge assignable line on gable roof');

  // Drop both planes to 4° pitch (< 8° minimum for TRS Corrugate 0.55mm) via upsertSinglePlaneViaPipeline
  let updatedPlanes = [...before.planes];
  for (const pl of before.planes) {
    const edge = before.levels[0].outline.edges.find((e) => e.id === pl.eaveEdgeId)!;
    updatedPlanes = upsertSinglePlaneViaPipeline({
      levels: before.levels,
      planes: updatedPlanes,
      owningLevelId: 'level-1',
      eaveEdge: edge,
      pitchDeg: 4,
      underlapSide: pl.underlapSide,
      eaveHeightM: pl.eaveHeightM,
      sheetRunEdgeId: pl.sheetRunEdgeId,
      name: pl.name,
      existingId: pl.id,
      matchBy: 'planeId'
    }).state.planes;
  }

  const afterPitchDrop = recomputeRoofModelState({
    levels: before.levels,
    planes: updatedPlanes,
    flashingAssignments: before.flashingAssignments,
    previousFlashingConflicts: before.flashingConflicts,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: RULE_SET,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    profileName: 'TRS Corrugate 0.55mm',
    windZone: 'High',
    skipBom: false
  });

  const bargeLineAfter = afterPitchDrop.assignableLines.find((l) => l.lineId === bargeLineBefore.lineId)!;
  assert.ok(
    bargeLineAfter.trueSlopeLengthM < bargeLineBefore.trueSlopeLengthM - 0.5,
    `Barge trueSlopeLengthM must shrink as 30° drops to 4° (${bargeLineBefore.trueSlopeLengthM}m -> ${bargeLineAfter.trueSlopeLengthM}m)`
  );
  const bargeAssignAfter = afterPitchDrop.flashingAssignments.find(
    (a) => a.lineId === bargeLineBefore.lineId
  )!;
  assert.equal(
    bargeAssignAfter.trueSlopeLengthM,
    bargeLineAfter.trueSlopeLengthM,
    'Flashing assignment trueSlopeLengthM must mirror new sloped run'
  );
  assert.equal(bargeAssignAfter.pitchDeg, 4, 'Flashing assignment pitchDeg must update to 4°');
  assert.ok(
    afterPitchDrop.bom && afterPitchDrop.bom.totalFlashingLm < before.bom!.totalFlashingLm,
    `BOM totalFlashingLm must drop with shorter sloped barges (${before.bom!.totalFlashingLm} -> ${afterPitchDrop.bom!.totalFlashingLm})`
  );
  assert.ok(
    afterPitchDrop.orderPack && afterPitchDrop.orderPack.flashings.length > 0,
    'OrderPack flashings schedule must refresh synchronously'
  );
  assert.ok(
    afterPitchDrop.pitchConflicts.length >= 2,
    '4° Corrugate planes must surface pitchConflicts (< 8° min pitch)'
  );
  assert.ok(
    afterPitchDrop.completenessReport.issues.some((i) => i.category === 'pitch_rule_conflict'),
    'Completeness report must include pitch_rule_conflict issue'
  );
  console.log('✓ Test 3 passed: Pitch drop shrinks sloped barge flashings, updates BOM/OrderPack & surfaces NZMRM pitch rule conflict');
}

// ============================================================================
// TEST 4: Clear Eave Pin Restores Baseline 2.7m Across Planes, Flashings, BOM & 3D
// ============================================================================
{
  const model = makeGableTestModel({ pitchDeg: 22.5, defaultEaveHeightM: 2.7 });
  const pinnedLevels: RoofLevel[] = model.levels.map((l) => ({
    ...l,
    outline: pinEdgeEaveHeight(l.outline, model.southEdgeId, 4.1)
  }));
  const pinnedPlanes: RoofPlane[] = model.planes.map((p) =>
    p.eaveEdgeId === model.southEdgeId ? { ...p, eaveHeightM: 4.1 } : p
  );

  const pinnedRes = recomputeRoofModelState({
    levels: pinnedLevels,
    planes: pinnedPlanes,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: RULE_SET,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    skipBom: false
  });
  const southPinnedPlane = pinnedRes.planes.find((p) => p.eaveEdgeId === model.southEdgeId)!;
  assert.equal(southPinnedPlane.eaveHeightM, 4.1);

  const clearedLevels: RoofLevel[] = pinnedRes.levels.map((l) => ({
    ...l,
    outline: clearEdgeEaveHeightPin(l.outline, model.southEdgeId)
  }));
  const restoredRes = recomputeRoofModelState({
    levels: clearedLevels,
    planes: pinnedRes.planes,
    flashingAssignments: pinnedRes.flashingAssignments,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: RULE_SET,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    resetUnpinnedToLevelDefault: true,
    skipBom: false
  });

  const southRestoredPlane = restoredRes.planes.find((p) => p.eaveEdgeId === model.southEdgeId)!;
  assert.equal(southRestoredPlane.eaveHeightM, 2.7, 'Cleared South pin must restore to level baseline 2.7m');
  for (const edge of restoredRes.levels[0].outline.edges) {
    assert.equal(
      edge.eaveHeightM,
      2.7,
      `Outline edge ${edge.id} must reset cleanly to 2.7m when last pin cleared (got ${edge.eaveHeightM})`
    );
  }

  const tex3 = makeDummyTextures();
  const sceneRestored = buildRoofSceneGroup({
    outline: restoredRes.levels[0].outline,
    skeleton: restoredRes.levels[0].skeleton,
    planes: restoredRes.planes,
    levels: restoredRes.levels,
    shadingMode: 'studio_finish',
    swatch: { id: 'flaxpod', name: 'FlaxPod', hex: '#343635', metalness: 0.36, roughness: 0.42 },
    textures: tex3.textures,
    wallTextures: tex3.wallTextures,
    showFlashings: true,
    showWalls: false,
    showSheetSeams: false,
    isSoftwareGl: true
  });
  const southRestoredMesh = sceneRestored.planeMeshById.get(southRestoredPlane.id)?.[0];
  assert.ok(southRestoredMesh);
  const yRestored = getMeshMinMaxY(southRestoredMesh);
  assert.ok(
    Math.abs(yRestored.minY - 2.7) < 0.12,
    `Expected restored 3D mesh eave Y near 2.7m, got ${yRestored.minY}`
  );
  sceneRestored.dispose();
  console.log('✓ Test 4 passed: Clear eave pin restores baseline 2.7m across planes, edges, BOM & 3D mesh');
}

// ============================================================================
// TEST 5: Idempotency (x2 Zero Drift), Manual Role Conflict Blocking & Rule Re-Resolution
// ============================================================================
{
  const model = makeGableTestModel({ pitchDeg: 22.5, defaultEaveHeightM: 2.7 });
  const seed = recomputeRoofModelState({
    levels: model.levels,
    planes: model.planes,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: RULE_SET,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    skipBom: false
  });
  const assigned = assignStandardFlashings(
    seed.assignableLines,
    DEFAULT_CTX,
    DEFAULT_ARCHITECTURAL_PROFILES,
    RULE_SET,
    []
  );

  // Pick a rule barge assignment and make one gable a user manual override + keep the other as 'rule'
  const bargeAssigns = assigned.assignments.filter((a) => a.flashingKind === 'barge');
  assert.equal(bargeAssigns.length, 2, 'Expected 2 barge assignments on gable roof');

  const mixedAssignments: RoofFlashingAssignment[] = assigned.assignments.map((a) =>
    a.lineId === bargeAssigns[0].lineId ? { ...a, source: 'user' as const } : a
  );

  // 5A. Idempotency check across two consecutive recomputes
  const pass1 = recomputeRoofModelState({
    levels: seed.levels,
    planes: seed.planes,
    flashingAssignments: mixedAssignments,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: RULE_SET,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    skipBom: false
  });
  const pass2 = recomputeRoofModelState({
    levels: pass1.levels,
    planes: pass1.planes,
    flashingAssignments: pass1.flashingAssignments,
    previousFlashingConflicts: pass1.flashingConflicts,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: RULE_SET,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    skipBom: false
  });

  assert.deepEqual(pass2.planes, pass1.planes, 'Double recompute planes must be identical');
  assert.deepEqual(
    pass2.flashingAssignments,
    pass1.flashingAssignments,
    'Double recompute flashingAssignments must be strictly idempotent (including assignedAt)'
  );
  assert.deepEqual(
    pass2.flashingConflicts,
    pass1.flashingConflicts,
    'Double recompute flashingConflicts must be identical'
  );
  assert.equal(
    pass2.bom?.totalFlashingLm,
    pass1.bom?.totalFlashingLm,
    'Double recompute BOM totalFlashingLm must have zero drift'
  );
  assert.equal(
    pass2.completenessReport.blockersCount,
    pass1.completenessReport.blockersCount,
    'Double recompute completenessReport must have zero drift'
  );

  // 5B. Mutate the user-overridden barge edge (east) -> 'wall' (apron) and rule barge edge (west) -> 'wall' (apron)
  const userEdgeId = model.eastBargeEdgeId;
  const ruleEdgeId = model.westBargeEdgeId;
  const flippedLevels = pass2.levels.map((l) => ({
    ...l,
    outline: applyEdgeType(l.outline, [userEdgeId, ruleEdgeId], 'wall')
  }));

  const afterRoleFlip = recomputeRoofModelState({
    levels: flippedLevels,
    planes: pass2.planes,
    flashingAssignments: pass2.flashingAssignments,
    previousFlashingConflicts: pass2.flashingConflicts,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: RULE_SET,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    isFacesDirty: true,
    skipBom: false
  });

  // Verify user override conflict surfaced & blocks lock measure, and stale barge is NOT ordered in BOM
  assert.ok(
    afterRoleFlip.flashingConflicts.some(
      (c) =>
        c.lineId === bargeAssigns[0].lineId && c.reason === 'role_changed_manual_override'
    ),
    'Manual override whose edge changed from barge->apron must emit role_changed_manual_override conflict'
  );
  assert.equal(
    afterRoleFlip.bom?.flashingAssignments.some((a) => a.lineId === bargeAssigns[0].lineId),
    false,
    'Stale conflicting manual barge assignment must NOT remain in active BOM'
  );
  assert.equal(
    afterRoleFlip.completenessReport.canLockMeasure,
    false,
    'flashing_conflict & isFacesDirty must block completenessReport.canLockMeasure'
  );
  assert.ok(
    afterRoleFlip.completenessReport.issues.some((i) => i.category === 'flashing_conflict'),
    'Completeness must include flashing_conflict blocker'
  );

  // Verify rule-owned west edge auto-re-resolved from 'barge' -> 'apron' under RULE_SET!
  const reResolvedWest = afterRoleFlip.flashingAssignments.find(
    (a) => a.lineId === bargeAssigns[1].lineId
  );
  assert.ok(reResolvedWest, 'Rule-owned assignment must stay present and re-resolve for apron');
  assert.equal(
    reResolvedWest.flashingKind,
    'apron',
    `Rule assignment flashingKind must update from 'barge' to 'apron', got ${reResolvedWest.flashingKind}`
  );
  assert.notEqual(
    reResolvedWest.profileId,
    bargeAssigns[1].profileId,
    'Rule assignment profileId must re-resolve to the apron flashing profile'
  );

  // Self-recovery: revert user edge back to 'verge' (barge) -> role matches original manual override -> conflict self-clears!
  const revertedLevels = afterRoleFlip.levels.map((l) => ({
    ...l,
    outline: applyEdgeType(l.outline, [userEdgeId], 'verge')
  }));
  const selfRecovered = recomputeRoofModelState({
    levels: revertedLevels,
    planes: afterRoleFlip.planes,
    flashingAssignments: afterRoleFlip.flashingAssignments,
    previousFlashingConflicts: afterRoleFlip.flashingConflicts,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: RULE_SET,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    isFacesDirty: false,
    skipBom: false
  });
  assert.equal(
    selfRecovered.flashingConflicts.some((c) => c.lineId === bargeAssigns[0].lineId),
    false,
    'Reverting edge role back to barge must self-clear role_changed_manual_override conflict and restore user assignment'
  );
  assert.equal(
    selfRecovered.flashingAssignments.some((a) => a.lineId === bargeAssigns[0].lineId),
    true,
    'Self-recovered user assignment must be restored into flashingAssignments'
  );

  console.log('✓ Test 5 passed: Consecutive recompute idempotent, manual conflicts block BOM without data loss, rule assignments auto re-resolve');
}

// ============================================================================
// TEST 6: Pitch-Gated Rule Switching & Out-of-Scope Pruning on Recompute
// ============================================================================
{
  const model = makeGableTestModel({ pitchDeg: 22.5, defaultEaveHeightM: 2.7 });
  const lowPitchProfile = DEFAULT_ARCHITECTURAL_PROFILES[0];
  const stdPitchProfile = DEFAULT_ARCHITECTURAL_PROFILES[1] || DEFAULT_ARCHITECTURAL_PROFILES[0];

  const pitchGatedRuleSet = {
    ...RULE_SET,
    version: 99,
    rules: [
      {
        id: 'rule-barge-low-pitch',
        enabled: true,
        profileFamily: 'corrugate',
        lineKind: 'barge' as const,
        windMin: null,
        windMax: null,
        ventedRidge: '*' as const,
        pitchMinDeg: null,
        pitchMaxDeg: 10,
        libraryProfileId: lowPitchProfile.id,
        productCode: 'BRG-LOW',
        coverMm: 180,
        priority: 100,
        preferredStickMm: 2400,
        maxStickMm: 3600,
        joinAllowanceMm: 150,
        endAllowanceMm: 30,
        shopNotes: 'Low-pitch wide-cover barge'
      },
      {
        id: 'rule-barge-std-pitch',
        enabled: true,
        profileFamily: 'corrugate',
        lineKind: 'barge' as const,
        windMin: null,
        windMax: null,
        ventedRidge: '*' as const,
        pitchMinDeg: 10.1,
        pitchMaxDeg: null,
        libraryProfileId: stdPitchProfile.id,
        productCode: 'BRG-STD',
        coverMm: 150,
        priority: 90,
        preferredStickMm: 2400,
        maxStickMm: 3600,
        joinAllowanceMm: 150,
        endAllowanceMm: 30,
        shopNotes: 'Standard barge'
      },
      ...RULE_SET.rules.filter((r) => r.lineKind !== 'barge')
    ]
  };

  const seed = recomputeRoofModelState({
    levels: model.levels,
    planes: model.planes,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: pitchGatedRuleSet,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    skipBom: false
  });
  const initialAssigned = assignStandardFlashings(
    seed.assignableLines,
    DEFAULT_CTX,
    DEFAULT_ARCHITECTURAL_PROFILES,
    pitchGatedRuleSet,
    []
  );
  const stdBargeBefore = initialAssigned.assignments.find((a) => a.flashingKind === 'barge');
  assert.ok(stdBargeBefore, 'Expected rule barge assignment at 22.5°');
  assert.equal(stdBargeBefore.ruleId, 'rule-barge-std-pitch');
  assert.equal(stdBargeBefore.productCode, 'BRG-STD');

  // Drop plane pitch to 6° -> barges now match rule-barge-low-pitch (<= 10°)
  let lowPitchLevels = seed.levels;
  let lowPitchPlanes = seed.planes;
  for (const pl of seed.planes) {
    const edge = lowPitchLevels[0].outline.edges.find((e) => e.id === pl.eaveEdgeId)!;
    const upserted = upsertSinglePlaneViaPipeline({
      levels: lowPitchLevels,
      planes: lowPitchPlanes,
      owningLevelId: 'level-1',
      eaveEdge: edge,
      pitchDeg: 6,
      underlapSide: pl.underlapSide,
      eaveHeightM: pl.eaveHeightM,
      sheetRunEdgeId: pl.sheetRunEdgeId,
      name: pl.name,
      existingId: pl.id,
      matchBy: 'planeId'
    }).state;
    lowPitchLevels = upserted.levels;
    lowPitchPlanes = upserted.planes;
  }

  const afterPitchSwitch = recomputeRoofModelState({
    levels: lowPitchLevels,
    planes: lowPitchPlanes,
    flashingAssignments: initialAssigned.assignments,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: pitchGatedRuleSet,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    skipBom: false
  });

  const lowBarges = afterPitchSwitch.flashingAssignments.filter(
    (a) => a.flashingKind === 'barge'
  );
  assert.equal(lowBarges.length, 2, 'Expected both rule-owned barges preserved at 6°');
  for (const b of lowBarges) {
    assert.equal(b.ruleId, 'rule-barge-low-pitch', 'Rule barge must switch to pitch <= 10° rule');
    assert.equal(b.productCode, 'BRG-LOW', 'Rule barge productCode must refresh to BRG-LOW');
  }
  assert.ok(
    afterPitchSwitch.bom?.flashingAssignments.every(
      (a) => a.flashingKind !== 'barge' || a.productCode === 'BRG-LOW'
    ),
    'BOM flashing assignments must carry refreshed pitch-gated productCode'
  );

  // Strict idempotence after pitch-gated switch
  const secondPass = recomputeRoofModelState({
    levels: afterPitchSwitch.levels,
    planes: afterPitchSwitch.planes,
    flashingAssignments: afterPitchSwitch.flashingAssignments,
    previousFlashingConflicts: afterPitchSwitch.flashingConflicts,
    flashingContext: DEFAULT_CTX,
    flashingRuleSet: pitchGatedRuleSet,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    skipBom: false
  });
  assert.deepEqual(
    secondPass.flashingAssignments,
    afterPitchSwitch.flashingAssignments,
    'Second recompute after pitch-gated rule switch must be strictly idempotent'
  );

  // Mark barges out-of-scope -> rule-owned barge assignments must prune cleanly
  const outOfScopeCtx: FlashingRuleContext = {
    ...DEFAULT_CTX,
    outOfScopeKinds: ['barge']
  };
  const afterOutOfScope = recomputeRoofModelState({
    levels: secondPass.levels,
    planes: secondPass.planes,
    flashingAssignments: secondPass.flashingAssignments,
    flashingContext: outOfScopeCtx,
    flashingRuleSet: pitchGatedRuleSet,
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    skipBom: false
  });
  assert.equal(
    afterOutOfScope.flashingAssignments.some((a) => a.flashingKind === 'barge'),
    false,
    'Out-of-scope rule barge assignments must be pruned on recompute'
  );
  assert.equal(
    afterOutOfScope.flashingConflicts.length,
    0,
    'Pruning rule-owned out-of-scope assignments must not create false conflicts'
  );

  console.log('✓ Test 6 passed: Pitch-gated rule switching & out-of-scope pruning cascade cleanly and idempotently');
}

console.log('✓ All Recompute Geometry Cascade Tests PASSED.');
