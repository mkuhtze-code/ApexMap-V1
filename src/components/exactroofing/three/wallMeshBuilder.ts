import * as THREE from 'three';
import {
  WallCladdingType,
  WallFacet,
  WallFilterMode,
  WallOpening,
  WallPlan
} from '../../../types/exactRoofing';
import {
  clampWallRegionToFacet,
  computeWallTakeoffSummary,
  getWallCladdingMeta,
  isWallFacetUndetailed,
  sanitizeWallOpeningsForExtrusion
} from '../../../utils/wallCladdingEngine';
import {
  Roof3DShadingMode,
  WallCladdingTextureSet
} from './roofMaterials';
import { Roof3DBounds } from './roofMeshBuilder';
import { resolveWallProfileForFacet } from '../../../utils/wallProfileLibrary';
import {
  WALL_SHEET_OVERHANG_M,
  buildBattenBoxes,
  buildCladdingDetailBoxes,
  getWallAssembly,
  profileFinishMaterial
} from './wallCladdingGeometry';

interface SanitizedOpening {
  raw: WallOpening;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  isThreshold: boolean;
}

/**
 * Produces non-overlapping, manifold-safe opening rectangles clamped cleanly
 * inside the exterior wall pier boundaries so ExtrudeGeometry never self-intersects.
 * Supports vertically stacked openings (e.g. highlight window over door/window).
 */
function buildExtrusionOpenings(facet: WallFacet): SanitizedOpening[] {
  const L = facet.lengthM;
  const maxProfileH =
    facet.roofProfile && facet.roofProfile.length > 0 && facet.kind !== 'parapet'
      ? Math.max(facet.heightM, ...facet.roofProfile.map((p) => p.topZ - facet.bottomZ))
      : facet.heightM;
  const H = facet.heightM;
  if (L < 0.2 || maxProfileH < 0.2) return [];

  const minCornerJamb = Math.min(0.035, L * 0.05);
  const minHeadJamb = Math.min(0.035, H * 0.04);

  return sanitizeWallOpeningsForExtrusion(facet)
    .map((o) => {
      const u0 = Math.max(minCornerJamb, o.u0);
      const u1 = Math.min(L - minCornerJamb, o.u1);
      const isThreshold = o.v0 <= 0.035;
      const v0 = isThreshold ? 0 : Math.max(0.03, o.v0);
      const v1 = Math.min(H - minHeadJamb, o.v1);
      return { raw: o, u0, u1, v0, v1, isThreshold };
    })
    .filter((o) => o.u1 - o.u0 >= 0.08 && o.v1 - o.v0 >= 0.08);
}

/**
 * Builds one or more manifold-safe THREE.Shape polygons for rectangular cladding region
 * [u0..u1] x [v0..v1] (or optional sloped top profile when fullHeight & fullSpan).
 */
function buildWallRegionShapes(params: {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  openings: SanitizedOpening[];
  roofProfilePts?: { u: number; v: number }[];
}): THREE.Shape[] {
  const { u0, u1, v0, v1, openings, roofProfilePts } = params;
  if (u1 - u0 < 0.05 || v1 - v0 < 0.05) return [];

  const eps = 0.02;
  const overlapping = openings.filter(
    (op) => op.u1 > u0 + eps && op.u0 < u1 - eps && op.v1 > v0 + eps && op.v0 < v1 - eps
  );

  // Split horizontally around any opening that completely cuts through [v0..v1]
  const fullCutters = overlapping
    .filter((op) => op.v0 <= v0 + eps && op.v1 >= v1 - eps)
    .sort((a, b) => a.u0 - b.u0);

  const subSpans: [number, number][] = [];
  let cursorU = u0;
  fullCutters.forEach((op) => {
    const cutStart = Math.max(u0, op.u0);
    const cutEnd = Math.min(u1, op.u1);
    if (cutStart - cursorU >= 0.05) {
      subSpans.push([cursorU, cutStart]);
    }
    cursorU = Math.max(cursorU, cutEnd);
  });
  if (u1 - cursorU >= 0.05) {
    subSpans.push([cursorU, u1]);
  }

  const shapes: THREE.Shape[] = [];
  subSpans.forEach(([su0, su1]) => {
    if (su1 - su0 < 0.05) return;
    const spanOps = overlapping.filter((op) => op.u1 > su0 + eps && op.u0 < su1 - eps);
    const bottomNotches = spanOps
      .filter((op) => op.v0 <= v0 + eps && op.v1 < v1 - eps)
      .sort((a, b) => a.u0 - b.u0);
    const topNotches = spanOps
      .filter((op) => op.v0 > v0 + eps && op.v1 >= v1 - eps && !roofProfilePts)
      .sort((a, b) => b.u0 - a.u0); // reversed right-to-left along top edge
    const interiorHoles = spanOps.filter(
      (op) => op.v0 > v0 + eps && op.v1 < v1 - eps
    );

    const shape = new THREE.Shape();
    shape.moveTo(su0, v0);
    let lastBottomU = su0;
    bottomNotches.forEach((op) => {
      const nu0 = Math.max(lastBottomU + 0.012, op.u0);
      const nu1 = Math.min(su1 - 0.012, op.u1);
      if (nu1 - nu0 < 0.05) return;
      shape.lineTo(nu0, v0);
      shape.lineTo(nu0, Math.min(v1 - 0.025, op.v1));
      shape.lineTo(nu1, Math.min(v1 - 0.025, op.v1));
      shape.lineTo(nu1, v0);
      lastBottomU = nu1;
    });
    shape.lineTo(su1, v0);

    if (roofProfilePts && roofProfilePts.length >= 2) {
      const rakeAt = (u: number) => {
        const pts = roofProfilePts;
        if (u <= pts[0].u) return pts[0].v;
        if (u >= pts[pts.length - 1].u) return pts[pts.length - 1].v;
        for (let i = 0; i < pts.length - 1; i += 1) {
          const a = pts[i];
          const b = pts[i + 1];
          if (u >= a.u && u <= b.u && b.u - a.u > 1e-6) {
            return a.v + ((b.v - a.v) * (u - a.u)) / (b.u - a.u);
          }
        }
        return pts[pts.length - 1].v;
      };
      // The span may be trimmed at the corners: evaluate the rake at both
      // cut ends so the gable still reaches the roof line exactly.
      const innerPts = roofProfilePts.filter((p) => p.u > su0 + 0.01 && p.u < su1 - 0.01);
      const clippedTop = [
        { u: su1, v: Math.max(v0 + 0.12, rakeAt(su1)) },
        ...innerPts
          .map((p) => ({ u: p.u, v: Math.max(v0 + 0.12, p.v) }))
          .sort((a, b) => b.u - a.u),
        { u: su0, v: Math.max(v0 + 0.12, rakeAt(su0)) }
      ];
      clippedTop.forEach((pt) => {
        shape.lineTo(pt.u, pt.v);
      });
    } else {
      shape.lineTo(su1, v1);
      let lastTopU = su1;
      topNotches.forEach((op) => {
        const nu1 = Math.min(lastTopU - 0.012, op.u1);
        const nu0 = Math.max(su0 + 0.012, op.u0);
        if (nu1 - nu0 < 0.05) return;
        shape.lineTo(nu1, v1);
        shape.lineTo(nu1, Math.max(v0 + 0.025, op.v0));
        shape.lineTo(nu0, Math.max(v0 + 0.025, op.v0));
        shape.lineTo(nu0, v1);
        lastTopU = nu0;
      });
      shape.lineTo(su0, v1);
    }
    shape.closePath();

    // Ensure polygon has positive non-degenerate area before pushing holes
    if (Math.abs(THREE.ShapeUtils.area(shape.getPoints())) < 0.002) {
      return;
    }

    interiorHoles.forEach((op) => {
      const hu0 = Math.max(su0 + 0.015, op.u0);
      const hu1 = Math.min(su1 - 0.015, op.u1);
      const hv0 = Math.max(v0 + 0.015, op.v0);
      const hv1 = Math.min(v1 - 0.015, op.v1);
      if (hu1 - hu0 < 0.06 || hv1 - hv0 < 0.06) return;

      // Skip hole if it intersects a bottom/top notch vertically (safety guard)
      const hitsBottomNotch = bottomNotches.some(
        (bn) => hu0 < bn.u1 + 0.01 && hu1 > bn.u0 - 0.01 && hv0 <= bn.v1 + 0.01
      );
      const hitsTopNotch = topNotches.some(
        (tn) => hu0 < tn.u1 + 0.01 && hu1 > tn.u0 - 0.01 && hv1 >= tn.v0 - 0.01
      );
      if (hitsBottomNotch || hitsTopNotch) return;

      const hole = new THREE.Path();
      hole.moveTo(hu0, hv0);
      hole.lineTo(hu0, hv1);
      hole.lineTo(hu1, hv1);
      hole.lineTo(hu1, hv0);
      hole.closePath();
      shape.holes.push(hole);
    });

    shapes.push(shape);
  });

  return shapes;
}

