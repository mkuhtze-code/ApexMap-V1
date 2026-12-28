import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { FlashingEndTreatment, FlashingSegment, PaintSide } from '../../types/crm';
import { Point2D, classifyTightBend } from '../../utils/flashingDrawingEngine';
import { computePaintNormalsForSegment, normalizePaintSide } from '../../utils/flashingKinematics';
import { resolveColorsteelHex, resolveFlashingThicknessSceneUnits } from '../../utils/sheetMetalGeometry';

interface Props {
  points: Point2D[];
  endPoints?: Point2D[];
  segments?: FlashingSegment[];
  isTapered?: boolean;
  startBlankWidthMm?: number;
  endBlankWidthMm?: number;
  thicknessMm?: number;
  paintSide: PaintSide;
  colorName?: string;
  leftEnd?: FlashingEndTreatment;
  rightEnd?: FlashingEndTreatment;
  developedBlankWidthMm?: number;
  selectedSegIndex?: number | null;
  onSelectSegment?: (segIndex: number) => void;
}

type CameraPreset = 'iso' | 'end' | 'top' | 'reverse';
type ProjectionMode = 'ortho' | 'persp';

interface ExpandedCrossSection {
  points: THREE.Vector2[];
  /** For each edge [k -> k+1], stores originating segment index (0..N-2) or null for bend knuckle fillets */
  edgeSegIndices: (number | null)[];
}

function detectSoftwareWebGL(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return true;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
      if (/swiftshader|llvmpipe|software|angle.*swiftshader/i.test(renderer)) {
        return true;
      }
    }
    return false;
  } catch {
    return true;
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function createContactShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, 'rgba(2, 6, 23, 0.72)');
  grad.addColorStop(0.55, 'rgba(2, 6, 23, 0.34)');
  grad.addColorStop(1, 'rgba(2, 6, 23, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Expands raw 2D cross-section points (with Y-up coordinates) so 0° crush folds
 * get separated parallel faces + curved U-knuckle, 1°–8° tight open bends separate cleanly,
 * and standard sheet metal bends receive a realistic mild brake fillet bevel while preserving
 * originating `edgeSegIndices` for interactive raycast leg selection.
 */
function expand3DCrossSection(
  rawPts: THREE.Vector2[],
  segments: FlashingSegment[] | undefined,
  visualThickness: number
): ExpandedCrossSection {
  if (rawPts.length < 2) return { points: rawPts, edgeSegIndices: [] };
  if (rawPts.length === 2) {
    return { points: rawPts, edgeSegIndices: [0] };
  }

  const crushGap = Math.max(visualThickness * 2.2, 2.4);
  const tightGap = Math.max(visualThickness * 1.7, 2.0);
  const mildBevelLen = Math.max(visualThickness * 1.2, 2.0);

  const svgPts: Point2D[] = rawPts.map((p) => ({ x: p.x, y: -p.y }));
  const segStart: THREE.Vector2[] = [];
  const segEnd: THREE.Vector2[] = [];
  const bends: {
    mode: 'none' | 'crush' | 'tight_open';
    foldNormalYUp: THREE.Vector2;
    gap: number;
    interiorDeg: number;
  }[] = [];
  const cumShift = new THREE.Vector2(0, 0);

  for (let i = 0; i < rawPts.length - 1; i++) {
    const a = rawPts[i].clone().add(cumShift);
    const b = rawPts[i + 1].clone().add(cumShift);
    segStart.push(a);
    segEnd.push(b);

    if (i < rawPts.length - 2) {
      const isLastBend = i === rawPts.length - 3;
      const cls = classifyTightBend(
        svgPts[i],
        svgPts[i + 1],
        svgPts[i + 2],
        segments?.[i],
        segments?.[i + 1],
        isLastBend
      );

      if (cls.mode !== 'none') {
        const dirIn = new THREE.Vector2(rawPts[i + 1].x - rawPts[i].x, rawPts[i + 1].y - rawPts[i].y);
        const lIn = Math.max(0.001, dirIn.length());
        dirIn.divideScalar(lIn);
        const lOut = Math.max(0.001, rawPts[i + 2].distanceTo(rawPts[i + 1]));

        const foldNormalYUp = new THREE.Vector2(
          -cls.turnDirection * dirIn.y,
          cls.turnDirection * dirIn.x
        );

        let gap = 0;
        if (cls.mode === 'crush') {
          gap = crushGap;
        } else {
          const naturalTip =
            Math.sin((Math.max(1, cls.interiorAngleDeg) * Math.PI) / 180) * Math.min(lIn, lOut);
          gap = naturalTip < tightGap ? tightGap - naturalTip * 0.35 : 0;
        }

        bends.push({ mode: cls.mode, foldNormalYUp, gap, interiorDeg: cls.interiorAngleDeg });
        if (gap > 0) {
          cumShift.addScaledVector(foldNormalYUp, gap);
        }
      } else {
        bends.push({
          mode: 'none',
          foldNormalYUp: new THREE.Vector2(0, 1),
          gap: 0,
          interiorDeg: cls.interiorAngleDeg
        });
      }
    }
  }

  const out: THREE.Vector2[] = [];
  const edgeSegIndices: (number | null)[] = [];

  const pushPoint = (pt: THREE.Vector2, edgeSegIdx: number | null) => {
    if (out.length === 0) {
      out.push(pt);
      return;
    }
    if (out[out.length - 1].distanceTo(pt) > 0.01) {
      out.push(pt);
      edgeSegIndices.push(edgeSegIdx);
    }
  };

  for (let i = 0; i < segStart.length; i++) {
    const a = segStart[i].clone();
    const b = segEnd[i].clone();
    const lenA = Math.max(0.001, a.distanceTo(b));
    const dirA = b.clone().sub(a).divideScalar(lenA);

    if (i > 0) {
      const prevBend = bends[i - 1];
      if (prevBend?.gap > 0.05) {
        const trimIn = Math.min(prevBend.gap * 0.5, lenA * 0.35);
        a.addScaledVector(dirA, trimIn);
      } else if (prevBend && prevBend.interiorDeg >= 12 && prevBend.interiorDeg <= 168) {
        const prevLen = Math.max(0.001, segStart[i - 1].distanceTo(segEnd[i - 1]));
        const filletTrim = Math.min(mildBevelLen, lenA * 0.14, prevLen * 0.14);
        a.addScaledVector(dirA, filletTrim);
      }
    }

    const bend = i < bends.length ? bends[i] : null;
    if (bend && bend.gap > 0.05) {
      const nextA = segStart[i + 1];
      const nextB = segEnd[i + 1];
      const lenB = Math.max(0.001, nextA.distanceTo(nextB));
      const dirB = nextB.clone().sub(nextA).divideScalar(lenB);

      const trimOut = Math.min(bend.gap * 0.5, lenA * 0.35, lenB * 0.35);
      const pBefore = b.clone().addScaledVector(dirA, -trimOut);
      const pAfter = nextA.clone().addScaledVector(dirB, trimOut);

      pushPoint(a, i);
      pushPoint(pBefore, i);

      const midBase = pBefore.clone().add(pAfter).multiplyScalar(0.5);
      const bulge = Math.max(trimOut, bend.gap * 0.52);
      const steps = bend.mode === 'crush' ? 6 : 3;
      const halfSpanVec = pBefore.clone().sub(midBase);
      for (let s = 1; s < steps; s++) {
        const t = (s / steps) * Math.PI;
        const pt = midBase
          .clone()
          .addScaledVector(halfSpanVec, Math.cos(t))
          .addScaledVector(dirA, Math.sin(t) * bulge);
        pushPoint(pt, null);
      }
      pushPoint(pAfter, null);
    } else if (bend && bend.interiorDeg >= 12 && bend.interiorDeg <= 168) {
      const nextA = segStart[i + 1];
      const nextB = segEnd[i + 1];
      const lenB = Math.max(0.001, nextA.distanceTo(nextB));
      const dirB = nextB.clone().sub(nextA).divideScalar(lenB);

      const filletTrim = Math.min(mildBevelLen, lenA * 0.14, lenB * 0.14);
      const pBefore = b.clone().addScaledVector(dirA, -filletTrim);
      const pAfter = nextA.clone().addScaledVector(dirB, filletTrim);

      pushPoint(a, i);
      pushPoint(pBefore, i);

      // Subtle rolled quadratic bend arc (2 intermediate points)
      for (const t of [0.35, 0.65]) {
        const q1 = pBefore.clone().lerp(b, t);
        const q2 = b.clone().lerp(pAfter, t);
        pushPoint(q1.lerp(q2, t), i);
      }
      pushPoint(pAfter, null);
    } else {
      pushPoint(a, i);
      pushPoint(b, i);
    }
  }

  return { points: out, edgeSegIndices };
}

/** Determine whether the primary vertical wall/upstand sits closer to the left or right edge */
function detectWallSide(pts: THREE.Vector2[], minX: number, maxX: number): 'left' | 'right' {
  if (pts.length < 2) return 'left';
  let leftScore = 0;
  let rightScore = 0;
  const midX = (minX + maxX) / 2;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    const segLen = Math.hypot(dx, dy);
    if (segLen < 12) continue;
    const verticality = dy / segLen;
    if (verticality > 0.65) {
      const avgX = (a.x + b.x) / 2;
      if (avgX <= midX) leftScore += dy;
      else rightScore += dy;
    }
  }
  return rightScore > leftScore * 1.35 ? 'right' : 'left';
}

