import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { FlashingEndTreatment, PaintSide } from '../../types/crm';
import { Point2D } from '../../utils/flashingDrawingEngine';
import { resolveColorsteelHex } from '../../utils/sheetMetalGeometry';

interface Props {
  points: Point2D[];
  endPoints?: Point2D[];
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

export const FlashingThreeViewer: React.FC<Props> = ({
  points,
  endPoints,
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
  const [useFallback, setUseFallback] = useState<boolean>(() => detectSoftwareWebGL());
  const applyPresetRef = useRef<((p: CameraPreset) => void) | null>(null);

  const normalizedPaintSide: 'outside' | 'inside' =
    paintSide === 'inside' || paintSide === 'right' ? 'inside' : 'outside';
  const paintedHex = useMemo(() => resolveColorsteelHex(colorName, '#2c2f2c'), [colorName]);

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
    const height = Math.max(240, host.clientHeight || 420);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#090e1a');

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(36, width / height, 1, 8000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    controls.minDistance = 80;
    controls.maxDistance = 3200;

    // Lighting rig: warm key, cool sky/ground hemisphere, subtle rim
    const hemi = new THREE.HemisphereLight('#dbeafe', '#1e293b', 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#fff7ed', 2.4);
    keyLight.position.set(320, 460, 420);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 50;
    keyLight.shadow.camera.far = 2000;
    const d = 420;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#7dd3fc', 0.9);
    rimLight.position.set(-340, 200, -320);
    scene.add(rimLight);

    // Center & scale cross-section coordinates (combining start & finish ends when tapered)
    const activeEndPts =
      isTapered && endPoints && endPoints.length === points.length ? endPoints : points;
    const allPts = [...points, ...activeEndPts];
    const xs = allPts.map((p) => p.x);
    const ys = allPts.map((p) => -p.y); // invert SVG Y so +Y is up
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const spanX = Math.max(40, maxX - minX);
    const spanY = Math.max(40, maxY - minY);
    const maxDim = Math.max(spanX, spanY);

    // Architectural display depth along Z
    const pieceDepth = Math.max(220, Math.min(540, maxDim * 1.45));
    const halfZ = pieceDepth / 2;
    const visualThickness = Math.max(1.1, Math.min(3.5, thicknessMm * 1.9));

    // Studio floor grid & subtle shadow plane
    const groundGeo = new THREE.PlaneGeometry(3000, 3000);
    const groundMat = new THREE.ShadowMaterial({ opacity: 0.34 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -(spanY / 2) - 24;
    ground.receiveShadow = true;
    scene.add(ground);

    const grid = new THREE.GridHelper(1400, 28, '#1e293b', '#111827');
    grid.position.y = ground.position.y - 0.5;
    scene.add(grid);

    const buildOffsetPoints = (sourcePts: THREE.Vector2[]): THREE.Vector2[] =>
      sourcePts.map((pt, i) => {
        const nAccum = new THREE.Vector2(0, 0);
        if (i > 0) {
          const dx = pt.x - sourcePts[i - 1].x;
          const dy = pt.y - sourcePts[i - 1].y;
          const len = Math.max(0.001, Math.hypot(dx, dy));
          nAccum.add(new THREE.Vector2(-dy / len, dx / len));
        }
        if (i < sourcePts.length - 1) {
          const dx = sourcePts[i + 1].x - pt.x;
          const dy = sourcePts[i + 1].y - pt.y;
          const len = Math.max(0.001, Math.hypot(dx, dy));
          nAccum.add(new THREE.Vector2(-dy / len, dx / len));
        }
        if (nAccum.lengthSq() < 1e-6) {
          nAccum.set(0, 1);
        } else {
          nAccum.normalize();
        }
        return new THREE.Vector2(
          pt.x + nAccum.x * visualThickness,
          pt.y + nAccum.y * visualThickness
        );
      });

    // Compute per-vertex averaged normal for start (zBack) and finish (zFront) ends
    const centeredPts = points.map((p) => new THREE.Vector2(p.x - cx, -p.y - cy));
    const offsetPts = buildOffsetPoints(centeredPts);
    const centeredEndPts = activeEndPts.map((p) => new THREE.Vector2(p.x - cx, -p.y - cy));
    const offsetEndPts = buildOffsetPoints(centeredEndPts);

    // Helper for mitre Z offsets based on leftEnd / rightEnd treatments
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

      const p0F2 = centeredEndPts[i];
      const p1F2 = centeredEndPts[i + 1];
      const q0F2 = offsetEndPts[i];
      const q1F2 = offsetEndPts[i + 1];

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

      // Painted / opposite side split
      pushQuad(outerPos, q0B, q1B, q1F, q0F);
      pushQuad(innerPos, p0F, p1F, p1B, p0B);

      // Front and back cut faces + exposed edges
      pushQuad(edgePos, p0F, q0F, q1F, p1F);
      pushQuad(edgePos, q0B, p0B, p1B, q1B);
      if (i === 0) {
        pushQuad(edgePos, p0B, q0B, q0F, p0F);
      }
      if (i === centeredPts.length - 2) {
        pushQuad(edgePos, p1F, q1F, q1B, p1B);
      }
    }

    // Stop-end / kick-out end fold flange geometry (renders crisp bent end returns)
    const addStopEndTab = (endTreatment: FlashingEndTreatment | undefined, isFront: boolean) => {
      if (!endTreatment || (endTreatment.type !== 'stop_end' && endTreatment.type !== 'kick_out')) {
        return;
      }
      const turnHeight = Math.max(12, Math.min(45, endTreatment.turnMm || 22));
      const sign = isFront ? 1 : -1;
      const endBasePts = isFront ? centeredEndPts : centeredPts;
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

        // Bend turn flange up along normal direction at end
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
      }
    };

    addStopEndTab(leftEnd, false);
    addStopEndTab(rightEnd, true);

    const makeGeom = (verts: number[]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.computeVertexNormals();
      return g;
    };

    const paintedMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(paintedHex),
      metalness: 0.35,
      roughness: 0.3,
      clearcoat: 0.45,
      clearcoatRoughness: 0.24,
      side: THREE.DoubleSide
    });

    const galvMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#b6bec7'),
      metalness: 0.78,
      roughness: 0.36,
      side: THREE.DoubleSide
    });

