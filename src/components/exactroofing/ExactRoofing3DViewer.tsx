import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Box,
  ChevronDown,
  ChevronUp,
  Cloud,
  Layers,
  Moon,
  Rotate3d,
  RotateCcw,
  Sun,
  Sunset
} from 'lucide-react';
import {
  AssignableRoofLine,
  EaveHeightConstraintConflict,
  FlashingRebuildConflict,
  PitchBreakLine,
  PitchRuleConflict,
  RoofAsset,
  RoofFlashingAssignment,
  RoofLevel,
  RoofOutline,
  RoofPlane,
  SkeletonLine,
  WallFilterMode,
  WallPlan
} from '../../types/exactRoofing';
import {
  COLORSTEEL_SWATCHES,
  createArchitecturalEnvironment,
  createContactShadowTexture,
  createProfileTextureSet,
  createSiteTerrainTexture,
  createWallCladdingTextureSet,
  ProceduralRoofTextureSet,
  resolveColorsteelSwatch,
  resolveProfileKey,
  Roof3DEnvironmentMode,
  Roof3DLightingMode,
  Roof3DProfileKey,
  Roof3DShadingMode,
  Roof3DWeatheringMode,
  WallCladdingTextureSet
} from './three/roofMaterials';
import {
  buildRoofSceneGroup,
  computeRoof3DBounds,
  Roof3DBounds
} from './three/roofMeshBuilder';
import {
  computeWallFacetMetrics,
  getWallCladdingMeta,
  isWallFacetUndetailed
} from '../../utils/wallCladdingEngine';
import {
  WALL_PROFILE_EVENT,
  resolveWallProfileForFacet
} from '../../utils/wallProfileLibrary';
import { useDeviceDetection } from '../../hooks/useDeviceDetection';

interface Props {
  outline: RoofOutline;
  skeleton: SkeletonLine[];
  planes: RoofPlane[];
  levels?: RoofLevel[];
  assets?: RoofAsset[];
  pitchBreaks?: PitchBreakLine[];
  wallPlan?: WallPlan | null;
  selectedPlaneId?: string | null;
  onSelectPlane?: (planeId: string | null) => void;
  selectedWallFacetId?: string | null;
  onSelectWallFacet?: (facetId: string | null) => void;
  wallFilterMode?: WallFilterMode;
  onChangeWallFilterMode?: (mode: WallFilterMode) => void;
  roofProfileName?: string;
  coilColorName?: string;
  eaveHeightConflicts?: EaveHeightConstraintConflict[];
  flashingConflicts?: FlashingRebuildConflict[];
  pitchConflicts?: PitchRuleConflict[];
  flashingAssignments?: RoofFlashingAssignment[];
  assignableLines?: AssignableRoofLine[];
  selectedFlashingLineId?: string | null;
  onSelectFlashingLine?: (lineId: string | null) => void;
  portalMode?: boolean;
  portalTitle?: string;
  /** Job name shown in the viewport title badge. */
  jobTitle?: string;
}

type CameraPreset = 'iso' | 'top' | 'north' | 'east' | 'south' | 'west';

interface LightingPreset {
  skyBg: string;
  skyZenith: string;
  skyHorizon: string;
  skySunColor: string;
  skySunStrength: number;
  skyCloudStrength: number;
  fogDensity: number;
  groundColor: string;
  onsiteGroundColor: string;
  gridOpacity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  keyColor: string;
  keyIntensity: number;
  fillColor: string;
  fillIntensity: number;
  rimColor: string;
  rimIntensity: number;
  envIntensity: number;
  exposure: number;
  contactOpacity: number;
  glassEmissiveColor: string;
  glassEmissiveIntensity: number;
}

const LIGHTING_PRESETS: Record<Roof3DLightingMode, LightingPreset> = {
  day: {
    skyBg: '#cad9e8',
    skyZenith: '#2a6cb5',
    skyHorizon: '#d3e4f4',
    skySunColor: '#fff6e0',
    skySunStrength: 2.2,
    skyCloudStrength: 0.24,
    fogDensity: 0.0042,
    groundColor: '#bac6d4',
    onsiteGroundColor: '#eef3ea',
    gridOpacity: 0.36,
    hemiSky: '#f0f7ff',
    hemiGround: '#64748b',
    hemiIntensity: 0.92,
    keyColor: '#fff8ed',
    keyIntensity: 2.15,
    fillColor: '#dbeafe',
    fillIntensity: 1.35,
    rimColor: '#bae6fd',
    rimIntensity: 0.72,
    envIntensity: 1.18,
    exposure: 1.04,
    contactOpacity: 0.64,
    glassEmissiveColor: '#000000',
    glassEmissiveIntensity: 0.0
  },
  overcast: {
    skyBg: '#c8d6e4',
    skyZenith: '#8398ad',
    skyHorizon: '#d5dfe8',
    skySunColor: '#f1f5f9',
    skySunStrength: 0.55,
    skyCloudStrength: 0.45,
    fogDensity: 0.0046,
    groundColor: '#adbac8',
    onsiteGroundColor: '#dde4dc',
    gridOpacity: 0.34,
    hemiSky: '#eef4fa',
    hemiGround: '#6c7987',
    hemiIntensity: 1.32,
    keyColor: '#f8fafc',
    keyIntensity: 1.12,
    fillColor: '#e2e8f0',
    fillIntensity: 0.78,
    rimColor: '#cbd5e1',
    rimIntensity: 0.56,
    envIntensity: 1.18,
    exposure: 1.05,
    contactOpacity: 0.44,
    glassEmissiveColor: '#000000',
    glassEmissiveIntensity: 0.0
  },
  dusk: {
    skyBg: '#1e273e',
    skyZenith: '#182442',
    skyHorizon: '#e5925b',
    skySunColor: '#ffad5c',
    skySunStrength: 2.8,
    skyCloudStrength: 0.3,
    fogDensity: 0.0068,
    groundColor: '#161f32',
    onsiteGroundColor: '#998982',
    gridOpacity: 0.4,
    hemiSky: '#fdba74',
    hemiGround: '#1e293b',
    hemiIntensity: 0.68,
    keyColor: '#ffedd5',
    keyIntensity: 2.15,
    fillColor: '#93c5fd',
    fillIntensity: 0.42,
    rimColor: '#60a5fa',
    rimIntensity: 0.88,
    envIntensity: 0.72,
    exposure: 1.05,
    contactOpacity: 0.72,
    glassEmissiveColor: '#f59e0b',
    glassEmissiveIntensity: 0.38
  },
  night: {
    skyBg: '#060b16',
    skyZenith: '#050b18',
    skyHorizon: '#12213d',
    skySunColor: '#a8c8f5',
    skySunStrength: 0.9,
    skyCloudStrength: 0.1,
    fogDensity: 0.0086,
    groundColor: '#091222',
    onsiteGroundColor: '#35423d',
    gridOpacity: 0.46,
    hemiSky: '#436494',
    hemiGround: '#172236',
    hemiIntensity: 0.66,
    keyColor: '#bfdbfe',
    keyIntensity: 1.24,
    fillColor: '#3b82f6',
    fillIntensity: 0.32,
    rimColor: '#60a5fa',
    rimIntensity: 0.86,
    envIntensity: 0.48,
    exposure: 1.02,
    contactOpacity: 0.8,
    glassEmissiveColor: '#fbbf24',
    glassEmissiveIntensity: 0.85
  }
};

