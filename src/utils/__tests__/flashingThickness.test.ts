import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  DEFAULT_FLASHING_BMT_MM,
  resolveFlashingThicknessSceneUnits,
  resolveFlashingVisualThicknessMm
} from '../sheetMetalGeometry';
import { buildFlashingStripMesh, buildRoofSceneGroup } from '../../components/exactroofing/three/roofMeshBuilder';
import {
  buildPresetPipelineState,
  ensureFaces
} from '../roofPipeline';
import { COLORSTEEL_SWATCHES } from '../../components/exactroofing/three/roofMaterials';

// 1. Piece-viewer mm-space calibration (unitsPerMm = 1)
{
  const pieceThickness055 = resolveFlashingThicknessSceneUnits({
    bmtMm: 0.55,
    unitsPerMm: 1,
    displayScale: 1.5,
    minMm: 0.65,
    maxMm: 2.2
  });
  assert.ok(
    pieceThickness055 >= 0.65 && pieceThickness055 <= 1.2,
    `Expected 0.55mm BMT in piece-CAD mm-space to be thin sheet (~0.825mm), got ${pieceThickness055}`
  );

  const pieceThickness075 = resolveFlashingThicknessSceneUnits({
    bmtMm: 0.75,
    unitsPerMm: 1,
    displayScale: 1.5,
    minMm: 0.65,
    maxMm: 2.2
  });
  assert.ok(pieceThickness075 > pieceThickness055 && pieceThickness075 <= 1.5);

  // Never scales absurdly even with bogus inputs
  const clamped = resolveFlashingVisualThicknessMm({
    bmtMm: 180,
    displayScale: 1.5,
    minMm: 0.65,
    maxMm: 2.2
  });
  assert.equal(clamped, 2.2);

  const fallback = resolveFlashingVisualThicknessMm({
    bmtMm: Number.NaN,
    displayScale: 1.5,
    minMm: 0.65,
    maxMm: 2.2
  });
  assert.equal(
    fallback,
    resolveFlashingVisualThicknessMm({
      bmtMm: DEFAULT_FLASHING_BMT_MM,
      displayScale: 1.5,
      minMm: 0.65,
      maxMm: 2.2
    })
  );
}

// 2. Whole-roof 3D m-space calibration (unitsPerMm = 0.001)
{
  const roofThicknessM = resolveFlashingThicknessSceneUnits({
    bmtMm: 0.55,
    unitsPerMm: 0.001,
    displayScale: 3.5,
    minMm: 1.8,
    maxMm: 3.5
  });
  assert.ok(
    roofThicknessM >= 0.0018 && roofThicknessM <= 0.0035,
    `Expected roof 3D flashing thickness in [0.0018m, 0.0035m], got ${roofThicknessM}m`
  );
}

// 3. Folded cross-section check: barge & apron are thin folded sheet shapes, NEVER 124x92mm solid timber beams
{
  const mat = new THREE.MeshStandardMaterial({ color: '#cbd5e1' });
  const kinds: ('ridge' | 'hip' | 'valley' | 'barge' | 'gutter' | 'apron')[] = [
    'ridge',
    'hip',
    'valley',
    'barge',
    'gutter',
    'apron'
  ];

  for (const kind of kinds) {
    const mesh = buildFlashingStripMesh(
      new THREE.Vector3(0, 3, 0),
      new THREE.Vector3(4, 3, 0),
      kind,
      mat,
      new THREE.Vector3(0, 0, 1),
      0.55
    );
    assert.ok(mesh, `Expected ${kind} strip mesh to be constructed`);
    const pos = mesh.geometry.getAttribute('position');
    assert.ok(pos && pos.count > 0, `Expected ${kind} mesh to have vertices`);
    for (let i = 0; i < pos.count; i++) {
      assert.ok(
        Number.isFinite(pos.getX(i)) &&
          Number.isFinite(pos.getY(i)) &&
          Number.isFinite(pos.getZ(i)),
        `Non-finite vertex in ${kind} mesh`
      );
    }

    // Old beam regression check: solid 4-vertex rectangle (-0.066..0.058 x -0.056..0.036) had only 4 profile vertices;
    // folded thin sheet profiles have >= 6 profile points (ridge/valley = 6, barge/apron = 8, gutter = 10)
    // and bounding box along local X/Y is folded envelope rather than solid beam slab.
    mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox!;
    const depthZ = bb.max.z - bb.min.z;
    assert.ok(Math.abs(depthZ - 4) < 0.05, `Expected extrusion length ~4m, got ${depthZ}`);
    assert.ok(pos.count >= 36, `Expected folded multi-vertex shell (>= 36 verts) for ${kind}, got ${pos.count}`);

    // Estimate cross-sectional area vs bounding box: thin sheet steel occupies < 18% of its XY envelope!
    // Old solid 124x92mm block occupied 100% (1.0) of its XY bounding box!
    const envWidth = Math.max(0.001, bb.max.x - bb.min.x);
    const envHeight = Math.max(0.001, bb.max.y - bb.min.y);
    const frontCapTris: THREE.Vector2[] = [];
    for (let i = 0; i < pos.count; i += 3) {
      if (
        Math.abs(pos.getZ(i)) < 1e-4 &&
        Math.abs(pos.getZ(i + 1)) < 1e-4 &&
        Math.abs(pos.getZ(i + 2)) < 1e-4
      ) {
        frontCapTris.push(
          new THREE.Vector2(pos.getX(i), pos.getY(i)),
          new THREE.Vector2(pos.getX(i + 1), pos.getY(i + 1)),
          new THREE.Vector2(pos.getX(i + 2), pos.getY(i + 2))
        );
      }
    }
    let crossArea = 0;
    for (let i = 0; i < frontCapTris.length; i += 3) {
      const a = frontCapTris[i];
      const b = frontCapTris[i + 1];
      const c = frontCapTris[i + 2];
      crossArea += Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) * 0.5;
    }
    const fillRatio = crossArea / (envWidth * envHeight);
    assert.ok(
      fillRatio < 0.18,
      `Expected ${kind} cross-section to be thin sheet steel (fillRatio < 0.18), got ${fillRatio.toFixed(3)}`
    );
    mesh.geometry.dispose();
  }
  mat.dispose();
}

// 4. Full buildRoofSceneGroup integration smoke check
{
  const dummyWallTexEntry = {
    normalMap: null as any,
    roughnessMap: null as any,
    bumpMap: null as any,
    normalScale: 1,
    bumpScale: 0.02
  };
  const pipe = ensureFaces(buildPresetPipelineState('straight_gable')).state;
  const built = buildRoofSceneGroup({
    outline: pipe.levels[0].outline,
    skeleton: pipe.levels[0].skeleton,
    planes: pipe.planes,
    levels: pipe.levels,
    shadingMode: 'studio_finish',
    swatch: COLORSTEEL_SWATCHES[0],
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
    },
    showFlashings: true,
    showWalls: true,
    showSheetSeams: false,
    isSoftwareGl: true
  });
  const flashingMeshes = built.selectableMeshes.filter((m) => m.userData?.flashingLineId);
  assert.ok(flashingMeshes.length >= 4, 'Expected roof scene to build selectable flashing strips');
  built.dispose();
}

console.log('✓ flashingThickness.test.ts passed');
