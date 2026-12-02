import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { FlashingEndTreatment, FlashingSegment, PaintSide } from '../../types/crm';
import { Point2D, classifyTightBend } from '../../utils/flashingDrawingEngine';
import { computePaintNormalsForSegment, normalizePaintSide } from '../../utils/flashingKinematics';
import { resolveColorsteelHex } from '../../utils/sheetMetalGeometry';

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
}

type CameraPreset = 'iso' | 'end' | 'top' | 'reverse';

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
 * get separated parallel faces + a curved U-knuckle, and 1°–8° tight open bends
 * get clean separation with zero WebGL z-fighting.
 */
function expand3DCrossSection(
  rawPts: THREE.Vector2[],
  segments: FlashingSegment[] | undefined,
  visualThickness: number
): THREE.Vector2[] {
  if (rawPts.length < 3) return rawPts;

  const crushGap = Math.max(visualThickness * 2.5, 5.2);
  const tightGap = Math.max(visualThickness * 1.9, 3.8);

  // Convert to SVG-like Y-down points temporarily for classifyTightBend consistency
  const svgPts: Point2D[] = rawPts.map((p) => ({ x: p.x, y: -p.y }));
  const segStart: THREE.Vector2[] = [];
  const segEnd: THREE.Vector2[] = [];
  const bends: { mode: 'none' | 'crush' | 'tight_open'; foldNormalYUp: THREE.Vector2; gap: number }[] = [];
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
          const naturalTip = Math.sin((Math.max(1, cls.interiorAngleDeg) * Math.PI) / 180) * Math.min(lIn, lOut);
          gap = naturalTip < tightGap ? tightGap - naturalTip * 0.35 : 0;
        }

        bends.push({ mode: cls.mode, foldNormalYUp, gap });
        if (gap > 0) {
          cumShift.addScaledVector(foldNormalYUp, gap);
        }
      } else {
        bends.push({ mode: 'none', foldNormalYUp: new THREE.Vector2(0, 1), gap: 0 });
      }
    }
  }

  const out: THREE.Vector2[] = [];
  for (let i = 0; i < segStart.length; i++) {
    const a = segStart[i].clone();
    const b = segEnd[i].clone();
    const lenA = Math.max(0.001, a.distanceTo(b));
    const dirA = b.clone().sub(a).divideScalar(lenA);

    if (i > 0 && bends[i - 1]?.gap > 0.05) {
      const prevGap = bends[i - 1].gap;
      const trimIn = Math.min(prevGap * 0.5, lenA * 0.35);
      a.addScaledVector(dirA, trimIn);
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

      if (out.length === 0 || out[out.length - 1].distanceTo(a) > 0.01) {
        out.push(a);
      }
      out.push(pBefore);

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
        out.push(pt);
      }
      out.push(pAfter);
    } else {
      if (out.length === 0 || out[out.length - 1].distanceTo(a) > 0.01) {
        out.push(a);
      }
      out.push(b);
    }
  }

  return out;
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
  developedBlankWidthMm = 0
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const [preset, setPreset] = useState<CameraPreset>('iso');
  const [showPaintOverlay, setShowPaintOverlay] = useState<boolean>(true);
  const [showContextRef, setShowContextRef] = useState<boolean>(true);
  const [useFallback, setUseFallback] = useState<boolean>(() => detectSoftwareWebGL());
  const presetRef = useRef<CameraPreset>('iso');
  const applyPresetRef = useRef<((p: CameraPreset) => void) | null>(null);

  const normalizedPaintSide = normalizePaintSide(paintSide);
  const colorsteelHex = useMemo(() => resolveColorsteelHex(colorName, '#2c2f2c'), [colorName]);

  useEffect(() => {
    if (useFallback) return;
    const host = hostRef.current;
    if (!host || points.length < 2) return;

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
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setUseFallback(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    host.appendChild(renderer.domElement);

    const activeEndPts =
      isTapered && endPoints && endPoints.length === points.length ? endPoints : points;
    const allPts = [...points, ...activeEndPts];
    const xs = allPts.map((p) => p.x);
    const ys = allPts.map((p) => -p.y); // invert SVG Y so +Y is up
    const minXRaw = Math.min(...xs);
    const maxXRaw = Math.max(...xs);
    const minYRaw = Math.min(...ys);
    const maxYRaw = Math.max(...ys);
    const cx = (minXRaw + maxXRaw) / 2;
    const cy = (minYRaw + maxYRaw) / 2;

    const visualThickness = Math.max(2.6, Math.min(4.2, thicknessMm * 4.6));
    const rawStartPts = points.map((p) => new THREE.Vector2(p.x - cx, -p.y - cy));
    const rawEndPts = activeEndPts.map((p) => new THREE.Vector2(p.x - cx, -p.y - cy));

    const centeredPts = expand3DCrossSection(rawStartPts, segments, visualThickness);
    const centeredEndPts =
      rawEndPts.length === rawStartPts.length
        ? expand3DCrossSection(rawEndPts, segments, visualThickness)
        : centeredPts;
    const safeEndPts = centeredEndPts.length === centeredPts.length ? centeredEndPts : centeredPts;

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

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#090e1a');
    scene.fog = new THREE.Fog('#090e1a', maxDim * 3.8, maxDim * 10.5);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const fovDeg = 35;
    const camera = new THREE.PerspectiveCamera(fovDeg, width / height, 1, 8000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    controls.minDistance = Math.max(40, maxDim * 0.45);
    controls.maxDistance = Math.max(2200, maxDim * 12);

    // 3-point studio lighting + hemisphere bounce
    const hemi = new THREE.HemisphereLight('#e0f2fe', '#1e293b', 0.95);
    scene.add(hemi);

    const shadowBound = Math.max(spanX, spanY, pieceDepth) * 0.95;
    const keyLight = new THREE.DirectionalLight('#fff8eb', 2.45);
    keyLight.position.set(maxDim * 1.4, maxDim * 2.1, maxDim * 1.65);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 20;
    keyLight.shadow.camera.far = maxDim * 8;
    keyLight.shadow.camera.left = -shadowBound;
    keyLight.shadow.camera.right = shadowBound;
    keyLight.shadow.camera.top = shadowBound;
    keyLight.shadow.camera.bottom = -shadowBound;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#bae6fd', 0.88);
    fillLight.position.set(-maxDim * 1.5, maxDim * 0.65, maxDim * 1.1);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#7dd3fc', 1.15);
    rimLight.position.set(-maxDim * 1.1, maxDim * 1.2, -maxDim * 1.6);
    scene.add(rimLight);

    // Architectural Roof Deck Ground Plane + Contact Shadow + Optional Vertical Wall Reference
    const disposables: { dispose: () => void }[] = [];
    const track = <T extends { dispose: () => void }>(res: T): T => {
      disposables.push(res);
      return res;
    };

    const floorY = minY - visualThickness - 4;
    const contextGroup = new THREE.Group();
    contextGroup.visible = showContextRef;

    const deckSize = Math.max(900, maxDim * 4.5);
    const deckGeo = track(new THREE.PlaneGeometry(deckSize, deckSize));
    const deckMat = track(
      new THREE.MeshStandardMaterial({
        color: '#0d1526',
        roughness: 0.9,
        metalness: 0.1
      })
    );
    const deckMesh = new THREE.Mesh(deckGeo, deckMat);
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
      const contactGeo = track(new THREE.PlaneGeometry(spanX * 1.55, pieceDepth * 1.35));
      const contactMat = track(
        new THREE.MeshBasicMaterial({
          map: shadowTex,
          transparent: true,
          opacity: 0.72,
          depthWrite: false
        })
      );
      const contactMesh = new THREE.Mesh(contactGeo, contactMat);
      contactMesh.rotation.x = -Math.PI / 2;
      contactMesh.position.set((minX + maxX) / 2, floorY + 0.6, 0);
      contextGroup.add(contactMesh);
    }

    // Subtle roof deck rib reference lines running down-slope perpendicular to wall
    const ribMat = track(
      new THREE.LineBasicMaterial({ color: '#1e293b', transparent: true, opacity: 0.65 })
    );
    const ribPts: number[] = [];
    const ribStep = Math.max(40, Math.round(pieceDepth / 5));
    for (let z = -halfZ * 1.3; z <= halfZ * 1.3; z += ribStep) {
      ribPts.push(minX - 60, floorY + 0.7, z, maxX + spanX * 0.9, floorY + 0.7, z);
    }
    const ribGeo = track(new THREE.BufferGeometry());
    ribGeo.setAttribute('position', new THREE.Float32BufferAttribute(ribPts, 3));
    contextGroup.add(new THREE.LineSegments(ribGeo, ribMat));

    // Architectural Vertical Wall Reference panel positioned cleanly against the upstand edge
    const wallSide = detectWallSide(centeredPts, minX, maxX);
    const wallThickness = 14;
    const wallHeight = Math.max(spanY + 64, maxDim * 1.05);
    const wallDepth = pieceDepth * 1.24;
    const wallX =
      wallSide === 'left'
        ? minX - visualThickness - wallThickness / 2 - 4
        : maxX + visualThickness + wallThickness / 2 + 4;

    const wallGeo = track(new THREE.BoxGeometry(wallThickness, wallHeight, wallDepth));
    const wallMat = track(
      new THREE.MeshStandardMaterial({
        color: '#334155',
        roughness: 0.85,
        metalness: 0.08,
        transparent: true,
        opacity: 0.28,
        depthWrite: false
      })
    );
    const wallMesh = new THREE.Mesh(wallGeo, wallMat);
    wallMesh.position.set(wallX, floorY + wallHeight / 2, 0);
    contextGroup.add(wallMesh);

    const wallEdgesGeo = track(new THREE.EdgesGeometry(wallGeo, 20));
    const wallEdgesMat = track(
      new THREE.LineBasicMaterial({ color: '#475569', transparent: true, opacity: 0.62 })
    );
    const wallEdges = new THREE.LineSegments(wallEdgesGeo, wallEdgesMat);
    wallEdges.position.copy(wallMesh.position);
    contextGroup.add(wallEdges);

    // Horizontal cladding shadow lines on the wall face facing the flashing
    const innerWallFaceX =
      wallSide === 'left' ? wallX + wallThickness / 2 + 0.4 : wallX - wallThickness / 2 - 0.4;
    const wallLinePts: number[] = [];
    const courseStep = Math.max(24, Math.round(wallHeight / 6));
    for (let y = floorY + courseStep; y < floorY + wallHeight - 6; y += courseStep) {
      wallLinePts.push(
        innerWallFaceX,
        y,
        -wallDepth / 2,
        innerWallFaceX,
        y,
        wallDepth / 2
      );
    }
    const wallCourseGeo = track(new THREE.BufferGeometry());
    wallCourseGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallLinePts, 3));
    const wallCourseMat = track(
      new THREE.LineBasicMaterial({ color: '#64748b', transparent: true, opacity: 0.34 })
    );
    contextGroup.add(new THREE.LineSegments(wallCourseGeo, wallCourseMat));

    scene.add(contextGroup);

    // Miter-clamped offset curve builder aligned with 2D SVG outside normal:
    // In SVG Y-down coords, outside normal is (-dy_svg, dx_svg). After Y-inversion to 3D Y-up
    // (dy_3d = -dy_svg), that identical physical outward normal is (dy_3d, -dx_3d).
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
          const miterScale = Math.min(2.2, 1 / Math.max(0.45, nPrev.dot(avg)));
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

    // Offset surfaces slightly outward on active paint side so the semi-transparent red wash + outline never z-fights
    const overlayOffsetDist =
      normalizedPaintSide === 'outside' ? visualThickness + 0.75 : -0.75;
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

    const outerPos: number[] = [];
    const innerPos: number[] = [];
    const edgePos: number[] = [];
    const overlayPos: number[] = [];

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

    for (let i = 0; i < centeredPts.length - 1; i++) {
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

      pushQuad(outerPos, q0B, q1B, q1F, q0F);
      pushQuad(innerPos, p0F, p1F, p1B, p0B);

      if (normalizedPaintSide === 'outside') {
        pushQuad(overlayPos, o0B, o1B, o1F, o0F);
      } else {
        pushQuad(overlayPos, o0F, o1F, o1B, o0B);
      }

      pushQuad(edgePos, p0F, q0F, q1F, p1F);
      pushQuad(edgePos, q0B, p0B, p1B, q1B);
      if (i === 0) {
        pushQuad(edgePos, p0B, q0B, q0F, p0F);
      }
      if (i === centeredPts.length - 2) {
        pushQuad(edgePos, p1F, q1F, q1B, p1B);
      }
    }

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
        pushQuad(outerPos, b0, b1, t1, t0);
        if (normalizedPaintSide === 'outside') {
          pushQuad(overlayPos, b0, b1, t1, t0);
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

    // Always render realistic metal shading on both faces so folds read cleanly
    const paintedMat = track(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(colorsteelHex),
        metalness: 0.34,
        roughness: 0.28,
        clearcoat: 0.48,
        clearcoatRoughness: 0.22,
        side: THREE.DoubleSide
      })
    );

    const galvMat = track(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#cbd5e1'),
        metalness: 0.72,
        roughness: 0.34,
        side: THREE.DoubleSide
      })
    );

    const edgeMat = track(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#94a3b8'),
        metalness: 0.68,
        roughness: 0.38,
        side: THREE.DoubleSide
      })
    );

    const outerGeom = makeGeom(outerPos);
    const innerGeom = makeGeom(innerPos);
    const edgeGeom = makeGeom(edgePos);
    const overlayGeom = makeGeom(overlayPos);

    const outerMesh = new THREE.Mesh(
      outerGeom,
      normalizedPaintSide === 'outside' ? paintedMat : galvMat
    );
    const innerMesh = new THREE.Mesh(
      innerGeom,
      normalizedPaintSide === 'inside' ? paintedMat : galvMat
    );
    const edgeMesh = new THREE.Mesh(edgeGeom, edgeMat);

    outerMesh.castShadow = true;
    outerMesh.receiveShadow = true;
    innerMesh.castShadow = true;
    innerMesh.receiveShadow = true;
    edgeMesh.castShadow = true;

    const flashingGroup = new THREE.Group();
    flashingGroup.add(outerMesh, innerMesh, edgeMesh);

    // Crisp crease and perimeter edges across both sheet faces so every bend reads sharply
    const outerCreaseGeo = track(new THREE.EdgesGeometry(outerGeom, 14));
    const innerCreaseGeo = track(new THREE.EdgesGeometry(innerGeom, 14));
    const outerCreaseMat = track(
      new THREE.LineBasicMaterial({
        color: normalizedPaintSide === 'outside' ? '#94a3b8' : '#334155',
        transparent: true,
        opacity: 0.85
      })
    );
    const innerCreaseMat = track(
      new THREE.LineBasicMaterial({
        color: normalizedPaintSide === 'inside' ? '#94a3b8' : '#334155',
        transparent: true,
        opacity: 0.85
      })
    );
    flashingGroup.add(
      new THREE.LineSegments(outerCreaseGeo, outerCreaseMat),
      new THREE.LineSegments(innerCreaseGeo, innerCreaseMat)
    );

    // Non-obscuring translucent Red Paint Side overlay + crisp red perimeter/crest outline
    if (showPaintOverlay) {
      const overlayMat = track(
        new THREE.MeshBasicMaterial({
          color: new THREE.Color('#ef4444'),
          transparent: true,
          opacity: 0.32,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
          side: THREE.DoubleSide
        })
      );
      const overlayMesh = new THREE.Mesh(overlayGeom, overlayMat);
      overlayMesh.renderOrder = 2;

      const overlayEdgesGeo = track(new THREE.EdgesGeometry(overlayGeom, 12));
      const overlayEdgesMat = track(
        new THREE.LineBasicMaterial({
          color: '#f87171',
          transparent: true,
          opacity: 0.96
        })
      );
      const overlayEdges = new THREE.LineSegments(overlayEdgesGeo, overlayEdgesMat);
      overlayEdges.renderOrder = 3;

      flashingGroup.add(overlayMesh, overlayEdges);
    }

    scene.add(flashingGroup);

    let renderQueued = false;
    const requestRender = () => {
      if (renderQueued) return;
      renderQueued = true;
      requestAnimationFrame(() => {
        renderQueued = false;
        renderer?.render(scene, camera);
      });
    };

    const setCameraView = (viewPreset: CameraPreset) => {
      const curW = host?.clientWidth || width;
      const curH = host?.clientHeight || height;
      const aspect = Math.max(0.5, curW / Math.max(1, curH));
      const vFovRad = (fovDeg * Math.PI) / 180;
      const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspect);
      const limitingSin = Math.sin(Math.min(vFovRad, hFovRad) / 2);

      const sphereRadius = Math.hypot(spanX / 2, spanY / 2, halfZ);
      const dist = Math.max(maxDim * 1.15, (sphereRadius / Math.max(0.2, limitingSin)) * 0.88);
      const targetY = (minY + maxY) / 2 - 4;

      controls.target.set(0, targetY, 0);
      if (viewPreset === 'end') {
        camera.position.set(0, targetY + maxDim * 0.08, dist * 0.96);
      } else if (viewPreset === 'top') {
        camera.position.set(0, targetY + dist * 1.02, 18);
      } else if (viewPreset === 'reverse') {
        const revX = wallSide === 'left' ? dist * 0.52 : -dist * 0.52;
        camera.position.set(revX, targetY + dist * 0.22, -dist * 0.78);
      } else {
        const isoX = wallSide === 'left' ? dist * 0.66 : -dist * 0.66;
        camera.position.set(isoX, targetY + dist * 0.36, dist * 0.72);
      }
      controls.update();
      requestRender();
    };

    applyPresetRef.current = setCameraView;
    setCameraView(presetRef.current);

    controls.addEventListener('change', requestRender);

    const ro = new ResizeObserver(() => {
      if (!host || !renderer) return;
      const nextW = Math.max(240, host.clientWidth);
      const nextH = Math.max(200, host.clientHeight);
      camera.aspect = nextW / nextH;
      camera.updateProjectionMatrix();
      renderer.setSize(nextW, nextH);
      setCameraView(presetRef.current);
    });
    ro.observe(host);

    return () => {
      ro.disconnect();
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      disposables.forEach((d) => {
        try {
          d.dispose();
        } catch {
          // ignore double-disposal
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
    };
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

  const handleSelectPreset = (nextPreset: CameraPreset) => {
    presetRef.current = nextPreset;
    setPreset(nextPreset);
    applyPresetRef.current?.(nextPreset);
  };

  if (points.length < 2) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#090e1a] text-slate-400 text-xs">
        Sketch at least 2 legs or load a preset to inspect the 3D folded sheet.
      </div>
    );
  }

  return (
    <div className="w-full h-full relative bg-[#090e1a] overflow-hidden select-none">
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
              const expStart = expand3DCrossSection(rawStart, segments, 3.2);
              const expEnd =
                rawEnd.length === rawStart.length
                  ? expand3DCrossSection(rawEnd, segments, 3.2)
                  : expStart;
              const dispStart = expStart.map((p) => ({ x: p.x, y: -p.y }));
              const dispEnd = expEnd.map((p) => ({ x: p.x, y: -p.y }));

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
                      <g key={i}>
                        <polygon
                          points={`${p0.x},${p0.y} ${p1.x},${p1.y} ${b1.x},${b1.y} ${b0.x},${b0.y}`}
                          fill={faceIsPaintedSide ? colorsteelHex : '#cbd5e1'}
                          fillOpacity={0.94}
                          stroke="#334155"
                          strokeWidth="1.2"
                        />
                        {showPaintOverlay && faceIsPaintedSide && (
                          <polygon
                            points={`${p0.x},${p0.y} ${p1.x},${p1.y} ${b1.x},${b1.y} ${b0.x},${b0.y}`}
                            fill="#ef4444"
                            fillOpacity={0.32}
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
          <span className="text-[11px] font-mono text-slate-400">
            Isometric preview · {colorName} ({normalizedPaintSide} finish){isTapered ? ' · Tapered' : ''}
          </span>
        </div>
      )}

      {/* Compact Flat HUD without backdrop-blur over WebGL */}
      <div className="absolute top-2.5 left-2.5 right-2.5 sm:right-auto bg-[#0b101d] border border-slate-800 rounded-xl px-2.5 py-1.5 text-[11px] shadow-lg flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <div className="flex items-center gap-1.5 font-bold text-white">
          <span
            className="w-3 h-3 rounded-sm border border-red-400 shrink-0"
            style={{
              backgroundColor: showPaintOverlay ? 'rgba(239, 68, 68, 0.72)' : colorsteelHex
            }}
          />
          <span className="whitespace-nowrap">
            Paint: {normalizedPaintSide === 'outside' ? 'Outside' : 'Inside'} ({colorName})
          </span>
        </div>

        <span className="hidden sm:inline text-slate-600">·</span>

        <span className="text-[10px] font-mono text-slate-400 tabular-nums whitespace-nowrap">
          {thicknessMm.toFixed(2)}mm ·{' '}
          {isTapered && startBlankWidthMm && endBlankWidthMm
            ? `Taper ${Math.round(startBlankWidthMm)}→${Math.round(endBlankWidthMm)}mm`
            : `${Math.round(developedBlankWidthMm)}mm blank`}
        </span>

        <div className="flex items-center gap-1 ml-auto">
          <button
            type="button"
            onClick={() => setShowPaintOverlay((v) => !v)}
            className={`px-2 py-1 rounded-md border text-[10px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
              showPaintOverlay
                ? 'bg-red-950/90 border-red-500/70 text-red-200'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
            }`}
            title="Toggle translucent red paint-side overlay"
          >
            {showPaintOverlay ? 'Red Overlay On' : 'Red Overlay Off'}
          </button>
          <button
            type="button"
            onClick={() => setShowContextRef((v) => !v)}
            className={`px-2 py-1 rounded-md border text-[10px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
              showContextRef
                ? 'bg-sky-950/80 border-sky-700 text-sky-200'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
            }`}
            title="Toggle architectural wall and roof deck reference"
          >
            {showContextRef ? 'Wall / Roof Ref' : 'No Context'}
          </button>
        </div>
      </div>

      {/* Generously spaced camera preset controls */}
      <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 max-w-[calc(100%-1.25rem)] overflow-x-auto flex items-center gap-1.5 bg-[#0b101d] border border-slate-800 p-1.5 rounded-xl shadow-lg">
        {(
          [
            { id: 'iso', label: 'Isometric' },
            { id: 'end', label: 'Cross-Section' },
            { id: 'top', label: 'Top' },
            { id: 'reverse', label: 'Reverse Face' }
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => handleSelectPreset(item.id)}
            className={`min-h-10 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              preset === item.id
                ? 'bg-sky-500 text-slate-950 font-bold'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
};
