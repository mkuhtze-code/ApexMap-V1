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

console.log('Wall profile library, CSV, layout, take-off, 3D geometry and gable rake tests passed.');
