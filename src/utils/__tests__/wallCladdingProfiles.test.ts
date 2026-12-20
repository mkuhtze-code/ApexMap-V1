import assert from 'node:assert';
import type { WallFacet, WallPlan } from '../../types/exactRoofing';
import {
  createDefaultWallProfiles,
  DEFAULT_WALL_PROFILE_ID,
  NZ_WALL_CLADDING_DEFAULTS
} from '../../types/wallProfiles';
import {
  mergeWallProfilesIntoLibrary,
  readWallProfilesFromCatalogue,
  resolveWallProfileForFacet,
  setActiveWallProfiles
} from '../wallProfileLibrary';
import { buildWallProfileCsvTemplate, parseWallProfileCsv } from '../wallProfileCsv';
import { computeWallSheetLayout } from '../wallSheetLayout';
import { buildWallQuoteRows, buildWallTakeoff, computeWallFaceFlashings } from '../wallTakeoff';

console.log('--- Starting wall profile library, CSV, layout and take-off tests ---');

const profiles = createDefaultWallProfiles();
setActiveWallProfiles(profiles);

// 1. Defaults are the owner-agreed NZ starting values and stay editable.
const def = profiles.find((p) => p.id === DEFAULT_WALL_PROFILE_ID);
assert.ok(def, 'Default weatherboard profile must exist');
assert.equal(def!.coverWidthMm, NZ_WALL_CLADDING_DEFAULTS.weatherboardCoverMm, 'Default cover 150mm');
assert.equal(def!.sheetThicknessMm, NZ_WALL_CLADDING_DEFAULTS.weatherboardThicknessMm, 'Default thickness 18mm');
assert.deepEqual(def!.stockLengthsMm, [4800], 'Default stock length 4.8m');
assert.equal(def!.cavityDepthMm, 20, 'Default cavity 20mm');
assert.equal(def!.battenWidthMm, 45, 'Default batten width 45mm');
assert.equal(def!.battenDepthMm, 20, 'Default batten depth 20mm');
assert.equal(def!.battenCentresMm, 600, 'Default batten centres 600mm');

// 2. Roof-only faces fall back to standard weatherboards.
const roofOnlyFace = { claddingType: 'none' } as Pick<WallFacet, 'profileId' | 'claddingType'>;
assert.equal(resolveWallProfileForFacet(roofOnlyFace, profiles).category, 'horizontal_weatherboard');

// 3. CSV template previews one row, and a supplier file with alias headers parses.
const template = buildWallProfileCsvTemplate();
const preview = parseWallProfileCsv(template);
assert.equal(preview.errorCount, 0, 'Template row must import cleanly');
assert.equal(preview.rows.length, 1, 'Template holds one example row');
assert.equal(preview.rows[0].profile?.coverWidthMm, 100, 'Template cover parsed');

const aliasCsv = [
  'Product,Colour,Effective Cover (mm),BMT,Type,Rate per lm,Lengths',
  'Test Tray,FlaxPod,760,0.55,Long Run Tray,31.50,"4800;6000"'
].join('\n');
const aliasPreview = parseWallProfileCsv(aliasCsv);
assert.equal(aliasPreview.errorCount, 0, 'Alias headers must be understood');
assert.equal(aliasPreview.rows[0].profile?.coverWidthMm, 760, 'Alias cover parsed');
assert.deepEqual(aliasPreview.rows[0].profile?.stockLengthsMm, [4800, 6000], 'Stock list parsed');
assert.equal(aliasPreview.rows[0].profile?.category, 'longrun_tray', 'Category inferred from text');

const badCsv = ['name,cover_width_mm', 'No Cover,'].join('\n');
const badPreview = parseWallProfileCsv(badCsv);
assert.equal(badPreview.errorCount, 1, 'Missing cover width is an error row');
assert.equal(badPreview.rows[0].profile, undefined, 'Error row is not offered for import');

// 4. Merging an import updates a same-name profile instead of duplicating it.
const merged = mergeWallProfilesIntoLibrary(profiles, [
  { ...profiles[1], id: 'wp-other-id', pricePerLm: 99 }
]);
assert.equal(merged.added, 0, 'Same name updates, no duplicate');
assert.equal(merged.updated, 1, 'One profile updated');
assert.equal(
  merged.profiles.find((p) => p.name === profiles[1].name)?.pricePerLm,
  99,
  'Imported price kept'
);

