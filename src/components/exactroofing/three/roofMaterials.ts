import * as THREE from 'three';
import { WallCladdingType } from '../../../types/exactRoofing';

export type Roof3DProfileKey = 'corrugate' | 'trapezoidal' | 'standing_seam';

export type Roof3DShadingMode = 'studio_finish' | 'facet_zones' | 'sheet_sources' | 'wireframe';

export type Roof3DLightingMode = 'day' | 'overcast' | 'dusk' | 'night';

export type Roof3DEnvironmentMode = 'studio' | 'onsite';

export type Roof3DWeatheringMode = 'new' | 'weathered';

export interface ColorsteelSwatch {
  id: string;
  name: string;
  hex: string;
  metalness: number;
  roughness: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  anisotropy?: number;
}

export const COLORSTEEL_SWATCHES: ColorsteelSwatch[] = [
  {
    id: 'flaxpod',
    name: 'FlaxPod',
    hex: '#2d3033',
    metalness: 0.36,
    roughness: 0.41,
    clearcoat: 0.42,
    clearcoatRoughness: 0.34,
    anisotropy: 0.14
  },
  {
    id: 'ironsand',
    name: 'Ironsand',
    hex: '#49423c',
    metalness: 0.34,
    roughness: 0.43,
    clearcoat: 0.4,
    clearcoatRoughness: 0.36,
    anisotropy: 0.12
  },
  {
    id: 'grey_friars',
    name: 'Grey Friars',
    hex: '#4e555d',
    metalness: 0.4,
    roughness: 0.38,
    clearcoat: 0.44,
    clearcoatRoughness: 0.31,
    anisotropy: 0.16
  },
  {
    id: 'ebony',
    name: 'Ebony',
    hex: '#202326',
    metalness: 0.36,
    roughness: 0.39,
    clearcoat: 0.44,
    clearcoatRoughness: 0.32,
    anisotropy: 0.14
  },
  {
    id: 'zincalume',
    name: 'Zincalume',
    hex: '#bcc4cc',
    metalness: 0.88,
    roughness: 0.23,
    clearcoat: 0.16,
    clearcoatRoughness: 0.26,
    anisotropy: 0.36
  },
  {
    id: 'titania',
    name: 'Titania',
    hex: '#c9c4b4',
    metalness: 0.28,
    roughness: 0.46,
    clearcoat: 0.38,
    clearcoatRoughness: 0.38,
    anisotropy: 0.1
  },
  {
    id: 'karaka',
    name: 'Karaka',
    hex: '#364132',
    metalness: 0.34,
    roughness: 0.43,
    clearcoat: 0.4,
    clearcoatRoughness: 0.35,
    anisotropy: 0.12
  },
  {
    id: 'new_denim_blue',
    name: 'New Denim Blue',
    hex: '#405060',
    metalness: 0.38,
    roughness: 0.4,
    clearcoat: 0.42,
    clearcoatRoughness: 0.33,
    anisotropy: 0.15
  }
];

export function resolveColorsteelSwatch(colorName?: string): ColorsteelSwatch {
  if (!colorName) return COLORSTEEL_SWATCHES[0];
  const lower = colorName.toLowerCase();
  const found = COLORSTEEL_SWATCHES.find(
    (s) => lower.includes(s.name.toLowerCase()) || lower.includes(s.id.replace('_', ' '))
  );
  return found || COLORSTEEL_SWATCHES[0];
}

export function resolveProfileKey(profileName?: string): Roof3DProfileKey {
  const lower = (profileName || '').toLowerCase();
  if (/corrugat|custom orb/.test(lower)) return 'corrugate';
  if (/seam|snaplock|tray|euro|interlocking/.test(lower)) return 'standing_seam';
  return 'trapezoidal';
}

export interface ProceduralRoofTextureSet {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  aoMap?: THREE.CanvasTexture | null;
  map?: THREE.CanvasTexture | null;
  dispose: () => void;
}

