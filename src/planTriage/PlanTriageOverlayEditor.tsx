import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  Ban,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Maximize2,
  MousePointer,
  Plus,
  Scan,
  Scissors,
  Trash2,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import type {
  EnvelopeIntent,
  EnvelopeIntentBody,
  EnvelopeIntentCandidateOutline,
  EnvelopeIntentOpening,
  TriageBoxRegionMm,
  TriageEdgeType,
  TriagePoint2D,
  TriageSkeletonType
} from './types';

export type OverlayEditTool = 'select' | 'edge' | 'skeleton' | 'opening' | 'ignore';

interface PlanTriageOverlayEditorProps {
  pdfBytes: Uint8Array | null;
  pageNumber: number;
  intent: EnvelopeIntent;
  activeBodyIndex: number;
  onSelectBodyIndex: (index: number) => void;
  onUpdateIntent: (updater: (prev: EnvelopeIntent) => EnvelopeIntent) => void;
  onSwitchCandidate?: (candidateId: string) => void;
  onIgnoreRegion?: (regionMm: TriageBoxRegionMm) => void;
  envelopeAccepted?: boolean;
  onAcceptEnvelope?: () => void;
  selectedEdgeIdx: number | null;
  onSelectEdgeIdx: (idx: number | null) => void;
}

const EDGE_CYCLE: TriageEdgeType[] = ['eave', 'gable', 'wall', 'apron', 'unclassified'];

const EDGE_LABELS_SHORT: Record<TriageEdgeType, string> = {
  eave: 'Eave',
  gable: 'Gable',
  wall: 'Wall',
  apron: 'Apron',
  unclassified: 'Edge'
};

const EDGE_COLORS: Record<TriageEdgeType, string> = {
  eave: '#047857',
  gable: '#0369a1',
  wall: '#b45309',
  apron: '#6d28d9',
  unclassified: '#475569'
};

const SKEL_COLORS: Record<TriageSkeletonType, string> = {
  ridge: '#b45309',
  hip: '#0e7490',
  valley: '#be123c'
};

const MM_PER_CSS_PX = 25.4 / 96;

interface LabelCandidate {
  id: string;
  x: number;
  y: number;
  text: string;
  color: string;
  px: number;
  priority: number;
  weight?: number;
}

interface PlacedLabel extends LabelCandidate {
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  tx: number;
  ty: number;
}

function layoutLabels(
  candidates: LabelCandidate[],
  viewBox: { x: number; y: number; w: number; h: number },
  viewport: { w: number; h: number }
): PlacedLabel[] {
  const vw = Math.max(1, viewport.w);
  const vh = Math.max(1, viewport.h);
  const pxPerUnit = vw / Math.max(1, viewBox.w);
  const placed: PlacedLabel[] = [];
  const offsets: [number, number][] = [
    [0, -10],
    [0, 10],
    [18, 0],
    [-18, 0],
    [20, -14],
    [-20, 14],
    [0, -24],
    [0, 24],
    [22, 18],
    [-22, -18]
  ];
  const sorted = [...candidates].sort((a, b) => b.priority - a.priority);
  for (const c of sorted) {
    const ax = (c.x - viewBox.x) * pxPerUnit;
    const ay = (c.y - viewBox.y) * pxPerUnit;
    const w = c.text.length * c.px * 0.62 + 8;
    const h = c.px + 6;
    let chosen: { bx: number; by: number; tx: number; ty: number } | null = null;
    for (const [ox, oy] of offsets) {
      const bx = ax + ox - w / 2;
      const by = ay + oy - h / 2;
      if (bx < 2 || by < 2 || bx + w > vw - 2 || by + h > vh - 2) continue;
      const collides = placed.some(
        (p) =>
          bx < p.boxX + p.boxW + 3 &&
          bx + w + 3 > p.boxX &&
          by < p.boxY + p.boxH + 3 &&
          by + h + 3 > p.boxY
      );
      if (!collides) {
        chosen = { bx, by, tx: ax + ox, ty: ay + oy };
        break;
      }
    }
    if (!chosen) continue;
    placed.push({
      ...c,
      boxX: chosen.bx,
      boxY: chosen.by,
      boxW: w,
      boxH: h,
      tx: viewBox.x + chosen.tx / pxPerUnit,
      ty: viewBox.y + chosen.ty / pxPerUnit
    });
  }
  return placed;
}

function roundM(val: number): number {
  return Math.round(val * 100) / 100;
}