// 5. A 4.0m x 2.4m wall with one door: layout, take-off and flashings agree.
const facet: WallFacet = {
  id: 'wall-facet-1',
  code: 'A',
  name: 'Wall A',
  from: { x: 0, y: 0 },
  to: { x: 4, y: 0 },
  lengthM: 4,
  heightM: 2.4,
  bottomZ: 0,
  topZ: 2.4,
  heightSource: 'manual',
  claddingType: 'weatherboard',
  openings: [
    {
      id: 'op-1',
      type: 'door',
      distFromStartM: 1,
      sillHeightM: 0,
      widthM: 0.9,
      heightM: 2.1,
      label: 'Door 1'
    }
  ],
  kind: 'exterior'
};
const wallPlan: WallPlan = {
  points: [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 3 },
    { x: 0, y: 3 }
  ],
  edges: [],
  defaultHeightM: 2.4,
  facets: [facet]
};

const layout = computeWallSheetLayout([facet], () => def!);
const faceLayout = layout.faces[0];
assert.equal(faceLayout.pieces.length > 0, true, 'Layout must produce pieces');
assert.equal(faceLayout.sheetCount > 0, true, 'Layout must order sheets');
assert.equal(faceLayout.wastePercent >= 0 && faceLayout.wastePercent < 100, true, 'Waste is sane');

const pieceArea = faceLayout.pieces.reduce(
  (s, p) => s + p.lengthM * (p.bandEndM - p.bandStartM),
  0
);
const expectedArea = 4 * 2.4 - 0.9 * 2.1;
assert.ok(
  Math.abs(pieceArea - expectedArea) < 0.08,
  `Piece area ${pieceArea.toFixed(3)} must match net wall area ${expectedArea.toFixed(3)}`
);

const takeoff = buildWallTakeoff(wallPlan, () => def!);
assert.equal(takeoff.faces.length, 1, 'One take-off row per face');
assert.equal(takeoff.faces[0].sheetCount, faceLayout.sheetCount, 'Take-off sheet count equals layout');
assert.equal(takeoff.faces[0].profileId, DEFAULT_WALL_PROFILE_ID, 'Take-off names the profile');
assert.ok(takeoff.faces[0].battensLm > 0, 'Battens are counted');
assert.ok(takeoff.faces[0].cavityM2 > 0, 'Cavity is counted');
assert.ok(takeoff.faces[0].fixingsCount > 0, 'Fixings are counted');

const flash = computeWallFaceFlashings(facet);
assert.ok(Math.abs(flash.baseLm - 3.1) < 1e-6, 'Base flashing stops at the door threshold');
assert.ok(Math.abs(flash.jambLm - 4.2) < 1e-6, 'Jamb flashing is both door sides');
assert.ok(Math.abs(flash.openingHeadLm - 0.9) < 1e-6, 'Opening head flashing is the door width');
assert.ok(flash.totalLm > flash.baseLm, 'Total flashing sums the runs');

// 6. Priced quote rows come from the profile library, not a second price path.
const rows = buildWallQuoteRows({ takeoff, sectionId: 'sec-apex-walls', markupPercent: 20 });
assert.ok(rows.length >= 3, 'Wall cladding, flashings and cavity are priced');
assert.ok(
  rows.some((r) => r.category === 'Wall Cladding' && r.quantity > 0 && r.totalNZD > 0),
  'Cladding row carries a price'
);
assert.ok(
  rows.every((r) => r.sectionId === 'sec-apex-walls'),
  'All wall rows sit in the wall section'
);

// 7. Catalogue read without wall profiles still opens old jobs with the starters.
const withDefaults = readWallProfilesFromCatalogue({} as any);
assert.equal(withDefaults.length, createDefaultWallProfiles().length, 'Starter library is the fallback');

// 8. Vertical tray layout uses cover width columns and stock sheets.
const tray = profiles.find((p) => p.category === 'longrun_tray')!;
const trayFacet: WallFacet = { ...facet, id: 'wall-facet-2', code: 'B', profileId: tray.id, claddingType: 'profiled_metal' };
const trayLayout = computeWallSheetLayout([trayFacet], () => tray);
assert.ok(trayLayout.faces[0].pieces.length > 0, 'Tray face lays out pieces');
assert.equal(
  trayLayout.faces[0].pieces.every((p) => (p.bandEndM - p.bandStartM) <= tray.coverWidthMm / 1000 + 0.001),
  true,
  'Tray pieces never exceed the cover width'
);

// 9. The 3D wall builds the layered assembly and the real profile shape.
import * as THREE from 'three';
import { buildWallPlan3DGroup } from '../../components/exactroofing/three/wallMeshBuilder';

const group = new THREE.Group();
const selectable: THREE.Mesh[] = [];
const geometries: THREE.BufferGeometry[] = [];
const materials: THREE.Material[] = [];
const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
  geometries.push(g);
  return g;
};
const trackMat = <T extends THREE.Material>(m: T): T => {
  materials.push(m);
  return m;
};