function sameWallRing(a: WallFacet, b: WallFacet): boolean {
  const aVoid = a.kind === 'void_edge';
  const bVoid = b.kind === 'void_edge';
  if (aVoid !== bVoid) return false;
  const aKey = a.levelId || a.bodyId || '';
  const bKey = b.levelId || b.bodyId || '';
  return !aKey || !bKey || aKey === bKey;
}

/**
 * Distance along a facet (from its `from` point) where its outer wall skin
 * meets the adjacent wall's outer skin: the intersection of the two facet
 * lines offset inward by the roof sheet overhang. Returns null for collinear
 * walls, where no corner cut is needed.
 */
function skinCornerCutU(facet: WallFacet, neighbour: WallFacet, overhang: number): number | null {
  const dx = facet.to.x - facet.from.x;
  const dy = facet.to.y - facet.from.y;
  const L = Math.hypot(dx, dy);
  if (L < 0.05) return null;
  const nx = -dy / L;
  const ny = dx / L;
  const gx = neighbour.to.x - neighbour.from.x;
  const gy = neighbour.to.y - neighbour.from.y;
  const gL = Math.hypot(gx, gy);
  if (gL < 0.05) return null;
  const gnx = -gy / gL;
  const gny = gx / gL;
  const det = nx * gny - ny * gnx;
  if (Math.abs(det) < 0.08) return null;
  const b1 = overhang + nx * facet.from.x + ny * facet.from.y;
  const b2 = overhang + gnx * neighbour.from.x + gny * neighbour.from.y;
  const px = (b1 * gny - ny * b2) / det;
  const py = (nx * b2 - b1 * gnx) / det;
  return ((px - facet.from.x) * dx + (py - facet.from.y) * dy) / L;
}

/** Render span of a facet between the two mitred outer skin corners. */
function facetSkinRange(facet: WallFacet, all: WallFacet[], L: number): { u0: number; u1: number } {
  const close = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.abs(a.x - b.x) < 0.03 && Math.abs(a.y - b.y) < 0.03;
  const prev = all.find((g) => g.id !== facet.id && sameWallRing(facet, g) && close(g.to, facet.from));
  const next = all.find((g) => g.id !== facet.id && sameWallRing(facet, g) && close(g.from, facet.to));
  let u0 = 0;
  let u1 = L;
  if (prev) {
    const cut = skinCornerCutU(facet, prev, WALL_SHEET_OVERHANG_M);
    if (cut !== null && cut > 0.001 && cut < L * 0.45) u0 = cut;
  }
  if (next) {
    const cut = skinCornerCutU(facet, next, WALL_SHEET_OVERHANG_M);
    if (cut !== null && cut > L * 0.55 && cut < L - 0.001) u1 = cut;
  }
  return { u0: +u0.toFixed(4), u1: +u1.toFixed(4) };
}

