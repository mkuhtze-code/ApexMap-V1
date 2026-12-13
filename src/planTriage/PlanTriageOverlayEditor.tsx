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

const EDGE_COLORS: Record<TriageEdgeType, string> = {
  eave: '#10b981',
  gable: '#38bdf8',
  wall: '#f59e0b',
  apron: '#a78bfa',
  unclassified: '#94a3b8'
};

const SKEL_COLORS: Record<TriageSkeletonType, string> = {
  ridge: '#f59e0b',
  hip: '#22d3ee',
  valley: '#fb7185'
};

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

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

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
    if (fitMode === 'sheet' || !body || body.outline.length === 0) {
      const cx = pageWidthMm / 2;
      const cy = pageHeightMm / 2;
      const w = pageWidthMm / zoomMult;
      const h = pageHeightMm / zoomMult;
      return { x: cx - w / 2, y: cy - h / 2, w, h };
    }
    const pts = body.outline.map((p) => ({
      x: originMinX + p.x * mmPerMetre,
      y: pageHeightMm - (originMinY + p.y * mmPerMetre)
    }));
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanW = Math.max(25, maxX - minX);
    const spanH = Math.max(25, maxY - minY);
    const pad = Math.max(spanW, spanH) * 0.28;
    const baseW = spanW + pad * 2;
    const baseH = spanH + pad * 2;
    const sheetAspect = pageWidthMm / Math.max(1, pageHeightMm);
    let boxW = baseW;
    let boxH = baseH;
    if (boxW / boxH > sheetAspect) {
      boxH = boxW / sheetAspect;
    } else {
      boxW = boxH * sheetAspect;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const finalW = boxW / zoomMult;
    const finalH = boxH / zoomMult;
    return { x: cx - finalW / 2, y: cy - finalH / 2, w: finalW, h: finalH };
  }, [fitMode, zoomMult, body, originMinX, originMinY, mmPerMetre, pageWidthMm, pageHeightMm]);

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
    const scaleX = pageWidthMm / Math.max(1, viewBox.w);
    const scaleY = pageHeightMm / Math.max(1, viewBox.h);
    const txPct = -(viewBox.x / pageWidthMm) * 100;
    const tyPct = -(viewBox.y / pageHeightMm) * 100;
    return {
      transformOrigin: '0 0',
      transform: `scale(${scaleX}, ${scaleY}) translate(${txPct}%, ${tyPct}%)`,
      opacity: showPdfLayer ? pdfOpacity : 0
    };
  }, [pageWidthMm, pageHeightMm, viewBox, showPdfLayer, pdfOpacity]);

  const strokeScale = Math.max(0.2, viewBox.w / 180);

  const nonPrimaryCandidates = useMemo(
    () => (intent.candidateOutlines ?? []).filter((c) => !c.isPrimary),
    [intent.candidateOutlines]
  );

  return (
    <div className="flex flex-col border border-slate-800 bg-slate-950 rounded-xl overflow-hidden">
      {/* CAD Toolbar */}
      <div className="px-3 py-2 border-b border-slate-800 bg-slate-900/90 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setTool('select');
              setPendingSkelStart(null);
            }}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              tool === 'select'
                ? 'bg-sky-600 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
          >
            <MousePointer className="w-3 h-3" />
            <span>Select / Pick</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTool('edge');
              setPendingSkelStart(null);
            }}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              tool === 'edge'
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
          >
            <Scissors className="w-3 h-3" />
            <span>Cycle Edge</span>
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
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              !canEditSkeleton
                ? 'bg-slate-900 border border-slate-800 text-slate-500 cursor-not-allowed'
                : tool === 'skeleton'
                  ? 'bg-amber-600 text-white cursor-pointer'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer'
            }`}
          >
            {canEditSkeleton ? <Plus className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
            <span>Draw Line</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTool('opening');
              setPendingSkelStart(null);
            }}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              tool === 'opening'
                ? 'bg-violet-600 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
          >
            <Scan className="w-3 h-3" />
            <span>Add Opening</span>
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
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                tool === 'ignore'
                  ? 'bg-rose-600 text-white'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
              }`}
            >
              <Ban className="w-3 h-3" />
              <span>Ignore Notes</span>
            </button>
          )}
        </div>

        {/* Layer & Zoom Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowPdfLayer((v) => !v)}
            title={showPdfLayer ? 'Hide PDF sheet backdrop' : 'Show PDF sheet backdrop'}
            className={`px-2 py-1 rounded-lg border text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
              showPdfLayer
                ? 'bg-slate-800 border-slate-700 text-slate-200'
                : 'bg-slate-900 border-slate-800 text-slate-400'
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
              className="w-14 accent-sky-500 cursor-pointer"
            />
          )}
          <button
            type="button"
            onClick={() => {
              setFitMode((m) => (m === 'roof' ? 'sheet' : 'roof'));
              setZoomMult(1);
            }}
            className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-mono text-slate-200 flex items-center gap-1 cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" />
            <span>{fitMode === 'roof' ? 'Fit Sheet' : 'Fit Roof'}</span>
          </button>
          <button
            type="button"
            onClick={() => setZoomMult((z) => Math.min(4, +(z * 1.25).toFixed(2)))}
            aria-label="Zoom in"
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 cursor-pointer"
          >
            <ZoomIn className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => setZoomMult((z) => Math.max(0.6, +(z / 1.25).toFixed(2)))}
            aria-label="Zoom out"
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 cursor-pointer"
          >
            <ZoomOut className="w-3 h-3" />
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
        <div className="px-3 py-1.5 border-b border-slate-800/80 bg-slate-900/50 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          {tool === 'ignore' && (
            <div className="flex items-center gap-1.5 text-rose-300 font-medium">
              <Ban className="w-3.5 h-3.5 shrink-0" />
              <span>Drag a rectangle around a notes box or title clutter to ignore it and re-extract.</span>
            </div>
          )}

          {tool !== 'ignore' && !canEditSkeleton && body && (
            <div className="flex items-center gap-2 text-amber-300">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Pick/accept envelope before editing ridge, hip, or valley lines</span>
              {onAcceptEnvelope && (
                <button
                  type="button"
                  onClick={onAcceptEnvelope}
                  className="px-2 py-0.5 rounded bg-amber-600/30 hover:bg-amber-600/50 border border-amber-500/70 text-amber-100 font-semibold flex items-center gap-1 cursor-pointer"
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
                      ? 'bg-amber-600/30 border-amber-500 text-amber-200'
                      : 'bg-slate-900 border-slate-700 text-slate-400'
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
                      ? 'bg-violet-600/30 border-violet-500 text-violet-200'
                      : 'bg-slate-900 border-slate-700 text-slate-400'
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
                      ? 'bg-sky-950 border-sky-500 text-sky-200'
                      : 'bg-slate-900 border-slate-700 text-slate-400'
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
                  className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-200 font-mono text-[10px] cursor-pointer max-w-[220px]"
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
        className="relative w-full bg-slate-950 overflow-hidden select-none"
        style={{ aspectRatio: `${pageWidthMm} / ${pageHeightMm}`, minHeight: 300, maxHeight: 460 }}
      >
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full pointer-events-none transition-opacity duration-150"
          style={canvasStyle}
        />

        {showPdfLayer && (
          <div className="absolute inset-0 bg-slate-950/25 pointer-events-none" />
        )}

        <svg
          ref={svgRef}
          viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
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
                  fontSize={3.1 * strokeScale}
                  fontFamily="monospace"
                  fontWeight={700}
                  fill={strokeColor}
                  stroke="#020617"
                  strokeWidth={0.7 * strokeScale}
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
                    <text
                      x={midX}
                      y={midY - 1.8 * strokeScale}
                      textAnchor="middle"
                      fontSize={3.2 * strokeScale}
                      fontFamily="monospace"
                      fontWeight={700}
                      fill="#ffffff"
                      stroke="#020617"
                      strokeWidth={0.7 * strokeScale}
                      paintOrder="stroke"
                    >
                      {`${edgeType.slice(0, 4).toUpperCase()} ${edgeLenM.toFixed(2)}m`}
                    </text>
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
                    <text
                      x={mx}
                      y={my - 1.5 * strokeScale}
                      textAnchor="middle"
                      fontSize={3 * strokeScale}
                      fontFamily="monospace"
                      fontWeight={700}
                      fill={SKEL_COLORS[s.type]}
                      stroke="#020617"
                      strokeWidth={0.6 * strokeScale}
                      paintOrder="stroke"
                    >
                      {s.type.toUpperCase()}
                    </text>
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
                      <text
                        x={c.x}
                        y={c.y - hMm / 2 - 1.4 * strokeScale}
                        textAnchor="middle"
                        fontSize={2.8 * strokeScale}
                        fontFamily="monospace"
                        fontWeight={700}
                        fill="#ffffff"
                        stroke="#020617"
                        strokeWidth={0.55 * strokeScale}
                        paintOrder="stroke"
                      >
                        {op.type === 'skylight' ? 'SKY' : 'PEN'}
                      </text>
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
              fontSize={5 * strokeScale}
              fontFamily="sans-serif"
              fill="#cbd5e1"
              stroke="#020617"
              strokeWidth={1 * strokeScale}
              paintOrder="stroke"
            >
              No perimeter loop extracted on this sheet
            </text>
          )}
        </svg>
      </div>

      {/* Legend & Quick Hint Strip */}
      <div className="px-3 py-1.5 border-t border-slate-800 bg-slate-900/80 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-0.5 bg-emerald-500 inline-block" /> Eave
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-0.5 bg-sky-400 inline-block" /> Gable
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-0.5 bg-amber-500 inline-block" /> Wall / Ridge
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-0.5 bg-cyan-400 inline-block" /> Hip
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-0.5 bg-rose-400 inline-block" /> Valley / Void
          </span>
          {nonPrimaryCandidates.length > 0 && (
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-0.5 border-t border-dashed border-amber-400 inline-block" />{' '}
              Alt Candidate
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
              className="text-rose-400 hover:text-rose-300 flex items-center gap-0.5 cursor-pointer"
            >
              <Trash2 className="w-2.5 h-2.5" />
              <span>Clear lines</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
