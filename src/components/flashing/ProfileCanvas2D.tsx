import React from 'react';
import { Maximize2, RotateCcw, Undo2, Check, ZoomIn, ZoomOut, X } from 'lucide-react';
import { FlashingSegment, FlashingSegmentKind } from '../../types/crm';
import {
  BendAngleAnnotation,
  DisplayProfileGeometry,
  FlashingScaleMode,
  LegDimensionAnnotation,
  Point2D,
  ScaleBarSpec,
  dist
} from '../../utils/flashingDrawingEngine';
import { getSegmentEndWidthMm, getSegmentStartWidthMm, isSegmentTapered } from '../../utils/flashingKinematics';

export type SnapAngleMode = 'free' | 'angle45' | 'ortho90';

export interface InlineLengthOverlayState {
  segIndex: number;
  value: string;
  leftPx: number;
  topPx: number;
  basePoints: Point2D[];
  baseSegments: FlashingSegment[];
}

export interface InlineBendOverlayState {
  bendIndex: number;
  value: string;
  leftPx: number;
  topPx: number;
}

export interface LiveDrawSegment {
  from: Point2D;
  to: Point2D;
  midpoint: Point2D;
  lengthMm: number;
  path: string;
}

interface Props {
  containerRef: React.RefObject<HTMLDivElement | null>;
  svgRef: React.RefObject<SVGSVGElement | null>;
  mode: 'field' | 'draw';
  isMobile?: boolean;
  compact?: boolean;
  showAnnotations?: boolean;
  viewBox: { x: number; y: number; w: number; h: number };
  scaleMode: FlashingScaleMode;
  onChangeScaleMode: (mode: FlashingScaleMode) => void;
  scaleBar: ScaleBarSpec;
  zoomPercent: number;
  modelUnitsPerScreenPixel: number;
  gridStep: number;
  snapToGrid: boolean;
  onChangeSnapToGrid: (next: boolean) => void;
  snapAngleMode: SnapAngleMode;
  onChangeSnapAngleMode: (next: SnapAngleMode) => void;
  points: Point2D[];
  segments: FlashingSegment[];
  displayGeometry: DisplayProfileGeometry;
  endDisplayGeometry: DisplayProfileGeometry | null;
  isTapered: boolean;
  paintedFacePath: string;
  paintedFaceData: {
    path: string;
    labelPt: Point2D | null;
    targetPt: Point2D | null;
  };
  legDimensions: LegDimensionAnnotation[];
  bendAngles: BendAngleAnnotation[];
  liveDrawSegment: LiveDrawSegment | null;
  selectedSegIndex: number | null;
  selectedBendIndex: number | null;
  inlineLengthOverlay: InlineLengthOverlayState | null;
  inlineBendOverlay: InlineBendOverlayState | null;
  onCloseInlineLengthOverlay: () => void;
  onChangeInlineLengthValue: (raw: string) => void;
  onStepInlineLength: (stepMm: number) => void;
  onChangeSegmentKind: (segIndex: number, kind: FlashingSegmentKind) => void;
  onOpenInlineLengthOverlay: (segIndex: number, lengthMm: number, anchorSvgPt: Point2D) => void;
  onCloseInlineBendOverlay: () => void;
  onChangeInlineBendValue: (raw: string) => void;
  onSelectInlineBendPreset: (angleDeg: number) => void;
  onOpenInlineBendOverlay: (bendIndex: number, interiorAngleDeg: number, anchorSvgPt: Point2D) => void;
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: (e: React.PointerEvent) => void;
  onZoom: (factor: number) => void;
  onFitToProfile: () => void;
  onResetView: () => void;
  onUndoDrawPoint: () => void;
  onCommitDrawToField: () => void;
  onCancelOrClearDraw: () => void;
  canCancelDrawRestore: boolean;
  formatSegmentKindShort: (kind?: FlashingSegment['kind']) => string;
}

const SCALE_OPTIONS: { id: FlashingScaleMode; label: string }[] = [
  { id: 'fit', label: 'Fit' },
  { id: '1:2', label: '1:2' },
  { id: '1:5', label: '1:5' },
  { id: '1:10', label: '1:10' }
];