function getCladdingVisualProps(
  claddingType: WallCladdingType,
  shadingMode: Roof3DShadingMode,
  wallTextures: WallCladdingTextureSet
): {
  color: string;
  roughness: number;
  metalness: number;
  normalMap: THREE.CanvasTexture | null;
  roughnessMap: THREE.CanvasTexture | null;
  bumpMap: THREE.CanvasTexture | null;
  aoMap: THREE.CanvasTexture | null;
  aoMapIntensity: number;
  map: THREE.CanvasTexture | null;
  normalScale: number;
  bumpScale: number;
  envMapIntensity: number;
} {
  const meta = getWallCladdingMeta(claddingType);
  const texEntry = wallTextures?.getEntry?.(claddingType) || null;

  if (shadingMode === 'wireframe') {
    return {
      color: '#38bdf8',
      roughness: 0.6,
      metalness: 0.2,
      normalMap: null,
      roughnessMap: null,
      bumpMap: null,
      aoMap: null,
      aoMapIntensity: 0,
      map: null,
      normalScale: 0,
      bumpScale: 0,
      envMapIntensity: 0.3
    };
  }
  if (shadingMode === 'facet_zones') {
    const facetTint: Record<WallCladdingType, string> = {
      profiled_metal: '#3b82f6',
      weatherboard: '#10b981',
      brick: '#ea580c',
      plaster: '#eab308',
      fibre_cement: '#8b5cf6',
      other: '#ec4899',
      none: '#475569'
    };
    return {
      color: facetTint[claddingType] || meta.hex,
      roughness: 0.58,
      metalness: 0.12,
      normalMap: texEntry?.normalMap || null,
      roughnessMap: texEntry?.roughnessMap || null,
      bumpMap: texEntry?.bumpMap || null,
      aoMap: texEntry?.aoMap || null,
      aoMapIntensity: 0.35,
      map: null,
      normalScale: texEntry ? Math.min(0.45, texEntry.normalScale) : 0,
      bumpScale: texEntry ? Math.min(0.012, texEntry.bumpScale ?? 0.01) : 0,
      envMapIntensity: 0.65
    };
  }
  return {
    color: meta.hex,
    roughness: meta.roughness,
    metalness: meta.metalness,
    normalMap: texEntry?.normalMap || null,
    roughnessMap: texEntry?.roughnessMap || null,
    bumpMap: texEntry?.bumpMap || null,
    aoMap: texEntry?.aoMap || null,
    aoMapIntensity: texEntry?.aoMapIntensity ?? 0.65,
    map: texEntry?.map || null,
    normalScale: texEntry?.normalScale ?? 0.35,
    bumpScale: texEntry?.bumpScale ?? 0.015,
    envMapIntensity: claddingType === 'profiled_metal' ? 1.25 : 0.85
  };
}