interface ViewerRuntime {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  envTex: THREE.Texture;
  pmrem: THREE.PMREMGenerator;
  perspCamera: THREE.PerspectiveCamera;
  orthoCamera: THREE.OrthographicCamera;
  activeCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  controls: OrbitControls;
  keyLight: THREE.DirectionalLight;
  fillLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  contentRoot: THREE.Group;
  selectableMeshes: THREE.Mesh[];
  contentDisposables: { dispose: () => void }[];
  boundsRef: {
    spanX: number;
    spanY: number;
    maxDim: number;
    minY: number;
    maxY: number;
    halfZ: number;
    wallSide: 'left' | 'right';
  };
  requestRender: () => void;
  applyPreset: (viewPreset: CameraPreset, projection: ProjectionMode, immediate?: boolean) => void;
  cancelAnimation: () => void;
}

export const FlashingThreeViewer: React.FC<Props> = ({
  points,
  endPoints,
  segments,
  isTapered = false,
  startBlankWidthMm,
  endBlankWidthMm,
  thicknessMm = 0.55,
  paintSide,
  colorName = 'FlaxPod',
  leftEnd,
  rightEnd,
  developedBlankWidthMm = 0,
  selectedSegIndex = null,
  onSelectSegment
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const runtimeRef = useRef<ViewerRuntime | null>(null);
  const onSelectSegmentRef = useRef(onSelectSegment);
  onSelectSegmentRef.current = onSelectSegment;

  const [preset, setPreset] = useState<CameraPreset>('iso');
  const [projection, setProjection] = useState<ProjectionMode>('ortho');
  const [showPaintOverlay, setShowPaintOverlay] = useState<boolean>(false);
  const [showContextRef, setShowContextRef] = useState<boolean>(true);
  const [useFallback, setUseFallback] = useState<boolean>(() => detectSoftwareWebGL());

  const presetRef = useRef<CameraPreset>('iso');
  const projectionRef = useRef<ProjectionMode>('ortho');
  const hasBuiltInitialRef = useRef<boolean>(false);

  const normalizedPaintSide = normalizePaintSide(paintSide);
  const colorsteelHex = useMemo(() => resolveColorsteelHex(colorName, '#2c2f2c'), [colorName]);

  // 1. Initialize persistent WebGL renderer, cameras, RoomEnvironment & pointer picking once
  useEffect(() => {
    if (useFallback) return;
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance'
      });
    } catch {
      setUseFallback(true);
      return;
    }

    const width = Math.max(240, host.clientWidth || 640);
    const height = Math.max(220, host.clientHeight || 420);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setUseFallback(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#080d18');

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const fovDeg = 34;
    const aspect = width / height;
    const perspCamera = new THREE.PerspectiveCamera(fovDeg, aspect, 1, 9000);
    const halfFrustumH = 180;
    const orthoCamera = new THREE.OrthographicCamera(
      -halfFrustumH * aspect,
      halfFrustumH * aspect,
      halfFrustumH,
      -halfFrustumH,
      -4000,
      9000
    );
    const initialCam = projectionRef.current === 'ortho' ? orthoCamera : perspCamera;
    const controls = new OrbitControls(initialCam, renderer.domElement);
    controls.enableDamping = false;

    const hemi = new THREE.HemisphereLight('#e0f2fe', '#0f172a', 1.0);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#fff8eb', 2.45);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#bae6fd', 0.92);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#7dd3fc', 1.2);
    scene.add(rimLight);

    const contentRoot = new THREE.Group();
    scene.add(contentRoot);

    let renderQueued = false;
    let activeCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera = initialCam;

    const requestRender = () => {
      if (renderQueued) return;
      renderQueued = true;
      requestAnimationFrame(() => {
        renderQueued = false;
        renderer?.render(scene, activeCamera);
      });
    };

    const boundsRef = {
      spanX: 160,
      spanY: 160,
      maxDim: 160,
      minY: -80,
      maxY: 80,
      halfZ: 130,
      wallSide: 'left' as 'left' | 'right'
    };

    let animRaf = 0;
    const cancelAnimation = () => {
      if (animRaf) {
        cancelAnimationFrame(animRaf);
        animRaf = 0;
      }
    };

    const applyPreset = (
      viewPreset: CameraPreset,
      projMode: ProjectionMode,
      immediate: boolean = false
    ) => {
      cancelAnimation();
      const rt = runtimeRef.current;
      if (!rt) return;
      const curW = Math.max(240, host.clientWidth || width);
      const curH = Math.max(200, host.clientHeight || height);
      const curAspect = Math.max(0.45, curW / Math.max(1, curH));
      const { spanX, spanY, maxDim, minY, maxY, halfZ, wallSide } = rt.boundsRef;

      const sphereRadius = Math.max(40, Math.hypot(spanX / 2, spanY / 2, halfZ));
      const vFovRad = (fovDeg * Math.PI) / 180;
      const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * curAspect);
      const limitingSin = Math.sin(Math.min(vFovRad, hFovRad) / 2);
      const dist = Math.max(maxDim * 1.25, (sphereRadius / Math.max(0.2, limitingSin)) * 0.92);
      const targetY = (minY + maxY) / 2 - 4;
      const destTarget = new THREE.Vector3(0, targetY, 0);

      let destPos = new THREE.Vector3();
      if (viewPreset === 'end') {
        destPos.set(0, targetY + maxDim * 0.06, dist * 0.98);
      } else if (viewPreset === 'top') {
        destPos.set(0, targetY + dist * 1.04, 14);
      } else if (viewPreset === 'reverse') {
        const revX = wallSide === 'left' ? dist * 0.54 : -dist * 0.54;
        destPos.set(revX, targetY + dist * 0.24, -dist * 0.8);
      } else {
        const isoX = wallSide === 'left' ? dist * 0.68 : -dist * 0.68;
        destPos.set(isoX, targetY + dist * 0.38, dist * 0.72);
      }

      const orthoHalfH =
        viewPreset === 'end'
          ? Math.max(spanX, spanY) * 0.85
          : Math.max(sphereRadius * 1.18, maxDim * 0.95);
      rt.orthoCamera.left = -orthoHalfH * curAspect;
      rt.orthoCamera.right = orthoHalfH * curAspect;
      rt.orthoCamera.top = orthoHalfH;
      rt.orthoCamera.bottom = -orthoHalfH;
      rt.orthoCamera.zoom = 1;
      rt.orthoCamera.updateProjectionMatrix();

      rt.perspCamera.aspect = curAspect;
      rt.perspCamera.updateProjectionMatrix();

      const nextCam = projMode === 'ortho' ? rt.orthoCamera : rt.perspCamera;
      if (activeCamera !== nextCam) {
        activeCamera = nextCam;
        rt.activeCamera = nextCam;
        rt.controls.object = nextCam;
      }
      rt.controls.minDistance = Math.max(30, maxDim * 0.35);
      rt.controls.maxDistance = Math.max(2400, maxDim * 12);

      if (immediate || prefersReducedMotion()) {
        nextCam.position.copy(destPos);
        rt.controls.target.copy(destTarget);
        rt.controls.update();
        rt.requestRender();
        return;
      }

      const startPos = nextCam.position.clone();
      const startTarget = rt.controls.target.clone();
      const startTs = performance.now();
      const durationMs = 210;

      const tick = (now: number) => {
        const t = Math.min(1, (now - startTs) / durationMs);
        const eased = 1 - Math.pow(1 - t, 3);
        nextCam.position.lerpVectors(startPos, destPos, eased);
        rt.controls.target.lerpVectors(startTarget, destTarget, eased);
        rt.controls.update();
        rt.requestRender();
        if (t < 1) {
          animRaf = requestAnimationFrame(tick);
        } else {
          animRaf = 0;
        }
      };
      animRaf = requestAnimationFrame(tick);
    };

    const runtime: ViewerRuntime = {
      renderer,
      scene,
      envTex,
      pmrem,
      perspCamera,
      orthoCamera,
      activeCamera,
      controls,
      keyLight,
      fillLight,
      rimLight,
      contentRoot,
      selectableMeshes: [],
      contentDisposables: [],
      boundsRef,
      requestRender,
      applyPreset,
      cancelAnimation
    };
    runtimeRef.current = runtime;

    // Click-to-select flashing leg via raycaster (ignores orbit drags)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downPt = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      downPt = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downPt.x, e.clientY - downPt.y) > 5) return;
      const rt = runtimeRef.current;
      if (!rt || rt.selectableMeshes.length === 0 || !renderer) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, rt.activeCamera);
      const hits = raycaster.intersectObjects(rt.selectableMeshes, false);
      const hitSegIdx = hits[0]?.object?.userData?.segIndex;
      if (typeof hitSegIdx === 'number') {
        onSelectSegmentRef.current?.(hitSegIdx);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    controls.addEventListener('change', requestRender);

    const ro = new ResizeObserver(() => {
      const rt = runtimeRef.current;
      if (!host || !rt) return;
      const nextW = Math.max(240, host.clientWidth);
      const nextH = Math.max(200, host.clientHeight);
      rt.renderer.setSize(nextW, nextH);
      applyPreset(presetRef.current, projectionRef.current, true);
    });
    ro.observe(host);

    return () => {
      ro.disconnect();
      cancelAnimation();
      renderer?.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer?.domElement.removeEventListener('pointerup', onPointerUp);
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      runtime.contentDisposables.forEach((d) => {
        try {
          d.dispose();
        } catch {
          // ignore
        }
      });
      envTex.dispose();
      pmrem.dispose();
      if (renderer) {
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
        renderer.dispose();
        if (renderer.domElement.parentNode === host) {
          host.removeChild(renderer.domElement);
        }
      }
      runtimeRef.current = null;
      hasBuiltInitialRef.current = false;
    };
  }, [useFallback]);

  // 2. Rebuild folded 3D flashing & bench context geometry with 140ms debounce during drags
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt || useFallback || points.length < 2) return;

    const rebuildSceneGeometry = () => {
      rt.contentDisposables.forEach((d) => {
        try {
          d.dispose();
        } catch {
          // ignore
        }
      });
      rt.contentDisposables = [];
      rt.contentRoot.clear();
      rt.selectableMeshes = [];

      const track = <T extends { dispose: () => void }>(res: T): T => {
        rt.contentDisposables.push(res);
        return res;
      };

      const activeEndPts =
        isTapered && endPoints && endPoints.length === points.length ? endPoints : points;
      const allPts = [...points, ...activeEndPts];
      const xs = allPts.map((p) => p.x);
      const ys = allPts.map((p) => -p.y);
      const minXRaw = Math.min(...xs);
      const maxXRaw = Math.max(...xs);
      const minYRaw = Math.min(...ys);
      const maxYRaw = Math.max(...ys);
      const cx = (minXRaw + maxXRaw) / 2;
      const cy = (minYRaw + maxYRaw) / 2;

      const visualThickness = resolveFlashingThicknessSceneUnits({
        bmtMm: thicknessMm,
        unitsPerMm: 1,
        displayScale: 1.5,
        minMm: 0.65,
        maxMm: 2.2
      });
      const rawStartPts = points.map((p) => new THREE.Vector2(p.x - cx, -p.y - cy));
      const rawEndPts = activeEndPts.map((p) => new THREE.Vector2(p.x - cx, -p.y - cy));

      const expStart = expand3DCrossSection(rawStartPts, segments, visualThickness);
      const expEnd =
        rawEndPts.length === rawStartPts.length
          ? expand3DCrossSection(rawEndPts, segments, visualThickness)
          : expStart;

      const centeredPts = expStart.points;
      const safeEndPts = expEnd.points.length === centeredPts.length ? expEnd.points : centeredPts;
      const edgeSegIndices = expStart.edgeSegIndices;

      const allCentered = [...centeredPts, ...safeEndPts];
      const minX = Math.min(...allCentered.map((p) => p.x));
      const maxX = Math.max(...allCentered.map((p) => p.x));
      const minY = Math.min(...allCentered.map((p) => p.y));
      const maxY = Math.max(...allCentered.map((p) => p.y));

      const spanX = Math.max(40, maxX - minX);
      const spanY = Math.max(40, maxY - minY);
      const maxDim = Math.max(spanX, spanY);
      const pieceDepth = Math.max(200, Math.min(480, maxDim * 1.35));
      const halfZ = pieceDepth / 2;
      const wallSide = detectWallSide(centeredPts, minX, maxX);

      rt.boundsRef = { spanX, spanY, maxDim, minY, maxY, halfZ, wallSide };
      rt.scene.fog = new THREE.Fog('#080d18', maxDim * 4.2, maxDim * 12);

      // Fit shadow camera & lights tightly to current profile bounds
      const shadowBound = Math.max(spanX, spanY, pieceDepth) * 0.95;
      rt.keyLight.position.set(maxDim * 1.45, maxDim * 2.15, maxDim * 1.65);
      rt.keyLight.shadow.camera.near = 10;
      rt.keyLight.shadow.camera.far = maxDim * 9;
      rt.keyLight.shadow.camera.left = -shadowBound;
      rt.keyLight.shadow.camera.right = shadowBound;
      rt.keyLight.shadow.camera.top = shadowBound;
      rt.keyLight.shadow.camera.bottom = -shadowBound;
      rt.keyLight.shadow.camera.updateProjectionMatrix();

      rt.fillLight.position.set(-maxDim * 1.5, maxDim * 0.65, maxDim * 1.15);
      rt.rimLight.position.set(-maxDim * 1.1, maxDim * 1.2, -maxDim * 1.65);

      const floorY = minY - visualThickness - 4;
      const contextGroup = new THREE.Group();
      contextGroup.visible = showContextRef;

      const deckSize = Math.max(900, maxDim * 4.5);
      const deckMesh = new THREE.Mesh(
        track(new THREE.PlaneGeometry(deckSize, deckSize)),
        track(
          new THREE.MeshStandardMaterial({
            color: '#0c1424',
            roughness: 0.92,
            metalness: 0.08
          })
        )
      );
      deckMesh.rotation.x = -Math.PI / 2;
      deckMesh.position.y = floorY;
      deckMesh.receiveShadow = true;
      contextGroup.add(deckMesh);

      const grid = new THREE.GridHelper(Math.round(maxDim * 4.2), 20, '#273549', '#162033');
      grid.position.y = floorY + 0.35;
      grid.material.opacity = 0.55;
      grid.material.transparent = true;
      track(grid.geometry);
      if (Array.isArray(grid.material)) grid.material.forEach(track);
      else track(grid.material);
      contextGroup.add(grid);

      const shadowTex = createContactShadowTexture();
      if (shadowTex) {
        track(shadowTex);
        const contactMesh = new THREE.Mesh(
          track(new THREE.PlaneGeometry(spanX * 1.55, pieceDepth * 1.35)),
          track(
            new THREE.MeshBasicMaterial({
              map: shadowTex,
              transparent: true,
              opacity: 0.75,
              depthWrite: false
            })
          )
        );
        contactMesh.rotation.x = -Math.PI / 2;
        contactMesh.position.set((minX + maxX) / 2, floorY + 0.6, 0);
        contextGroup.add(contactMesh);
      }

      const wallThickness = 14;
      const wallHeight = Math.max(spanY + 64, maxDim * 1.05);
      const wallDepth = pieceDepth * 1.24;
      const wallX =
        wallSide === 'left'
          ? minX - visualThickness - wallThickness / 2 - 4
          : maxX + visualThickness + wallThickness / 2 + 4;

      const wallGeo = track(new THREE.BoxGeometry(wallThickness, wallHeight, wallDepth));
      const wallMesh = new THREE.Mesh(
        wallGeo,
        track(
          new THREE.MeshStandardMaterial({
            color: '#334155',
            roughness: 0.85,
            metalness: 0.08,
            transparent: true,
            opacity: 0.25,
            depthWrite: false
          })
        )
      );
      wallMesh.position.set(wallX, floorY + wallHeight / 2, 0);
      contextGroup.add(wallMesh);

      const wallEdges = new THREE.LineSegments(
        track(new THREE.EdgesGeometry(wallGeo, 20)),
        track(new THREE.LineBasicMaterial({ color: '#475569', transparent: true, opacity: 0.55 }))
      );
      wallEdges.position.copy(wallMesh.position);
      contextGroup.add(wallEdges);

      rt.contentRoot.add(contextGroup);

      // Build mitered outer surface & paint overlay offset curves
      const buildOffsetPoints = (sourcePts: THREE.Vector2[], offsetDist: number): THREE.Vector2[] =>
        sourcePts.map((pt, i) => {
          let nPrev: THREE.Vector2 | null = null;
          let nNext: THREE.Vector2 | null = null;
          if (i > 0) {
            const dx = pt.x - sourcePts[i - 1].x;
            const dy = pt.y - sourcePts[i - 1].y;
            const len = Math.max(0.001, Math.hypot(dx, dy));
            nPrev = new THREE.Vector2(dy / len, -dx / len);
          }
          if (i < sourcePts.length - 1) {
            const dx = sourcePts[i + 1].x - pt.x;
            const dy = sourcePts[i + 1].y - pt.y;
            const len = Math.max(0.001, Math.hypot(dx, dy));
            nNext = new THREE.Vector2(dy / len, -dx / len);
          }

          if (nPrev && nNext) {
            const avg = nPrev.clone().add(nNext);
            if (avg.lengthSq() < 1e-6) {
              return new THREE.Vector2(pt.x + nPrev.x * offsetDist, pt.y + nPrev.y * offsetDist);
            }
            avg.normalize();
            const miterScale = Math.min(1.55, 1 / Math.max(0.45, nPrev.dot(avg)));
            return new THREE.Vector2(
              pt.x + avg.x * offsetDist * miterScale,
              pt.y + avg.y * offsetDist * miterScale
            );
          }

          const n = nPrev || nNext || new THREE.Vector2(0, -1);
          return new THREE.Vector2(pt.x + n.x * offsetDist, pt.y + n.y * offsetDist);
        });

      const offsetPts = buildOffsetPoints(centeredPts, visualThickness);
      const offsetEndPts = buildOffsetPoints(safeEndPts, visualThickness);
      const overlayOffsetDist =
        normalizedPaintSide === 'outside' ? visualThickness + 0.35 : -0.35;
      const overlayPtsStart = buildOffsetPoints(centeredPts, overlayOffsetDist);
      const overlayPtsEnd = buildOffsetPoints(safeEndPts, overlayOffsetDist);

      const computeZEnds = (xPos: number): { zFront: number; zBack: number } => {
        let zFront = halfZ;
        let zBack = -halfZ;
        if (rightEnd?.type === 'mitre_left_45') {
          zFront -= Math.min(halfZ * 0.45, Math.max(-halfZ * 0.25, xPos * 0.85));
        } else if (rightEnd?.type === 'mitre_right_45') {
          zFront += Math.min(halfZ * 0.35, Math.max(-halfZ * 0.4, -xPos * 0.85));
        }
        if (leftEnd?.type === 'mitre_left_45') {
          zBack += Math.min(halfZ * 0.45, Math.max(-halfZ * 0.25, xPos * 0.85));
        } else if (leftEnd?.type === 'mitre_right_45') {
          zBack -= Math.min(halfZ * 0.35, Math.max(-halfZ * 0.4, -xPos * 0.85));
        }
        return { zFront, zBack };
      };

      const pushQuad = (
        arr: number[],
        a: THREE.Vector3,
        b: THREE.Vector3,
        c: THREE.Vector3,
        dPt: THREE.Vector3
      ) => {
        arr.push(
          a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z,
          a.x, a.y, a.z, c.x, c.y, c.z, dPt.x, dPt.y, dPt.z
        );
      };

      const segBuckets = new Map<
        number | 'fillet',
        { outer: number[]; inner: number[]; overlay: number[] }
      >();
      const getBucket = (key: number | 'fillet') => {
        let b = segBuckets.get(key);
        if (!b) {
          b = { outer: [], inner: [], overlay: [] };
          segBuckets.set(key, b);
        }
        return b;
      };
      const edgePos: number[] = [];

      for (let i = 0; i < centeredPts.length - 1; i++) {
        const segIdx = edgeSegIndices[i];
        const bucket = getBucket(typeof segIdx === 'number' ? segIdx : 'fillet');

        const p0B2 = centeredPts[i];
        const p1B2 = centeredPts[i + 1];
        const q0B2 = offsetPts[i];
        const q1B2 = offsetPts[i + 1];

        const p0F2 = safeEndPts[i];
        const p1F2 = safeEndPts[i + 1];
        const q0F2 = offsetEndPts[i];
        const q1F2 = offsetEndPts[i + 1];

        const o0B2 = overlayPtsStart[i];
        const o1B2 = overlayPtsStart[i + 1];
        const o0F2 = overlayPtsEnd[i];
        const o1F2 = overlayPtsEnd[i + 1];

        const z0 = computeZEnds((p0B2.x + p0F2.x) / 2);
        const z1 = computeZEnds((p1B2.x + p1F2.x) / 2);

        const p0F = new THREE.Vector3(p0F2.x, p0F2.y, z0.zFront);
        const p0B = new THREE.Vector3(p0B2.x, p0B2.y, z0.zBack);
        const p1F = new THREE.Vector3(p1F2.x, p1F2.y, z1.zFront);
        const p1B = new THREE.Vector3(p1B2.x, p1B2.y, z1.zBack);

        const q0F = new THREE.Vector3(q0F2.x, q0F2.y, z0.zFront);
        const q0B = new THREE.Vector3(q0B2.x, q0B2.y, z0.zBack);
        const q1F = new THREE.Vector3(q1F2.x, q1F2.y, z1.zFront);
        const q1B = new THREE.Vector3(q1B2.x, q1B2.y, z1.zBack);

        const o0F = new THREE.Vector3(o0F2.x, o0F2.y, z0.zFront);
        const o0B = new THREE.Vector3(o0B2.x, o0B2.y, z0.zBack);
        const o1F = new THREE.Vector3(o1F2.x, o1F2.y, z1.zFront);
        const o1B = new THREE.Vector3(o1B2.x, o1B2.y, z1.zBack);

        pushQuad(bucket.outer, q0B, q1B, q1F, q0F);
        pushQuad(bucket.inner, p0F, p1F, p1B, p0B);

        if (normalizedPaintSide === 'outside') {
          pushQuad(bucket.overlay, o0B, o1B, o1F, o0F);
        } else {
          pushQuad(bucket.overlay, o0F, o1F, o1B, o0B);
        }

        pushQuad(edgePos, p0F, q0F, q1F, p1F);
        pushQuad(edgePos, q0B, p0B, p1B, q1B);
        if (i === 0) pushQuad(edgePos, p0B, q0B, q0F, p0F);
        if (i === centeredPts.length - 2) pushQuad(edgePos, p1F, q1F, q1B, p1B);
      }

      // Add stop-end / kick-out tabs to fillet bucket
      const tabBucket = getBucket('fillet');
      const addStopEndTab = (endTreatment: FlashingEndTreatment | undefined, isFront: boolean) => {
        if (!endTreatment || (endTreatment.type !== 'stop_end' && endTreatment.type !== 'kick_out')) {
          return;
        }
        const turnHeight = Math.max(12, Math.min(45, endTreatment.turnMm || 22));
        const sign = isFront ? 1 : -1;
        const endBasePts = isFront ? safeEndPts : centeredPts;
        const endOffPts = isFront ? offsetEndPts : offsetPts;
        for (let i = 0; i < endBasePts.length - 1; i++) {
          const p0 = endBasePts[i];
          const p1 = endBasePts[i + 1];
          const q0 = endOffPts[i];
          const q1 = endOffPts[i + 1];
          const z0 = computeZEnds(p0.x);
          const z1 = computeZEnds(p1.x);
          const baseZ0 = isFront ? z0.zFront : z0.zBack;
          const baseZ1 = isFront ? z1.zFront : z1.zBack;
          const n0 = new THREE.Vector2(q0.x - p0.x, q0.y - p0.y).normalize();
          const n1 = new THREE.Vector2(q1.x - p1.x, q1.y - p1.y).normalize();
          const tipScale = endTreatment.type === 'kick_out' ? 0.65 : 1.0;

          const b0 = new THREE.Vector3(p0.x, p0.y, baseZ0);
          const b1 = new THREE.Vector3(p1.x, p1.y, baseZ1);
          const t0 = new THREE.Vector3(
            p0.x + n0.x * turnHeight * tipScale,
            p0.y + n0.y * turnHeight * tipScale,
            baseZ0 + sign * (endTreatment.type === 'kick_out' ? 10 : 2)
          );
          const t1 = new THREE.Vector3(
            p1.x + n1.x * turnHeight * tipScale,
            p1.y + n1.y * turnHeight * tipScale,
            baseZ1 + sign * (endTreatment.type === 'kick_out' ? 10 : 2)
          );
          pushQuad(tabBucket.outer, b0, b1, t1, t0);
          if (normalizedPaintSide === 'outside') {
            pushQuad(tabBucket.overlay, b0, b1, t1, t0);
          }
        }
      };
      addStopEndTab(leftEnd, false);
      addStopEndTab(rightEnd, true);

      const makeGeom = (verts: number[]) => {
        const g = track(new THREE.BufferGeometry());
        g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
        g.computeVertexNormals();
        return g;
      };

      const flashingGroup = new THREE.Group();
      const overlayAllVerts: number[] = [];

      segBuckets.forEach((bucket, key) => {
        const segIdx = typeof key === 'number' ? key : null;
        if (bucket.overlay.length > 0) overlayAllVerts.push(...bucket.overlay);

        const outerMat = track(
          normalizedPaintSide === 'outside'
            ? new THREE.MeshPhysicalMaterial({
                color: new THREE.Color(colorsteelHex),
                metalness: 0.28,
                roughness: 0.24,
                clearcoat: 0.62,
                clearcoatRoughness: 0.18,
                side: THREE.DoubleSide
              })
            : new THREE.MeshStandardMaterial({
                color: new THREE.Color('#dbe3ee'),
                metalness: 0.84,
                roughness: 0.28,
                side: THREE.DoubleSide
              })
        );

        const innerMat = track(
          normalizedPaintSide === 'inside'
            ? new THREE.MeshPhysicalMaterial({
                color: new THREE.Color(colorsteelHex),
                metalness: 0.28,
                roughness: 0.24,
                clearcoat: 0.62,
                clearcoatRoughness: 0.18,
                side: THREE.DoubleSide
              })
            : new THREE.MeshStandardMaterial({
                color: new THREE.Color('#dbe3ee'),
                metalness: 0.84,
                roughness: 0.28,
                side: THREE.DoubleSide
              })
        );

        if (bucket.outer.length > 0) {
          const outerGeom = makeGeom(bucket.outer);
          const outerMesh = new THREE.Mesh(outerGeom, outerMat);
          outerMesh.castShadow = true;
          outerMesh.receiveShadow = true;
          outerMesh.userData = { segIndex: segIdx, role: 'outer' };
          flashingGroup.add(outerMesh);
          if (segIdx !== null) rt.selectableMeshes.push(outerMesh);

          const crease = new THREE.LineSegments(
            track(new THREE.EdgesGeometry(outerGeom, 16)),
            track(
              new THREE.LineBasicMaterial({
                color: normalizedPaintSide === 'outside' ? '#94a3b8' : '#475569',
                transparent: true,
                opacity: 0.72
              })
            )
          );
          flashingGroup.add(crease);
        }

        if (bucket.inner.length > 0) {
          const innerGeom = makeGeom(bucket.inner);
          const innerMesh = new THREE.Mesh(innerGeom, innerMat);
          innerMesh.castShadow = true;
          innerMesh.receiveShadow = true;
          innerMesh.userData = { segIndex: segIdx, role: 'inner' };
          flashingGroup.add(innerMesh);
          if (segIdx !== null) rt.selectableMeshes.push(innerMesh);

          const crease = new THREE.LineSegments(
            track(new THREE.EdgesGeometry(innerGeom, 16)),
            track(
              new THREE.LineBasicMaterial({
                color: normalizedPaintSide === 'inside' ? '#94a3b8' : '#475569',
                transparent: true,
                opacity: 0.72
              })
            )
          );
          flashingGroup.add(crease);
        }
      });

      if (edgePos.length > 0) {
        const edgeMat = track(
          new THREE.MeshStandardMaterial({
            color: new THREE.Color('#94a3b8'),
            metalness: 0.72,
            roughness: 0.34,
            side: THREE.DoubleSide
          })
        );
        const edgeMesh = new THREE.Mesh(makeGeom(edgePos), edgeMat);
        edgeMesh.castShadow = true;
        flashingGroup.add(edgeMesh);
      }

      // Highlight taper end-edge differential visually in amber when tapered
      if (isTapered && centeredPts.length >= 2) {
        const frontOutlinePts: number[] = [];
        for (let i = 0; i < safeEndPts.length - 1; i++) {
          const z0 = computeZEnds(safeEndPts[i].x).zFront + 0.5;
          const z1 = computeZEnds(safeEndPts[i + 1].x).zFront + 0.5;
          frontOutlinePts.push(
            safeEndPts[i].x,
            safeEndPts[i].y,
            z0,
            safeEndPts[i + 1].x,
            safeEndPts[i + 1].y,
            z1
          );
        }
        const taperLineGeo = track(new THREE.BufferGeometry());
        taperLineGeo.setAttribute('position', new THREE.Float32BufferAttribute(frontOutlinePts, 3));
        flashingGroup.add(
          new THREE.LineSegments(
            taperLineGeo,
            track(new THREE.LineBasicMaterial({ color: '#f59e0b' }))
          )
        );
      }

      if (showPaintOverlay && overlayAllVerts.length > 0) {
        const overlayGeom = makeGeom(overlayAllVerts);
        const overlayMesh = new THREE.Mesh(
          overlayGeom,
          track(
            new THREE.MeshBasicMaterial({
              color: new THREE.Color('#ef4444'),
              transparent: true,
              opacity: 0.28,
              depthWrite: false,
              polygonOffset: true,
              polygonOffsetFactor: -1,
              polygonOffsetUnits: -1,
              side: THREE.DoubleSide
            })
          )
        );
        overlayMesh.renderOrder = 2;

        const overlayEdges = new THREE.LineSegments(
          track(new THREE.EdgesGeometry(overlayGeom, 12)),
          track(
            new THREE.LineBasicMaterial({
              color: '#f87171',
              transparent: true,
              opacity: 0.94
            })
          )
        );
        overlayEdges.renderOrder = 3;
        flashingGroup.add(overlayMesh, overlayEdges);
      }

      rt.contentRoot.add(flashingGroup);

      // Sync active selection highlight immediately after rebuild
      rt.selectableMeshes.forEach((mesh) => {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        const isSel = selectedSegIndex !== null && mesh.userData?.segIndex === selectedSegIndex;
        if (mat && mat.emissive) {
          mat.emissive.set(isSel ? '#0284c7' : '#000000');
          mat.emissiveIntensity = isSel ? 0.42 : 0;
        }
      });

      if (!hasBuiltInitialRef.current) {
        hasBuiltInitialRef.current = true;
        rt.applyPreset(presetRef.current, projectionRef.current, true);
      } else {
        rt.requestRender();
      }
    };

    if (!hasBuiltInitialRef.current) {
      rebuildSceneGeometry();
      return;
    }

    const timer = window.setTimeout(rebuildSceneGeometry, 140);
    return () => window.clearTimeout(timer);
  }, [
    points,
    endPoints,
    segments,
    isTapered,
    thicknessMm,
    normalizedPaintSide,
    colorsteelHex,
    showPaintOverlay,
    showContextRef,
    leftEnd,
    rightEnd,
    useFallback
  ]);

  // 3. Lightweight selection emissive sync (never rebuilds meshes when clicking list/2D/3D legs)
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    rt.selectableMeshes.forEach((mesh) => {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (!mat || !mat.emissive) return;
      const isSel = selectedSegIndex !== null && mesh.userData?.segIndex === selectedSegIndex;
      mat.emissive.set(isSel ? '#0284c7' : '#000000');
      mat.emissiveIntensity = isSel ? 0.42 : 0;
    });
    rt.requestRender();
  }, [selectedSegIndex]);

  const handleSelectPreset = (nextPreset: CameraPreset) => {
    presetRef.current = nextPreset;
    setPreset(nextPreset);
    runtimeRef.current?.applyPreset(nextPreset, projectionRef.current, false);
  };

  const handleToggleProjection = () => {
    const next: ProjectionMode = projection === 'ortho' ? 'persp' : 'ortho';
    projectionRef.current = next;
    setProjection(next);
    runtimeRef.current?.applyPreset(presetRef.current, next, false);
  };

  if (points.length < 2) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-raised text-muted text-xs max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_select]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_textarea]:min-h-11">
        Sketch at least 2 legs or load a preset to inspect the 3D folded sheet.
      </div>
    );
  }

  return (
    <div className="w-full h-full relative bg-raised overflow-hidden select-none max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_select]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_textarea]:min-h-11">
      {!useFallback ? (
        <div ref={hostRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
      ) : (
        /* Deterministic crisp SVG fallback when hardware WebGL is unavailable */
        <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center space-y-1.5">
          <svg viewBox="0 0 380 230" className="w-full max-w-lg h-full max-h-[260px]">
            {(() => {
              const activeEndPts =
                isTapered && endPoints && endPoints.length === points.length ? endPoints : points;
              const rawStart = points.map((p) => new THREE.Vector2(p.x, -p.y));
              const rawEnd = activeEndPts.map((p) => new THREE.Vector2(p.x, -p.y));
              const fallbackThickness = resolveFlashingThicknessSceneUnits({
                bmtMm: thicknessMm,
                unitsPerMm: 1,
                displayScale: 1.5,
                minMm: 0.65,
                maxMm: 2.2
              });
              const expStart = expand3DCrossSection(rawStart, segments, fallbackThickness);
              const expEnd =
                rawEnd.length === rawStart.length
                  ? expand3DCrossSection(rawEnd, segments, fallbackThickness)
                  : expStart;
              const dispStart = expStart.points.map((p) => ({ x: p.x, y: -p.y }));
              const dispEnd = expEnd.points.map((p) => ({ x: p.x, y: -p.y }));

              const allPts = [...dispStart, ...dispEnd];
              const xs = allPts.map((p) => p.x);
              const ys = allPts.map((p) => p.y);
              const minX = Math.min(...xs);
              const maxX = Math.max(...xs);
              const minY = Math.min(...ys);
              const maxY = Math.max(...ys);
              const s = Math.min(210 / Math.max(1, maxX - minX), 125 / Math.max(1, maxY - minY));
              const ox = 82;
              const oy = 52;
              const backPts = dispStart.map((p) => ({
                x: ox + (p.x - minX) * s + 54,
                y: oy + (p.y - minY) * s - 30
              }));
              const frontPts = dispEnd.map((p) => ({
                x: ox + (p.x - minX) * s,
                y: oy + (p.y - minY) * s
              }));
              const floorSvgY = oy + (maxY - minY) * s + 8;
              const wallX = ox - 12;
              const isoViewDirSvg = { x: 0.85, y: -0.52 };
              return (
                <g>
                  {showContextRef && (
                    <g opacity={0.75}>
                      <polygon
                        points={`${wallX - 10},${oy - 22} ${wallX},${oy - 22} ${wallX + 54},${oy - 52} ${wallX + 44},${oy - 52}`}
                        fill="#1e293b"
                        stroke="#475569"
                        strokeWidth="0.9"
                      />
                      <polygon
                        points={`${wallX},${oy - 22} ${wallX + 54},${oy - 52} ${wallX + 54},${floorSvgY - 30} ${wallX},${floorSvgY}`}
                        fill="#1e293b"
                        fillOpacity="0.45"
                        stroke="#475569"
                        strokeWidth="1"
                      />
                      <polygon
                        points={`${wallX - 10},${floorSvgY} ${ox + (maxX - minX) * s + 38},${floorSvgY} ${ox + (maxX - minX) * s + 92},${floorSvgY - 30} ${wallX + 44},${floorSvgY - 30}`}
                        fill="#0f172a"
                        stroke="#334155"
                        strokeWidth="1"
                      />
                    </g>
                  )}
                  {frontPts.slice(0, -1).map((p0, i) => {
                    const segIdx = expStart.edgeSegIndices[i];
                    const isSel = selectedSegIndex !== null && segIdx === selectedSegIndex;
                    const p1 = frontPts[i + 1];
                    const b0 = backPts[i];
                    const b1 = backPts[i + 1];
                    const normals = computePaintNormalsForSegment(p0, p1, normalizedPaintSide);
                    const facingDot =
                      normals.svgNormal.x * isoViewDirSvg.x + normals.svgNormal.y * isoViewDirSvg.y;
                    const faceIsPaintedSide = facingDot >= -0.05;
                    const paintOffX = normals.svgNormal.x * 3.5;
                    const paintOffY = normals.svgNormal.y * 3.5;
                    return (
                      <g
                        key={i}
                        onClick={() => typeof segIdx === 'number' && onSelectSegment?.(segIdx)}
                        className="cursor-pointer"
                      >
                        <polygon
                          points={`${p0.x},${p0.y} ${p1.x},${p1.y} ${b1.x},${b1.y} ${b0.x},${b0.y}`}
                          fill={isSel ? '#0284c7' : faceIsPaintedSide ? colorsteelHex : '#dbe3ee'}
                          fillOpacity={isSel ? 0.96 : 0.94}
                          stroke={isSel ? '#38bdf8' : '#334155'}
                          strokeWidth={isSel ? '2.2' : '1.2'}
                        />
                        {showPaintOverlay && faceIsPaintedSide && (
                          <polygon
                            points={`${p0.x},${p0.y} ${p1.x},${p1.y} ${b1.x},${b1.y} ${b0.x},${b0.y}`}
                            fill="#ef4444"
                            fillOpacity={0.28}
                            stroke="#f87171"
                            strokeWidth="1.4"
                          />
                        )}
                        {showPaintOverlay && (
                          <line
                            x1={p0.x + paintOffX}
                            y1={p0.y + paintOffY}
                            x2={p1.x + paintOffX}
                            y2={p1.y + paintOffY}
                            stroke="#ef4444"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                          />
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            })()}
          </svg>
          <span className="text-[11px] font-mono text-muted">
            Workshop preview · {colorName} ({normalizedPaintSide} finish){isTapered ? ' · Tapered' : ''}
          </span>
        </div>
      )}

      {/* Compact Flat Instrument HUD (Zero  over WebGL) */}
      <div className="absolute top-2.5 left-2.5 right-2.5 sm:right-auto bg-surface border border-line rounded-xl px-2.5 py-1.5 text-[11px] shadow-none flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <div className="flex items-center gap-1.5 font-bold text-ink">
          <span
            className="w-3 h-3 rounded-xs border border-line-strong shrink-0"
            style={{ backgroundColor: colorsteelHex }}
            title={`Weather paint: ${colorName}`}
          />
          <span
            className="w-3 h-3 rounded-xs border border-line-strong shrink-0 bg-surface"
            title="Bare Galv / Zincalume reverse"
          />
          <span className="whitespace-nowrap">
            {normalizedPaintSide === 'outside' ? 'Out Painted' : 'In Painted'} ({colorName})
          </span>
        </div>

        <span className="hidden sm:inline text-muted">·</span>

        <span className="text-xs font-mono text-ink-2 tabular-nums whitespace-nowrap">
          {thicknessMm.toFixed(2)} mm ·{' '}
          {isTapered && startBlankWidthMm && endBlankWidthMm
            ? `Taper ${Math.round(startBlankWidthMm)}→${Math.round(endBlankWidthMm)} mm`
            : `${Math.round(developedBlankWidthMm)} mm blank`}
        </span>

        {selectedSegIndex !== null && (
          <span className="text-xs font-mono font-bold text-cobalt tabular-nums whitespace-nowrap">
            · L{selectedSegIndex + 1} Selected
          </span>
        )}

        <div className="flex items-center gap-1 ml-auto">
          <button
            type="button"
            onClick={handleToggleProjection}
            className="px-2 py-1 rounded-md border border-line bg-surface hover:bg-raised text-cobalt text-xs font-mono font-bold cursor-pointer whitespace-nowrap"
            title="Toggle Orthographic vs Perspective camera"
          >
            {projection === 'ortho' ? 'Ortho' : 'Persp'}
          </button>
          <button
            type="button"
            onClick={() => setShowPaintOverlay((v) => !v)}
            className={`px-2 py-1 rounded-md border text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
              showPaintOverlay
                ? 'bg-danger-tint border-danger/30 text-danger'
                : 'bg-raised border-line text-ink-2 hover:text-ink'
            }`}
            title="Toggle translucent red paint-side trace"
          >
            {showPaintOverlay ? 'Paint Trace On' : 'Paint Trace'}
          </button>
          <button
            type="button"
            onClick={() => setShowContextRef((v) => !v)}
            className={`px-2 py-1 rounded-md border text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
              showContextRef
                ? 'bg-cobalt-tint border-cobalt text-cobalt'
                : 'bg-raised border-line text-ink-2 hover:text-ink'
            }`}
            title="Toggle architectural wall and roof deck reference"
          >
            {showContextRef ? 'Deck Ref' : 'Model Only'}
          </button>
        </div>
      </div>

      {/* Camera Preset Strip */}
      <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 max-w-[calc(100%-1.25rem)] overflow-x-auto flex items-center gap-1 bg-surface border border-line p-1 rounded-xl shadow-none">
        {(
          [
            { id: 'iso', label: 'Isometric' },
            { id: 'end', label: 'Section' },
            { id: 'top', label: 'Top' },
            { id: 'reverse', label: 'Reverse' }
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => handleSelectPreset(item.id)}
            className={`min-h-9 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              preset === item.id
                ? 'bg-cobalt text-white font-bold'
                : 'text-ink-2 hover:bg-raised hover:text-ink'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
};