/** Deterministic fast pseudo-noise [0..1] for seamless metallic coil grain & masonry speckle */
function hash2D(ix: number, iy: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/** Smooth periodic value noise [0..1] tiled seamlessly across [0..1) */
function periodicNoise2D(u: number, v: number, freqU: number, freqV: number): number {
  const x = ((u % 1) + 1) % 1 * freqU;
  const y = ((v % 1) + 1) % 1 * freqV;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = (x0 + 1) % freqU;
  const y1 = (y0 + 1) % freqV;
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2D(x0, y0);
  const b = hash2D(x1, y0);
  const c = hash2D(x0, y1);
  const d = hash2D(x1, y1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/**
 * Generates high-resolution (512x512) seamless tileable PBR maps (Normal + Roughness + Bump + AO + Albedo modulation)
 * matching authentic NZ long-run profiled metal sheet geometry:
 * U runs across sheets (perpendicular to slope, aligned with eave/sheetRunEdge),
 * V runs up-slope along sheet length.
 */
export function createProfileTextureSet(
  profile: Roof3DProfileKey,
  maxAnisotropy = 8,
  weathering: Roof3DWeatheringMode = 'new'
): ProceduralRoofTextureSet {
  const size = 512;
  const isWeathered = weathering === 'weathered';

  const sampleProfile = (
    u: number,
    v: number
  ): { h: number; ao: number; roughShift: number; tone: number } => {
    // Longitudinal coil roll-forming lines + subtle micro-scratches along sheet length
    const coilStreak = (periodicNoise2D(u, v, 64, 8) - 0.5) * 0.012;
    const microGrain = (hash2D(Math.floor(u * size) % size, Math.floor(v * 64) % 64) - 0.5) * 0.01;
    const weatherPatina = isWeathered ? (periodicNoise2D(u, v, 6, 6) - 0.5) * 0.06 : 0;

    if (profile === 'corrugate') {
      // Classic 76.2mm sinusoidal wave (4 cycles per 0.3048m tile)
      const wave = Math.sin(u * Math.PI * 2 * 4);
      const h = THREE.MathUtils.clamp(0.5 + 0.44 * wave + coilStreak + microGrain * 0.8, 0, 1);
      // Troughs retain subtle contact shadow & atmospheric dust
      const troughFactor = Math.max(0, -wave);
      const ao = THREE.MathUtils.clamp(0.98 - troughFactor * (isWeathered ? 0.34 : 0.24), 0.55, 1);
      const roughShift = troughFactor * (isWeathered ? 0.14 : 0.08) + weatherPatina * 0.5;
      const tone = THREE.MathUtils.clamp(0.95 + wave * 0.045 - troughFactor * (isWeathered ? 0.06 : 0.025) + weatherPatina * 0.4, 0.82, 1.0);
      return { h, ao, roughShift, tone };
    }

    if (profile === 'standing_seam') {
      // Wide 400mm flat tray pan with crisp 38mm double-lock standing seams (2 trays per 0.80m tile)
      const phase = (u * 2) % 1;
      let seam = 0;
      let seamCrease = 0;
      if (phase < 0.046 || phase > 0.954) {
        const d = phase < 0.046 ? phase / 0.046 : (1 - phase) / 0.046;
        // Double-lock cap with beveled shoulder
        seam = d < 0.55 ? 0.96 : 0.96 * (1 - ((d - 0.55) / 0.45) * 0.85);
      } else if (phase < 0.072 || phase > 0.928) {
        // Sharp root crease beside standing lock
        const d = phase < 0.072 ? (phase - 0.046) / 0.026 : (0.954 - phase) / 0.026;
        seamCrease = 1 - d;
      }

      // Authentic subtle wide-pan oil-canning wave along tray length
      const panEnvelope = Math.sin(Math.min(1, Math.max(0, (phase - 0.06) / 0.88)) * Math.PI);
      const oilCan =
        panEnvelope *
        (0.028 * Math.sin(v * Math.PI * 2 + u * Math.PI * 2) +
          0.014 * Math.sin(v * Math.PI * 6 - u * Math.PI * 4));

      const h = THREE.MathUtils.clamp(0.12 + seam + oilCan + coilStreak * 0.8 + microGrain * 0.4, 0, 1);
      const ao = THREE.MathUtils.clamp(1.0 - seamCrease * (isWeathered ? 0.46 : 0.34), 0.5, 1);
      const roughShift = seamCrease * 0.1 + weatherPatina * 0.6;
      const tone = THREE.MathUtils.clamp(0.96 + seam * 0.03 - seamCrease * 0.08 + oilCan * 0.25 + weatherPatina * 0.4, 0.84, 1.0);
      return { h, ao, roughShift, tone };
    }

    // 5-rib trapezoidal (762mm sheet cover = 4 rib pitches across tile, rib peaks centered on u=0,0.25,0.5,0.75)
    const phase = (u * 4) % 1;
    let rib = 0.12;
    let crease = 0;
    if (phase < 0.095 || phase > 0.905) {
      // Crisp rib crown with slight chamfer
      rib = 0.92;
    } else if (phase < 0.195) {
      const t = (phase - 0.095) / 0.1;
      rib = 0.92 - t * 0.8;
      crease = Math.sin(t * Math.PI) * 0.6 + (t > 0.78 ? (t - 0.78) * 2.2 : 0);
    } else if (phase > 0.805) {
      const t = (0.905 - phase) / 0.1;
      rib = 0.92 - t * 0.8;
      crease = Math.sin(t * Math.PI) * 0.6 + (t > 0.78 ? (t - 0.78) * 2.2 : 0);
    } else if ((phase > 0.36 && phase < 0.44) || (phase > 0.56 && phase < 0.64)) {
      // Twin crisp architectural swage stiffener ribs inside pan
      const center = phase < 0.5 ? 0.4 : 0.6;
      rib = 0.17 + 0.055 * Math.cos(((phase - center) / 0.04) * Math.PI);
      crease = 0.22;
    }

    // Sheet overlap seam shadow line at u = 0
    const isLapSeam = u < 0.012 || u > 0.988;
    const panRipple = 0.009 * Math.sin(v * Math.PI * 4) * Math.sin(phase * Math.PI);
    const h = THREE.MathUtils.clamp(rib + panRipple + coilStreak + microGrain * 0.5, 0, 1);
    const ao = THREE.MathUtils.clamp(
      (isLapSeam ? 0.66 : 0.98) - crease * (isWeathered ? 0.28 : 0.2),
      0.48,
      1
    );
    const roughShift = crease * 0.09 + (isLapSeam ? 0.12 : 0) + weatherPatina * 0.5;
    const tone = THREE.MathUtils.clamp(
      0.95 + (rib - 0.2) * 0.05 - crease * 0.06 - (isLapSeam ? 0.08 : 0) + weatherPatina * 0.4,
      0.8,
      1.0
    );
    return { h, ao, roughShift, tone };
  };

  const makeCanvas = () => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    return { c, ctx, img: ctx.createImageData(size, size) };
  };

  const bump = makeCanvas();
  const normal = makeCanvas();
  const rough = makeCanvas();
  const ao = makeCanvas();
  const albedo = makeCanvas();

  const strength = profile === 'corrugate' ? 3.8 : profile === 'trapezoidal' ? 5.2 : 5.8;
  const eps = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const sC = sampleProfile(u, v);
      const hL = sampleProfile((u - eps + 1) % 1, v).h;
      const hR = sampleProfile((u + eps) % 1, v).h;
      const hD = sampleProfile(u, (v - eps + 1) % 1).h;
      const hU = sampleProfile(u, (v + eps) % 1).h;

      const dHx = (hR - hL) * strength;
      const dHy = (hU - hD) * strength;
      const nx = -dHx;
      const ny = -dHy;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const idx = (y * size + x) * 4;

      const bVal = Math.round(sC.h * 255);
      bump.img.data[idx] = bVal;
      bump.img.data[idx + 1] = bVal;
      bump.img.data[idx + 2] = bVal;
      bump.img.data[idx + 3] = 255;

      normal.img.data[idx] = Math.round(((nx * invLen) * 0.5 + 0.5) * 255);
      normal.img.data[idx + 1] = Math.round(((ny * invLen) * 0.5 + 0.5) * 255);
      normal.img.data[idx + 2] = Math.round(((nz * invLen) * 0.5 + 0.5) * 255);
      normal.img.data[idx + 3] = 255;

      const microRough = (hash2D(x, y) - 0.5) * 8;
      const baseRough = isWeathered ? 226 : 210;
      const rVal = Math.round(
        THREE.MathUtils.clamp(baseRough - sC.h * 46 + sC.roughShift * 140 + microRough, 112, 248)
      );
      rough.img.data[idx] = rVal;
      rough.img.data[idx + 1] = rVal;
      rough.img.data[idx + 2] = rVal;
      rough.img.data[idx + 3] = 255;

      const aoVal = Math.round(THREE.MathUtils.clamp(sC.ao * 255, 80, 255));
      ao.img.data[idx] = aoVal;
      ao.img.data[idx + 1] = aoVal;
      ao.img.data[idx + 2] = aoVal;
      ao.img.data[idx + 3] = 255;

      const tVal = Math.round(THREE.MathUtils.clamp(sC.tone * 255, 190, 255));
      albedo.img.data[idx] = tVal;
      albedo.img.data[idx + 1] = tVal;
      albedo.img.data[idx + 2] = tVal;
      albedo.img.data[idx + 3] = 255;
    }
  }

  bump.ctx.putImageData(bump.img, 0, 0);
  normal.ctx.putImageData(normal.img, 0, 0);
  rough.ctx.putImageData(rough.img, 0, 0);
  ao.ctx.putImageData(ao.img, 0, 0);
  albedo.ctx.putImageData(albedo.img, 0, 0);

  const setupTex = (canvas: HTMLCanvasElement, repeatU: number, repeatV: number, isColor = false) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatU, repeatV);
    tex.anisotropy = Math.min(16, maxAnisotropy);
    if (isColor) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    tex.needsUpdate = true;
    return tex;
  };

  // Physically calibrated U repeats per metre:
  // - Corrugate: 4 cycles = 0.3048m -> 3.281 tiles/m (76.2mm pitch)
  // - Trapezoidal: 4 ribs = 0.762m cover width -> 1.3123 tiles/m (exact 762mm seam alignment!)
  // - Standing Seam: 2 pans = 0.80m -> 1.25 tiles/m (400mm pans)
  const repeatU =
    profile === 'corrugate' ? 3.281 : profile === 'standing_seam' ? 1.25 : 1 / 0.762;
  const repeatV = 0.45;

  const normalMap = setupTex(normal.c, repeatU, repeatV);
  const roughnessMap = setupTex(rough.c, repeatU, repeatV);
  const bumpMap = setupTex(bump.c, repeatU, repeatV);
  const aoMap = setupTex(ao.c, repeatU, repeatV);
  const map = setupTex(albedo.c, repeatU, repeatV, true);

  return {
    normalMap,
    roughnessMap,
    bumpMap,
    aoMap,
    map,
    dispose: () => {
      normalMap.dispose();
      roughnessMap.dispose();
      bumpMap.dispose();
      aoMap.dispose();
      map.dispose();
    }
  };
}