export const ProfileCanvas2D: React.FC<Props> = ({
  containerRef,
  svgRef,
  mode,
  isMobile = false,
  compact = false,
  showAnnotations = true,
  viewBox,
  scaleMode,
  onChangeScaleMode,
  scaleBar,
  zoomPercent,
  modelUnitsPerScreenPixel,
  gridStep,
  snapToGrid,
  onChangeSnapToGrid,
  snapAngleMode,
  onChangeSnapAngleMode,
  points,
  segments,
  displayGeometry,
  endDisplayGeometry,
  isTapered,
  paintedFacePath,
  paintedFaceData,
  legDimensions,
  bendAngles,
  liveDrawSegment,
  selectedSegIndex,
  selectedBendIndex,
  inlineLengthOverlay,
  inlineBendOverlay,
  onCloseInlineLengthOverlay,
  onChangeInlineLengthValue,
  onStepInlineLength,
  onChangeSegmentKind,
  onOpenInlineLengthOverlay,
  onCloseInlineBendOverlay,
  onChangeInlineBendValue,
  onSelectInlineBendPreset,
  onOpenInlineBendOverlay,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onZoom,
  onFitToProfile,
  onResetView,
  onUndoDrawPoint,
  onCommitDrawToField,
  onCancelOrClearDraw,
  canCancelDrawRestore,
  formatSegmentKindShort
}) => {
  const profilePath = displayGeometry.displayPath;
  const clampedBarWidthPx = Math.max(28, Math.min(isMobile ? 165 : 220, Math.round(scaleBar.widthPx)));

  // Guarantee at least the selected leg (or longest leg) keeps a legible badge on ultra-tight views
  const fallbackFocusSegIdx = React.useMemo(() => {
    if (selectedSegIndex !== null) return selectedSegIndex;
    if (segments.length === 0) return null;
    let bestIdx = 0;
    let bestLen = -1;
    segments.forEach((s, i) => {
      const l = getSegmentStartWidthMm(s);
      if (l > bestLen) {
        bestLen = l;
        bestIdx = i;
      }
    });
    return bestIdx;
  }, [selectedSegIndex, segments]);

  return (
    <div
      ref={containerRef}
      className={`w-full h-full relative overflow-hidden bg-paper touch-none max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_select]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_textarea]:min-h-11 ${
        mode === 'draw' ? 'cursor-crosshair' : 'cursor-default'
      }`}
    >
      {/* ADVANCED DRAW TOP TOOLBAR */}
      {mode === 'draw' && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute top-2.5 left-2.5 right-2.5 z-20 flex flex-wrap items-center justify-between gap-2 bg-surface border border-line-strong rounded-xl px-2.5 py-2 shadow-none"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono font-bold text-cobalt tabular-nums">
              DRAW · {Math.max(0, points.length - 1)} {points.length === 2 ? 'leg' : 'legs'}
            </span>

            <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-ink-2">
              <input
                type="checkbox"
                checked={snapToGrid}
                onChange={(e) => onChangeSnapToGrid(e.target.checked)}
                className="accent-cobalt w-3.5 h-3.5"
              />
              <span>Grid ({Math.round(gridStep)} mm)</span>
            </label>

            <div className="flex items-center gap-0.5 bg-paper border border-line rounded-md p-0.5">
              {(
                [
                  { id: 'free', label: 'Free' },
                  { id: 'angle45', label: '45 °' },
                  { id: 'ortho90', label: 'Ortho 90°' }
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeSnapAngleMode(opt.id)}
                  className={`min-h-8 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                    snapAngleMode === opt.id
                      ? 'bg-cobalt text-white'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {points.length > 0 && (
              <button
                type="button"
                onClick={onUndoDrawPoint}
                className="min-h-9 px-2.5 py-1 rounded-lg bg-raised hover:bg-sunken text-ink text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Undo Pt</span>
              </button>
            )}
            <button
              type="button"
              disabled={points.length < 2}
              onClick={onCommitDrawToField}
              className={`min-h-9 px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                points.length >= 2
                  ? 'bg-cobalt hover:bg-cobalt-hover text-white'
                  : 'bg-raised text-muted cursor-not-allowed'
              }`}
            >
              <Check className="w-3.5 h-3.5" />
              <span>Done to Field</span>
            </button>
            <button
              type="button"
              onClick={onCancelOrClearDraw}
              className="min-h-9 px-2.5 py-1 rounded-lg bg-surface hover:bg-raised border border-line text-ink-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {canCancelDrawRestore ? 'Cancel' : 'Clear'}
            </button>
          </div>
        </div>
      )}

      {/* SHOP TRUE SCALE SEGMENTED BAR (TOP-RIGHT) - compact mode uses the one view+scale menu */}
      {mode !== 'draw' && !compact && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute top-2.5 right-2.5 z-20 flex items-center gap-0.5 bg-surface border border-line rounded-lg p-0.5 shadow-none"
          role="group"
          aria-label="Workshop Drawing Scale"
        >
          <span className="hidden sm:inline px-1.5 font-mono text-xs font-bold uppercase tracking-wider text-muted">
            Scale
          </span>
          {SCALE_OPTIONS.map((opt) => {
            const active = scaleMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeScaleMode(opt.id)}
                className={`${
                  isMobile ? 'min-h-9 min-w-[38px] px-2' : 'min-h-7 px-2'
                } rounded text-[11px] font-mono font-bold tabular-nums cursor-pointer transition-colors ${
                  active
                    ? 'bg-cobalt text-white shadow-none'
                    : 'text-ink-2 hover:text-ink hover:bg-raised'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}

      {/* TAPER DUAL-END LEGEND BADGE */}
      {isTapered && mode !== 'draw' && (
        <div className={`absolute z-20 pointer-events-none bg-paper border border-warning/30 px-2.5 py-1 rounded-lg text-xs font-mono text-warning ${
          compact ? 'top-14 left-1.5' : 'top-2.5 left-2.5'
        }`}>
          Tapered: Solid = Start · Dashed = Far End
        </div>
      )}

      <svg
        ref={svgRef}
        viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
        className="w-full h-full touch-none select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <defs>
          <pattern
            id="tech-grid-minor"
            width={gridStep}
            height={gridStep}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${gridStep} 0 L 0 0 0 ${gridStep}`}
              fill="none"
              stroke="#DED9CF"
              strokeWidth={0.5 * modelUnitsPerScreenPixel}
            />
          </pattern>
          <pattern
            id="tech-grid-major"
            width={gridStep * 5}
            height={gridStep * 5}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${gridStep * 5} 0 L 0 0 0 ${gridStep * 5}`}
              fill="none"
              stroke="#BDB6A8"
              strokeWidth={1.0 * modelUnitsPerScreenPixel}
            />
          </pattern>
        </defs>

        <rect x={viewBox.x} y={viewBox.y} width={viewBox.w} height={viewBox.h} fill="#F5F2EC" />
        <rect x={viewBox.x} y={viewBox.y} width={viewBox.w} height={viewBox.h} fill="url(#tech-grid-minor)" />
        <rect x={viewBox.x} y={viewBox.y} width={viewBox.w} height={viewBox.h} fill="url(#tech-grid-major)" />

        {liveDrawSegment && (
          <path
            d={liveDrawSegment.path}
            fill="none"
            stroke="#0369A1"
            strokeWidth={2.5 * modelUnitsPerScreenPixel}
            strokeDasharray={`${6 * modelUnitsPerScreenPixel} ${4 * modelUnitsPerScreenPixel}`}
          />
        )}

        {/* TAPER FAR-END CROSS-SECTION + DASHED CONNECTORS */}
        {isTapered && endDisplayGeometry && (
          <g pointerEvents="none">
            {displayGeometry.displayVertices.map((sv, idx) => {
              const ev = endDisplayGeometry.displayVertices[idx];
              if (!ev || dist(sv, ev) < 1e-3) return null;
              return (
                <line
                  key={`taper-conn-${idx}`}
                  x1={sv.x}
                  y1={sv.y}
                  x2={ev.x}
                  y2={ev.y}
                  stroke="#B54708"
                  strokeWidth={1.1 * modelUnitsPerScreenPixel}
                  strokeDasharray={`${3 * modelUnitsPerScreenPixel} ${3 * modelUnitsPerScreenPixel}`}
                  opacity={0.55}
                />
              );
            })}
            <path
              d={endDisplayGeometry.displayPath}
              fill="none"
              stroke="#B54708"
              strokeWidth={2.4 * modelUnitsPerScreenPixel}
              strokeDasharray={`${6 * modelUnitsPerScreenPixel} ${4 * modelUnitsPerScreenPixel}`}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.9}
            />
          </g>
        )}

        {/* UNMISTAKABLE RED PAINT / WEATHER FACE TRACE */}
        {paintedFacePath && (
          <g pointerEvents="none">
            <path
              d={paintedFacePath}
              fill="none"
              stroke="#0369A1"
              strokeWidth={5.5 * modelUnitsPerScreenPixel}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.22}
            />
            <path
              d={paintedFacePath}
              fill="none"
              stroke="#0369A1"
              strokeWidth={2.5 * modelUnitsPerScreenPixel}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.96}
            />
            {paintedFaceData.labelPt && paintedFaceData.targetPt && (
              <g>
                <line
                  x1={paintedFaceData.labelPt.x}
                  y1={paintedFaceData.labelPt.y}
                  x2={paintedFaceData.targetPt.x}
                  y2={paintedFaceData.targetPt.y}
                  stroke="#0369A1"
                  strokeWidth={1.3 * modelUnitsPerScreenPixel}
                />
                <circle
                  cx={paintedFaceData.targetPt.x}
                  cy={paintedFaceData.targetPt.y}
                  r={2.8 * modelUnitsPerScreenPixel}
                  fill="#0369A1"
                />
                <g
                  transform={`translate(${paintedFaceData.labelPt.x} ${paintedFaceData.labelPt.y}) scale(${modelUnitsPerScreenPixel})`}
                >
                  <rect
                    x="-24"
                    y="-8.5"
                    width="48"
                    height="17"
                    rx="4"
                    fill="#E8F1F9"
                    stroke="#0369A1"
                    strokeWidth="1.2"
                  />
                  <text
                    x="0"
                    y="3"
                    textAnchor="middle"
                    fill="#0369A1"
                    fontSize="9.5"
                    fontWeight="bold"
                    fontFamily="ui-monospace, monospace"
                  >
                    PAINT
                  </text>
                </g>
              </g>
            )}
          </g>
        )}

        {/* MAIN SHEET STEEL PROFILE PATH */}
        {profilePath && (
          <path
            d={profilePath}
            fill="none"
            stroke="#3D434A"
            strokeWidth={3.4 * modelUnitsPerScreenPixel}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* CRUSH FOLD PAPER-CLIP ACCENT ARCS */}
        {displayGeometry.crushGlyphs.map((glyph) => (
          <path
            key={`crush-${glyph.bendIndex}`}
            d={glyph.loopPath}
            fill="none"
            stroke={glyph.isClosedCrush ? '#B54708' : '#0369A1'}
            strokeWidth={3.8 * modelUnitsPerScreenPixel}
            strokeLinecap="round"
            pointerEvents="none"
          />
        ))}

        {/* SELECTED EDGE HIGHLIGHT */}
        {selectedSegIndex !== null && displayGeometry.displaySegments[selectedSegIndex] && (
          <g pointerEvents="none">
            <line
              x1={displayGeometry.displaySegments[selectedSegIndex].p1.x}
              y1={displayGeometry.displaySegments[selectedSegIndex].p1.y}
              x2={displayGeometry.displaySegments[selectedSegIndex].p2.x}
              y2={displayGeometry.displaySegments[selectedSegIndex].p2.y}
              stroke="#0369A1"
              strokeWidth={9 * modelUnitsPerScreenPixel}
              strokeLinecap="round"
              opacity={0.28}
            />
            <line
              x1={displayGeometry.displaySegments[selectedSegIndex].p1.x}
              y1={displayGeometry.displaySegments[selectedSegIndex].p1.y}
              x2={displayGeometry.displaySegments[selectedSegIndex].p2.x}
              y2={displayGeometry.displaySegments[selectedSegIndex].p2.y}
              stroke="#0369A1"
              strokeWidth={4.5 * modelUnitsPerScreenPixel}
              strokeLinecap="round"
            />
          </g>
        )}

        {liveDrawSegment && (
          <g
            transform={`translate(${liveDrawSegment.midpoint.x} ${liveDrawSegment.midpoint.y}) scale(${modelUnitsPerScreenPixel})`}
            pointerEvents="none"
          >
            <rect
              x={-(Math.max(44, String(liveDrawSegment.lengthMm).length * 7.5 + 20) / 2)}
              y="-9.5"
              width={Math.max(44, String(liveDrawSegment.lengthMm).length * 7.5 + 20)}
              height="19"
              rx="5"
              fill="#E8F1F9"
              stroke="#0369A1"
              strokeWidth="1.2"
            />
            <text
              x="0"
              y="3.5"
              textAnchor="middle"
              fill="#0369A1"
              fontSize="10.5"
              fontFamily="ui-monospace, monospace"
              fontWeight="bold"
            >
              {liveDrawSegment.lengthMm} mm
            </text>
          </g>
        )}

        {/* COLLISION-TIGHTENED LEG DIMENSION ANNOTATIONS */}
        {showAnnotations && legDimensions.map((dim) => {
          const isSelected = selectedSegIndex === dim.segIndex;
          const isEditingThis = inlineLengthOverlay?.segIndex === dim.segIndex;
          const shouldShow =
            dim.visible || isSelected || isEditingThis || fallbackFocusSegIdx === dim.segIndex;
          if (!shouldShow) return null;

          const u = modelUnitsPerScreenPixel;
          const seg = segments[dim.segIndex];
          const startWidth = seg ? getSegmentStartWidthMm(seg) : dim.lengthMm;
          const endWidth = seg ? getSegmentEndWidthMm(seg) : dim.lengthMm;
          const isSegTapered = seg ? isSegmentTapered(seg) : false;
          const baseLenText = isSegTapered
            ? `${Math.round(startWidth)}→${Math.round(endWidth)} mm`
            : `${Math.round(startWidth)} mm`;
          const isSafetyFold = seg?.kind === 'safety_fold';
          const showKindTag =
            seg?.kind && seg.kind !== 'leg' && (isSelected || isEditingThis || isSafetyFold);
          const labelText = showKindTag
            ? isSafetyFold
              ? `${baseLenText} Safety`
              : `${baseLenText} · ${formatSegmentKindShort(seg?.kind)}`
            : baseLenText;
          const badgeW = Math.max(42, labelText.length * 6.8 + 14);
          const badgeH = isMobile ? 21 : 19;
          const anchorPt = dim.textAnchor;

          return (
            <g key={`dim-${dim.segIndex}`}>
              {(isSelected || !dim.isShortSegment) && (
                <g pointerEvents="none" opacity={isSelected ? 0.85 : 0.45}>
                  <line
                    x1={dim.witness1Start.x}
                    y1={dim.witness1Start.y}
                    x2={dim.witness1End.x}
                    y2={dim.witness1End.y}
                    stroke={isSelected ? '#0369A1' : '#5A6270'}
                    strokeWidth={0.9 * u}
                  />
                  <line
                    x1={dim.witness2Start.x}
                    y1={dim.witness2Start.y}
                    x2={dim.witness2End.x}
                    y2={dim.witness2End.y}
                    stroke={isSelected ? '#0369A1' : '#5A6270'}
                    strokeWidth={0.9 * u}
                  />
                  <line
                    x1={dim.dimP1.x}
                    y1={dim.dimP1.y}
                    x2={dim.dimP2.x}
                    y2={dim.dimP2.y}
                    stroke={isSelected ? '#0369A1' : '#5A6270'}
                    strokeWidth={0.9 * u}
                  />
                </g>
              )}
              {dim.arrowLeaderPath && (
                <path
                  d={dim.arrowLeaderPath}
                  stroke={isSelected || isEditingThis ? '#0369A1' : '#5A6270'}
                  strokeWidth={1 * u}
                  strokeDasharray={`${2 * u} ${2 * u}`}
                  fill="none"
                  pointerEvents="none"
                />
              )}
              <g
                transform={`translate(${anchorPt.x} ${anchorPt.y}) scale(${u})`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenInlineLengthOverlay(dim.segIndex, startWidth, anchorPt);
                }}
                className="cursor-pointer group"
              >
                <rect
                  x={-badgeW / 2}
                  y={-badgeH / 2}
                  width={badgeW}
                  height={badgeH}
                  rx="5"
                  fill={
                    isEditingThis
                      ? '#0369a1'
                      : isSelected
                      ? '#0369A1'
                      : isSegTapered
                      ? '#FFFAEB'
                      : '#FFFFFF'
                  }
                  stroke={
                    isEditingThis
                      ? '#ffffff'
                      : isSelected
                      ? '#0369A1'
                      : isSegTapered
                      ? '#B54708'
                      : '#5A6270'
                  }
                  strokeWidth={isEditingThis ? '1.6' : '1.2'}
                  className="transition-colors group-hover:stroke-cobalt"
                />
                <text
                  x="0"
                  y="3.5"
                  textAnchor="middle"
                  fill={isEditingThis || isSelected ? '#FFFFFF' : isSegTapered ? '#B54708' : '#16181B'}
                  fontSize="10.5"
                  fontFamily="ui-monospace, monospace"
                  fontWeight="bold"
                  pointerEvents="none"
                >
                  {labelText}
                </text>
              </g>
            </g>
          );
        })}

        {/* BEND ANGLE ANNOTATIONS */}
        {showAnnotations && bendAngles.map((bend) => {
          const isSelected = selectedBendIndex === bend.bendIndex;
          if (!bend.visible && !isSelected) return null;

          const isCrush = bend.interiorAngleDeg <= 2;
          const arcColor = isSelected ? '#0369A1' : isCrush ? '#B54708' : '#3D434A';
          const textColor = isSelected ? '#ffffff' : isCrush ? '#B54708' : '#3D434A';
          const u = modelUnitsPerScreenPixel;
          const bendLabel = isCrush ? 'CRUSH 0°' : `${bend.interiorAngleDeg} °`;
          const bw = isCrush ? 56 : 34;

          return (
            <g
              key={`bend-${bend.bendIndex}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onOpenInlineBendOverlay(bend.bendIndex, bend.interiorAngleDeg, bend.labelPos);
              }}
              className="cursor-pointer"
            >
              <path
                d={bend.arcPath}
                fill="none"
                stroke={arcColor}
                strokeWidth={(isCrush ? 1.8 : 1.4) * u}
                strokeDasharray={isSelected || isCrush ? undefined : `${2.5 * u} ${1.5 * u}`}
              />
              <g transform={`translate(${bend.labelPos.x} ${bend.labelPos.y}) scale(${u})`}>
                <rect
                  x={-bw / 2}
                  y="-8"
                  width={bw}
                  height="16"
                  rx="3.5"
                  fill={isSelected ? '#0369A1' : isCrush ? '#FFFAEB' : '#FFFFFF'}
                  stroke={isSelected ? '#0369A1' : isCrush ? '#B54708' : '#BDB6A8'}
                  strokeWidth="1.1"
                />
                <text
                  x="0"
                  y="3.2"
                  textAnchor="middle"
                  fill={textColor}
                  fontSize="9.5"
                  fontFamily="ui-monospace, monospace"
                  fontWeight="bold"
                >
                  {bendLabel}
                </text>
              </g>
            </g>
          );
        })}

        {mode === 'field' &&
          (displayGeometry.displayVertices.length === points.length
            ? displayGeometry.displayVertices
            : points
          ).map((pt, i) => {
            const isSelected =
              selectedSegIndex === i || (i > 0 && selectedSegIndex === i - 1);
            const u = modelUnitsPerScreenPixel;
            return (
              <circle
                key={`vtx-${i}`}
                cx={pt.x}
                cy={pt.y}
                r={isSelected ? 5 * u : 3.5 * u}
                fill={isSelected ? '#0369A1' : '#FFFFFF'}
                stroke={isSelected ? '#ffffff' : '#3D434A'}
                strokeWidth={1.5 * u}
                className="hover:scale-125 transition-transform cursor-grab active:cursor-grabbing"
              />
            );
          })}

        {points.length === 0 && mode === 'draw' && (
          <text
            x={viewBox.x + viewBox.w / 2}
            y={viewBox.y + viewBox.h / 2}
            textAnchor="middle"
            fill="#5A6270"
            fontSize={13 * modelUnitsPerScreenPixel}
            fontFamily="system-ui, sans-serif"
          >
            Tap points to sketch custom legs · Tap Done to return to Field view
          </text>
        )}
      </svg>

      {/* INLINE LEG LENGTH POPOVER */}
      {inlineLengthOverlay && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          style={{
            left: `${inlineLengthOverlay.leftPx}px`,
            top: `${inlineLengthOverlay.topPx}px`,
            transform: 'translate(-50%, -100%) translateY(-14px)'
          }}
          className="absolute z-40 w-56 rounded-xl bg-surface border border-line-strong shadow-none p-2.5 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-mono font-bold uppercase tracking-wider text-cobalt">
              Leg {inlineLengthOverlay.segIndex + 1} Width
            </span>
            <button
              type="button"
              onClick={onCloseInlineLengthOverlay}
              className="text-muted hover:text-ink p-0.5 rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <input
                type="number"
                inputMode="decimal"
                min="1"
                max="3000"
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                value={inlineLengthOverlay.value}
                onChange={(e) => onChangeInlineLengthValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onCloseInlineLengthOverlay();
                  else if (e.key === 'Escape') {
                    e.stopPropagation();
                    onCloseInlineLengthOverlay();
                  }
                }}
                className="w-full bg-paper border border-line focus:border-cobalt rounded-lg pl-2.5 pr-8 py-1.5 font-mono text-sm font-bold text-ink tabular-nums outline-none"
              />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-mono text-muted font-bold pointer-events-none">
                mm
              </span>
            </div>
            <button
              type="button"
              onClick={onCloseInlineLengthOverlay}
              className="p-1.5 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white cursor-pointer shrink-0"
            >
              <Check className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1">
            {[-10, -1, 1, 10].map((step) => (
              <button
                key={step}
                type="button"
                onClick={() => onStepInlineLength(step)}
                className="py-1 rounded bg-raised hover:bg-sunken text-ink font-mono text-xs font-bold tabular-nums cursor-pointer"
              >
                {step > 0 ? `+${step}` : step}
              </button>
            ))}
          </div>

          <div className="pt-1 border-t border-line grid grid-cols-4 gap-1">
            {(
              [
                { value: 'leg', label: 'Leg' },
                { value: 'crush_fold', label: 'Crush' },
                { value: 'open_hem', label: 'Hem' },
                { value: 'drip', label: 'Drip' }
              ] as const
            ).map((k) => {
              const isCur = (segments[inlineLengthOverlay.segIndex]?.kind || 'leg') === k.value;
              return (
                <button
                  key={k.value}
                  type="button"
                  onClick={() => onChangeSegmentKind(inlineLengthOverlay.segIndex, k.value)}
                  className={`py-1 rounded text-xs font-bold cursor-pointer transition-colors ${
                    isCur
                      ? 'bg-cobalt text-white'
                      : 'bg-raised hover:bg-sunken text-ink-2'
                  }`}
                >
                  {k.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* INLINE BEND ANGLE POPOVER */}
      {inlineBendOverlay && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          style={{
            left: `${inlineBendOverlay.leftPx}px`,
            top: `${inlineBendOverlay.topPx}px`,
            transform: 'translate(-50%, -100%) translateY(-14px)'
          }}
          className="absolute z-40 w-52 rounded-xl bg-surface border border-warning/30 shadow-none p-2.5 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-mono font-bold uppercase tracking-wider text-warning">
              Bend {inlineBendOverlay.bendIndex + 1} Angle
            </span>
            <button
              type="button"
              onClick={onCloseInlineBendOverlay}
              className="text-muted hover:text-ink p-0.5 rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <input
                type="number"
                min="0"
                max="179"
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                value={inlineBendOverlay.value}
                onChange={(e) => onChangeInlineBendValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Escape') {
                    onCloseInlineBendOverlay();
                  }
                }}
                className="w-full bg-paper border border-line focus:border-warning rounded-lg pl-2.5 pr-8 py-1.5 font-mono text-sm font-bold text-ink tabular-nums outline-none"
              />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-mono text-muted font-bold pointer-events-none">
                deg
              </span>
            </div>
            <button
              type="button"
              onClick={onCloseInlineBendOverlay}
              className="p-1.5 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white cursor-pointer shrink-0"
            >
              <Check className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-5 gap-1">
            {[0, 45, 90, 135, 150].map((ang) => (
              <button
                key={ang}
                type="button"
                onClick={() => onSelectInlineBendPreset(ang)}
                className="py-1 rounded bg-raised hover:bg-sunken text-ink font-mono text-xs font-bold cursor-pointer"
              >
                {ang === 0 ? 'Hem' : `${ang} °`}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* SMALL CALIBRATED SCALE READOUT TIED TO BOTTOM-LEFT CORNER */}
      <div
        data-testid="flashing-scale-readout"
        onPointerDown={(e) => e.stopPropagation()}
        className={`absolute z-20 pointer-events-none bg-surface border border-line rounded-lg shadow-none flex flex-col gap-0.5 ${
          compact ? 'bottom-1.5 left-1.5 px-1.5 py-1' : 'bottom-2.5 left-2.5 px-2.5 py-1.5 gap-1'
        }`}
      >
        <div className="flex items-center gap-1 font-mono text-xs tabular-nums whitespace-nowrap">
          <span className="font-bold text-ink">{scaleBar.label}</span>
          <span className={scaleBar.isCalibratedFixed ? 'text-cobalt font-bold' : 'text-muted'}>
            {scaleBar.ratioLabel}
          </span>
        </div>
        <div
          className="relative h-1 border-x border-b border-cobalt"
          style={{ width: `${compact ? Math.min(56, clampedBarWidthPx) : clampedBarWidthPx}px` }}
        >
          <div
            className="absolute left-1/2 top-0 bottom-0 w-px bg-cobalt-tint"
            aria-hidden="true"
          />
        </div>
      </div>

      {/* COMPACT FLOATING VIEWPORT ZOOM / FIT PILL (BOTTOM-RIGHT) */}
      <div
        data-testid="flashing-zoom-pill"
        onPointerDown={(e) => e.stopPropagation()}
        className={`absolute z-20 flex items-center gap-0 bg-surface border border-line rounded-xl shadow-none ${
          compact ? 'bottom-1.5 right-1.5 p-0.5' : 'bottom-2.5 right-2.5 gap-0.5 p-1'
        }`}
      >
        <button
          type="button"
          onClick={() => onZoom(1.25)}
          className="p-1.5 sm:p-2 text-ink-2 hover:text-ink hover:bg-raised rounded-lg transition-colors cursor-pointer"
          title="Zoom Out (−)"
          aria-label="Zoom Out"
        >
          <ZoomOut className="w-4 h-4" />
        </button>

        <span className="font-mono text-xs font-bold text-ink px-1 min-w-9 text-center tabular-nums">
          {zoomPercent}%
        </span>

        <button
          type="button"
          onClick={() => onZoom(0.8)}
          className="p-1.5 sm:p-2 text-ink-2 hover:text-ink hover:bg-raised rounded-lg transition-colors cursor-pointer"
          title="Zoom In (+)"
          aria-label="Zoom In"
        >
          <ZoomIn className="w-4 h-4" />
        </button>

        <div className="h-4 w-px bg-raised mx-0.5" />

        <button
          type="button"
          onClick={onFitToProfile}
          className="p-1.5 sm:p-2 text-cobalt hover:text-cobalt hover:bg-raised rounded-lg transition-colors cursor-pointer"
          title="Fit Entire Profile (F key)"
          aria-label="Fit Profile"
        >
          <Maximize2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onResetView}
          className="p-1.5 sm:p-2 text-muted hover:text-ink hover:bg-raised rounded-lg transition-colors cursor-pointer"
          title="Reset View"
          aria-label="Reset View"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