export function buildWallPlan3DGroup(params: {
  wallPlan: WallPlan;
  bounds: Roof3DBounds;
  selectedWallFacetId?: string | null;
  wallFilterMode?: WallFilterMode;
  shadingMode: Roof3DShadingMode;
  sheetSource?: import('./roofMeshBuilder').SheetSourceOverlay | null;
  showSheetSeams?: boolean;
  wallTextures: WallCladdingTextureSet;
  glassMat: THREE.MeshPhysicalMaterial;
  rootGroup: THREE.Group;
  selectableMeshes: THREE.Mesh[];
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
}): void {
  const {
    wallPlan,
    bounds,
    selectedWallFacetId,
    wallFilterMode = 'all',
    shadingMode,
    sheetSource,
    showSheetSeams = true,
    wallTextures,
    glassMat,
    rootGroup,
    selectableMeshes,
    trackGeo,
    trackMat
  } = params;

  if (!wallPlan || !wallPlan.facets || wallPlan.facets.length === 0) return;

  const isWireframe = shadingMode === 'wireframe';
  const wallThickness = 0.14;
  const takeoffSummary = computeWallTakeoffSummary(wallPlan.facets);
  const returnFacetIdSet = new Set(takeoffSummary.returnFacetIds);

  // Shared opening joinery, coping, flashings, seams & leaf materials
  const frameMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#1e293b',
      metalness: 0.62,
      roughness: 0.32,
      envMapIntensity: 1.25,
      wireframe: isWireframe
    })
  );

  const trimFlashingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#334155',
      metalness: 0.66,
      roughness: 0.28,
      envMapIntensity: 1.28,
      wireframe: isWireframe
    })
  );

  const parapetCopingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#384152',
      metalness: 0.72,
      roughness: 0.25,
      envMapIntensity: 1.3,
      wireframe: isWireframe
    })
  );

  const stainlessHardwareMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      metalness: 0.88,
      roughness: 0.2,
      envMapIntensity: 1.35,
      wireframe: isWireframe
    })
  );

  const seamLineMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#0f172a',
      metalness: 0.42,
      roughness: 0.64,
      transparent: true,
      opacity: 0.4,
      wireframe: isWireframe
    })
  );

  const doorLeafMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.46,
      metalness: 0.26,
      envMapIntensity: 1.05,
      wireframe: isWireframe
    })
  );

  const garageLeafMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#5a6575',
      normalMap: wallTextures?.garageDoor || null,
      roughnessMap: wallTextures?.garageDoorRoughness || null,
      bumpMap: wallTextures?.garageDoorBump || null,
      aoMap: wallTextures?.garageDoorAo || null,
      aoMapIntensity: wallTextures?.garageDoorAo ? 0.72 : 0,
      bumpScale: wallTextures?.garageDoorBump ? 0.015 : 0,
      normalScale: new THREE.Vector2(0.88, 0.88),
      roughness: 0.42,
      metalness: 0.45,
      envMapIntensity: 1.12,
      wireframe: isWireframe
    })
  );

  const windowBackingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#0b1120',
      roughness: 0.88,
      metalness: 0.05,
      envMapIntensity: 0.12
    })
  );

  // Corner tracking so every exterior, internal notch, wing, and secondary corner gets a crisp post/flashing
  const cornerAgg = new Map<
    string,
    {
      x: number;
      y: number;
      minBottomZ: number;
      maxTopZ: number;
      parapetMaxZ: number | null;
      count: number;
      allDimmed: boolean;
      hasParapetCap: boolean;
      /** Inward normals of the first and latest walls meeting at this corner. */
      n1x: number;
      n1y: number;
      n2x: number;
      n2y: number;
    }
  >();
  const registerCornerVertex = (
    x: number,
    y: number,
    bottomZ: number,
    topZ: number,
    isDimmed: boolean,
    parapetCapZ: number | null,
    inX: number,
    inY: number
  ) => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(bottomZ) || !Number.isFinite(topZ)) return;
    const key = `${Math.round(x * 40)},${Math.round(y * 40)}`; // 2.5cm spatial weld tolerance
    const prev = cornerAgg.get(key);
    if (!prev) {
      cornerAgg.set(key, {
        x,
        y,
        minBottomZ: bottomZ,
        maxTopZ: topZ,
        parapetMaxZ: parapetCapZ,
        count: 1,
        allDimmed: isDimmed,
        hasParapetCap: parapetCapZ !== null,
        n1x: inX,
        n1y: inY,
        n2x: inX,
        n2y: inY
      });
    } else {
      prev.minBottomZ = Math.min(prev.minBottomZ, bottomZ);
      prev.maxTopZ = Math.max(prev.maxTopZ, topZ);
      if (parapetCapZ !== null) {
        prev.parapetMaxZ = prev.parapetMaxZ !== null ? Math.max(prev.parapetMaxZ, parapetCapZ) : parapetCapZ;
        prev.hasParapetCap = true;
      }
      prev.allDimmed = prev.allDimmed && isDimmed;
      prev.n2x = inX;
      prev.n2y = inY;
      prev.count += 1;
    }
  };

  wallPlan.facets.forEach((facet) => {
    const dx = facet.to.x - facet.from.x;
    const dy = facet.to.y - facet.from.y;
    const L = Math.hypot(dx, dy);
    const H = facet.heightM;
    if (!Number.isFinite(L) || !Number.isFinite(H) || L < 0.05 || H < 0.1) return;

    const dirX = dx / L;
    const dirY = dy / L;
    const rotY = Math.atan2(-dirY, dirX);
    // Local +z points INTO the building for a counter-clockwise wall ring, so
    // the inward plan normal is the same rotation of the facet direction.
    const inNX = -dirY;
    const inNY = dirX;

    const facetGroup = new THREE.Group();
    facetGroup.position.set(
      facet.from.x - bounds.midX,
      facet.bottomZ,
      facet.from.y - bounds.midY
    );
    facetGroup.rotation.y = rotY;

    const isSheetView = shadingMode === 'sheet_sources' && Boolean(sheetSource);
    const directSelected = Boolean(selectedWallFacetId && selectedWallFacetId === facet.id);
    const facetSheetColor = isSheetView ? sheetSource?.wallFacetColor[facet.id] : undefined;
    const facetSheetReused = Boolean(isSheetView && sheetSource?.wallFacetReused[facet.id]);
    const sharesSelectedSheet = Boolean(
      isSheetView &&
        sheetSource?.selectedSheetScope !== 'roof' &&
        sheetSource?.selectedSheetColor &&
        facetSheetColor &&
        facetSheetColor === sheetSource.selectedSheetColor
    );
    const isSelected = directSelected;
    const isUndetailed = isWallFacetUndetailed(facet);
    const isReturn = returnFacetIdSet.has(facet.id) || facet.kind === 'return';
    const isParapet = facet.kind === 'parapet';
    const isSecondary = facet.kind === 'secondary' || Boolean(facet.secondaryZoneId);
    const isWing = facet.kind === 'wing' || Boolean(facet.isSpur);

    const isDimmedByFilter =
      (wallFilterMode === 'undetailed' && !isUndetailed) ||
      (wallFilterMode === 'returns' && !isReturn) ||
      (wallFilterMode === 'parapets' && !isParapet) ||
      (wallFilterMode === 'secondary' && !isSecondary) ||
      (wallFilterMode === 'wings' && !isWing);

    const isHighlightedByFilter =
      (wallFilterMode === 'undetailed' && isUndetailed) ||
      (wallFilterMode === 'returns' && isReturn) ||
      (wallFilterMode === 'parapets' && isParapet) ||
      (wallFilterMode === 'secondary' && isSecondary) ||
      (wallFilterMode === 'wings' && isWing);

    const sanitizedOpenings = buildExtrusionOpenings(facet);
    const allowRoofProfile =
      facet.heightSource === 'roof' &&
      facet.kind !== 'parapet' &&
      facet.kind !== 'wing' &&
      facet.kind !== 'secondary';

    const roofProfileLocal =
      allowRoofProfile && facet.roofProfile && facet.roofProfile.length >= 2
        ? facet.roofProfile.map((p) => ({
            u: Math.max(0, Math.min(L, p.distM)),
            v: Math.max(0.25, p.topZ - facet.bottomZ)
          }))
        : undefined;

    const startTopZ = roofProfileLocal ? facet.bottomZ + roofProfileLocal[0].v : facet.bottomZ + H;
    const endTopZ = roofProfileLocal
      ? facet.bottomZ + roofProfileLocal[roofProfileLocal.length - 1].v
      : facet.bottomZ + H;
    const parapetCapZ = isParapet && facet.hasCopingFlashing !== false ? facet.bottomZ + H : null;
    registerCornerVertex(facet.from.x, facet.from.y, facet.bottomZ, startTopZ, isDimmedByFilter, parapetCapZ, inNX, inNY);
    registerCornerVertex(facet.to.x, facet.to.y, facet.bottomZ, endTopZ, isDimmedByFilter, parapetCapZ, inNX, inNY);

    // One profile and layer stack per facet: drives cladding, trims and openings.
    const wallProfile = resolveWallProfileForFacet(facet);
    const assembly = getWallAssembly(wallProfile, wallThickness);
    // All trim and joinery sit inside the roof footprint: the outer wall skin
    // is WALL_SHEET_OVERHANG_M inside the roof edge, so trims only project a
    // few millimetres past that skin and never past the roof plane edge.
    const trimFrontZ = assembly.zSkin - 0.012;
    const trimDepth = assembly.zBack - trimFrontZ;
    const trimCenterZ = (trimFrontZ + assembly.zBack) / 2;
    const frameFrontZ = assembly.zSkin - 0.015;
    const frameBackZ = assembly.zCoreFront + 0.02;
    const frameDepth = frameBackZ - frameFrontZ;
    const frameCenterZ = (frameFrontZ + frameBackZ) / 2;
    const glassZ = frameFrontZ + 0.035;

    // Wall skins stop at the mitred outer corners so adjacent walls meet
    // cleanly instead of each one poking past the other at the corner.
    const skinRange = facetSkinRange(facet, wallPlan.facets, L);
    const regionsToBuild =
      facet.regions && facet.regions.length > 0
        ? facet.regions.slice(0, 3).map((r) => clampWallRegionToFacet(facet, r))
        : [
            {
              id: 'full',
              claddingType: facet.claddingType,
              uStartM: 0,
              uEndM: L,
              vStartM: 0,
              vEndM: H
            }
          ];

    regionsToBuild.forEach((rawReg) => {
      const reg = {
        ...rawReg,
        uStartM: Math.max(rawReg.uStartM, skinRange.u0),
        uEndM: Math.min(rawReg.uEndM, skinRange.u1)
      };
      if (reg.uEndM - reg.uStartM < 0.05) return;
      const useRoofProfile =
        Boolean(roofProfileLocal) &&
        Math.abs(reg.vEndM - H) < 0.08 &&
        reg.uEndM - reg.uStartM > 0.25;
      const shapes = buildWallRegionShapes({
        u0: reg.uStartM,
        u1: reg.uEndM,
        v0: reg.vStartM,
        v1: reg.vEndM,
        openings: sanitizedOpenings,
        roofProfilePts: useRoofProfile ? roofProfileLocal : undefined
      });

      const finish = profileFinishMaterial(wallProfile);
      const useProfileFinish =
        shadingMode !== 'facet_zones' && shadingMode !== 'sheet_sources' && reg.claddingType !== 'none';
      const isDetailedFinish = !isWireframe && !isDimmedByFilter && reg.claddingType !== 'none';
      const vis = getCladdingVisualProps(reg.claddingType, shadingMode, wallTextures);
      const baseEmissiveHex = isSelected
        ? '#0284c7'
        : sharesSelectedSheet
        ? '#d97706'
        : isHighlightedByFilter
        ? wallFilterMode === 'undetailed'
          ? '#d97706'
          : wallFilterMode === 'parapets'
          ? '#a855f7'
          : wallFilterMode === 'secondary'
          ? '#8b5cf6'
          : wallFilterMode === 'wings'
          ? '#14b8a6'
          : '#0ea5e9'
        : '#000000';
      const baseEmissiveIntensity = isSelected
        ? 0.34
        : sharesSelectedSheet
        ? 0.32
        : isHighlightedByFilter
        ? 0.28
        : 0;
      const sheetWallColor = facetSheetColor
        ? facetSheetReused
          ? new THREE.Color(facetSheetColor).offsetHSL(0, -0.18, 0.14)
          : new THREE.Color(facetSheetColor)
        : null;

      const wallMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: sheetWallColor || new THREE.Color(useProfileFinish ? finish.color : vis.color),
          map: sheetWallColor ? null : vis.map,
          roughness: useProfileFinish ? finish.roughness : vis.roughness,
          metalness: useProfileFinish ? finish.metalness : vis.metalness,
          normalMap: vis.normalMap,
          roughnessMap: vis.roughnessMap,
          bumpMap: vis.bumpMap,
          aoMap: vis.aoMap,
          aoMapIntensity: vis.aoMap ? vis.aoMapIntensity : 0,
          bumpScale: vis.bumpScale,
          normalScale: new THREE.Vector2(vis.normalScale, vis.normalScale),
          envMapIntensity: useProfileFinish ? finish.envMapIntensity : vis.envMapIntensity,
          emissive: new THREE.Color(baseEmissiveHex),
          emissiveIntensity: baseEmissiveIntensity,
          transparent: isDimmedByFilter,
          opacity: isDimmedByFilter ? 0.22 : 1,
          wireframe: isWireframe
        })
      );

      shapes.forEach((shape) => {
        // Layer 1: structural core, with the openings cut through it.
        const wallGeo = trackGeo(
          new THREE.ExtrudeGeometry(shape, {
            depth: assembly.coreT,
            bevelEnabled: false,
            steps: 1
          })
        );
        wallGeo.translate(0, 0, assembly.zCoreFront);
        if (wallGeo.attributes.uv) {
          wallGeo.setAttribute('uv2', wallGeo.attributes.uv);
        }

        const wallMesh = new THREE.Mesh(wallGeo, wallMat);
        wallMesh.castShadow = !isDimmedByFilter;
        wallMesh.receiveShadow = true;
        wallMesh.userData = {
          wallFacetId: facet.id,
          baseEmissiveHex,
          baseEmissiveIntensity
        };
        facetGroup.add(wallMesh);
        selectableMeshes.push(wallMesh);

        if (isDetailedFinish) {
          // Layer 3: underlay over the cavity face.
          if (wallProfile.underlay) {
            const ulDepth = assembly.underlayT;
            const ulGeo = trackGeo(
              new THREE.ExtrudeGeometry(shape, { depth: ulDepth, bevelEnabled: false, steps: 1 })
            );
            ulGeo.translate(0, 0, assembly.zBattenFront - ulDepth);
            const ulMesh = new THREE.Mesh(
              ulGeo,
              trackMat(
                new THREE.MeshStandardMaterial({
                  color: '#c8ccd2',
                  roughness: 0.96,
                  metalness: 0.02,
                  wireframe: isWireframe
                })
              )
            );
            ulMesh.receiveShadow = true;
            facetGroup.add(ulMesh);
          }

          // Layer 5: cladding backing sheet behind the board or rib detail.
          const backingDepth = assembly.backingT;
          const backingGeo = trackGeo(
            new THREE.ExtrudeGeometry(shape, {
              depth: backingDepth,
              bevelEnabled: false,
              steps: 1
            })
          );
          backingGeo.translate(0, 0, assembly.zCladFace);
          const backingMesh = new THREE.Mesh(backingGeo, wallMat);
          backingMesh.castShadow = false;
          backingMesh.receiveShadow = true;
          facetGroup.add(backingMesh);
        }

        if (isSelected || sharesSelectedSheet || isHighlightedByFilter || isWireframe) {
          const edgesGeo = trackGeo(new THREE.EdgesGeometry(wallGeo, 25));
          const edgeMat = trackMat(
            new THREE.LineBasicMaterial({
              color: isSelected
                ? '#38bdf8'
                : sharesSelectedSheet
                ? '#f59e0b'
                : isHighlightedByFilter
                ? '#fbbf24'
                : '#7dd3fc',
              transparent: true,
              opacity: isSelected || isHighlightedByFilter ? 0.95 : 0.45
            })
          );
          facetGroup.add(new THREE.LineSegments(edgesGeo, edgeMat));
        }
      });

      // Layers 2 and 5: cavity battens, then the real board or tray profile.
      if (isDetailedFinish) {
        const battenMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: '#a8896b',
            roughness: 0.88,
            metalness: 0.02,
            wireframe: isWireframe
          })
        );
        const buildDetailGeometry = (b: { w: number; h: number; d: number; z: number; poly?: Array<{ u: number; v: number }> }) => {
          if (b.poly && b.poly.length >= 3) {
            // Raked cut piece (gable edge): exact sloped top instead of a box.
            const shape = new THREE.Shape(b.poly.map((p) => new THREE.Vector2(p.u, p.v)));
            const geo = new THREE.ExtrudeGeometry(shape, {
              depth: b.d,
              bevelEnabled: false,
              steps: 1
            });
            geo.translate(0, 0, b.z);
            return trackGeo(geo);
          }
          return trackGeo(new THREE.BoxGeometry(b.w, b.h, b.d));
        };

        const unitBoxGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
        const addDetailBatch = (
          boxes: Array<{ x: number; y: number; z: number; w: number; h: number; d: number; poly?: Array<{ u: number; v: number }> }>,
          material: THREE.Material,
          isDetail: boolean
        ) => {
          const simple = boxes.filter((b) => !b.poly);
          if (simple.length > 0) {
            const inst = new THREE.InstancedMesh(unitBoxGeo, material, simple.length);
            const dummy = new THREE.Object3D();
            simple.forEach((b, index) => {
              dummy.position.set(b.x, b.y, b.z);
              dummy.scale.set(b.w, b.h, b.d);
              dummy.updateMatrix();
              inst.setMatrixAt(index, dummy.matrix);
            });
            inst.instanceMatrix.needsUpdate = true;
            inst.castShadow = true;
            inst.receiveShadow = true;
            if (isDetail) {
              inst.userData = { wallFacetId: facet.id, baseEmissiveHex, baseEmissiveIntensity };
            }
            facetGroup.add(inst);
          }
          boxes
            .filter((b) => Boolean(b.poly))
            .forEach((b) => {
              const mesh = new THREE.Mesh(buildDetailGeometry(b), material);
              mesh.castShadow = true;
              mesh.receiveShadow = true;
              if (isDetail) {
                mesh.userData = { wallFacetId: facet.id, baseEmissiveHex, baseEmissiveIntensity };
              }
              facetGroup.add(mesh);
            });
        };
        addDetailBatch(
          buildBattenBoxes({ facet, region: reg, profile: wallProfile, assembly }),
          battenMat,
          false
        );
        addDetailBatch(
          buildCladdingDetailBoxes({ facet, region: reg, profile: wallProfile, assembly }),
          wallMat,
          true
        );
      }

      // Architectural Z-flashing divider bar at horizontal dado / band seams
      if (regionsToBuild.length >= 2 && reg.vEndM < H - 0.04 && reg.uEndM - reg.uStartM > 0.25 && !isDimmedByFilter) {
        const divSpan = reg.uEndM - reg.uStartM;
        const divBar = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(divSpan + 0.01, 0.026, trimDepth + 0.002)),
          trimFlashingMat
        );
        divBar.position.set((reg.uStartM + reg.uEndM) / 2, reg.vEndM, trimCenterZ);
        divBar.castShadow = true;
        facetGroup.add(divBar);
      }

      // Panel sheet joints at the real cover width. Boards and trays already
      // show every joint through their own profile geometry.
      if (showSheetSeams && isDetailedFinish && wallProfile.category === 'panel') {
        const pitchM = Math.max(0.2, wallProfile.coverWidthMm / 1000);
        const maxSeams = 60;
        let seamCount = 0;
        for (
          let su = reg.uStartM + pitchM;
          su < reg.uEndM - 0.05 && seamCount < maxSeams;
          su += pitchM
        ) {
          seamCount += 1;
          const cuts = sanitizedOpenings
            .filter((op) => su > op.u0 - 0.02 && su < op.u1 + 0.02)
            .map((op) => [op.v0, op.v1] as [number, number])
            .sort((a, b) => a[0] - b[0]);
          let cursor = reg.vStartM;
          const spans: Array<[number, number]> = [];
          cuts.forEach(([a, b]) => {
            if (a - cursor >= 0.05) spans.push([cursor, a]);
            cursor = Math.max(cursor, b);
          });
          if (reg.vEndM - cursor >= 0.05) spans.push([cursor, reg.vEndM]);
          spans.forEach(([a, b]) => {
            const seamD = assembly.detailDepth + 0.004;
            const seamGeo = trackGeo(
              new THREE.BoxGeometry(0.008, b - a, seamD)
            );
            const seamMesh = new THREE.Mesh(seamGeo, seamLineMat);
            seamMesh.position.set(su, (a + b) / 2, assembly.zSkin + seamD / 2 - 0.002);
            facetGroup.add(seamMesh);
          });
        }
      }

      // Ground-base metal Z-flashing trim along clad bottom edges (broken cleanly around threshold doors/garages)
      if (!isWireframe && !isDimmedByFilter && reg.vStartM <= 0.04 && reg.claddingType !== 'none') {
        const thresholds = sanitizedOpenings
          .filter((op) => op.isThreshold && op.u1 > reg.uStartM && op.u0 < reg.uEndM)
          .sort((a, b) => a.u0 - b.u0);
        let curU = reg.uStartM;
        const baseSegs: [number, number][] = [];
        thresholds.forEach((op) => {
          const s = Math.max(reg.uStartM, op.u0);
          const e = Math.min(reg.uEndM, op.u1);
          if (s - curU >= 0.12) baseSegs.push([curU, s]);
          curU = Math.max(curU, e);
        });
        if (reg.uEndM - curU >= 0.12) baseSegs.push([curU, reg.uEndM]);
        baseSegs.forEach(([bu0, bu1]) => {
          const barMesh = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(bu1 - bu0, 0.024, trimDepth)),
            trimFlashingMat
          );
          barMesh.position.set((bu0 + bu1) / 2, 0.012, trimCenterZ);
          facetGroup.add(barMesh);
        });
      }
    });

    // Architectural metal coping cap + joint ticks on parapet walls
    if (isParapet && facet.hasCopingFlashing !== false) {
      const copeFrontZ = assembly.zSkin - 0.03;
      const copeBackZ = assembly.zCoreFront + 0.02;
      const copeDepth = copeBackZ - copeFrontZ;
      const copeCenterZ = (copeFrontZ + copeBackZ) / 2;
      const copingGeo = trackGeo(new THREE.BoxGeometry(L + 0.06, 0.044, copeDepth));
      const copingMesh = new THREE.Mesh(copingGeo, parapetCopingMat);
      copingMesh.position.set(L / 2, H + 0.02, copeCenterZ);
      copingMesh.castShadow = !isDimmedByFilter;
      copingMesh.receiveShadow = true;
      copingMesh.userData = { wallFacetId: facet.id };
      facetGroup.add(copingMesh);

      if (showSheetSeams && !isWireframe && L > 3.2) {
        for (let ju = 3.0; ju < L - 0.2; ju += 3.0) {
          const tick = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(0.016, 0.05, copeDepth + 0.008)),
            trimFlashingMat
          );
          tick.position.set(ju, H + 0.02, copeCenterZ);
          facetGroup.add(tick);
        }
      }
    }

    // Crisp Opening Joinery Frames, Head Flashings, Transoms, Handles & Recessed Leaves
    sanitizedOpenings.forEach((op) => {
      const w = op.u1 - op.u0;
      const h = op.v1 - op.v0;
      const uMid = (op.u0 + op.u1) / 2;
      const vMid = (op.v0 + op.v1) / 2;

      if (op.raw.type === 'void') {
        if (!op.raw.linkedSecondaryZoneId) {
          const revealW = 0.026;
          const headMesh = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(w, revealW, frameDepth)),
            frameMat
          );
          headMesh.position.set(uMid, op.v1 - revealW / 2, frameCenterZ);
          facetGroup.add(headMesh);
        }
        return;
      }

      const jambW = 0.045;

      // Head & Jamb frames
      const headMesh = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(w, jambW, frameDepth)),
        frameMat
      );
      headMesh.position.set(uMid, op.v1 - jambW / 2, frameCenterZ);
      headMesh.castShadow = !isDimmedByFilter;
      facetGroup.add(headMesh);

      // Projecting metal head flashing apron above every glazed/door opening
      const headFlashingMesh = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(w + 0.05, 0.024, frameDepth + 0.008)),
        trimFlashingMat
      );
      headFlashingMesh.position.set(uMid, op.v1 + 0.01, frameCenterZ - 0.004);
      headFlashingMesh.castShadow = !isDimmedByFilter;
      facetGroup.add(headFlashingMesh);

      const leftJamb = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(jambW, h, frameDepth)),
        frameMat
      );
      leftJamb.position.set(op.u0 + jambW / 2, vMid, frameCenterZ);
      leftJamb.castShadow = !isDimmedByFilter;
      facetGroup.add(leftJamb);

      const rightJamb = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(jambW, h, frameDepth)),
        frameMat
      );
      rightJamb.position.set(op.u1 - jambW / 2, vMid, frameCenterZ);
      rightJamb.castShadow = !isDimmedByFilter;
      facetGroup.add(rightJamb);

      if (!op.isThreshold) {
        const sillMesh = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(w + 0.05, jambW * 1.15, frameDepth + 0.01)),
          trimFlashingMat
        );
        sillMesh.position.set(uMid, op.v0 + jambW / 2, frameCenterZ - 0.005);
        sillMesh.castShadow = !isDimmedByFilter;
        facetGroup.add(sillMesh);
      }

      if (op.raw.type === 'window') {
        const innerW = Math.max(0.08, w - jambW * 1.6);
        const innerH = Math.max(0.08, h - jambW * 1.6);
        if (!isWireframe && !isDimmedByFilter && innerW > 0.04 && innerH > 0.04) {
          const backingMesh = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(Math.max(0.04, innerW - 0.008), Math.max(0.04, innerH - 0.008), 0.006)),
            windowBackingMat
          );
          backingMesh.position.set(uMid, vMid, glassZ + 0.014);
          facetGroup.add(backingMesh);
        }
        const glassMesh = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(innerW, innerH, 0.022)),
          glassMat
        );
        glassMesh.position.set(uMid, vMid, glassZ);
        glassMesh.castShadow = false;
        glassMesh.receiveShadow = true;
        facetGroup.add(glassMesh);

        // Architectural center mullion on wider windows (>= 1.15m)
        if (innerW >= 1.15) {
          const mullionMesh = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(0.032, innerH, 0.044)),
            frameMat
          );
          mullionMesh.position.set(uMid, vMid, glassZ);
          facetGroup.add(mullionMesh);
        }

        // Architectural horizontal transom bar on tall windows (>= 1.65m)
        if (innerH >= 1.65) {
          const transomMesh = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(innerW, 0.03, 0.042)),
            frameMat
          );
          transomMesh.position.set(uMid, op.v1 - jambW - Math.min(0.45, innerH * 0.28), glassZ);
          facetGroup.add(transomMesh);
        }
      } else if (op.raw.type === 'door') {
        const innerW = Math.max(0.08, w - jambW * 1.8);
        const innerH = Math.max(0.1, h - jambW);
        const doorZ = frameFrontZ + 0.045;
        const doorMesh = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(innerW, innerH, 0.048)),
          doorLeafMat
        );
        doorMesh.position.set(uMid, op.v0 + innerH / 2, doorZ);
        doorMesh.castShadow = !isDimmedByFilter;
        doorMesh.receiveShadow = true;
        facetGroup.add(doorMesh);

        // Glazed vertical vision lite + brushed stainless pull handle
        if (innerW >= 0.65 && innerH >= 1.4) {
          const liteW = Math.min(0.16, innerW * 0.2);
          const liteH = innerH * 0.72;
          const liteMesh = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(liteW, liteH, 0.058)),
            glassMat
          );
          liteMesh.position.set(uMid - innerW * 0.22, op.v0 + innerH * 0.52, doorZ);
          facetGroup.add(liteMesh);

          const handleOffset = innerW * 0.34;
          const handleMesh = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(0.022, 0.42, 0.06)),
            stainlessHardwareMat
          );
          handleMesh.position.set(uMid + handleOffset, op.v0 + 1.05, doorZ - 0.008);
          facetGroup.add(handleMesh);
        }
      } else if (op.raw.type === 'garage') {
        const innerW = Math.max(0.1, w - jambW * 1.8);
        const innerH = Math.max(0.1, h - jambW);
        const garageZ = frameFrontZ + 0.04;
        const garageGeo = trackGeo(new THREE.BoxGeometry(innerW, innerH, 0.055));
        if (garageGeo.attributes.uv) {
          garageGeo.setAttribute('uv2', garageGeo.attributes.uv);
        }
        const garageMesh = new THREE.Mesh(
          garageGeo,
          garageLeafMat
        );
        garageMesh.position.set(uMid, op.v0 + innerH / 2, garageZ);
        garageMesh.castShadow = !isDimmedByFilter;
        garageMesh.receiveShadow = true;
        facetGroup.add(garageMesh);

        // Bottom rubber weather seal
        const sealMesh = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(innerW + 0.01, 0.026, 0.068)),
          frameMat
        );
        sealMesh.position.set(uMid, op.v0 + 0.013, garageZ);
        facetGroup.add(sealMesh);
      }
    });

    rootGroup.add(facetGroup);
  });

  // Render crisp vertical Corner Box Flashings & Parapet Corner Coping Caps at connected wall vertices.
  // Each corner trim is pulled inside the roof footprint by one wall depth so it
  // covers the wall corner without ever projecting past the roof plane edge.
  cornerAgg.forEach((c) => {
    const colH = c.maxTopZ - c.minBottomZ;
    if (!Number.isFinite(colH) || colH < 0.2) return;
    const insetsFor = (halfSize: number, proud: number) => {
      const d = halfSize + WALL_SHEET_OVERHANG_M - proud;
      const det = c.n1x * c.n2y - c.n1y * c.n2x;
      if (Math.abs(det) > 0.2) {
        return {
          x: c.x + (d * (c.n2y - c.n1y)) / det,
          y: c.y + (d * (c.n1x - c.n2x)) / det
        };
      }
      // Collinear walls share one line: step straight in along the wall normal.
      return { x: c.x + c.n1x * d, y: c.y + c.n1y * d };
    };
    // Render corner box post wherever 2+ walls meet, or where a wing end cap needs clean closure
    const postSize = wallThickness + 0.018;
    const postAt = insetsFor(postSize / 2, 0.008);
    const postGeo = trackGeo(new THREE.BoxGeometry(postSize, colH, postSize));
    const postMat = c.allDimmed
      ? trackMat(
          new THREE.MeshStandardMaterial({
            color: '#334155',
            metalness: 0.5,
            roughness: 0.4,
            transparent: true,
            opacity: 0.2,
            wireframe: isWireframe
          })
        )
      : trimFlashingMat;
    const postMesh = new THREE.Mesh(postGeo, postMat);
    postMesh.position.set(postAt.x - bounds.midX, c.minBottomZ + colH / 2, postAt.y - bounds.midY);
    postMesh.castShadow = !c.allDimmed;
    postMesh.receiveShadow = true;
    rootGroup.add(postMesh);

    if (c.hasParapetCap && c.parapetMaxZ !== null) {
      const capSize = wallThickness + 0.072;
      const capAt = insetsFor(capSize / 2, 0.014);
      const capGeo = trackGeo(new THREE.BoxGeometry(capSize, 0.048, capSize));
      const capMesh = new THREE.Mesh(capGeo, parapetCopingMat);
      capMesh.position.set(capAt.x - bounds.midX, c.parapetMaxZ + 0.022, capAt.y - bounds.midY);
      capMesh.castShadow = !c.allDimmed;
      rootGroup.add(capMesh);
    }
  });

  // Grounded concrete floor slab plinth matching closed WallPlan footprint (top flush at y = -0.002 so thresholds never Z-fight)
  const padMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#283244',
      roughness: 0.92,
      metalness: 0.05,
      wireframe: isWireframe
    })
  );

  const padRings: Array<{ points: { x: number; y: number }[]; baseZ: number }> = [];
  if (wallPlan.bodies && wallPlan.bodies.length > 0) {
    wallPlan.bodies.forEach((b) => {
      if (!b.points || b.points.length < 3) return;
      const bodyFacets = wallPlan.facets.filter(
        (f) => f.bodyId === b.id || f.levelId === b.levelId
      );
      const minBottomZ =
        bodyFacets.length > 0 ? Math.min(...bodyFacets.map((f) => f.bottomZ || 0)) : 0;
      if (minBottomZ <= 0.25) {
        padRings.push({ points: b.points, baseZ: minBottomZ });
      }
    });
  }
  if (padRings.length === 0 && wallPlan.points && wallPlan.points.length >= 3) {
    padRings.push({ points: wallPlan.points, baseZ: 0 });
  }

  padRings.forEach((ring) => {
    const shapePts = ring.points.map(
      (pt) => new THREE.Vector2(pt.x - bounds.midX, pt.y - bounds.midY)
    );
    if (Math.abs(THREE.ShapeUtils.area(shapePts)) > 0.05) {
      const floorShape = new THREE.Shape(shapePts);
      const padGeo = trackGeo(
        new THREE.ExtrudeGeometry(floorShape, { depth: 0.14, bevelEnabled: false })
      );
      padGeo.rotateX(Math.PI / 2);
      const padMesh = new THREE.Mesh(padGeo, padMat);
      padMesh.position.y = ring.baseZ - 0.002;
      padMesh.receiveShadow = true;
      rootGroup.add(padMesh);
    }
  });

  // Ground reference: a soft shadow apron and a crisp footprint outline at
  // ground level so the house reads as sitting on the ground.
  const footShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#0f172a',
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide
    })
  );
  const footOutlineMat = trackMat(
    new THREE.LineBasicMaterial({
      color: '#334155',
      transparent: true,
      opacity: 0.72
    })
  );
  padRings.forEach((ring) => {
    if (!ring.points || ring.points.length < 3) return;
    const cx = ring.points.reduce((s, p) => s + p.x, 0) / ring.points.length;
    const cy = ring.points.reduce((s, p) => s + p.y, 0) / ring.points.length;
    const grow = 1.06;
    const shadowPts = ring.points.map(
      (pt) =>
        new THREE.Vector2(
          (pt.x - cx) * grow + cx - bounds.midX,
          (pt.y - cy) * grow + cy - bounds.midY
        )
    );
    if (Math.abs(THREE.ShapeUtils.area(shadowPts)) > 0.05) {
      const shadowGeo = trackGeo(new THREE.ShapeGeometry(new THREE.Shape(shadowPts)));
      shadowGeo.rotateX(Math.PI / 2);
      const shadowMesh = new THREE.Mesh(shadowGeo, footShadowMat);
      shadowMesh.position.y = ring.baseZ + 0.003;
      shadowMesh.renderOrder = 1;
      rootGroup.add(shadowMesh);
    }
    const outlinePts = ring.points.map(
      (pt) => new THREE.Vector3(pt.x - bounds.midX, ring.baseZ + 0.016, pt.y - bounds.midY)
    );
    const outlineGeo = trackGeo(new THREE.BufferGeometry().setFromPoints(outlinePts));
    rootGroup.add(new THREE.LineLoop(outlineGeo, footOutlineMat));
  });

  // Secondary Zone concrete plinth pads (for outward patio/entry alcove enclosures)
  if (wallPlan.secondaryZones && wallPlan.secondaryZones.length > 0) {
    wallPlan.secondaryZones.forEach((zone) => {
      if (zone.direction !== 'outward') return;
      const zFacets = wallPlan.facets.filter((f) => zone.facetIds.includes(f.id));
      if (zFacets.length < 3) return;
      const quadPts = [
        new THREE.Vector2(zFacets[0].from.x - bounds.midX, zFacets[0].from.y - bounds.midY),
        new THREE.Vector2(zFacets[0].to.x - bounds.midX, zFacets[0].to.y - bounds.midY),
        new THREE.Vector2(zFacets[1].to.x - bounds.midX, zFacets[1].to.y - bounds.midY),
        new THREE.Vector2(zFacets[2].to.x - bounds.midX, zFacets[2].to.y - bounds.midY)
      ];
      if (Math.abs(THREE.ShapeUtils.area(quadPts)) > 0.05) {
        const zShape = new THREE.Shape(quadPts);
        const zGeo = trackGeo(
          new THREE.ExtrudeGeometry(zShape, { depth: 0.12, bevelEnabled: false })
        );
        zGeo.rotateX(Math.PI / 2);
        const zPad = new THREE.Mesh(zGeo, padMat);
        zPad.position.y = (zFacets[0].bottomZ || 0) - 0.004;
        zPad.receiveShadow = true;
        rootGroup.add(zPad);
      }
    });
  }
}