export interface WallCladdingTextureEntry {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  aoMap?: THREE.CanvasTexture | null;
  map?: THREE.CanvasTexture;
  normalScale: number;
  bumpScale: number;
  aoMapIntensity?: number;
}

export interface WallCladdingTextureSet {
  weatherboard: WallCladdingTextureEntry;
  profiled_metal: WallCladdingTextureEntry;
  brick: WallCladdingTextureEntry;
  fibre_cement: WallCladdingTextureEntry;
  plaster: WallCladdingTextureEntry;
  stone: WallCladdingTextureEntry;
  garageDoor: THREE.CanvasTexture;
  garageDoorRoughness: THREE.CanvasTexture;
  garageDoorBump: THREE.CanvasTexture;
  garageDoorAo?: THREE.CanvasTexture | null;
  getEntry: (type: WallCladdingType) => WallCladdingTextureEntry | null;
  dispose: () => void;
}

function buildWallPbrFromHeightSampler(
  size: number,
  strength: number,
  repX: number,
  repY: number,
  aniso: number,
  allTextures: THREE.CanvasTexture[],
  sampleFn: (u: number, v: number) => { h: number; rough?: number; ao?: number }
): {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
} {
  const makeCanvas = () => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    return { c, ctx, img: ctx.createImageData(size, size) };
  };

  const normal = makeCanvas();
  const rough = makeCanvas();
  const bump = makeCanvas();
  const ao = makeCanvas();

  const eps = 1 / size;

  for (let y = 0; y < size; y++) {
    // Three.js CanvasTexture uses flipY = true, so canvas y = 0 corresponds to UV v = 1
    const v = 1 - y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const cSample = sampleFn(u, v);
      const hL = sampleFn((u - eps + 1) % 1, v).h;
      const hR = sampleFn((u + eps) % 1, v).h;
      const hD = sampleFn(u, (v - eps + 1) % 1).h;
      const hU = sampleFn(u, (v + eps) % 1).h;

      const nx = -(hR - hL) * strength;
      const ny = -(hU - hD) * strength;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const idx = (y * size + x) * 4;
      normal.img.data[idx] = Math.round(((nx * invLen) * 0.5 + 0.5) * 255);
      normal.img.data[idx + 1] = Math.round(((ny * invLen) * 0.5 + 0.5) * 255);
      normal.img.data[idx + 2] = Math.round(((nz * invLen) * 0.5 + 0.5) * 255);
      normal.img.data[idx + 3] = 255;

      const bVal = Math.round(THREE.MathUtils.clamp(cSample.h, 0, 1) * 255);
      bump.img.data[idx] = bVal;
      bump.img.data[idx + 1] = bVal;
      bump.img.data[idx + 2] = bVal;
      bump.img.data[idx + 3] = 255;

      const rNorm =
        cSample.rough !== undefined
          ? cSample.rough
          : THREE.MathUtils.clamp(0.86 - cSample.h * 0.22, 0.3, 0.96);
      const rVal = Math.round(THREE.MathUtils.clamp(rNorm, 0, 1) * 255);
      rough.img.data[idx] = rVal;
      rough.img.data[idx + 1] = rVal;
      rough.img.data[idx + 2] = rVal;
      rough.img.data[idx + 3] = 255;

      const aoNorm =
        cSample.ao !== undefined
          ? cSample.ao
          : THREE.MathUtils.clamp(0.75 + cSample.h * 0.25, 0.4, 1.0);
      const aoVal = Math.round(THREE.MathUtils.clamp(aoNorm, 0, 1) * 255);
      ao.img.data[idx] = aoVal;
      ao.img.data[idx + 1] = aoVal;
      ao.img.data[idx + 2] = aoVal;
      ao.img.data[idx + 3] = 255;
    }
  }

  normal.ctx.putImageData(normal.img, 0, 0);
  bump.ctx.putImageData(bump.img, 0, 0);
  rough.ctx.putImageData(rough.img, 0, 0);
  ao.ctx.putImageData(ao.img, 0, 0);

  const setup = (canvas: HTMLCanvasElement) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repX, repY);
    tex.anisotropy = aniso;
    tex.needsUpdate = true;
    allTextures.push(tex);
    return tex;
  };

  return {
    normalMap: setup(normal.c),
    roughnessMap: setup(rough.c),
    bumpMap: setup(bump.c),
    aoMap: setup(ao.c)
  };
}