export const ExactRoofing3DViewer: React.FC<Props> = ({
  outline,
  skeleton,
  planes,
  levels,
  assets = [],
  pitchBreaks = [],
  wallPlan,
  selectedPlaneId,
  onSelectPlane,
  selectedWallFacetId,
  onSelectWallFacet,
  wallFilterMode: propWallFilterMode,
  onChangeWallFilterMode,
  roofProfileName,
  coilColorName,
  eaveHeightConflicts = [],
  flashingConflicts = [],
  pitchConflicts = [],
  flashingAssignments = [],
  assignableLines = [],
  selectedFlashingLineId,
  onSelectFlashingLine,
  portalMode = false,
  portalTitle,
  jobTitle
}) => {
  const [profileLibRev, setProfileLibRev] = useState(0);
  useEffect(() => {
    const onProfiles = () => setProfileLibRev((v) => v + 1);
    window.addEventListener(WALL_PROFILE_EVENT, onProfiles);
    return () => window.removeEventListener(WALL_PROFILE_EVENT, onProfiles);
  }, []);
  const { isMobile } = useDeviceDetection();
  const mountRef = useRef<HTMLDivElement>(null);

  const [shadingMode, setShadingMode] = useState<Roof3DShadingMode>('studio_finish');
  const [lightingMode, setLightingMode] = useState<Roof3DLightingMode>('day');
  const [envMode, setEnvMode] = useState<Roof3DEnvironmentMode>(() =>
    portalMode ? 'onsite' : 'studio'
  );
  const [weatheringMode, setWeatheringMode] = useState<Roof3DWeatheringMode>('new');
  const [profileKey, setProfileKey] = useState<Roof3DProfileKey>(() =>
    resolveProfileKey(roofProfileName)
  );
  const [swatchId, setSwatchId] = useState<string>(() =>
    resolveColorsteelSwatch(coilColorName).id
  );
  const [showFlashings, setShowFlashings] = useState<boolean>(true);
  const [showWalls, setShowWalls] = useState<boolean>(true);
  const [showSheetSeams, setShowSheetSeams] = useState<boolean>(true);
  const [localWallFilter, setLocalWallFilter] = useState<WallFilterMode>('all');
  const activeWallFilter = propWallFilterMode ?? localWallFilter;
  const setActiveWallFilter = (m: WallFilterMode) => {
    setLocalWallFilter(m);
    onChangeWallFilterMode?.(m);
  };
  const [sunAzimuthDeg, setSunAzimuthDeg] = useState<number>(38);
  const [isAutoRotating, setIsAutoRotating] = useState<boolean>(false);
  const [isDockOpen, setIsDockOpen] = useState<boolean>(false);
  const [wallCheckMode, setWallCheckMode] = useState<boolean>(false);
  const [compassDeg, setCompassDeg] = useState<number>(-42);
  const [hoveredPlaneId, setHoveredPlaneId] = useState<string | null>(null);
  const [hoveredWallFacetId, setHoveredWallFacetId] = useState<string | null>(null);
  const [hoveredFlashingLineId, setHoveredFlashingLineId] = useState<string | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Sync defaults if parent project changes
  useEffect(() => {
    if (roofProfileName) setProfileKey(resolveProfileKey(roofProfileName));
  }, [roofProfileName]);
  useEffect(() => {
    if (coilColorName) setSwatchId(resolveColorsteelSwatch(coilColorName).id);
  }, [coilColorName]);

  const activeSwatch = useMemo(
    () => COLORSTEEL_SWATCHES.find((s) => s.id === swatchId) || COLORSTEEL_SWATCHES[0],
    [swatchId]
  );

  const allLevels = useMemo<RoofLevel[]>(() => {
    if (levels && levels.length > 0) return levels;
    return [
      {
        id: outline.levelId || 'level-1',
        code: 'L1',
        name: 'Main Roof',
        eaveHeightM: 2.7,
        outline,
        skeleton
      }
    ];
  }, [levels, outline, skeleton]);

  const bounds = useMemo<Roof3DBounds>(
    () => computeRoof3DBounds(allLevels, planes, wallPlan),
    [allLevels, planes, wallPlan]
  );

  const selectedPlane = useMemo(
    () => planes.find((p) => p.id === selectedPlaneId) || null,
    [planes, selectedPlaneId]
  );

  const selectedWallFacet = useMemo(
    () => wallPlan?.facets.find((f) => f.id === selectedWallFacetId) || null,
    [wallPlan, selectedWallFacetId]
  );

  const wallSummary = useMemo(() => {
    const facets = wallPlan?.facets || [];
    let netAreaM2 = 0;
    let undetailedCount = 0;
    for (const facet of facets) {
      netAreaM2 += computeWallFacetMetrics(facet).netCladdingAreaM2;
      if (isWallFacetUndetailed(facet)) undetailedCount += 1;
    }
    return { count: facets.length, netAreaM2, undetailedCount };
  }, [wallPlan]);

  // Mutable Three.js refs kept isolated from React render cycle
  const sceneCtxRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    keyLight: THREE.DirectionalLight;
    fillLight: THREE.DirectionalLight;
    rimLight: THREE.DirectionalLight;
    roofContainer: THREE.Group;
    groundShadow: THREE.Mesh;
    groundGrid: THREE.GridHelper;
    skyDomeMesh: THREE.Mesh;
    skyUniforms: {
      uZenith: { value: THREE.Color };
      uHorizon: { value: THREE.Color };
      uSunColor: { value: THREE.Color };
      uSunDir: { value: THREE.Vector3 };
      uSunStrength: { value: number };
      uCloudStrength: { value: number };
    };
    selectableMeshes: THREE.Mesh[];
    planeMeshById: Map<string, THREE.Mesh[]>;
    glazingMaterials: THREE.MeshPhysicalMaterial[];
    builtDispose: (() => void) | null;
    envDispose: (() => void) | null;
    profileTextures: ProceduralRoofTextureSet | null;
    wallTextures: WallCladdingTextureSet;
    isSoftwareGl: boolean;
    requestRender: () => void;
    applyCameraPreset: (preset: CameraPreset) => void;
    setLightingTarget: (mode: Roof3DLightingMode) => void;
    setEnvironmentMode: (env: Roof3DEnvironmentMode, mode: Roof3DLightingMode, sunDir: THREE.Vector3) => void;
    rebuildEnvIbl: (mode: Roof3DLightingMode, env: Roof3DEnvironmentMode, sunDir: THREE.Vector3) => void;
    syncGlazingToCurrentLighting: (mats: THREE.MeshPhysicalMaterial[]) => void;
    setSpinActive: (active: boolean) => void;
  } | null>(null);

  const onSelectPlaneRef = useRef(onSelectPlane);
  onSelectPlaneRef.current = onSelectPlane;
  const onSelectWallFacetRef = useRef(onSelectWallFacet);
  onSelectWallFacetRef.current = onSelectWallFacet;
  const onSelectFlashingLineRef = useRef(onSelectFlashingLine);
  onSelectFlashingLineRef.current = onSelectFlashingLine;
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;
  const allLevelsRef = useRef(allLevels);
  allLevelsRef.current = allLevels;
  const planesRef = useRef(planes);
  planesRef.current = planes;
  const wallPlanRef = useRef(wallPlan);
  wallPlanRef.current = wallPlan;

  // 1. Initialize Three.js WebGL Studio Renderer, Environment IBL, 3-Point Lights & Controls
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let isDisposed = false;
    let renderer: THREE.WebGLRenderer;

    let isSoftwareGl = false;
    try {
      const probeCanvas = document.createElement('canvas');
      const probeGl =
        probeCanvas.getContext('webgl2') ||
        probeCanvas.getContext('webgl');
      if (probeGl) {
        const dbg = probeGl.getExtension('WEBGL_debug_renderer_info');
        const unmasked = dbg ? probeGl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '';
        if (/SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(String(unmasked))) {
          isSoftwareGl = true;
        }
      } else {
        setWebglError('WebGL graphics context unavailable on this browser.');
        return;
      }
    } catch {
      // Proceed with default WebGL creation attempt
    }

    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
        preserveDrawingBuffer: true
      });
    } catch {
      setWebglError('Unable to initialize 3D WebGL viewport.');
      return;
    }

    setWebglError(null);
    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);
    const getTargetDpr = () =>
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2);

    const initPreset = LIGHTING_PRESETS.day;

    renderer.setPixelRatio(getTargetDpr());
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = initPreset.exposure;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.setAttribute('data-apex-canvas', '3d');
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const bgColor = new THREE.Color(initPreset.skyBg);
    scene.background = bgColor.clone();
    const sceneFog = new THREE.FogExp2(initPreset.skyBg, initPreset.fogDensity);
    scene.fog = sceneFog;

    // Procedural HDR-style Sky + Sun + Studio Bounce PMREM environment for realistic metallic reflections
    const initSunDir = new THREE.Vector3(18, 26, 16).normalize();
    let activeEnv = createArchitecturalEnvironment(renderer, 'day', initSunDir, 'studio');
    scene.environment = activeEnv.envTarget.texture;
    scene.environmentIntensity = initPreset.envIntensity;

    // On-Site Architectural Sky Dome Backdrop (visible when envMode === 'onsite')
    const skyUniforms = {
      uZenith: { value: new THREE.Color(initPreset.skyZenith) },
      uHorizon: { value: new THREE.Color(initPreset.skyHorizon) },
      uSunColor: { value: new THREE.Color(initPreset.skySunColor) },
      uSunDir: { value: initSunDir.clone() },
      uSunStrength: { value: initPreset.skySunStrength },
      uCloudStrength: { value: initPreset.skyCloudStrength }
    };
    const skyDomeGeo = new THREE.SphereGeometry(140, 32, 20);
    const skyDomeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform float uSunStrength;
        uniform float uCloudStrength;
        varying vec3 vDir;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        void main() {
          vec3 dir = normalize(vDir);
          float h = max(dir.y, 0.0);
          vec3 col = mix(uHorizon, uZenith, pow(h, 0.52));
          if (dir.y > 0.01) {
            vec2 cuv = dir.xz / (dir.y + 0.28) * 1.5;
            float cl = noise(cuv) * 0.65 + noise(cuv * 2.2 + 3.7) * 0.35;
            float mask = smoothstep(0.46, 0.84, cl) * smoothstep(0.04, 0.3, dir.y);
            col = mix(col, mix(uHorizon, vec3(1.0), 0.72), mask * uCloudStrength);
          } else {
            col = mix(uHorizon, uHorizon * 0.7, clamp(-dir.y * 4.0, 0.0, 1.0));
          }
          float sunCos = max(dot(dir, normalize(uSunDir)), 0.0);
          float corona = pow(sunCos, 18.0) * 0.25 + pow(sunCos, 220.0) * uSunStrength;
          float disc = smoothstep(0.9988, 0.9996, sunCos) * uSunStrength * 2.0;
          col += uSunColor * (corona + disc);
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    const skyDomeMesh = new THREE.Mesh(skyDomeGeo, skyDomeMat);
    skyDomeMesh.visible = false;
    scene.add(skyDomeMesh);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.15, 280);
    const targetY = Math.max(1.2, bounds.midZ * 0.72);
    const distInit = Math.max(15, bounds.span * 1.48);
    camera.position.set(distInit * 0.72, distInit * 0.8, distInit * 0.78);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, targetY, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.minDistance = 4;
    controls.maxDistance = 95;
    controls.rotateSpeed = 0.85;
    controls.zoomSpeed = 0.95;
    controls.panSpeed = 0.75;
    controls.update();

    // 4-Point Architectural Lighting Rig (Hemisphere + Key Sun + Opposite Sky Bounce Fill + Rim)
    const hemiLight = new THREE.HemisphereLight(
      initPreset.hemiSky,
      initPreset.hemiGround,
      initPreset.hemiIntensity
    );
    hemiLight.position.set(0, 32, 0);
    scene.add(hemiLight);

    const shadowMapRes = isMobile ? 1024 : 2048;
    const keyLight = new THREE.DirectionalLight(initPreset.keyColor, initPreset.keyIntensity);
    keyLight.position.set(18, 26, 16);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(shadowMapRes, shadowMapRes);
    keyLight.shadow.bias = -0.00025;
    keyLight.shadow.normalBias = 0.025;
    keyLight.shadow.radius = isMobile ? 2.4 : 3.2;
    scene.add(keyLight);
    scene.add(keyLight.target);

    const fillLight = new THREE.DirectionalLight(initPreset.fillColor, initPreset.fillIntensity);
    fillLight.position.set(-16, 14, -14);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(initPreset.rimColor, initPreset.rimIntensity);
    rimLight.position.set(-18, 12, -20);
    scene.add(rimLight);

    // Architectural Stage Ground, Site Terrain Texture & Contact Shadow
    const siteTerrainTex = createSiteTerrainTexture(renderer.capabilities.getMaxAnisotropy());
    const groundMat = new THREE.MeshStandardMaterial({
      color: initPreset.groundColor,
      roughness: 0.94,
      metalness: 0.04
    });
    const groundMesh = new THREE.Mesh(new THREE.CircleGeometry(72, 64), groundMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.y = -0.004;
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    const shadowTex = createContactShadowTexture();
    const contactMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: initPreset.contactOpacity
    });
    const groundShadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), contactMat);
    groundShadow.rotation.x = -Math.PI / 2;
    groundShadow.position.y = 0.002;
    scene.add(groundShadow);

    const groundGrid = new THREE.GridHelper(60, 30, 0x64748b, 0x94a3b8);
    groundGrid.position.y = 0.005;
    const gridMat = groundGrid.material as THREE.Material;
    gridMat.transparent = true;
    gridMat.opacity = initPreset.gridOpacity;
    scene.add(groundGrid);

    const roofContainer = new THREE.Group();
    scene.add(roofContainer);

    const wallTextures = createWallCladdingTextureSet(
      renderer.capabilities.getMaxAnisotropy()
    );

    // Mutable Lighting & Environment Transition State (smooth exponential damping)
    let targetLightingMode: Roof3DLightingMode = 'day';
    let activeEnvMode: Roof3DEnvironmentMode = 'studio';
    let lightingTransitionActive = false;
    let curHemiIntensity = initPreset.hemiIntensity;
    let curKeyIntensity = initPreset.keyIntensity;
    let curFillIntensity = initPreset.fillIntensity;
    let curRimIntensity = initPreset.rimIntensity;
    let curEnvIntensity = initPreset.envIntensity;
    let curExposure = initPreset.exposure;
    let curFogDensity = initPreset.fogDensity;
    let curContactOpacity = initPreset.contactOpacity;
    let curGridOpacity = initPreset.gridOpacity;
    let curGlassEmissiveInt = initPreset.glassEmissiveIntensity;
    const curGlassEmissiveColor = new THREE.Color(initPreset.glassEmissiveColor);
    const tmpTargetColor = new THREE.Color();

    // Smooth camera preset transition state (cancelled immediately when user orbits/zooms)
    let camTransitionActive = false;
    const camTargetPos = new THREE.Vector3();
    const camTargetLook = new THREE.Vector3();

    const syncGlazingToCurrentLighting = (mats: THREE.MeshPhysicalMaterial[]) => {
      mats.forEach((m) => {
        m.emissive.copy(curGlassEmissiveColor);
        m.emissiveIntensity = curGlassEmissiveInt;
      });
    };

    const stepLightingTransition = (dt: number): boolean => {
      const target = LIGHTING_PRESETS[targetLightingMode];
      const lambda = 6.8;
      const colorAlpha = 1 - Math.exp(-lambda * dt);

      curHemiIntensity = THREE.MathUtils.damp(curHemiIntensity, target.hemiIntensity, lambda, dt);
      curKeyIntensity = THREE.MathUtils.damp(curKeyIntensity, target.keyIntensity, lambda, dt);
      curFillIntensity = THREE.MathUtils.damp(curFillIntensity, target.fillIntensity, lambda, dt);
      curRimIntensity = THREE.MathUtils.damp(curRimIntensity, target.rimIntensity, lambda, dt);
      curEnvIntensity = THREE.MathUtils.damp(curEnvIntensity, target.envIntensity, lambda, dt);
      curExposure = THREE.MathUtils.damp(curExposure, target.exposure, lambda, dt);
      curFogDensity = THREE.MathUtils.damp(curFogDensity, target.fogDensity, lambda, dt);
      curContactOpacity = THREE.MathUtils.damp(curContactOpacity, target.contactOpacity, lambda, dt);
      curGridOpacity = THREE.MathUtils.damp(curGridOpacity, target.gridOpacity, lambda, dt);
      curGlassEmissiveInt = THREE.MathUtils.damp(
        curGlassEmissiveInt,
        target.glassEmissiveIntensity,
        lambda,
        dt
      );

      hemiLight.intensity = curHemiIntensity;
      keyLight.intensity = curKeyIntensity;
      fillLight.intensity = curFillIntensity;
      rimLight.intensity = curRimIntensity;
      scene.environmentIntensity = curEnvIntensity;
      renderer.toneMappingExposure = curExposure;
      sceneFog.density = curFogDensity;
      contactMat.opacity = curContactOpacity;
      gridMat.opacity = curGridOpacity;

      if (scene.background instanceof THREE.Color) {
        tmpTargetColor.set(activeEnvMode === 'onsite' ? target.skyHorizon : target.skyBg);
        scene.background.lerp(tmpTargetColor, colorAlpha);
        sceneFog.color.copy(scene.background);
      }
      tmpTargetColor.set(activeEnvMode === 'onsite' ? target.onsiteGroundColor : target.groundColor);
      groundMat.color.lerp(tmpTargetColor, colorAlpha);

      tmpTargetColor.set(target.skyZenith);
      skyUniforms.uZenith.value.lerp(tmpTargetColor, colorAlpha);
      tmpTargetColor.set(target.skyHorizon);
      skyUniforms.uHorizon.value.lerp(tmpTargetColor, colorAlpha);
      tmpTargetColor.set(target.skySunColor);
      skyUniforms.uSunColor.value.lerp(tmpTargetColor, colorAlpha);
      skyUniforms.uSunStrength.value = THREE.MathUtils.damp(
        skyUniforms.uSunStrength.value,
        target.skySunStrength,
        lambda,
        dt
      );
      skyUniforms.uCloudStrength.value = THREE.MathUtils.damp(
        skyUniforms.uCloudStrength.value,
        target.skyCloudStrength,
        lambda,
        dt
      );

      tmpTargetColor.set(target.hemiSky);
      hemiLight.color.lerp(tmpTargetColor, colorAlpha);

      tmpTargetColor.set(target.hemiGround);
      hemiLight.groundColor.lerp(tmpTargetColor, colorAlpha);

      tmpTargetColor.set(target.keyColor);
      keyLight.color.lerp(tmpTargetColor, colorAlpha);

      tmpTargetColor.set(target.fillColor);
      fillLight.color.lerp(tmpTargetColor, colorAlpha);

      tmpTargetColor.set(target.rimColor);
      rimLight.color.lerp(tmpTargetColor, colorAlpha);

      tmpTargetColor.set(target.glassEmissiveColor);
      curGlassEmissiveColor.lerp(tmpTargetColor, colorAlpha);

      const ctx = sceneCtxRef.current;
      if (ctx) {
        syncGlazingToCurrentLighting(ctx.glazingMaterials);
      }

      const maxDiff = Math.max(
        Math.abs(curKeyIntensity - target.keyIntensity),
        Math.abs(curHemiIntensity - target.hemiIntensity),
        Math.abs(curFillIntensity - target.fillIntensity),
        Math.abs(curGlassEmissiveInt - target.glassEmissiveIntensity),
        Math.abs(curExposure - target.exposure),
        scene.background instanceof THREE.Color
          ? Math.abs(
              scene.background.r -
                tmpTargetColor.set(activeEnvMode === 'onsite' ? target.skyHorizon : target.skyBg).r
            )
          : 0
      );

      if (maxDiff < 0.0025) {
        hemiLight.intensity = target.hemiIntensity;
        keyLight.intensity = target.keyIntensity;
        fillLight.intensity = target.fillIntensity;
        rimLight.intensity = target.rimIntensity;
        scene.environmentIntensity = target.envIntensity;
        renderer.toneMappingExposure = target.exposure;
        sceneFog.density = target.fogDensity;
        contactMat.opacity = target.contactOpacity;
        gridMat.opacity = target.gridOpacity;
        if (scene.background instanceof THREE.Color) {
          const bgHex = activeEnvMode === 'onsite' ? target.skyHorizon : target.skyBg;
          scene.background.set(bgHex);
          sceneFog.color.set(bgHex);
        }
        groundMat.color.set(
          activeEnvMode === 'onsite' ? target.onsiteGroundColor : target.groundColor
        );
        skyUniforms.uZenith.value.set(target.skyZenith);
        skyUniforms.uHorizon.value.set(target.skyHorizon);
        skyUniforms.uSunColor.value.set(target.skySunColor);
        skyUniforms.uSunStrength.value = target.skySunStrength;
        skyUniforms.uCloudStrength.value = target.skyCloudStrength;
        hemiLight.color.set(target.hemiSky);
        hemiLight.groundColor.set(target.hemiGround);
        keyLight.color.set(target.keyColor);
        fillLight.color.set(target.fillColor);
        rimLight.color.set(target.rimColor);
        curGlassEmissiveInt = target.glassEmissiveIntensity;
        curGlassEmissiveColor.set(target.glassEmissiveColor);
        if (ctx) {
          syncGlazingToCurrentLighting(ctx.glazingMaterials);
        }
        lightingTransitionActive = false;
        return false;
      }

      return true;
    };

    // Coalesced On-Demand Render Loop with Software-GL Pacing & Visibility Pause
    let rafId: number | null = null;
    let swTimerId: number | null = null;
    let renderQueued = false;
    let spinActive = false;
    let lastFrameMs = performance.now();

    const clearScheduled = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (swTimerId !== null) {
        window.clearTimeout(swTimerId);
        swTimerId = null;
      }
    };

    const flushFrame = (now: number) => {
      rafId = null;
      if (isDisposed || document.hidden) return;

      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameMs) / 1000));
      lastFrameMs = now;

      const az = Math.atan2(
        camera.position.x - controls.target.x,
        camera.position.z - controls.target.z
      );
      const deg = Math.round((az * 180) / Math.PI);
      setCompassDeg((prev) => (prev === deg ? prev : deg));

      if (camTransitionActive) {
        const camAlpha = 1 - Math.exp(-8.5 * dt);
        camera.position.lerp(camTargetPos, camAlpha);
        controls.target.lerp(camTargetLook, camAlpha);
        if (
          camera.position.distanceToSquared(camTargetPos) < 0.002 &&
          controls.target.distanceToSquared(camTargetLook) < 0.0005
        ) {
          camera.position.copy(camTargetPos);
          controls.target.copy(camTargetLook);
          camTransitionActive = false;
        }
      }

      const stillLighting = lightingTransitionActive ? stepLightingTransition(dt) : false;
      const needsDampingTick = controls.enableDamping && controls.update();

      const tDraw0 = isSoftwareGl ? performance.now() : 0;
      renderer.render(scene, camera);
      const drawDurationMs = isSoftwareGl ? performance.now() - tDraw0 : 0;

      if (renderQueued || needsDampingTick || spinActive || stillLighting || camTransitionActive) {
        renderQueued = false;
        if (isSoftwareGl && (spinActive || stillLighting || camTransitionActive)) {
          swTimerId = window.setTimeout(() => {
            swTimerId = null;
            scheduleFrame();
          }, Math.max(18, Math.min(90, Math.round(drawDurationMs * 1.35))));
        } else {
          scheduleFrame();
        }
      }
    };

    const scheduleFrame = () => {
      if (isDisposed || document.hidden || rafId !== null || swTimerId !== null) return;
      rafId = requestAnimationFrame(flushFrame);
    };

    const requestRender = () => {
      renderQueued = true;
      scheduleFrame();
    };

    const cancelCameraTransition = () => {
      camTransitionActive = false;
    };

    controls.addEventListener('change', requestRender);
    controls.addEventListener('start', cancelCameraTransition);

    const handleVisibilityChange = () => {
      if (document.hidden) {
        clearScheduled();
      } else {
        lastFrameMs = performance.now();
        if (spinActive || lightingTransitionActive || camTransitionActive || renderQueued) {
          requestRender();
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Smooth Damped Camera Presets (uses current ref bounds including WallPlan footprint)
    const applyCameraPreset = (preset: CameraPreset) => {
      const b = computeRoof3DBounds(
        allLevelsRef.current,
        planesRef.current,
        wallPlanRef.current
      );
      const tY = Math.max(1.2, b.midZ * 0.72);
      const d = Math.max(14, b.span * 1.48);
      camTargetLook.set(0, tY, 0);

      switch (preset) {
        case 'top':
          camTargetPos.set(0.01, d * 1.38, 0.01);
          break;
        case 'north':
          camTargetPos.set(0, tY + d * 0.35, -d * 1.05);
          break;
        case 'south':
          camTargetPos.set(0, tY + d * 0.35, d * 1.05);
          break;
        case 'east':
          camTargetPos.set(d * 1.05, tY + d * 0.35, 0);
          break;
        case 'west':
          camTargetPos.set(-d * 1.05, tY + d * 0.35, 0);
          break;
        case 'iso':
        default:
          camTargetPos.set(d * 0.72, d * 0.8, d * 0.78);
          break;
      }

      if (isSoftwareGl) {
        camera.position.copy(camTargetPos);
        controls.target.copy(camTargetLook);
        controls.update();
      } else {
        camTransitionActive = true;
        lastFrameMs = performance.now();
      }
      requestRender();
    };

    const rebuildEnvIbl = (
      mode: Roof3DLightingMode,
      env: Roof3DEnvironmentMode,
      sunDir: THREE.Vector3
    ) => {
      if (isDisposed) return;
      activeEnv.dispose();
      activeEnv = createArchitecturalEnvironment(renderer, mode, sunDir, env);
      scene.environment = activeEnv.envTarget.texture;
      requestRender();
    };

    const setEnvironmentMode = (
      env: Roof3DEnvironmentMode,
      mode: Roof3DLightingMode,
      sunDir: THREE.Vector3
    ) => {
      activeEnvMode = env;
      const target = LIGHTING_PRESETS[mode];
      const isOnsite = env === 'onsite';
      skyDomeMesh.visible = isOnsite;
      groundGrid.visible = !isOnsite;
      groundMat.map = isOnsite ? siteTerrainTex : null;
      groundMat.color.set(isOnsite ? target.onsiteGroundColor : target.groundColor);
      groundMat.roughness = isOnsite ? 0.96 : 0.94;
      groundMat.needsUpdate = true;
      if (scene.background instanceof THREE.Color) {
        const bgHex = isOnsite ? target.skyHorizon : target.skyBg;
        scene.background.set(bgHex);
        sceneFog.color.set(bgHex);
      }
      rebuildEnvIbl(mode, env, sunDir);
    };

    sceneCtxRef.current = {
      scene,
      camera,
      renderer,
      controls,
      keyLight,
      fillLight,
      rimLight,
      roofContainer,
      groundShadow,
      groundGrid,
      skyDomeMesh,
      skyUniforms,
      selectableMeshes: [],
      planeMeshById: new Map(),
      glazingMaterials: [],
      builtDispose: null,
      envDispose: () => activeEnv.dispose(),
      profileTextures: null,
      wallTextures,
      isSoftwareGl,
      requestRender,
      applyCameraPreset,
      setLightingTarget: (mode: Roof3DLightingMode) => {
        targetLightingMode = mode;
        lightingTransitionActive = true;
        lastFrameMs = performance.now();
        requestRender();
      },
      setEnvironmentMode,
      rebuildEnvIbl,
      syncGlazingToCurrentLighting,
      setSpinActive: (active: boolean) => {
        spinActive = active;
        controls.autoRotate = active && !isSoftwareGl;
        controls.autoRotateSpeed = 1.65;
        if (active) requestRender();
      }
    };

    // Raycaster Click & Hover Selection (suppress click if user dragged to orbit)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downPt = { x: 0, y: 0 };

    const getHitTarget = (
      clientX: number,
      clientY: number
    ): {
      planeId: string | null;
      wallFacetId: string | null;
      flashingLineId: string | null;
    } => {
      const ctx = sceneCtxRef.current;
      if (!ctx || ctx.selectableMeshes.length === 0) {
        return { planeId: null, wallFacetId: null, flashingLineId: null };
      }
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(ctx.selectableMeshes, false);
      if (hits.length === 0) return { planeId: null, wallFacetId: null, flashingLineId: null };
      const ud = hits[0].object.userData || {};
      return {
        planeId: (ud.planeId as string) || null,
        wallFacetId: (ud.wallFacetId as string) || null,
        flashingLineId: (ud.flashingLineId as string) || null
      };
    };

    const handlePointerDown = (ev: PointerEvent) => {
      downPt = { x: ev.clientX, y: ev.clientY };
    };

    const handlePointerMove = (ev: PointerEvent) => {
      if (ev.buttons > 0) return;
      const hit = getHitTarget(ev.clientX, ev.clientY);
      renderer.domElement.style.cursor =
        hit.flashingLineId || hit.planeId || hit.wallFacetId ? 'pointer' : 'grab';
      setHoveredFlashingLineId((prev) =>
        prev === hit.flashingLineId ? prev : hit.flashingLineId
      );
      setHoveredPlaneId((prev) => (prev === hit.planeId ? prev : hit.planeId));
      setHoveredWallFacetId((prev) => (prev === hit.wallFacetId ? prev : hit.wallFacetId));
    };

    const handlePointerUp = (ev: PointerEvent) => {
      const moved = Math.hypot(ev.clientX - downPt.x, ev.clientY - downPt.y);
      if (moved > 7) return;
      const hit = getHitTarget(ev.clientX, ev.clientY);
      if (hit.flashingLineId) {
        onSelectFlashingLineRef.current?.(hit.flashingLineId);
      } else if (hit.wallFacetId) {
        onSelectWallFacetRef.current?.(hit.wallFacetId);
      } else if (hit.planeId) {
        onSelectPlaneRef.current?.(hit.planeId);
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    // ResizeObserver keeps viewport razor-sharp at any desktop/mobile split size
    // Skip hidden (display:none -> 0x0) updates so persistent canvas keeps crisp size on return
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || isDisposed) return;
      if (entry.contentRect.width < 20 || entry.contentRect.height < 20) return;
      const w = Math.floor(entry.contentRect.width);
      const h = Math.floor(entry.contentRect.height);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(getTargetDpr());
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    // WebGL Context Loss safety
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      clearScheduled();
    };
    const handleContextRestored = () => {
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    requestRender();

    return () => {
      isDisposed = true;
      clearScheduled();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      resizeObserver.disconnect();
      controls.removeEventListener('change', requestRender);
      controls.removeEventListener('start', cancelCameraTransition);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      controls.dispose();
      sceneCtxRef.current?.builtDispose?.();
      sceneCtxRef.current?.profileTextures?.dispose();
      wallTextures.dispose();
      siteTerrainTex.dispose();
      shadowTex.dispose();
      contactMat.dispose();
      groundMat.dispose();
      groundMesh.geometry.dispose();
      groundShadow.geometry.dispose();
      skyDomeGeo.dispose();
      skyDomeMat.dispose();
      groundGrid.dispose();
      activeEnv.dispose();
      renderer.dispose();
      sceneCtxRef.current = null;
    };
    // Intentionally initialize renderer once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Sync Auto-Spin State
  useEffect(() => {
    sceneCtxRef.current?.setSpinActive(isAutoRotating);
  }, [isAutoRotating]);

  // 3. Smoothly cross-fade Day / Overcast / Dusk / Night Lighting & Rebuild PMREM IBL
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    ctx.setLightingTarget(lightingMode);
    const rad = (sunAzimuthDeg * Math.PI) / 180;
    const elevScale =
      lightingMode === 'dusk' ? 0.92 : lightingMode === 'night' ? 1.45 : lightingMode === 'overcast' ? 1.85 : 1.65;
    const sunDir = new THREE.Vector3(Math.cos(rad), elevScale / 1.8, Math.sin(rad)).normalize();
    ctx.rebuildEnvIbl(lightingMode, envMode, sunDir);
  }, [lightingMode, envMode]);

  // 3b. Sync Studio vs On-Site Environment Backdrop & Ground
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    const rad = (sunAzimuthDeg * Math.PI) / 180;
    const elevScale =
      lightingMode === 'dusk' ? 0.92 : lightingMode === 'night' ? 1.45 : lightingMode === 'overcast' ? 1.85 : 1.65;
    const sunDir = new THREE.Vector3(Math.cos(rad), elevScale / 1.8, Math.sin(rad)).normalize();
    ctx.setEnvironmentMode(envMode, lightingMode, sunDir);
  }, [envMode]);

  // 4. Rebuild Procedural Profile Textures when profile or weathering switches
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    ctx.profileTextures?.dispose();
    ctx.profileTextures = createProfileTextureSet(
      profileKey,
      ctx.renderer.capabilities.getMaxAnisotropy(),
      weatheringMode
    );
  }, [profileKey, weatheringMode]);

  // 5. Rebuild 3D Roof Scene Geometry cleanly whenever roof model / materials change
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;

    if (!ctx.profileTextures) {
      ctx.profileTextures = createProfileTextureSet(
        profileKey,
        ctx.renderer.capabilities.getMaxAnisotropy(),
        weatheringMode
      );
    }

    ctx.builtDispose?.();
    ctx.roofContainer.clear();

    const built = buildRoofSceneGroup({
      outline,
      skeleton,
      planes,
      levels,
      assets,
      pitchBreaks,
      wallPlan,
      selectedPlaneId,
      selectedWallFacetId,
      selectedFlashingLineId,
      flashingAssignments,
      flashingConflicts,
      pitchConflicts,
      eaveHeightConflicts,
      wallFilterMode: activeWallFilter,
      shadingMode,
      swatch: activeSwatch,
      profileKey,
      weathering: weatheringMode,
      textures: ctx.profileTextures,
      wallTextures: ctx.wallTextures,
      showFlashings,
      showWalls,
      showSheetSeams,
      isSoftwareGl: ctx.isSoftwareGl
    });

    ctx.roofContainer.add(built.rootGroup);
    ctx.selectableMeshes = built.selectableMeshes;
    ctx.planeMeshById = built.planeMeshById;
    ctx.glazingMaterials = built.glazingMaterials;
    ctx.syncGlazingToCurrentLighting(built.glazingMaterials);
    ctx.builtDispose = built.dispose;

    // Fit Ground Shadow & Light Shadow Frustum tightly to model span
    const pad = Math.max(12, built.bounds.span * 1.45);
    ctx.groundShadow.scale.set(pad * 1.15, pad * 1.15, 1);

    const d = Math.max(10, built.bounds.span * 0.9);
    ctx.keyLight.shadow.camera.left = -d;
    ctx.keyLight.shadow.camera.right = d;
    ctx.keyLight.shadow.camera.top = d;
    ctx.keyLight.shadow.camera.bottom = -d;
    ctx.keyLight.shadow.camera.near = 1;
    ctx.keyLight.shadow.camera.far = Math.max(60, d * 5);
    ctx.keyLight.shadow.camera.updateProjectionMatrix();

    ctx.requestRender();
  }, [
    outline,
    skeleton,
    planes,
    levels,
    assets,
    pitchBreaks,
    wallPlan,
    selectedPlaneId,
    selectedWallFacetId,
    selectedFlashingLineId,
    flashingAssignments,
    flashingConflicts,
    pitchConflicts,
    eaveHeightConflicts,
    activeWallFilter,
    shadingMode,
    activeSwatch,
    profileKey,
    weatheringMode,
    showFlashings,
    showWalls,
    showSheetSeams
  ]);

  // 6. Update Sun / Moon Key & Fill Light Angle smoothly + debounced IBL sun reflection sync
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    const rad = (sunAzimuthDeg * Math.PI) / 180;
    const radius = Math.max(22, bounds.span * 1.8);
    const elevScale =
      lightingMode === 'dusk' ? 0.92 : lightingMode === 'night' ? 1.45 : lightingMode === 'overcast' ? 1.85 : 1.65;
    const sunY = Math.max(14, bounds.span * elevScale);
    ctx.keyLight.position.set(
      Math.cos(rad) * radius,
      sunY,
      Math.sin(rad) * radius
    );
    // Opposite secondary sky/bounce fill light for shadow-side wall & eave clarity
    ctx.fillLight.position.set(
      -Math.cos(rad) * radius * 0.85,
      Math.max(8, sunY * 0.55),
      -Math.sin(rad) * radius * 0.85
    );
    ctx.skyUniforms.uSunDir.value.copy(ctx.keyLight.position).normalize();
    ctx.requestRender();

    const timer = window.setTimeout(() => {
      const curCtx = sceneCtxRef.current;
      if (!curCtx) return;
      curCtx.rebuildEnvIbl(lightingMode, envMode, curCtx.keyLight.position.clone().normalize());
    }, 120);

    return () => window.clearTimeout(timer);
  }, [sunAzimuthDeg, bounds.span, lightingMode, envMode]);

  // 7. Lightweight Hover Highlight Lift (mutates material emissive without rebuilding meshes)
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    ctx.selectableMeshes.forEach((mesh) => {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (!mat) return;
      const isHovered =
        (hoveredFlashingLineId && mesh.userData?.flashingLineId === hoveredFlashingLineId) ||
        (hoveredPlaneId && mesh.userData?.planeId === hoveredPlaneId) ||
        (hoveredWallFacetId && mesh.userData?.wallFacetId === hoveredWallFacetId);
      const baseHex = mesh.userData?.baseEmissiveHex || '#000000';
      const baseInt = mesh.userData?.baseEmissiveIntensity || 0;
      if (isHovered && baseInt === 0) {
        mat.emissive.set(mesh.userData?.flashingLineId ? '#38bdf8' : '#1d4ed8');
        mat.emissiveIntensity = mesh.userData?.flashingLineId ? 0.42 : 0.22;
      } else {
        mat.emissive.set(baseHex);
        mat.emissiveIntensity = baseInt;
      }
    });
    ctx.requestRender();
  }, [hoveredPlaneId, hoveredWallFacetId, hoveredFlashingLineId]);

  const hoveredPlane = useMemo(
    () => planes.find((p) => p.id === hoveredPlaneId) || null,
    [planes, hoveredPlaneId]
  );
  const hoveredWallFacet = useMemo(
    () => wallPlan?.facets.find((f) => f.id === hoveredWallFacetId) || null,
    [wallPlan, hoveredWallFacetId]
  );

  // Wall system readout for the viewport title: the profile and colour a wall
  // uses (the hovered wall first, otherwise the profile covering the most area).
  const wallSystemInfo = useMemo(() => {
    const facets = wallPlan?.facets || [];
    if (facets.length === 0) return null;
    const describe = (profile: ReturnType<typeof resolveWallProfileForFacet>, extra: string) => ({
      label: `${profile.name.replace(/\s*\(default\)\s*/gi, ' ').trim()} · ${profile.colourName}${extra}`,
      hex: profile.colourHex
    });
    if (hoveredWallFacet) return describe(resolveWallProfileForFacet(hoveredWallFacet), '');
    const byProfile = new Map<
      string,
      { profile: ReturnType<typeof resolveWallProfileForFacet>; area: number }
    >();
    facets.forEach((f) => {
      const p = resolveWallProfileForFacet(f);
      const area = Math.max(0, f.lengthM * f.heightM);
      const cur = byProfile.get(p.id);
      if (cur) cur.area += area;
      else byProfile.set(p.id, { profile: p, area });
    });
    const list = Array.from(byProfile.values()).sort((a, b) => b.area - a.area);
    if (list.length === 0) return null;
    return describe(list[0].profile, list.length > 1 ? ` +${list.length - 1}` : '');
    // profileLibRev re-reads the library when profiles are edited or imported.
  }, [wallPlan, hoveredWallFacet, selectedWallFacet, profileLibRev]);

  const roofProfileLabel =
    profileKey === 'standing_seam'
      ? 'Standing Seam'
      : profileKey === 'trapezoidal'
      ? 'Trapezoidal'
      : 'Corrugate';
  const titleLine = portalMode
    ? portalTitle || 'Proposed Roof'
    : jobTitle ||
      (allLevels.length > 1 ? `${allLevels.length}-Tier 3D Model` : 'Architectural 3D Studio');
  const systemLine = portalMode
    ? null
    : wallSystemInfo
    ? wallSystemInfo.label
    : `${roofProfileLabel} · ${activeSwatch.name}`;
  const titleDotHex = !portalMode && wallSystemInfo ? wallSystemInfo.hex : activeSwatch.hex;
  const badgeFlashingId = hoveredFlashingLineId || selectedFlashingLineId || null;
  const badgeFlashingLine = useMemo(
    () => (badgeFlashingId ? assignableLines.find((l) => l.lineId === badgeFlashingId) || null : null),
    [assignableLines, badgeFlashingId]
  );
  const badgeFlashingAssign = useMemo(
    () => (badgeFlashingId ? flashingAssignments.find((a) => a.lineId === badgeFlashingId) || null : null),
    [flashingAssignments, badgeFlashingId]
  );
  const badgeFlashingConflict = useMemo(
    () => (badgeFlashingId ? flashingConflicts.find((c) => c.lineId === badgeFlashingId) || null : null),
    [flashingConflicts, badgeFlashingId]
  );
  const badgePlane = !hoveredFlashingLineId ? hoveredPlane || (!hoveredWallFacet ? selectedPlane : null) : null;
  const badgeWallFacet = !hoveredFlashingLineId
    ? hoveredWallFacet || (!hoveredPlane && !selectedPlane ? selectedWallFacet : null)
    : null;

  return (
    <div className="relative w-full h-full flex-1 min-w-0 min-h-[300px] rounded-xl overflow-hidden bg-graphite border border-line shadow-none select-none">
      {/* Dedicated Empty WebGL Canvas Container */}
      <div ref={mountRef} className="w-full h-full touch-none" />

      {/* Non-WebGL Graceful Fallback */}
      {webglError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-surface p-6 text-center z-20">
          <Box className="w-10 h-10 text-cobalt mb-3" />
          <div className="text-sm font-bold text-ink mb-1">3D Viewport Unavailable</div>
          <p className="text-xs text-muted max-w-sm">{webglError}</p>
        </div>
      )}

      {/* Minimal Top-Left Viewport Identity & Active Face Readout */}
      <div className="absolute top-3 left-3 z-10 pointer-events-none flex flex-col gap-1.5 max-w-[calc(100%-4.5rem)]">
        <div className="inline-flex flex-col gap-0.5 px-3 py-1.5 rounded-xl bg-surface border border-line shadow-none w-fit max-w-full min-w-0">
          <div className="inline-flex items-start gap-2 min-w-0">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0 border border-line mt-[3px] sm:mt-[2px]"
              style={{ backgroundColor: titleDotHex }}
            />
            <span className="text-[11px] sm:text-xs font-bold text-ink tracking-tight whitespace-normal break-words leading-snug min-w-0">
              {titleLine}
            </span>
          </div>
          {systemLine && (
            <span className="text-xs sm:text-[11px] font-mono text-ink whitespace-normal break-words leading-snug pl-[18px]">
              {systemLine}
            </span>
          )}
        </div>

        {!portalMode && badgePlane && (
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-surface border border-line-strong text-[11px] font-bold text-ink shadow-none w-fit">
            <span
              className="w-2.5 h-2.5 rounded-xs shrink-0"
              style={{ backgroundColor: badgePlane.color || '#3b82f6' }}
            />
            <span className="truncate">
              Area {badgePlane.code} · {badgePlane.name} ({badgePlane.pitchDeg}° ·{' '}
              {(badgePlane.slopeLength || 0).toFixed(2)}m)
            </span>
          </div>
        )}

        {!portalMode && badgeWallFacet && (() => {
          const wallMeta = getWallCladdingMeta(badgeWallFacet.claddingType);
          const metrics = computeWallFacetMetrics(badgeWallFacet);
          const wallProfile = resolveWallProfileForFacet(badgeWallFacet);
          const regionLabel =
            badgeWallFacet.regions && badgeWallFacet.regions.length > 0
              ? `${badgeWallFacet.regions.length} zones`
              : wallMeta.shortLabel;
          return (
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-surface border border-warning/30 text-[11px] font-bold text-ink shadow-none w-fit tabular-nums">
              <span
                className="w-2.5 h-2.5 rounded-xs shrink-0 border border-line"
                style={{ backgroundColor: wallMeta.hex }}
              />
              <span className="truncate">
                Wall {badgeWallFacet.code} · {badgeWallFacet.lengthM.toFixed(2)}×{badgeWallFacet.heightM.toFixed(2)}m · {metrics.netCladdingAreaM2.toFixed(1)} m² net · {wallProfile?.name || wallMeta.label} · {wallMeta.label}
              </span>
            </div>
          );
        })()}

        {!portalMode && (badgeFlashingLine || badgeFlashingAssign || badgeFlashingConflict) && (
          <div
            className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-surface border text-[11px] font-bold shadow-none w-fit max-w-md ${
              badgeFlashingConflict
                ? 'border-warning/30 text-warning'
                : 'border-success/30 text-ink'
            }`}
          >
            <span
              className={`w-2.5 h-2.5 rounded-xs shrink-0 ${
                badgeFlashingConflict
                  ? 'bg-warning'
                  : badgeFlashingAssign
                  ? 'bg-success'
                  : 'bg-cobalt'
              }`}
            />
            <span className="truncate tabular-nums">
              {badgeFlashingLine?.label || badgeFlashingAssign?.lineLabel || badgeFlashingConflict?.lineLabel}
              {' · '}
              {badgeFlashingConflict
                ? 'Override conflict'
                : badgeFlashingAssign
                ? `${badgeFlashingAssign.profileName} · ${badgeFlashingAssign.quantity}×${badgeFlashingAssign.pieceLengthLm}m`
                : badgeFlashingLine
                ? `${badgeFlashingLine.trueSlopeLengthM.toFixed(2)}m · Unassigned (click to assign)`
                : ''}
            </span>
          </div>
        )}

        {!portalMode && flashingConflicts.length > 0 && (
          <div className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-warning-tint border border-warning/30 text-[11px] font-bold text-warning shadow-none max-w-md">
            <span className="w-2 h-2 rounded-full bg-warning shrink-0" />
            <span className="truncate">
              {flashingConflicts.length} flashing override conflict{flashingConflicts.length === 1 ? '' : 's'}
            </span>
          </div>
        )}

        {!portalMode && eaveHeightConflicts.length > 0 && (
          <div className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-danger-tint border border-danger/30 text-[11px] font-bold text-danger shadow-none max-w-md">
            <span className="w-2 h-2 rounded-full bg-danger shrink-0" />
            <span className="truncate">
              Height pin conflict ({eaveHeightConflicts.length}): {eaveHeightConflicts[0].message}
            </span>
          </div>
        )}
      </div>

      {/* Top-Right Compass Rose */}
      <div
        className="absolute top-3 right-3 z-10 pointer-events-none w-12 h-12 rounded-full bg-surface border border-line shadow-none flex items-center justify-center"
        title="True North Orientation"
      >
        <svg viewBox="-24 -24 48 48" className="w-10 h-10">
          <g transform={`rotate(${compassDeg})`}>
            <polygon points="0,-18 4,-3 -4,-3" fill="#ef4444" />
            <polygon points="0,18 4,3 -4,3" fill="#64748b" />
            <circle r="2.2" fill="#f8fafc" />
            <text
              x="0"
              y="-8"
              textAnchor="middle"
              fill="#f87171"
              fontSize="7"
              fontWeight="900"
              fontFamily="sans-serif"
            >
              N
            </text>
          </g>
        </svg>
      </div>

      {/* Collapsible Bottom Studio Control Dock (Zero Side Card Clutter) */}
      <div className="absolute bottom-3 left-3 right-3 z-10 flex flex-col items-center pointer-events-none">
        <div className="pointer-events-auto max-w-4xl w-full sm:w-auto bg-surface border border-line rounded-xl shadow-none overflow-hidden">
          {/* Compact Primary Strip */}
          <div className="px-2.5 py-1.5 flex items-center justify-between gap-1.5 flex-wrap">
            {/* Camera Presets */}
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'iso', label: 'Iso' },
                  { id: 'top', label: 'Top' },
                  { id: 'north', label: 'N' },
                  { id: 'east', label: 'E' },
                  { id: 'south', label: 'S' },
                  { id: 'west', label: 'W' }
                ] as const
              ).map((cam) => (
                <button
                  key={cam.id}
                  type="button"
                  onClick={() => sceneCtxRef.current?.applyCameraPreset(cam.id)}
                  className="px-2 py-1 rounded-lg bg-surface hover:bg-raised border border-line text-[11px] font-bold text-ink hover:text-ink cursor-pointer transition-colors"
                >
                  {cam.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => sceneCtxRef.current?.applyCameraPreset('iso')}
                className="p-1.5 rounded-lg bg-surface hover:bg-raised border border-line text-ink-2 hover:text-ink cursor-pointer"
                title="Reset View"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Day/Overcast/Dusk/Night, Shading, Spin & Studio Drawer Toggle */}
            <div className="flex items-center gap-1 flex-wrap">
              {!portalMode && wallPlan && wallPlan.facets.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setWallCheckMode((v) => {
                      const next = !v;
                      if (next) {
                        setShowWalls(true);
                        setActiveWallFilter('all');
                        setIsDockOpen(false);
                      }
                      return next;
                    });
                  }}
                  aria-pressed={wallCheckMode}
                  className={`px-2 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                    wallCheckMode
                      ? 'bg-cobalt border-cobalt text-white'
                      : 'bg-surface border-line text-white-2 hover:text-white'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Check walls</span>
                </button>
              )}

              {wallCheckMode ? (
                <>
                  <button
                    type="button"
                    onClick={() => setShowWalls((v) => !v)}
                    aria-pressed={showWalls}
                    className={`px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                      showWalls
                        ? 'bg-cobalt-tint border-line-strong text-cobalt'
                        : 'bg-surface border-line text-muted'
                    }`}
                  >
                    Walls {showWalls ? 'on' : 'off'}
                  </button>
                  <div
                    className="flex items-center p-0.5 rounded-lg bg-paper border border-line"
                    role="group"
                    aria-label="Wall check filter"
                  >
                    {(
                      [
                        { id: 'all', label: 'All walls' },
                        { id: 'undetailed', label: 'Needs detail' }
                      ] as const
                    ).map((fOpt) => (
                      <button
                        key={fOpt.id}
                        type="button"
                        onClick={() => setActiveWallFilter(fOpt.id)}
                        aria-pressed={activeWallFilter === fOpt.id}
                        className={`px-2 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${
                          activeWallFilter === fOpt.id
                            ? 'bg-cobalt text-white'
                            : 'text-muted hover:text-white'
                        }`}
                      >
                        {fOpt.label}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <>
              <div
                className="flex items-center p-0.5 rounded-lg bg-paper border border-line"
                role="group"
                aria-label="Scene Lighting Mode"
              >
                {(
                  [
                    { id: 'day', label: 'Day', Icon: Sun },
                    { id: 'overcast', label: 'Cloud', Icon: Cloud },
                    { id: 'dusk', label: 'Dusk', Icon: Sunset },
                    { id: 'night', label: 'Night', Icon: Moon }
                  ] as const
                ).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setLightingMode(id)}
                    aria-pressed={lightingMode === id}
                    title={id === 'overcast' ? 'Soft Overcast Daylight' : `${label} Lighting`}
                    className={`px-2 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                      lightingMode === id
                        ? id === 'day'
                          ? 'bg-cobalt text-white'
                          : id === 'overcast'
                          ? 'bg-raised text-white'
                          : id === 'dusk'
                          ? 'bg-cobalt text-white'
                          : 'bg-cobalt text-white'
                        : 'text-muted hover:text-white'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span className="hidden sm:inline">{label}</span>
                  </button>
                ))}
              </div>

              {!portalMode && (
                <>
                  <div className="flex items-center p-0.5 rounded-lg bg-paper border border-line">
                    {(
                      [
                        { id: 'studio_finish', label: 'Shaded' },
                        { id: 'facet_zones', label: 'Faces' },
                        { id: 'wireframe', label: 'CAD' }
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setShadingMode(mode.id)}
                        className={`px-2 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${
                          shadingMode === mode.id
                            ? 'bg-cobalt text-white'
                            : 'text-muted hover:text-white'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </>
              )}

              <button
                type="button"
                onClick={() => setIsAutoRotating((v) => !v)}
                className={`px-2 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                  isAutoRotating
                    ? 'bg-cobalt border-line text-white'
                    : 'bg-surface border-line text-white-2 hover:text-white'
                }`}
              >
                <Rotate3d className="w-3.5 h-3.5" />
                <span className="hidden xs:inline">Spin</span>
              </button>

              {!portalMode && (
                <button
                  type="button"
                  onClick={() => setIsDockOpen((v) => !v)}
                  className="px-2 py-1 rounded-lg bg-surface hover:bg-raised border border-line text-[11px] font-bold text-cobalt flex items-center gap-1 cursor-pointer"
                  title="Toggle Material & Layer Studio Controls"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Studio</span>
                  {isDockOpen ? (
                    <ChevronDown className="w-3 h-3" />
                  ) : (
                    <ChevronUp className="w-3 h-3" />
                  )}
                </button>
              )}
                </>
              )}
            </div>
          </div>

          {!portalMode && wallCheckMode && (
            <div className="px-3 py-1.5 border-t border-line bg-paper flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-ink-2">
              <span>
                {wallSummary.count} walls · {wallSummary.netAreaM2.toFixed(1)} m² net ·{' '}
                {wallSummary.undetailedCount} need detail
              </span>
              <span className="font-sans text-muted">
                Click a wall to read it. Edit walls in Wall Plan or Elevation.
              </span>
            </div>
          )}

          {/* Expandable Architectural Materials & Lighting Controls */}
          {!portalMode && !wallCheckMode && isDockOpen && (
            <div className="px-3 py-2 border-t border-line bg-paper flex flex-wrap items-center justify-between gap-2.5 text-[11px]">
              {/* Profile Selector */}
              <div className="flex items-center gap-1">
                <span className="text-[11px] font-mono uppercase text-muted font-bold mr-0.5">
                  Profile
                </span>
                {(
                  [
                    { id: 'corrugate', label: 'Corrugate' },
                    { id: 'trapezoidal', label: '5-Rib' },
                    { id: 'standing_seam', label: 'Standing Seam' }
                  ] as const
                ).map((prof) => (
                  <button
                    key={prof.id}
                    type="button"
                    onClick={() => setProfileKey(prof.id)}
                    className={`px-2 py-1 rounded-lg font-bold border cursor-pointer transition-colors ${
                      profileKey === prof.id
                        ? 'bg-cobalt-tint border-line-strong text-cobalt'
                        : 'bg-surface border-line text-muted hover:text-ink'
                    }`}
                  >
                    {prof.label}
                  </button>
                ))}
              </div>

              {/* Colorsteel Coil Swatches */}
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-mono uppercase text-muted font-bold">
                  Finish
                </span>
                <div className="flex items-center gap-1">
                  {COLORSTEEL_SWATCHES.map((sw) => (
                    <button
                      key={sw.id}
                      type="button"
                      onClick={() => {
                        setSwatchId(sw.id);
                        setShadingMode('studio_finish');
                      }}
                      title={sw.name}
                      aria-label={`Colorsteel ${sw.name}`}
                      className={`w-5 h-5 rounded-md border transition-transform cursor-pointer ${
                        swatchId === sw.id && shadingMode === 'studio_finish'
                          ? 'border-cobalt scale-110 ring-1 ring-brand'
                          : 'border-line hover:scale-105'
                      }`}
                      style={{ backgroundColor: sw.hex }}
                    />
                  ))}
                </div>
              </div>

              {/* Environment Stage & Surface Weathering */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <div className="flex items-center p-0.5 rounded-lg bg-surface border border-line">
                  {(
                    [
                      { id: 'studio', label: 'Studio' },
                      { id: 'onsite', label: 'On-Site' }
                    ] as const
                  ).map((env) => (
                    <button
                      key={env.id}
                      type="button"
                      onClick={() => setEnvMode(env.id)}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${
                        envMode === env.id
                          ? 'bg-cobalt text-white'
                          : 'text-muted hover:text-white'
                      }`}
                    >
                      {env.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center p-0.5 rounded-lg bg-surface border border-line">
                  {(
                    [
                      { id: 'new', label: 'New' },
                      { id: 'weathered', label: 'Weathered' }
                    ] as const
                  ).map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => setWeatheringMode(w.id)}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${
                        weatheringMode === w.id
                          ? 'bg-cobalt text-white'
                          : 'text-muted hover:text-white'
                      }`}
                    >
                      {w.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Layer & Sun/Moon Azimuth Controls */}
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowFlashings((v) => !v)}
                  className={`px-2 py-1 rounded-lg font-bold border cursor-pointer ${
                    showFlashings
                      ? 'bg-success-tint border-success/30 text-success'
                      : 'bg-surface border-line text-muted'
                  }`}
                >
                  Flashings
                </button>
                <button
                  type="button"
                  onClick={() => setShowWalls((v) => !v)}
                  className={`px-2 py-1 rounded-lg font-bold border cursor-pointer ${
                    showWalls
                      ? 'bg-success-tint border-success/30 text-success'
                      : 'bg-surface border-line text-muted'
                  }`}
                >
                  Walls
                </button>
                <button
                  type="button"
                  onClick={() => setShowSheetSeams((v) => !v)}
                  className={`px-2 py-1 rounded-lg font-bold border cursor-pointer ${
                    showSheetSeams
                      ? 'bg-success-tint border-success/30 text-success'
                      : 'bg-surface border-line text-muted'
                  }`}
                >
                  Seams
                </button>
                {wallPlan && wallPlan.facets.length > 0 && showWalls && (
                  <div className="flex flex-wrap items-center p-0.5 rounded-lg bg-surface border border-line gap-0.5">
                    {(
                      [
                        { id: 'all', label: 'All Walls' },
                        { id: 'undetailed', label: 'Needs Detail' },
                        { id: 'returns', label: 'Returns' },
                        { id: 'parapets', label: 'Parapets' },
                        { id: 'secondary', label: 'Secondary' },
                        { id: 'wings', label: 'Wings' }
                      ] as const
                    ).map((fOpt) => (
                      <button
                        key={fOpt.id}
                        type="button"
                        onClick={() => setActiveWallFilter(fOpt.id)}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${
                          activeWallFilter === fOpt.id
                            ? 'bg-cobalt text-white'
                            : 'text-muted hover:text-white'
                        }`}
                      >
                        {fOpt.label}
                      </button>
                    ))}
                  </div>
                )}

                <label className="flex items-center gap-1.5 text-muted font-bold">
                  {lightingMode === 'night' ? (
                    <Moon className="w-3.5 h-3.5 text-cobalt" />
                  ) : (
                    <Sun className="w-3.5 h-3.5 text-warning" />
                  )}
                  <input
                    type="range"
                    min={0}
                    max={360}
                    value={sunAzimuthDeg}
                    onChange={(e) => setSunAzimuthDeg(Number(e.target.value))}
                    className="w-16 accent-warning cursor-pointer"
                    aria-label="Sun or Moon Azimuth Angle"
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