    const edgeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#94a3b8'),
      metalness: 0.65,
      roughness: 0.45,
      side: THREE.DoubleSide
    });

    const outerGeom = makeGeom(outerPos);
    const innerGeom = makeGeom(innerPos);
    const edgeGeom = makeGeom(edgePos);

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

    const flashingGroup = new THREE.Group();
    flashingGroup.add(outerMesh, innerMesh, edgeMesh);
    scene.add(flashingGroup);

    // Coalesced on-demand rendering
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
      const dist = Math.max(maxDim, pieceDepth) * 1.45;
      controls.target.set(0, 0, 0);
      if (viewPreset === 'end') {
        camera.position.set(0, 12, dist);
      } else if (viewPreset === 'top') {
        camera.position.set(0, dist, 15);
      } else if (viewPreset === 'reverse') {
        camera.position.set(-dist * 0.62, -dist * 0.28, -dist * 0.68);
      } else {
        camera.position.set(dist * 0.68, dist * 0.42, dist * 0.76);
      }
      controls.update();
      requestRender();
    };

    applyPresetRef.current = setCameraView;
    setCameraView(preset);

    controls.addEventListener('change', requestRender);

    const ro = new ResizeObserver(() => {
      if (!host || !renderer) return;
      const nextW = Math.max(240, host.clientWidth);
      const nextH = Math.max(240, host.clientHeight);
      camera.aspect = nextW / nextH;
      camera.updateProjectionMatrix();
      renderer.setSize(nextW, nextH);
      requestRender();
    });
    ro.observe(host);

    return () => {
      ro.disconnect();
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      outerGeom.dispose();
      innerGeom.dispose();
      edgeGeom.dispose();
      groundGeo.dispose();
      groundMat.dispose();
      paintedMat.dispose();
      galvMat.dispose();
      edgeMat.dispose();
      envTex.dispose();
      pmrem.dispose();
      if (renderer) {
        renderer.dispose();
        if (renderer.domElement.parentNode === host) {
          host.removeChild(renderer.domElement);
        }
      }
    };
  }, [points, endPoints, isTapered, thicknessMm, normalizedPaintSide, paintedHex, leftEnd, rightEnd, useFallback]);

  const handleSelectPreset = (nextPreset: CameraPreset) => {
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
        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-2">
          <svg viewBox="0 0 360 220" className="w-full max-w-md h-56">
            {(() => {
              const activeEndPts =
                isTapered && endPoints && endPoints.length === points.length ? endPoints : points;
              const allPts = [...points, ...activeEndPts];
              const xs = allPts.map((p) => p.x);
              const ys = allPts.map((p) => p.y);
              const minX = Math.min(...xs);
              const maxX = Math.max(...xs);
              const minY = Math.min(...ys);
              const maxY = Math.max(...ys);
              const s = Math.min(200 / Math.max(1, maxX - minX), 110 / Math.max(1, maxY - minY));
              const ox = 70;
              const oy = 55;
              const backPts = points.map((p) => ({
                x: ox + (p.x - minX) * s + 56,
                y: oy + (p.y - minY) * s - 34
              }));
              const frontPts = activeEndPts.map((p) => ({
                x: ox + (p.x - minX) * s,
                y: oy + (p.y - minY) * s
              }));
              return (
                <g>
                  {frontPts.slice(0, -1).map((p0, i) => {
                    const p1 = frontPts[i + 1];
                    const b0 = backPts[i];
                    const b1 = backPts[i + 1];
                    return (
                      <polygon
                        key={i}
                        points={`${p0.x},${p0.y} ${p1.x},${p1.y} ${b1.x},${b1.y} ${b0.x},${b0.y}`}
                        fill={normalizedPaintSide === 'outside' ? paintedHex : '#94a3b8'}
                        stroke="#cbd5e1"
                        strokeWidth="1.2"
                      />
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

      {/* Flat crisp camera & finish HUD without backdrop-blur over WebGL */}
      <div className="absolute top-3 left-3 pointer-events-none bg-[#0b101d] border border-slate-800 rounded-xl px-3 py-2 text-[11px] space-y-0.5 shadow-lg">
        <div className="flex items-center gap-2 font-bold text-white">
          <span
            className="w-2.5 h-2.5 rounded-sm border border-white/30 shrink-0"
            style={{ backgroundColor: paintedHex }}
          />
          <span>
            {colorName} · {normalizedPaintSide === 'outside' ? 'Outside' : 'Inside'} Weather Face
          </span>
        </div>
        <div className="text-[10px] font-mono text-slate-400 tabular-nums">
          {thicknessMm.toFixed(2)}mm gauge ·{' '}
          {isTapered && startBlankWidthMm && endBlankWidthMm
            ? `Tapered ${Math.round(startBlankWidthMm)} -> ${Math.round(endBlankWidthMm)}mm blank`
            : `${Math.round(developedBlankWidthMm)}mm flat blank`}
          {leftEnd?.type && leftEnd.type !== 'square' ? ` · L: ${leftEnd.label || leftEnd.type}` : ''}
          {rightEnd?.type && rightEnd.type !== 'square' ? ` · R: ${rightEnd.label || rightEnd.type}` : ''}
        </div>
      </div>

      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1 bg-[#0b101d] border border-slate-800 p-1 rounded-xl shadow-lg">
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
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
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