/**
 * Generates high-resolution (512x512) cladding-specific seamless PBR textures calibrated in real-world wall (u, v) metres:
 * - weatherboard: horizontal lap bevel boards with deep undercut shadow AO + fine timber grain
 * - profiled_metal: vertical trapezoidal ribs with dual swage lines & coil sheen
 * - brick: NZ stretcher-bond clay brickwork with recessed mortar AO & kiln tone variation
 * - fibre_cement: 1.2m x 2.4m expressed-joint architectural panel grid with negative-detail shadow seams
 * - plaster: fine architectural acrylic stucco grain
 * - stone ('other'): coursed split-face architectural stone veneer with mortar AO
 */
export function createWallCladdingTextureSet(maxAnisotropy = 8): WallCladdingTextureSet {
  const size = 512;
  const aniso = Math.min(12, maxAnisotropy);
  const allTextures: THREE.CanvasTexture[] = [];

  const configureTex = (tex: THREE.CanvasTexture, repX: number, repY: number, isColor = false) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repX, repY);
    tex.anisotropy = aniso;
    if (isColor) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    tex.needsUpdate = true;
    allTextures.push(tex);
    return tex;
  };

  // 1. Horizontal Bevel Weatherboard (8 boards per tile -> 1.2m/tile => ~150mm per board)
  const wbMaps = buildWallPbrFromHeightSampler(size, 4.4, 0.5, 0.833, aniso, allTextures, (u, v) => {
    const boards = 8;
    const boardIdx = Math.floor(v * boards);
    const f = (v * boards) % 1;
    const woodGrain = (periodicNoise2D(u, v, 8, 256) - 0.5) * 0.028;
    const boardToneShift = (hash2D(boardIdx, 19) - 0.5) * 0.025;
    const isUndercut = f < 0.13;
    const profile = isUndercut ? (f / 0.13) * 0.94 : 0.94 - ((f - 0.13) / 0.87) * 0.78;
    // Deep contact AO directly underneath the projecting lower lip of the board above
    const undercutAo = f < 0.16 ? 0.36 + (f / 0.16) * 0.62 : 0.98 - (f - 0.16) * 0.08;
    return {
      h: profile + woodGrain,
      rough: isUndercut ? 0.94 : 0.7 - profile * 0.08 + woodGrain * 0.4 + boardToneShift,
      ao: undercutAo
    };
  });

  const wbAlbedoCanvas = document.createElement('canvas');
  wbAlbedoCanvas.width = size;
  wbAlbedoCanvas.height = size;
  const wbCtx = wbAlbedoCanvas.getContext('2d')!;
  const wbImg = wbCtx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = 1 - y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const boards = 8;
      const boardIdx = Math.floor(v * boards);
      const f = (v * boards) % 1;
      const grain = (periodicNoise2D(u, v, 8, 256) - 0.5) * 9;
      const boardDelta = (hash2D(boardIdx, 7) - 0.5) * 6;
      const shade = f < 0.14 ? 178 + (f / 0.14) * 32 : 236 + (f - 0.14) * 16 + grain + boardDelta;
      const c = Math.round(THREE.MathUtils.clamp(shade, 165, 255));
      const idx = (y * size + x) * 4;
      wbImg.data[idx] = c;
      wbImg.data[idx + 1] = c;
      wbImg.data[idx + 2] = c;
      wbImg.data[idx + 3] = 255;
    }
  }
  wbCtx.putImageData(wbImg, 0, 0);
  const wbColorMap = configureTex(new THREE.CanvasTexture(wbAlbedoCanvas), 0.5, 0.833, true);

  // 2. Vertical Profiled Metal Cladding (ribs vary strictly along U = horizontal, running vertically)
  const metalMaps = buildWallPbrFromHeightSampler(
    size,
    5.0,
    1 / 0.762,
    0.5,
    aniso,
    allTextures,
    (u, v) => {
      const phase = (u * 4) % 1;
      const rollMicro = (periodicNoise2D(u, v, 64, 8) - 0.5) * 0.015;
      let h = 0.14;
      let ao = 0.96;
      if (phase < 0.105 || phase > 0.895) {
        h = 0.92;
      } else if (phase < 0.205) {
        const t = (phase - 0.105) / 0.1;
        h = 0.92 - t * 0.78;
        ao = 0.76 + (1 - Math.sin(t * Math.PI)) * 0.2;
      } else if (phase > 0.795) {
        const t = (0.895 - phase) / 0.1;
        h = 0.92 - t * 0.78;
        ao = 0.76 + (1 - Math.sin(t * Math.PI)) * 0.2;
      } else if ((phase > 0.37 && phase < 0.44) || (phase > 0.56 && phase < 0.63)) {
        h = 0.22;
        ao = 0.88;
      }
      return {
        h: h + rollMicro,
        rough: 0.7 - h * 0.24,
        ao
      };
    }
  );

  const metalAlbedoCanvas = document.createElement('canvas');
  metalAlbedoCanvas.width = size;
  metalAlbedoCanvas.height = size;
  const metalCtx = metalAlbedoCanvas.getContext('2d')!;
  const metalImg = metalCtx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const phase = (u * 4) % 1;
      let val = 236;
      if (phase < 0.105 || phase > 0.895) {
        val = 252;
      } else if (phase < 0.205 || phase > 0.795) {
        val = 200;
      } else if ((phase > 0.37 && phase < 0.44) || (phase > 0.56 && phase < 0.63)) {
        val = 222;
      }
      const idx = (y * size + x) * 4;
      metalImg.data[idx] = val;
      metalImg.data[idx + 1] = val;
      metalImg.data[idx + 2] = val;
      metalImg.data[idx + 3] = 255;
    }
  }
  metalCtx.putImageData(metalImg, 0, 0);
  const metalColorMap = configureTex(new THREE.CanvasTexture(metalAlbedoCanvas), 1 / 0.762, 0.5, true);

  // 3. Stretcher-Bond Brickwork (4 bricks across x 10 courses high per tile -> 0.96m x 0.86m)
  const brickCols = 4;
  const brickRows = 10;
  const sampleBrickHeight = (
    u: number,
    v: number
  ): { h: number; isMortar: boolean; tone: number; ao: number } => {
    const row = Math.floor(v * brickRows);
    const rv = (v * brickRows) % 1;
    const shift = (row % 2) * 0.5;
    const cu = (u * brickCols + shift) % 1;
    const col = Math.floor((u * brickCols + shift) % brickCols);
    const mortarV = rv < 0.14 || rv > 0.965;
    const mortarU = cu < 0.055 || cu > 0.97;
    const isMortar = mortarV || mortarU;
    // Chamfered brick shoulder transition
    const edgeDistV = Math.min(Math.abs(rv - 0.14), Math.abs(0.965 - rv));
    const edgeDistU = Math.min(Math.abs(cu - 0.055), Math.abs(0.97 - cu));
    const nearEdge = !isMortar && Math.min(edgeDistV * 2.5, edgeDistU) < 0.04;

    const grain = (periodicNoise2D(u, v, 48, 48) - 0.5) * 0.14;
    const fineSpeck = (hash2D(Math.floor(u * size), Math.floor(v * size)) - 0.5) * 0.08;
    const tone = 0.85 + hash2D(col + 3, row + 11) * 0.24;
    return {
      h: isMortar ? 0.14 + fineSpeck * 0.4 : nearEdge ? 0.65 + grain : 0.86 + grain + fineSpeck,
      isMortar,
      tone,
      ao: isMortar ? 0.44 : nearEdge ? 0.78 : 0.98
    };
  };

  const brickMaps = buildWallPbrFromHeightSampler(size, 4.0, 1.04, 1.16, aniso, allTextures, (u, v) => {
    const s = sampleBrickHeight(u, v);
    return {
      h: s.h,
      rough: s.isMortar ? 0.96 : 0.83,
      ao: s.ao
    };
  });

  const brickAlbedoCanvas = document.createElement('canvas');
  brickAlbedoCanvas.width = size;
  brickAlbedoCanvas.height = size;
  const brickCtx = brickAlbedoCanvas.getContext('2d')!;
  const brickImg = brickCtx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = 1 - y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const sample = sampleBrickHeight(u, v);
      const idx = (y * size + x) * 4;
      if (sample.isMortar) {
        const mGrain = Math.round((hash2D(x, y) - 0.5) * 14);
        brickImg.data[idx] = 202 + mGrain;
        brickImg.data[idx + 1] = 197 + mGrain;
        brickImg.data[idx + 2] = 188 + mGrain;
      } else {
        const c = Math.round(THREE.MathUtils.clamp(sample.tone * 244, 178, 255));
        brickImg.data[idx] = c;
        brickImg.data[idx + 1] = Math.round(c * 0.95);
        brickImg.data[idx + 2] = Math.round(c * 0.92);
      }
      brickImg.data[idx + 3] = 255;
    }
  }
  brickCtx.putImageData(brickImg, 0, 0);
  const brickColorMap = configureTex(new THREE.CanvasTexture(brickAlbedoCanvas), 1.04, 1.16, true);

  // 4. Expressed-Joint Fibre Cement Sheets (1.2m wide x 2.4m tall module joints)
  const fcMaps = buildWallPbrFromHeightSampler(size, 4.4, 1 / 1.2, 1 / 2.4, aniso, allTextures, (u, v) => {
    const seamU = u < 0.016 || u > 0.984;
    const seamV = v < 0.012 || v > 0.988;
    const grain = (periodicNoise2D(u, v, 32, 64) - 0.5) * 0.045;
    const isJoint = seamU || seamV;
    return {
      h: isJoint ? 0.1 : 0.86 + grain,
      rough: isJoint ? 0.96 : 0.78 + grain * 0.5,
      ao: isJoint ? 0.36 : 0.98
    };
  });

  const fcAlbedoCanvas = document.createElement('canvas');
  fcAlbedoCanvas.width = size;
  fcAlbedoCanvas.height = size;
  const fcCtx = fcAlbedoCanvas.getContext('2d')!;
  const fcImg = fcCtx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = 1 - y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const isJoint = u < 0.016 || u > 0.984 || v < 0.012 || v > 0.988;
      const mottle = (periodicNoise2D(u, v, 10, 18) - 0.5) * 10;
      const val = Math.round(THREE.MathUtils.clamp(isJoint ? 148 : 244 + mottle, 130, 255));
      const idx = (y * size + x) * 4;
      fcImg.data[idx] = val;
      fcImg.data[idx + 1] = val;
      fcImg.data[idx + 2] = val;
      fcImg.data[idx + 3] = 255;
    }
  }
  fcCtx.putImageData(fcImg, 0, 0);
  const fcColorMap = configureTex(new THREE.CanvasTexture(fcAlbedoCanvas), 1 / 1.2, 1 / 2.4, true);

  // 5. Fine Architectural Plaster / Stucco
  const plasterMaps = buildWallPbrFromHeightSampler(size, 2.0, 1.25, 1.25, aniso, allTextures, (u, v) => {
    const trowel = (periodicNoise2D(u, v, 16, 16) - 0.5) * 0.18;
    const fine = (hash2D(Math.floor(u * 256), Math.floor(v * 256)) - 0.5) * 0.26;
    const h = THREE.MathUtils.clamp(0.5 + trowel + fine, 0.15, 0.85);
    return {
      h,
      rough: 0.88 + (0.5 - h) * 0.1,
      ao: 0.92 + h * 0.08
    };
  });

  // 6. Coursed Split-Face Architectural Stone ('other')
  const stoneRows = 6;
  const sampleStone = (
    u: number,
    v: number
  ): { h: number; isJoint: boolean; tone: number; ao: number } => {
    const row = Math.floor(v * stoneRows);
    const rv = (v * stoneRows) % 1;
    const cols = row % 2 === 0 ? 3 : 2;
    const shift = (row * 0.37) % 1;
    const cu = (u * cols + shift) % 1;
    const col = Math.floor((u * cols + shift) % cols);
    const isJoint = rv < 0.11 || rv > 0.96 || cu < 0.045 || cu > 0.975;
    const roughRock =
      (periodicNoise2D(u, v, 32, 32) - 0.5) * 0.28 +
      (periodicNoise2D(u + col * 0.1, v + row * 0.1, 12, 12) - 0.5) * 0.2;
    const tone = 0.8 + hash2D(col + 17, row + 29) * 0.34;
    return {
      h: isJoint ? 0.12 : THREE.MathUtils.clamp(0.76 + roughRock, 0.25, 0.98),
      isJoint,
      tone,
      ao: isJoint ? 0.38 : THREE.MathUtils.clamp(0.75 + roughRock * 0.35, 0.6, 1)
    };
  };

  const stoneMaps = buildWallPbrFromHeightSampler(size, 4.8, 0.85, 0.95, aniso, allTextures, (u, v) => {
    const s = sampleStone(u, v);
    return {
      h: s.h,
      rough: s.isJoint ? 0.96 : 0.78 + (1 - s.h) * 0.16,
      ao: s.ao
    };
  });

  const stoneAlbedoCanvas = document.createElement('canvas');
  stoneAlbedoCanvas.width = size;
  stoneAlbedoCanvas.height = size;
  const stoneCtx = stoneAlbedoCanvas.getContext('2d')!;
  const stoneImg = stoneCtx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = 1 - y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const s = sampleStone(u, v);
      const idx = (y * size + x) * 4;
      if (s.isJoint) {
        stoneImg.data[idx] = 128;
        stoneImg.data[idx + 1] = 125;
        stoneImg.data[idx + 2] = 120;
      } else {
        const c = Math.round(THREE.MathUtils.clamp(s.tone * 235, 155, 255));
        stoneImg.data[idx] = c;
        stoneImg.data[idx + 1] = Math.round(c * 0.98);
        stoneImg.data[idx + 2] = Math.round(c * 0.94);
      }
      stoneImg.data[idx + 3] = 255;
    }
  }
  stoneCtx.putImageData(stoneImg, 0, 0);
  const stoneColorMap = configureTex(new THREE.CanvasTexture(stoneAlbedoCanvas), 0.85, 0.95, true);

  // 7. Horizontal Sectional Garage Door Panels
  const garageMaps = buildWallPbrFromHeightSampler(size, 4.4, 0.5, 0.5, aniso, allTextures, (u, v) => {
    const panels = 4;
    const f = (v * panels) % 1;
    const ribFine = Math.sin(v * Math.PI * 2 * 32) * 0.025;
    const grain = (periodicNoise2D(u, v, 32, 32) - 0.5) * 0.012;
    if (f < 0.085) return { h: 0.22, rough: 0.68, ao: 0.45 };
    if (f > 0.915) return { h: 0.95, rough: 0.42, ao: 0.96 };
    return { h: 0.8 + ribFine + grain, rough: 0.44, ao: 0.96 };
  });

  const weatherboard: WallCladdingTextureEntry = {
    ...wbMaps,
    map: wbColorMap,
    normalScale: 0.78,
    bumpScale: 0.02,
    aoMapIntensity: 0.85
  };
  const profiled_metal: WallCladdingTextureEntry = {
    ...metalMaps,
    map: metalColorMap,
    normalScale: 0.86,
    bumpScale: 0.026,
    aoMapIntensity: 0.65
  };
  const brick: WallCladdingTextureEntry = {
    ...brickMaps,
    map: brickColorMap,
    normalScale: 0.68,
    bumpScale: 0.022,
    aoMapIntensity: 0.82
  };
  const fibre_cement: WallCladdingTextureEntry = {
    ...fcMaps,
    map: fcColorMap,
    normalScale: 0.6,
    bumpScale: 0.016,
    aoMapIntensity: 0.78
  };
  const plaster: WallCladdingTextureEntry = {
    ...plasterMaps,
    normalScale: 0.3,
    bumpScale: 0.009,
    aoMapIntensity: 0.45
  };
  const stone: WallCladdingTextureEntry = {
    ...stoneMaps,
    map: stoneColorMap,
    normalScale: 0.84,
    bumpScale: 0.028,
    aoMapIntensity: 0.85
  };

  return {
    weatherboard,
    profiled_metal,
    brick,
    fibre_cement,
    plaster,
    stone,
    garageDoor: garageMaps.normalMap,
    garageDoorRoughness: garageMaps.roughnessMap,
    garageDoorBump: garageMaps.bumpMap,
    garageDoorAo: garageMaps.aoMap,
    getEntry: (type: WallCladdingType) => {
      switch (type) {
        case 'weatherboard':
          return weatherboard;
        case 'profiled_metal':
          return profiled_metal;
        case 'brick':
          return brick;
        case 'fibre_cement':
          return fibre_cement;
        case 'plaster':
          return plaster;
        case 'other':
          return stone;
        default:
          return null;
      }
    },
    dispose: () => {
      allTextures.forEach((t) => t.dispose());
    }
  };
}