buildWallPlan3DGroup({
  wallPlan,
  bounds: { minX: 0, maxX: 4, minY: 0, maxY: 3, midX: 2, midY: 1.5, width: 4, depth: 3 } as any,
  shadingMode: 'studio_finish',
  showSheetSeams: true,
  wallTextures: { getEntry: () => null, garageDoor: null } as any,
  glassMat: new THREE.MeshPhysicalMaterial(),
  rootGroup: group,
  selectableMeshes: selectable,
  trackGeo,
  trackMat
});

const meshes: THREE.Mesh[] = [];
group.traverse((obj) => {
  if ((obj as THREE.Mesh).isMesh) meshes.push(obj as THREE.Mesh);
});
assert.ok(meshes.length > 8, 'Wall 3D builds core, underlay, battens, cladding and trim meshes');
const boxMeshes = meshes.filter((m) => (m.geometry as THREE.BoxGeometry).type === 'BoxGeometry');
assert.ok(boxMeshes.length > 5, 'Cavity battens and profile boards/ribs are real geometry');
const colours = materials
  .filter((m): m is THREE.MeshStandardMaterial => (m as THREE.MeshStandardMaterial).isMeshStandardMaterial)
  .map((m) => `#${m.color.getHexString()}`.toLowerCase());
assert.ok(colours.includes(def!.colourHex.toLowerCase()), 'Cladding uses the profile colour');
assert.ok(
  !materials.some((m) => (m as THREE.Material).type === 'MeshStandardMaterial' && (m as any).wireframe),
  'Studio finish is solid, not wireframe'
);

// 10. Gable walls: cladding and battens are cut to the rake, never poking above the roof.
import { buildPresetPipelineState, ensureFaces } from '../roofPipeline';
import { deriveWallPlanFromRoofLevels } from '../wallCladdingEngine';
import {
  WALL_SHEET_OVERHANG_M,
  buildCladdingDetailBoxes,
  buildBattenBoxes,
  getWallAssembly
} from '../../components/exactroofing/three/wallCladdingGeometry';

const gablePipe = ensureFaces(buildPresetPipelineState('straight_gable', 25), {
  defaultPitchDeg: 25,
  preserveUserDeleted: true
}).state;
const gableLevel = gablePipe.levels[0];
const gablePlan = deriveWallPlanFromRoofLevels([gableLevel], gableLevel.eaveHeightM || 2.7, undefined, gablePipe.planes)!;
const gableFacet = gablePlan.facets.find((f) => f.roofProfile && f.roofProfile.length >= 3)!;
assert.ok(gableFacet, 'Gable end aspect carries a rake roof profile');
const gableProfile = resolveWallProfileForFacet(gableFacet);
const gableAssembly = getWallAssembly(gableProfile, 0.14);
const gableRegion = { uStartM: 0, uEndM: gableFacet.lengthM, vStartM: 0, vEndM: gableFacet.heightM };
const pieces = [
  ...buildCladdingDetailBoxes({ facet: gableFacet, region: gableRegion, profile: gableProfile, assembly: gableAssembly }),
  ...buildBattenBoxes({ facet: gableFacet, region: gableRegion, profile: gableProfile, assembly: gableAssembly })
];
assert.ok(pieces.some((p) => p.poly && p.poly.length >= 3), 'Gable cladding pieces are cut to the rake');
const rakeAt = (u: number) => {
  const pts = gableFacet.roofProfile!;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    if (u >= a.distM && u <= b.distM && b.distM > a.distM) {
      return (a.topZ - gableFacet.bottomZ) + ((b.topZ - a.topZ) * (u - a.distM)) / (b.distM - a.distM);
    }
  }
  return gableFacet.heightM;
};
let worstOver = 0;
pieces.forEach((p) => {
  if (p.poly) {
    p.poly.forEach((pt) => {
      worstOver = Math.max(worstOver, pt.v - rakeAt(pt.u));
    });
  } else {
    [p.x - p.w / 2, p.x, p.x + p.w / 2].forEach((u) => {
      worstOver = Math.max(worstOver, p.y + p.h / 2 - rakeAt(u));
    });
  }
});
assert.ok(worstOver < 0.03, `No board or batten pokes above the gable rake (worst ${worstOver.toFixed(3)}m)`);