export const PlanTriageOverlayEditor: React.FC<PlanTriageOverlayEditorProps> = ({
  pdfBytes,
  pageNumber,
  intent,
  activeBodyIndex,
  onSelectBodyIndex,
  onUpdateIntent,
  onSwitchCandidate,
  onIgnoreRegion,
  envelopeAccepted,
  onAcceptEnvelope,
  selectedEdgeIdx,
  onSelectEdgeIdx
}) => {
  const [tool, setTool] = useState<OverlayEditTool>('select');
  const [newSkelType, setNewSkelType] = useState<TriageSkeletonType>('ridge');
  const [newOpeningType, setNewOpeningType] = useState<'skylight' | 'penetration'>('skylight');
  const [showPdfLayer, setShowPdfLayer] = useState(true);
  const [pdfOpacity, setPdfOpacity] = useState(0.72);
  const [fitMode, setFitMode] = useState<'roof' | 'sheet'>('roof');
  const [zoomMult, setZoomMult] = useState(1);
  const [pendingSkelStart, setPendingSkelStart] = useState<TriagePoint2D | null>(null);
  const [hoverSheetMm, setHoverSheetMm] = useState<TriagePoint2D | null>(null);
  const [draggingVertexIdx, setDraggingVertexIdx] = useState<number | null>(null);
  const [ignoreDragStartDisp, setIgnoreDragStartDisp] = useState<{ x: number; y: number } | null>(null);
  const [ignoreDragCurrDisp, setIgnoreDragCurrDisp] = useState<{ x: number; y: number } | null>(null);
  const [pageMeta, setPageMeta] = useState<{ widthMm: number; heightMm: number } | null>(null);
  const hasAutoScrolledRef = useRef(false);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 800, h: 460 });
  const [scaleCheckEdgeIdx, setScaleCheckEdgeIdx] = useState<number | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const sync = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 20 && rect.height > 20) {
        setViewportSize((prev) =>
          Math.abs(prev.w - Math.round(rect.width)) > 1 ||
          Math.abs(prev.h - Math.round(rect.height)) > 1
            ? { w: Math.round(rect.width), h: Math.round(rect.height) }
            : prev
        );
      }
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const body: EnvelopeIntentBody | null =
    intent.bodies[activeBodyIndex] ?? intent.bodies[0] ?? null;

  const isEnvelopeConfirmed =
    envelopeAccepted ??
    Boolean(
      body &&
        body.outline.length >= 3 &&
        intent.confidenceTier !== 'blocked' &&
        intent.confidenceTier !== 'low'
    );

  const canEditSkeleton = Boolean(body && body.outline.length >= 3 && isEnvelopeConfirmed);

  // Auto-switch to sheet view when uncertain/blocked so user sees all candidates & notes panels
  useEffect(() => {
    if (
      intent.confidenceTier === 'blocked' ||
      intent.confidenceTier === 'low' ||
      !body ||
      body.outline.length < 3
    ) {
      setFitMode('sheet');
    } else {
      setFitMode('roof');
    }
    setZoomMult(1);
  }, [intent.selectedPage, intent.confidenceTier, body?.id]);

  // If envelope becomes unconfirmed while skeleton tool was selected, exit skeleton mode
  useEffect(() => {
    if (!canEditSkeleton && tool === 'skeleton') {
      setTool('select');
      setPendingSkelStart(null);
    }
  }, [canEditSkeleton, tool]);

  // On short landscape phones bring the plan viewport into view once it is ready,
  // so the drawing is the first thing the owner sees.
  useEffect(() => {
    if (hasAutoScrolledRef.current || !body || body.outline.length < 3) return;
    if (window.innerHeight > 520) return;
    hasAutoScrolledRef.current = true;
    const timer = window.setTimeout(() => {
      viewportRef.current?.scrollIntoView({ block: 'center' });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [body]);

  const origin = body?.sourceOriginMm ?? null;
  const pageWidthMm = origin?.pageWidthMm ?? pageMeta?.widthMm ?? 420;
  const pageHeightMm = origin?.pageHeightMm ?? pageMeta?.heightMm ?? 297;
  const mmPerMetre = origin?.mmPerMetre ?? 10;
  const originMinX = origin?.minX ?? 40;
  const originMinY = origin?.minY ?? 80;

  // Render active PDF page onto canvas backdrop
  useEffect(() => {
    let cancelled = false;
    let renderTask: { cancel?: () => void } | null = null;

    const renderPage = async () => {
      if (!pdfBytes || !canvasRef.current) return;
      try {
        const doc = await pdfjsLib.getDocument({
          data: new Uint8Array(pdfBytes),
          verbosity: 0,
          useWorkerFetch: false
        }).promise;
        if (cancelled) return;
        const safePage = Math.max(1, Math.min(doc.numPages, pageNumber));
        const page = await doc.getPage(safePage);
        if (cancelled) return;

        const baseVp = page.getViewport({ scale: 1 });
        const MM_PER_PT = 25.4 / 72;
        setPageMeta({
          widthMm: baseVp.width * MM_PER_PT,
          heightMm: baseVp.height * MM_PER_PT
        });

        const targetWidthPx = 1500;
        const scale = Math.max(1.2, Math.min(3, targetWidthPx / Math.max(1, baseVp.width)));
        const viewport = page.getViewport({ scale });

        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const task = page.render({ canvas, canvasContext: ctx, viewport });
        renderTask = task;
        await task.promise;
      } catch {
        // Ignore cancelled renders on rapid page switches
      }
    };

    renderPage();
    return () => {
      cancelled = true;
      renderTask?.cancel?.();
    };
  }, [pdfBytes, pageNumber]);

  const toDisplayMm = (ptM: TriagePoint2D): { x: number; y: number } => {
    const xMm = originMinX + ptM.x * mmPerMetre;
    const yMm = originMinY + ptM.y * mmPerMetre;
    return { x: xMm, y: pageHeightMm - yMm };
  };

  const candToDisplayMm = (
    cand: EnvelopeIntentCandidateOutline,
    ptM: TriagePoint2D
  ): { x: number; y: number } => {
    const cOrig = cand.sourceOriginMm;
    const ox = cOrig?.minX ?? originMinX;
    const oy = cOrig?.minY ?? originMinY;
    const mpm = cOrig?.mmPerMetre ?? mmPerMetre;
    const ph = cOrig?.pageHeightMm ?? pageHeightMm;
    return { x: ox + ptM.x * mpm, y: ph - (oy + ptM.y * mpm) };
  };

  const toMetresFromDisplayMm = (dispX: number, dispY: number): TriagePoint2D => {
    const yPdfMm = pageHeightMm - dispY;
    return {
      x: roundM((dispX - originMinX) / mmPerMetre),
      y: roundM((yPdfMm - originMinY) / mmPerMetre)
    };
  };

  const viewBox = useMemo(() => {
    const vw = Math.max(1, viewportSize.w);
    const vh = Math.max(1, viewportSize.h);
    const fitRectToViewport = (
      minX: number,
      maxX: number,
      minY: number,
      maxY: number
    ) => {
      const spanW = Math.max(25, maxX - minX);
      const spanH = Math.max(25, maxY - minY);
      const pad = Math.max(spanW, spanH) * 0.1;
      const scale = Math.min(vw / (spanW + pad * 2), vh / (spanH + pad * 2)) * zoomMult;
      const safeScale = Math.max(0.001, scale);
      const w = vw / safeScale;
      const h = vh / safeScale;
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      return { x: cx - w / 2, y: cy - h / 2, w, h };
    };
    if (fitMode === 'sheet' || !body || body.outline.length === 0) {
      return fitRectToViewport(0, pageWidthMm, 0, pageHeightMm);
    }
    const pts = body.outline.map((p) => ({
      x: originMinX + p.x * mmPerMetre,
      y: pageHeightMm - (originMinY + p.y * mmPerMetre)
    }));
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    return fitRectToViewport(Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys));
  }, [fitMode, zoomMult, body, originMinX, originMinY, mmPerMetre, pageWidthMm, pageHeightMm, viewportSize]);

  const pxPerMm = Math.max(0.0001, viewportSize.w / Math.max(1, viewBox.w));
  const svgPerPx = 1 / pxPerMm;
  const visibleWidthM = viewBox.w / Math.max(0.001, mmPerMetre);
  const visibleHeightM = viewBox.h / Math.max(0.001, mmPerMetre);
  const sheetScaleLabel = intent.scale ?? `1:${Math.round(1000 / Math.max(0.001, mmPerMetre))}`;
  const screenMmPerM = (viewportSize.w / Math.max(0.001, visibleWidthM)) * MM_PER_CSS_PX;
  const fittedScaleDenom = Math.max(1, Math.round(1000 / Math.max(0.001, screenMmPerM)));
  const scaleCheckOptions = useMemo(() => {
    if (!body || body.outline.length < 3) return [] as { idx: number; label: string; lengthM: number; type: TriageEdgeType }[];
    return body.outline.map((pt, idx) => {
      const next = body.outline[(idx + 1) % body.outline.length];
      const edgeMeta = body.edges[idx];
      return {
        idx,
        type: edgeMeta?.type ?? 'unclassified',
        lengthM: Math.hypot(next.x - pt.x, next.y - pt.y),
        label: `${EDGE_LABELS_SHORT[edgeMeta?.type ?? 'unclassified']} ${Math.hypot(next.x - pt.x, next.y - pt.y).toFixed(2)} m`
      };
    });
  }, [body]);
  const autoCheckEdge = useMemo(() => {
    const eaves = scaleCheckOptions.filter((e) => e.type === 'eave');
    const pool = eaves.length > 0 ? eaves : scaleCheckOptions;
    return [...pool].sort((a, b) => b.lengthM - a.lengthM)[0] ?? null;
  }, [scaleCheckOptions]);
  const checkEdge =
    scaleCheckEdgeIdx !== null
      ? scaleCheckOptions.find((e) => e.idx === scaleCheckEdgeIdx) ?? autoCheckEdge
      : autoCheckEdge;
  const scaleCheckOnScreenPx = checkEdge
    ? (checkEdge.lengthM / Math.max(0.001, visibleWidthM)) * viewportSize.w
    : 0;

  const getPointerDisplayMm = (
    e: React.PointerEvent<SVGSVGElement>
  ): { x: number; y: number } | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    return {
      x: viewBox.x + nx * viewBox.w,
      y: viewBox.y + ny * viewBox.h
    };
  };

  const snapPointMetres = (rawM: TriagePoint2D): TriagePoint2D => {
    if (!body) return rawM;
    const snapRadiusM = 0.35;
    const candidates: TriagePoint2D[] = [...body.outline];
    for (let i = 0; i < body.outline.length; i++) {
      const a = body.outline[i];
      const b = body.outline[(i + 1) % body.outline.length];
      candidates.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    }
    for (const s of body.skeleton) {
      candidates.push(s.from, s.to);
    }
    for (const c of candidates) {
      if (Math.hypot(c.x - rawM.x, c.y - rawM.y) <= snapRadiusM) {
        return { x: roundM(c.x), y: roundM(c.y) };
      }
    }
    return { x: Math.round(rawM.x * 20) / 20, y: Math.round(rawM.y * 20) / 20 };
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (tool === 'ignore' && onIgnoreRegion) {
      const ptDisp = getPointerDisplayMm(e);
      if (!ptDisp) return;
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
      setIgnoreDragStartDisp(ptDisp);
      setIgnoreDragCurrDisp(ptDisp);
    }
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const ptDisp = getPointerDisplayMm(e);
    if (!ptDisp) return;
    setHoverSheetMm(ptDisp);

    if (tool === 'ignore' && ignoreDragStartDisp) {
      setIgnoreDragCurrDisp(ptDisp);
      return;
    }

    if (draggingVertexIdx !== null && body) {
      const snapped = snapPointMetres(toMetresFromDisplayMm(ptDisp.x, ptDisp.y));
      onUpdateIntent((prev) => ({
        ...prev,
        bodies: prev.bodies.map((b, bIdx) => {
          if (bIdx !== activeBodyIndex) return b;
          const nextOutline = b.outline.map((v, vIdx) =>
            vIdx === draggingVertexIdx ? snapped : v
          );
          return { ...b, outline: nextOutline };
        })
      }));
    }
  };

  const handleSvgPointerUp = () => {
    if (draggingVertexIdx !== null) {
      setDraggingVertexIdx(null);
    }
    if (tool === 'ignore' && ignoreDragStartDisp && ignoreDragCurrDisp && onIgnoreRegion) {
      const minX = Math.min(ignoreDragStartDisp.x, ignoreDragCurrDisp.x);
      const maxX = Math.max(ignoreDragStartDisp.x, ignoreDragCurrDisp.x);
      const minY = pageHeightMm - Math.max(ignoreDragStartDisp.y, ignoreDragCurrDisp.y);
      const maxY = pageHeightMm - Math.min(ignoreDragStartDisp.y, ignoreDragCurrDisp.y);
      setIgnoreDragStartDisp(null);
      setIgnoreDragCurrDisp(null);
      if (maxX - minX >= 6 && maxY - minY >= 6) {
        onIgnoreRegion({ minX, minY, maxX, maxY });
        setTool('select');
      }
      return;
    }
    setIgnoreDragStartDisp(null);
    setIgnoreDragCurrDisp(null);
  };

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!body || tool === 'ignore') return;
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const disp = {
      x: viewBox.x + ((e.clientX - rect.left) / rect.width) * viewBox.w,
      y: viewBox.y + ((e.clientY - rect.top) / rect.height) * viewBox.h
    };
    const ptM = toMetresFromDisplayMm(disp.x, disp.y);

    if (tool === 'skeleton') {
      if (!canEditSkeleton) return;
      const snapped = snapPointMetres(ptM);
      if (!pendingSkelStart) {
        setPendingSkelStart(snapped);
      } else {
        if (Math.hypot(snapped.x - pendingSkelStart.x, snapped.y - pendingSkelStart.y) >= 0.25) {
          onUpdateIntent((prev) => ({
            ...prev,
            bodies: prev.bodies.map((b, bIdx) =>
              bIdx === activeBodyIndex
                ? {
                    ...b,
                    skeleton: [
                      ...b.skeleton,
                      {
                        type: newSkelType,
                        from: pendingSkelStart,
                        to: snapped,
                        confidence: 1,
                        source: 'labeled'
                      }
                    ]
                  }
                : b
            )
          }));
        }
        setPendingSkelStart(null);
      }
    } else if (tool === 'opening') {
      const newOpening: EnvelopeIntentOpening = {
        type: newOpeningType,
        center: { x: roundM(ptM.x), y: roundM(ptM.y) },
        widthM: newOpeningType === 'skylight' ? 1.2 : 0.6,
        depthM: newOpeningType === 'skylight' ? 0.8 : 0.6,
        label: newOpeningType === 'skylight' ? 'Skylight (user)' : 'Penetration (user)',
        confidence: 1
      };
      onUpdateIntent((prev) => ({
        ...prev,
        openings: [...prev.openings, newOpening]
      }));
      setTool('select');
    }
  };

  const handleEdgeClick = (e: React.MouseEvent, edgeIdx: number) => {
    e.stopPropagation();
    if (!body || tool === 'ignore') return;
    onSelectEdgeIdx(edgeIdx);
    if (tool === 'edge') {
      const currentType = body.edges[edgeIdx]?.type ?? 'unclassified';
      const nextType = EDGE_CYCLE[(EDGE_CYCLE.indexOf(currentType) + 1) % EDGE_CYCLE.length];
      onUpdateIntent((prev) => ({
        ...prev,
        bodies: prev.bodies.map((b, bIdx) => {
          if (bIdx !== activeBodyIndex) return b;
          const nextEdges = b.edges.map((ed, idx) =>
            idx === edgeIdx
              ? {
                  type: nextType,
                  ...(nextType === 'eave'
                    ? { eaveHeightM: ed.eaveHeightM ?? prev.eaveHeightM ?? 2.7 }
                    : {})
                }
              : ed
          );
          return { ...b, edges: nextEdges };
        })
      }));
    }
  };

  const handleDeleteSkeleton = (e: React.MouseEvent, skelIdx: number) => {
    e.stopPropagation();
    if (!canEditSkeleton) return;
    onUpdateIntent((prev) => ({
      ...prev,
      bodies: prev.bodies.map((b, bIdx) =>
        bIdx === activeBodyIndex
          ? { ...b, skeleton: b.skeleton.filter((_, idx) => idx !== skelIdx) }
          : b
      )
    }));
  };

  const handleDeleteOpening = (e: React.MouseEvent, openIdx: number) => {
    e.stopPropagation();
    onUpdateIntent((prev) => ({
      ...prev,
      openings: prev.openings.filter((_, idx) => idx !== openIdx)
    }));
  };

  const canvasStyle = useMemo<React.CSSProperties>(() => {
    const pxPerUnit = viewportSize.w / Math.max(1, viewBox.w);
    return {
      position: 'absolute',
      left: -viewBox.x * pxPerUnit,
      top: -viewBox.y * pxPerUnit,
      width: pageWidthMm * pxPerUnit,
      height: pageHeightMm * pxPerUnit,
      maxWidth: 'none',
      opacity: showPdfLayer ? pdfOpacity : 0
    };
  }, [pageWidthMm, pageHeightMm, viewBox, viewportSize, showPdfLayer, pdfOpacity]);

  const strokeScale = Math.max(0.2, viewBox.w / 180);
  const labelFont = (px: number) => px * svgPerPx;

  const labelCandidates = useMemo<LabelCandidate[]>(() => {
    const out: LabelCandidate[] = [];
    if (!body || body.outline.length < 3) return out;
    body.outline.forEach((pt, idx) => {
      const next = body.outline[(idx + 1) % body.outline.length];
      const a = toDisplayMm(pt);
      const b = toDisplayMm(next);
      const edgeType = body.edges[idx]?.type ?? 'unclassified';
      const lenM = Math.hypot(next.x - pt.x, next.y - pt.y);
      const isEave = edgeType === 'eave';
      out.push({
        id: `edge-${idx}`,
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        text: `${EDGE_LABELS_SHORT[edgeType].toUpperCase()} ${lenM.toFixed(2)} m`,
        color: EDGE_COLORS[edgeType],
        px: isEave ? 12 : 11,
        priority: isEave ? 4 : 2,
        weight: 700
      });
    });
    body.skeleton.forEach((s, idx) => {
      const a = toDisplayMm(s.from);
      const b = toDisplayMm(s.to);
      out.push({
        id: `skel-${idx}`,
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        text: s.type.toUpperCase(),
        color: SKEL_COLORS[s.type],
        px: 12,
        priority: 6,
        weight: 800
      });
    });
    if (activeBodyIndex === 0) {
      intent.openings.forEach((op, idx) => {
        const c = toDisplayMm(op.center);
        out.push({
          id: `op-${idx}`,
          x: c.x,
          y: c.y,
          text: op.type === 'skylight' ? 'SKY' : 'PEN',
          color: op.type === 'skylight' ? '#0369a1' : '#be123c',
          px: 11,
          priority: 1,
          weight: 700
        });
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body, intent.openings, activeBodyIndex, mmPerMetre, pageHeightMm, originMinX, originMinY]);

  const placedLabels = useMemo(
    () => layoutLabels(labelCandidates, viewBox, viewportSize),
    [labelCandidates, viewBox, viewportSize]
  );

  const nonPrimaryCandidates = useMemo(
    () => (intent.candidateOutlines ?? []).filter((c) => !c.isPrimary),
    [intent.candidateOutlines]
  );

  return (
    <div className="flex flex-col border border-line bg-surface rounded-lg overflow-hidden">
      {/* CAD Toolbar */}
      <div className="px-3 py-2 border-b border-line bg-surface flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setTool('select');
              setPendingSkelStart(null);
            }}
            className={`min-h-11 md:min-h-8 px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              tool === 'select'
                ? 'bg-cobalt text-white'
                : 'border border-line bg-surface text-ink hover:bg-raised'
            }`}
          >
            <MousePointer className="w-3 h-3" />
            <span className="hidden md:inline">Select / Pick</span><span className="md:hidden">Select</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTool('edge');
              setPendingSkelStart(null);
            }}
            className={`min-h-11 md:min-h-8 px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              tool === 'edge'
                ? 'bg-cobalt text-white'
                : 'border border-line bg-surface text-ink hover:bg-raised'
            }`}
          >
            <Scissors className="w-3 h-3" />
            <span className="hidden md:inline">Cycle Edge</span><span className="md:hidden">Edge</span>
          </button>
          <button
            type="button"
            disabled={!canEditSkeleton}
            title={
              canEditSkeleton
                ? 'Draw ridge, hip, or valley lines'
                : 'Pick or accept the roof envelope before editing ridges, hips, or valleys'
            }
            onClick={() => {
              if (!canEditSkeleton) return;
              setTool('skeleton');
              setPendingSkelStart(null);
            }}
            className={`min-h-11 md:min-h-8 px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              !canEditSkeleton
                ? 'border border-line bg-sunken text-muted cursor-not-allowed'
                : tool === 'skeleton'
                  ? 'bg-cobalt text-white cursor-pointer'
                  : 'border border-line bg-surface text-ink hover:bg-raised cursor-pointer'
            }`}
          >
            {canEditSkeleton ? <Plus className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
            <span className="hidden md:inline">Draw Line</span><span className="md:hidden">Line</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTool('opening');
              setPendingSkelStart(null);
            }}
            className={`min-h-11 md:min-h-8 px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              tool === 'opening'
                ? 'bg-cobalt text-white'
                : 'border border-line bg-surface text-ink hover:bg-raised'
            }`}
          >
            <Scan className="w-3 h-3" />
            <span className="hidden md:inline">Add Opening</span><span className="md:hidden">Opening</span>
          </button>
          {onIgnoreRegion && (
            <button
              type="button"
              onClick={() => {
                setTool((prev) => (prev === 'ignore' ? 'select' : 'ignore'));
                setPendingSkelStart(null);
                setFitMode('sheet');
              }}
              title="Drag a box over a notes panel or legend to exclude it from extraction"
              className={`min-h-11 md:min-h-8 px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                tool === 'ignore'
                  ? 'bg-danger text-white'
                  : 'border border-line bg-surface text-ink hover:bg-raised'
              }`}
            >
              <Ban className="w-3 h-3" />
              <span className="hidden md:inline">Ignore Notes</span><span className="md:hidden">Ignore</span>
            </button>
          )}
        </div>

        {/* Layer & Zoom Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowPdfLayer((v) => !v)}
            title={showPdfLayer ? 'Hide PDF sheet backdrop' : 'Show PDF sheet backdrop'}
            className={`min-h-11 md:min-h-8 px-2 py-1 rounded-md border text-xs font-medium flex items-center gap-1 cursor-pointer transition-colors ${
              showPdfLayer
                ? 'border-line-strong bg-raised text-ink'
                : 'border-line bg-surface text-muted'
            }`}
          >
            {showPdfLayer ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
            <span>Sheet</span>
          </button>
          {showPdfLayer && (
            <input
              type="range"
              min={0.2}
              max={1}
              step={0.08}
              value={pdfOpacity}
              onChange={(e) => setPdfOpacity(Number(e.target.value))}
              aria-label="PDF backdrop opacity"
              className="w-14 accent-cobalt cursor-pointer"
            />
          )}
          <button
            type="button"
            onClick={() => {
              setFitMode((m) => (m === 'roof' ? 'sheet' : 'roof'));
              setZoomMult(1);
            }}
            className="min-h-11 md:min-h-8 px-2 py-1 rounded-md border border-line bg-surface hover:bg-raised text-xs font-mono text-ink flex items-center gap-1 cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" />
            <span className="hidden md:inline">{fitMode === 'roof' ? 'Fit sheet' : 'Fit roof'}</span><span className="md:hidden">{fitMode === 'roof' ? 'Fit' : 'Roof'}</span>
          </button>
          <button
            type="button"
            onClick={() => setZoomMult((z) => Math.min(4, +(z * 1.25).toFixed(2)))}
            aria-label="Zoom in"
            className="inline-flex h-11 w-11 md:h-8 md:w-8 items-center justify-center rounded-md border border-line bg-surface hover:bg-raised text-ink cursor-pointer"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoomMult((z) => Math.max(0.6, +(z / 1.25).toFixed(2)))}
            aria-label="Zoom out"
            className="inline-flex h-11 w-11 md:h-8 md:w-8 items-center justify-center rounded-md border border-line bg-surface hover:bg-raised text-ink cursor-pointer"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Sub-mode Contextual Options & Envelope Acceptance Gate */}
      {(tool === 'skeleton' ||
        tool === 'opening' ||
        tool === 'ignore' ||
        !canEditSkeleton ||
        intent.bodies.length > 1 ||
        (intent.candidateOutlines && intent.candidateOutlines.length > 1)) && (
        <div className="px-3 py-1.5 border-b border-line bg-sunken/60 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-2">
          {tool === 'ignore' && (
            <div className="flex items-center gap-1.5 text-danger font-medium">
              <Ban className="w-3.5 h-3.5 shrink-0" />
              <span>Drag a rectangle around a notes box or title clutter to ignore it and re-extract.</span>
            </div>
          )}

          {tool !== 'ignore' && !canEditSkeleton && body && (
            <div className="flex items-center gap-2 text-warning">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Pick/accept envelope before editing ridge, hip, or valley lines</span>
              {onAcceptEnvelope && (
                <button
                  type="button"
                  onClick={onAcceptEnvelope}
                  className="min-h-11 md:min-h-8 px-2 py-0.5 rounded-md bg-cobalt hover:bg-cobalt-hover text-white font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Accept Envelope</span>
                </button>
              )}
            </div>
          )}

          {tool === 'skeleton' && canEditSkeleton && (
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400">Line type:</span>
              {(['ridge', 'hip', 'valley'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setNewSkelType(t)}
                  className={`px-2 py-0.5 rounded border font-mono uppercase cursor-pointer ${
                    newSkelType === t
                      ? 'bg-cobalt text-white border-cobalt'
                      : 'bg-surface border-line text-ink-2'
                  }`}
                >
                  {t}
                </button>
              ))}
              <span className="text-slate-400 ml-1">
                {pendingSkelStart
                  ? 'Click end point to complete line'
                  : 'Click start point on plan'}
              </span>
            </div>
          )}

          {tool === 'opening' && (
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400">Opening kind:</span>
              {(['skylight', 'penetration'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setNewOpeningType(t)}
                  className={`px-2 py-0.5 rounded border font-mono uppercase cursor-pointer ${
                    newOpeningType === t
                      ? 'bg-cobalt text-white border-cobalt'
                      : 'bg-surface border-line text-ink-2'
                  }`}
                >
                  {t}
                </button>
              ))}
              <span className="text-slate-400 ml-1">Click inside roof body to place</span>
            </div>
          )}

          {/* Body / Candidate Switcher */}
          <div className="flex flex-wrap items-center gap-1.5 ml-auto">
            {intent.bodies.length > 1 &&
              intent.bodies.map((b, idx) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => onSelectBodyIndex(idx)}
                  className={`px-2 py-0.5 rounded border font-mono text-[10px] cursor-pointer ${
                    activeBodyIndex === idx
                      ? 'bg-cobalt-tint border-cobalt text-cobalt'
                      : 'bg-surface border-line text-ink-2'
                  }`}
                >
                  {b.label || b.id}
                </button>
              ))}
            {onSwitchCandidate &&
              intent.candidateOutlines &&
              intent.candidateOutlines.length > 1 && (
                <select
                  aria-label="Switch candidate roof loop"
                  value={
                    intent.candidateOutlines.find((c) => c.isPrimary)?.id ??
                    intent.candidateOutlines[0].id
                  }
                  onChange={(e) => onSwitchCandidate(e.target.value)}
                  className="min-h-11 md:min-h-8 px-2 py-0.5 rounded-md bg-surface border border-line text-ink font-mono text-[11px] cursor-pointer max-w-[220px]"
                >
                  {intent.candidateOutlines.map((c, idx) => (
                    <option key={c.id} value={c.id}>
                      #{idx + 1} · {c.label} · {c.areaM2.toFixed(1)} m² (
                      {Math.round(c.score * 100)}pt)
                    </option>
                  ))}
                </select>
              )}
          </div>
        </div>
      )}

      {/* Interactive Viewport (PDF Canvas + Calibrated SVG Overlay) */}
      <div
        ref={viewportRef}
        data-testid="plan-triage-viewport"
        className="relative w-full bg-white overflow-hidden select-none h-[min(38vh,620px)] min-h-[200px] md:h-[min(46vh,430px)] md:min-h-[300px]"
      >
        <canvas
          ref={canvasRef}
          className="pointer-events-none transition-opacity duration-150"
          style={canvasStyle}
        />

        <svg
          ref={svgRef}
          viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
          preserveAspectRatio="none"
          className={`absolute inset-0 w-full h-full ${
            tool === 'select' ? 'cursor-default' : 'cursor-crosshair'
          }`}
          onPointerDown={handleSvgPointerDown}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerLeave={handleSvgPointerUp}
          onClick={handleSvgClick}
        >
          {/* User-Ignored Regions Overlay */}
          {(intent.ignoredRegionsMm ?? []).map((ir, idx) => (
            <rect
              key={`ignored-${idx}`}
              x={ir.minX}
              y={pageHeightMm - ir.maxY}
              width={Math.max(1, ir.maxX - ir.minX)}
              height={Math.max(1, ir.maxY - ir.minY)}
              fill="rgba(244, 63, 94, 0.14)"
              stroke="#f43f5e"
              strokeWidth={0.8 * strokeScale}
              strokeDasharray={`${2 * strokeScale} ${1.5 * strokeScale}`}
              className="pointer-events-none"
            />
          ))}

          {/* Non-Primary Candidate Outlines (Selectable Dashed Polygons) */}
          {nonPrimaryCandidates.map((cand, idx) => {
            const dispPts = cand.outline.map((pt) => candToDisplayMm(cand, pt));
            if (dispPts.length < 3) return null;
            const xs = dispPts.map((p) => p.x);
            const ys = dispPts.map((p) => p.y);
            const labelX = (Math.min(...xs) + Math.max(...xs)) / 2;
            const labelY = Math.min(...ys) + 4.5 * strokeScale;
            const isNotes = Boolean(cand.rubric?.isNotesLike);
            const isSec = Boolean(cand.isSelectedSecondary);
            const strokeColor = isNotes ? '#64748b' : isSec ? '#2dd4bf' : '#fbbf24';
            const fillColor = isNotes
              ? 'rgba(100, 116, 139, 0.08)'
              : isSec
                ? 'rgba(45, 212, 191, 0.12)'
                : 'rgba(251, 191, 36, 0.08)';
            const rankNum =
              (intent.candidateOutlines?.findIndex((c) => c.id === cand.id) ?? idx) + 1;

            return (
              <g
                key={`cand-overlay-${cand.id}`}
                onClick={(ev) => {
                  if (tool === 'select' && onSwitchCandidate && !isNotes) {
                    ev.stopPropagation();
                    onSwitchCandidate(cand.id);
                  }
                }}
                className={tool === 'select' && !isNotes && onSwitchCandidate ? 'cursor-pointer' : ''}
              >
                <polygon
                  points={dispPts.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill={fillColor}
                  stroke={strokeColor}
                  strokeWidth={(isSec ? 1.15 : 0.9) * strokeScale}
                  strokeDasharray={`${2.4 * strokeScale} ${1.6 * strokeScale}`}
                />
                <text
                  x={labelX}
                  y={labelY}
                  textAnchor="middle"
                  fontSize={labelFont(11)}
                  fontFamily="monospace"
                  fontWeight={700}
                  fill={isNotes ? '#475569' : strokeColor}
                  stroke="#ffffff"
                  strokeWidth={labelFont(3)}
                  paintOrder="stroke"
                >
                  {isNotes
                    ? `#${rankNum} Notes (${cand.areaM2.toFixed(0)} m²)`
                    : isSec
                      ? `#${rankNum} Sec (${cand.areaM2.toFixed(1)} m²)`
                      : `#${rankNum} · ${cand.areaM2.toFixed(1)} m² (Click to pick)`}
                </text>
              </g>
            );
          })}

          {body && body.outline.length >= 3 && (
            <>
              {/* Outer Fill */}
              <polygon
                points={body.outline
                  .map((p) => {
                    const d = toDisplayMm(p);
                    return `${d.x},${d.y}`;
                  })
                  .join(' ')}
                fill="rgba(56, 189, 248, 0.14)"
                stroke="none"
              />

              {/* Courtyard Holes */}
              {body.holes.map((ring, hIdx) => (
                <polygon
                  key={`hole-${hIdx}`}
                  points={ring
                    .map((p) => {
                      const d = toDisplayMm(p);
                      return `${d.x},${d.y}`;
                    })
                    .join(' ')}
                  fill="rgba(244, 63, 94, 0.28)"
                  stroke="#fb7185"
                  strokeWidth={0.9 * strokeScale}
                  strokeDasharray={`${2 * strokeScale} ${1.2 * strokeScale}`}
                />
              ))}

              {/* Perimeter Edges */}
              {body.outline.map((pt, idx) => {
                const next = body.outline[(idx + 1) % body.outline.length];
                const a = toDisplayMm(pt);
                const b = toDisplayMm(next);
                const edgeMeta = body.edges[idx];
                const edgeType: TriageEdgeType = edgeMeta?.type ?? 'unclassified';
                const isSelected = selectedEdgeIdx === idx;
                const midX = (a.x + b.x) / 2;
                const midY = (a.y + b.y) / 2;
                const edgeLenM = Math.hypot(next.x - pt.x, next.y - pt.y);

                return (
                  <g
                    key={`edge-${idx}`}
                    onClick={(ev) => handleEdgeClick(ev, idx)}
                    className={tool === 'ignore' ? 'pointer-events-none' : 'cursor-pointer'}
                  >
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke="transparent"
                      strokeWidth={4.5 * strokeScale}
                    />
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={EDGE_COLORS[edgeType]}
                      strokeWidth={(isSelected ? 2.1 : 1.35) * strokeScale}
                      strokeLinecap="round"
                    />
                    {/* Edge label is drawn by the collision-aware label layer. */}
                    <title>{`${EDGE_LABELS_SHORT[edgeType]} ${edgeLenM.toFixed(2)} m`}</title>
                  </g>
                );
              })}

              {/* Skeleton Lines (Ridge / Hip / Valley) */}
              {body.skeleton.map((s, idx) => {
                const a = toDisplayMm(s.from);
                const b = toDisplayMm(s.to);
                const mx = (a.x + b.x) / 2;
                const my = (a.y + b.y) / 2;
                return (
                  <g key={`skel-${idx}`} className="group">
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={SKEL_COLORS[s.type]}
                      strokeWidth={1.3 * strokeScale}
                      strokeDasharray={`${2.6 * strokeScale} ${1.5 * strokeScale}`}
                    />
                    {/* Skeleton label is drawn by the collision-aware label layer. */}
                    <title>{s.type.toUpperCase()}</title>
                    {tool === 'select' && canEditSkeleton && (
                      <g
                        onClick={(ev) => handleDeleteSkeleton(ev, idx)}
                        className="cursor-pointer opacity-75 hover:opacity-100"
                      >
                        <circle
                          cx={mx + 6 * strokeScale}
                          cy={my - 2.2 * strokeScale}
                          r={2.2 * strokeScale}
                          fill="#991b1b"
                          stroke="#fecaca"
                          strokeWidth={0.4 * strokeScale}
                        />
                        <text
                          x={mx + 6 * strokeScale}
                          y={my - 1.3 * strokeScale}
                          textAnchor="middle"
                          fontSize={2.6 * strokeScale}
                          fill="#ffffff"
                          fontWeight={700}
                        >
                          ×
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Openings (Skylights & Penetrations) */}
              {activeBodyIndex === 0 &&
                intent.openings.map((op, idx) => {
                  const c = toDisplayMm(op.center);
                  const wMm = (op.widthM ?? (op.type === 'skylight' ? 1.2 : 0.6)) * mmPerMetre;
                  const hMm = (op.depthM ?? (op.type === 'skylight' ? 0.8 : 0.6)) * mmPerMetre;
                  const color = op.type === 'skylight' ? '#38bdf8' : '#f43f5e';
                  return (
                    <g key={`op-${idx}`}>
                      <rect
                        x={c.x - wMm / 2}
                        y={c.y - hMm / 2}
                        width={Math.max(wMm, 3 * strokeScale)}
                        height={Math.max(hMm, 3 * strokeScale)}
                        fill={
                          op.type === 'skylight'
                            ? 'rgba(56,189,248,0.28)'
                            : 'rgba(244,63,94,0.28)'
                        }
                        stroke={color}
                        strokeWidth={0.9 * strokeScale}
                      />
                      {/* Opening label is drawn by the collision-aware label layer. */}
                      {tool === 'select' && (
                        <g
                          onClick={(ev) => handleDeleteOpening(ev, idx)}
                          className="cursor-pointer"
                        >
                          <circle
                            cx={c.x + wMm / 2 + 1.8 * strokeScale}
                            cy={c.y - hMm / 2}
                            r={2 * strokeScale}
                            fill="#991b1b"
                            stroke="#fecaca"
                            strokeWidth={0.4 * strokeScale}
                          />
                          <text
                            x={c.x + wMm / 2 + 1.8 * strokeScale}
                            y={c.y - hMm / 2 + 0.8 * strokeScale}
                            textAnchor="middle"
                            fontSize={2.4 * strokeScale}
                            fill="#ffffff"
                            fontWeight={700}
                          >
                            ×
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}

              {/* Pending Skeleton Line Rubberband */}
              {tool === 'skeleton' && pendingSkelStart && hoverSheetMm && (
                <line
                  x1={toDisplayMm(pendingSkelStart).x}
                  y1={toDisplayMm(pendingSkelStart).y}
                  x2={hoverSheetMm.x}
                  y2={hoverSheetMm.y}
                  stroke={SKEL_COLORS[newSkelType]}
                  strokeWidth={1.1 * strokeScale}
                  strokeDasharray={`${1.8 * strokeScale} ${1.2 * strokeScale}`}
                />
              )}

              {/* Draggable Vertex Handles */}
              {tool === 'select' &&
                body.outline.map((pt, idx) => {
                  const d = toDisplayMm(pt);
                  return (
                    <circle
                      key={`vtx-${idx}`}
                      cx={d.x}
                      cy={d.y}
                      r={(draggingVertexIdx === idx ? 2.5 : 1.9) * strokeScale}
                      fill={draggingVertexIdx === idx ? '#38bdf8' : '#0f172a'}
                      stroke="#38bdf8"
                      strokeWidth={0.75 * strokeScale}
                      className="cursor-move"
                      onPointerDown={(ev) => {
                        ev.stopPropagation();
                        (ev.target as Element).setPointerCapture?.(ev.pointerId);
                        setDraggingVertexIdx(idx);
                      }}
                    />
                  );
                })}
            </>
          )}

          {/* Collision-aware, screen-size-constant labels */}
          {placedLabels.map((label) => (
            <text
              key={`label-${label.id}`}
              x={label.tx}
              y={label.ty}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={labelFont(label.px)}
              fontFamily="monospace"
              fontWeight={label.weight ?? 700}
              fill={label.color}
              stroke="#ffffff"
              strokeWidth={labelFont(3.5)}
              strokeLinejoin="round"
              paintOrder="stroke"
              className="pointer-events-none select-none"
            >
              {label.text}
            </text>
          ))}

          {/* Ignore-Notes Drag Marquee */}
          {tool === 'ignore' && ignoreDragStartDisp && ignoreDragCurrDisp && (
            <rect
              x={Math.min(ignoreDragStartDisp.x, ignoreDragCurrDisp.x)}
              y={Math.min(ignoreDragStartDisp.y, ignoreDragCurrDisp.y)}
              width={Math.abs(ignoreDragCurrDisp.x - ignoreDragStartDisp.x)}
              height={Math.abs(ignoreDragCurrDisp.y - ignoreDragStartDisp.y)}
              fill="rgba(244, 63, 94, 0.22)"
              stroke="#fb7185"
              strokeWidth={1.1 * strokeScale}
              strokeDasharray={`${2 * strokeScale} ${1.2 * strokeScale}`}
            />
          )}

          {/* Empty Geometry Notice inside Viewport */}
          {(!body || body.outline.length < 3) && (
            <text
              x={viewBox.x + viewBox.w / 2}
              y={viewBox.y + viewBox.h / 2}
              textAnchor="middle"
              fontSize={labelFont(14)}
              fontFamily="sans-serif"
              fill="#475569"
            >
              No perimeter loop extracted on this sheet
            </text>
          )}
        </svg>
      </div>

      {/* Scale readout and ruler check — read-only confirmation of the framing */}
      <div
        data-testid="plan-scale-readout"
        className="border-t border-line bg-sunken/60 px-3 py-2.5 grid grid-cols-2 gap-x-3 gap-y-2 text-[11px] sm:grid-cols-4"
      >
        <div>
          <div className="text-muted">Sheet scale</div>
          <div className="font-mono font-semibold tabular-nums text-ink">{sheetScaleLabel}</div>
        </div>
        <div>
          <div className="text-muted">Fit on screen</div>
          <div className="font-mono font-semibold tabular-nums text-ink">≈ 1:{fittedScaleDenom}</div>
        </div>
        <div>
          <div className="text-muted">Visible width</div>
          <div className="font-mono font-semibold tabular-nums text-ink">{visibleWidthM.toFixed(2)} m</div>
        </div>
        <div>
          <div className="text-muted">Visible height</div>
          <div className="font-mono font-semibold tabular-nums text-ink">{visibleHeightM.toFixed(2)} m</div>
        </div>
        <div className="col-span-2 sm:col-span-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line pt-2 text-ink-2">
          <span className="font-semibold text-ink">Scale check</span>
          {scaleCheckOptions.length > 0 ? (
            <>
              <select
                aria-label="Known dimension to check"
                value={checkEdge?.idx ?? ''}
                onChange={(e) =>
                  setScaleCheckEdgeIdx(e.target.value === '' ? null : Number(e.target.value))
                }
                className="min-h-11 md:min-h-8 rounded-md border border-line-strong bg-surface px-2 text-xs text-ink cursor-pointer"
              >
                {scaleCheckOptions.map((edge) => (
                  <option key={edge.idx} value={edge.idx}>
                    {edge.label}
                  </option>
                ))}
              </select>
              {checkEdge && (
                <span className="font-mono tabular-nums">
                  {checkEdge.lengthM.toFixed(2)} m = {(checkEdge.lengthM * mmPerMetre).toFixed(0)} mm on
                  the sheet = {scaleCheckOnScreenPx.toFixed(0)} px (≈{' '}
                  {(scaleCheckOnScreenPx * MM_PER_CSS_PX).toFixed(0)} mm) on screen
                </span>
              )}
            </>
          ) : (
            <span className="text-muted">No traced edge to check yet.</span>
          )}
        </div>
      </div>

      {/* Legend & Quick Hint Strip */}
      <div className="px-3 py-1.5 border-t border-line bg-surface flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-ink-2">
        <div className="flex flex-wrap items-center gap-3">
          {(
            [
              ['Eave', EDGE_COLORS.eave],
              ['Gable', EDGE_COLORS.gable],
              ['Wall', EDGE_COLORS.wall],
              ['Ridge', SKEL_COLORS.ridge],
              ['Hip', SKEL_COLORS.hip],
              ['Valley / Void', SKEL_COLORS.valley]
            ] as const
          ).map(([label, color]) => (
            <span key={label} className="flex items-center gap-1">
              <span className="w-2.5 h-0.5 inline-block" style={{ backgroundColor: color }} /> {label}
            </span>
          ))}
          {nonPrimaryCandidates.length > 0 && (
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-0.5 border-t border-dashed border-warning inline-block" />{' '}
              Alt candidate
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 tabular-nums">
          {body && (
            <span>
              {body.outline.length} corners · {body.holes.length} holes · {body.skeleton.length}{' '}
              lines
            </span>
          )}
          {body && body.skeleton.length > 0 && canEditSkeleton && (
            <button
              type="button"
              onClick={() =>
                onUpdateIntent((prev) => ({
                  ...prev,
                  bodies: prev.bodies.map((b, idx) =>
                    idx === activeBodyIndex ? { ...b, skeleton: [] } : b
                  )
                }))
              }
              className="min-h-11 md:min-h-8 text-danger hover:text-danger/80 flex items-center gap-0.5 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear lines</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