/**
 * Generates radial baked ground contact shadow texture (zero harsh circle edge).
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(3, 8, 18, 0.62)');
  grad.addColorStop(0.42, 'rgba(5, 11, 22, 0.34)');
  grad.addColorStop(0.75, 'rgba(8, 16, 30, 0.09)');
  grad.addColorStop(1.0, 'rgba(8, 16, 30, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates subtle seamless site ground texture for 'onsite' mode (matte coastal grass / earth micro-variation).
 */
export function createSiteTerrainTexture(maxAnisotropy = 8): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = periodicNoise2D(u, v, 8, 8);
      const mid = periodicNoise2D(u, v, 24, 24);
      const fine = hash2D(x, y);
      const shade = 0.78 + macro * 0.16 + mid * 0.08 + fine * 0.05;
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round(THREE.MathUtils.clamp(92 * shade, 48, 145));
      img.data[idx + 1] = Math.round(THREE.MathUtils.clamp(112 * shade, 64, 168));
      img.data[idx + 2] = Math.round(THREE.MathUtils.clamp(78 * shade, 42, 128));
      img.data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(12, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

interface SkyDomeColors {
  zenith: string;
  horizon: string;
  ground: string;
  sunColor: string;
  sunStrength: number;
  cloudStrength: number;
}

const SKY_DOME_PARAMS: Record<Roof3DLightingMode, SkyDomeColors> = {
  day: {
    zenith: '#2563a8',
    horizon: '#cde2f3',
    ground: '#7f8c99',
    sunColor: '#fff6e0',
    sunStrength: 3.4,
    cloudStrength: 0.22
  },
  overcast: {
    zenith: '#8398ad',
    horizon: '#cfdbe6',
    ground: '#7a8692',
    sunColor: '#f1f5f9',
    sunStrength: 0.75,
    cloudStrength: 0.42
  },
  dusk: {
    zenith: '#182442',
    horizon: '#e8955e',
    ground: '#2b2b36',
    sunColor: '#ffad5c',
    sunStrength: 3.8,
    cloudStrength: 0.28
  },
  night: {
    zenith: '#050b18',
    horizon: '#12213d',
    ground: '#0a101d',
    sunColor: '#a8c8f5',
    sunStrength: 1.1,
    cloudStrength: 0.08
  }
};

/**
 * Creates a physically plausible procedural HDR-style Sky + Sun + Studio Bounce PMREM environment map
 * using an internal sky dome shader scene rendered into PMREMGenerator.
 * Zero external HDR files needed — crisp specular highlights across Colorsteel ribs & Zincalume!
 */
export function createArchitecturalEnvironment(
  renderer: THREE.WebGLRenderer,
  mode: Roof3DLightingMode,
  sunDirection: THREE.Vector3,
  envMode: Roof3DEnvironmentMode
): { envTarget: THREE.WebGLRenderTarget; dispose: () => void } {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();

  const p = SKY_DOME_PARAMS[mode];
  const sunDirNorm = sunDirection.clone().normalize();

  const skyGeo = new THREE.SphereGeometry(20, 48, 32);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uZenith: { value: new THREE.Color(envMode === 'studio' && mode === 'day' ? '#6d8bad' : p.zenith) },
      uHorizon: { value: new THREE.Color(envMode === 'studio' && mode === 'day' ? '#dce7f2' : p.horizon) },
      uGround: { value: new THREE.Color(envMode === 'studio' && mode === 'day' ? '#9aa6b5' : p.ground) },
      uSunColor: { value: new THREE.Color(p.sunColor) },
      uSunDir: { value: sunDirNorm },
      uSunStrength: { value: p.sunStrength },
      uCloudStrength: { value: envMode === 'studio' ? p.cloudStrength * 0.35 : p.cloudStrength }
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uSunStrength;
      uniform float uCloudStrength;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = dir.y;
        vec3 col;
        if (h >= 0.0) {
          float t = pow(clamp(h, 0.0, 1.0), 0.55);
          col = mix(uHorizon, uZenith, t);
          // Soft procedural cloud bands for realistic metallic roof reflections
          vec2 cuv = dir.xz / (dir.y + 0.25) * 1.4;
          float cl = noise(cuv) * 0.65 + noise(cuv * 2.3 + 4.1) * 0.35;
          float cloudMask = smoothstep(0.45, 0.85, cl) * smoothstep(0.05, 0.35, h);
          col = mix(col, mix(uHorizon, vec3(1.0), 0.72), cloudMask * uCloudStrength);
        } else {
          float tg = pow(clamp(-h, 0.0, 1.0), 0.45);
          col = mix(uHorizon * 0.78, uGround, tg);
        }

        // Solar disc & soft Mie scattering corona for crisp specular highlights on ribs & flashings
        float sunCos = max(dot(dir, normalize(uSunDir)), 0.0);
        float corona = pow(sunCos, 16.0) * 0.35 + pow(sunCos, 180.0) * uSunStrength;
        float disc = smoothstep(0.9985, 0.9996, sunCos) * uSunStrength * 2.4;
        col += uSunColor * (corona + disc);

        gl_FragColor = vec4(col, 1.0);
      }
    `
  });

  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  envScene.add(skyMesh);

  // Subtle architectural studio softbox bounce strips in studio mode so brushed metal bevels sparkle
  let softboxGeo: THREE.PlaneGeometry | null = null;
  let softboxMatA: THREE.MeshBasicMaterial | null = null;
  let softboxMatB: THREE.MeshBasicMaterial | null = null;
  if (envMode === 'studio' && mode !== 'night') {
    softboxGeo = new THREE.PlaneGeometry(10, 4);
    softboxMatA = new THREE.MeshBasicMaterial({
      color: mode === 'dusk' ? '#ffd7b0' : '#ffffff',
      side: THREE.DoubleSide
    });
    softboxMatA.color.multiplyScalar(mode === 'overcast' ? 1.5 : 2.1);
    const panelA = new THREE.Mesh(softboxGeo, softboxMatA);
    panelA.position.set(11, 9, 8);
    panelA.lookAt(0, 0, 0);
    envScene.add(panelA);

    softboxMatB = new THREE.MeshBasicMaterial({
      color: mode === 'dusk' ? '#8ec5ff' : '#d9ecff',
      side: THREE.DoubleSide
    });
    softboxMatB.color.multiplyScalar(1.3);
    const panelB = new THREE.Mesh(softboxGeo, softboxMatB);
    panelB.position.set(-12, 7, -10);
    panelB.lookAt(0, 0, 0);
    envScene.add(panelB);
  }

  const envTarget = pmrem.fromScene(envScene, 0.03);

  skyGeo.dispose();
  skyMat.dispose();
  softboxGeo?.dispose();
  softboxMatA?.dispose();
  softboxMatB?.dispose();
  pmrem.dispose();

  return {
    envTarget,
    dispose: () => {
      envTarget.dispose();
    }
  };
}