// 11. Walls sit INSIDE the roof plane footprint: layers build inward from the
// roof edge with one small even roof sheet overhang on every face, and corner
// posts stay inside the roof edge too.
const gableWallPlan: WallPlan = {
  ...gablePlan,
  facets: gablePlan.facets.map((f) => ({
    ...f,
    profileId: DEFAULT_WALL_PROFILE_ID,
    claddingType: 'weatherboard' as const,
    detailConfirmed: true
  }))
};
const planPts = gableWallPlan.points || gableLevel.outline.points;
const planXs = planPts.map((p) => p.x);
const planYs = planPts.map((p) => p.y);
const gableBounds = {
  minX: Math.min(...planXs),
  maxX: Math.max(...planXs),
  minY: Math.min(...planYs),
  maxY: Math.max(...planYs),
  midX: (Math.min(...planXs) + Math.max(...planXs)) / 2,
  midY: (Math.min(...planYs) + Math.max(...planYs)) / 2,
  width: Math.max(...planXs) - Math.min(...planXs),
  depth: Math.max(...planYs) - Math.min(...planYs),
  span: Math.max(...planXs) - Math.min(...planXs)
};
const gableGroup3D = new THREE.Group();
buildWallPlan3DGroup({
  wallPlan: gableWallPlan,
  bounds: gableBounds as any,
  shadingMode: 'studio_finish',
  showSheetSeams: true,
  wallTextures: { getEntry: () => null, garageDoor: null } as any,
  glassMat: new THREE.MeshPhysicalMaterial(),
  rootGroup: gableGroup3D,
  selectableMeshes: [],
  trackGeo,
  trackMat
});
gableGroup3D.updateMatrixWorld(true);
const wallFacetGroups = gableGroup3D.children.filter((c) => (c as any).isGroup) as THREE.Group[];
assert.equal(wallFacetGroups.length, gableWallPlan.facets.length, 'One 3D group per wall facet');

wallFacetGroups.forEach((fg, idx) => {
  const f = gableWallPlan.facets[idx];
  const dx = f.to.x - f.from.x;
  const dy = f.to.y - f.from.y;
  const fl = Math.hypot(dx, dy);
  const inward = { x: -dy / fl, y: dx / fl };
  const zAxis = new THREE.Vector3(0, 0, 1).applyQuaternion(fg.quaternion);
  const dotIn = zAxis.x * inward.x + zAxis.z * inward.y;
  assert.ok(dotIn > 0.99, `Wall ${f.code} layers must build inward from the roof edge (dot ${dotIn.toFixed(3)})`);
  let lo = Infinity;
  let hi = -Infinity;
  fg.children.forEach((ch) => {
    const m = ch as THREE.Mesh;
    if (!m.isMesh) return;
    const isBox = (m.geometry as any).type === 'BoxGeometry';
    if ((m as any).isInstancedMesh) {
      const inst = m as THREE.InstancedMesh;
      const d = (m.geometry as any).parameters.depth as number;
      const matrix = new THREE.Matrix4();
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const scale = new THREE.Vector3();
      for (let i = 0; i < inst.count; i += 1) {
        inst.getMatrixAt(i, matrix);
        matrix.decompose(pos, quat, scale);
        const depth = d * scale.z;
        lo = Math.min(lo, pos.z - depth / 2);
        hi = Math.max(hi, pos.z + depth / 2);
      }
      return;
    }
    let a: number;
    let b: number;
    if (isBox) {
      const d = (m.geometry as any).parameters.depth as number;
      a = m.position.z - d / 2;
      b = m.position.z + d / 2;
    } else {
      m.geometry.computeBoundingBox();
      const bb = m.geometry.boundingBox!;
      a = bb.min.z + m.position.z;
      b = bb.max.z + m.position.z;
    }
    lo = Math.min(lo, a);
    hi = Math.max(hi, b);
  });
  assert.ok(lo >= 0.02, `Wall ${f.code} must stay inside the roof edge (closest piece ${lo.toFixed(3)}m)`);
  assert.ok(
    lo <= WALL_SHEET_OVERHANG_M + 0.002,
    `Wall ${f.code} outer skin must sit at the sheet overhang (closest piece ${lo.toFixed(3)}m)`
  );
  assert.ok(hi <= 0.5, `Wall ${f.code} stays a normal wall depth (deepest ${hi.toFixed(3)}m)`);
});

const cornerPosts = gableGroup3D.children.filter(
  (c) => (c as any).isMesh && ((c as THREE.Mesh).geometry as any).type === 'BoxGeometry'
);
assert.ok(cornerPosts.length >= 4, 'Corner trims are built');
cornerPosts.forEach((c) => {
  const box = new THREE.Box3().setFromObject(c);
  const edge = 0.02;
  assert.ok(
    box.min.x >= gableBounds.minX - gableBounds.midX + edge - 1e-6 &&
      box.max.x <= gableBounds.maxX - gableBounds.midX - edge + 1e-6 &&
      box.min.z >= gableBounds.minY - gableBounds.midY + edge - 1e-6 &&
      box.max.z <= gableBounds.maxY - gableBounds.midY - edge + 1e-6,
    'Corner trims stay inside the roof footprint'
  );
});

// 12. Ground reference: footprint outline and soft ground shadow are present.
const groundLines = gableGroup3D.children.filter((c) => (c as any).isLineLoop);
assert.ok(groundLines.length >= 1, 'A ground footprint outline marks where the house sits');
assert.ok(
  gableGroup3D.children.some((c) => ((c as THREE.Mesh).geometry as any)?.type === 'ShapeGeometry'),
  'A soft ground shadow apron sits under the house'
);

// 13. Gable cladding fills the triangle up to the rake: at every station the
// top cladding board reaches the rake line, and nothing pokes above it.
const stationUs = [0.4, 1.5, 3.0, 4.0, 5.5, 7.2];
stationUs.forEach((u) => {
  let topV = -Infinity;
  pieces.forEach((p) => {
    if (p.poly) {
      for (let i = 0; i < p.poly.length; i += 1) {
        const a = p.poly[i];
        const b = p.poly[(i + 1) % p.poly.length];
        if ((a.u <= u && b.u >= u) || (a.u >= u && b.u <= u)) {
          const du = b.u - a.u;
          if (Math.abs(du) > 1e-6) {
            const t = (u - a.u) / du;
            if (t >= 0 && t <= 1) topV = Math.max(topV, a.v + t * (b.v - a.v));
          }
        }
      }
    } else if (u >= p.x - p.w / 2 && u <= p.x + p.w / 2) {
      topV = Math.max(topV, p.y + p.h / 2);
    }
  });
  const rake = rakeAt(u);
  assert.ok(topV <= rake + 0.003, `Nothing pokes above the rake at u=${u} (top ${topV.toFixed(3)}, rake ${rake.toFixed(3)})`);
  assert.ok(
    rake - topV <= 0.17,
    `Gable cladding reaches the rake at u=${u} (top ${topV.toFixed(3)}, rake ${rake.toFixed(3)})`
  );
});

// 14. Vertical tray cladding on the same gable: every rib cut by the rake has a
// sloped top that follows the rake line (no flat-topped stair of rib ends).
const trayGableFacet: WallFacet = {
  ...gableFacet,
  id: 'wall-gable-tray',
  profileId: tray.id,
  claddingType: 'profiled_metal'
};
const trayGableProfile = resolveWallProfileForFacet(trayGableFacet);
const trayGableAssembly = getWallAssembly(trayGableProfile, 0.14);
const trayPieces = buildCladdingDetailBoxes({
  facet: trayGableFacet,
  region: {
    uStartM: 0,
    uEndM: trayGableFacet.lengthM,
    vStartM: 0,
    vEndM: trayGableFacet.heightM
  },
  profile: trayGableProfile,
  assembly: trayGableAssembly
});
const clippedRibs = trayPieces.filter((p) => p.poly);
assert.ok(clippedRibs.length > 5, 'Gable tray ribs are cut by the rake polygon');
let slopedRibCuts = 0;
trayPieces.forEach((p) => {
  if (!p.poly) return;
  const bottom = p.poly[0].v;
  const topPts = p.poly.filter((pt) => pt.v > bottom + 0.005);
  topPts.forEach((pt) => {
    const expectedTop = Math.min(p.y + p.h / 2, rakeAt(pt.u));
    assert.ok(
      Math.abs(pt.v - expectedTop) < 0.004,
      `Rib top at u=${pt.u} follows the rake (got ${pt.v}, expected ${expectedTop.toFixed(3)})`
    );
  });
  if (topPts.length >= 2) {
    const vs = topPts.map((pt) => pt.v);
    if (Math.max(...vs) - Math.min(...vs) > 0.002) slopedRibCuts += 1;
  }
});
assert.ok(slopedRibCuts > 0, 'Rake-cut ribs have a sloped top cut, not a stair of flat ends');

// 15. The layered wall does not change the take-off: sheet layout still matches
// the facet geometry on the same gable plan.
const gableLayoutBefore = computeWallSheetLayout(gableWallPlan.facets, () => def!);
assert.equal(
  gableLayoutBefore.faces.reduce((s, f) => s + f.sheetCount, 0) > 0,
  true,
  'Gable plan still lays out sheets'
);

console.log('Wall profile library, CSV, layout, take-off, 3D geometry and gable rake tests passed.');
