import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Lock,
  PenTool,
  Plus,
  ShoppingCart,
  Sliders,
  Trash2,
  Unlock
} from 'lucide-react';
import {
  CanonicalPaintSide,
  FlashingSegment,
  FlashingSegmentKind,
  SegmentTaper
} from '../../types/crm';
import {
  ARCHITECTURAL_FLASHING_PRESETS,
  FlashingCalculationSummary,
  FlashingManufacturabilityReport,
  FlashingTemplatePreset,
  STANDARD_SHEET_MATERIALS,
  resolveColorsteelHex
} from '../../utils/sheetMetalGeometry';
import {
  MAX_LEG_WIDTH_MM,
  MIN_LEG_WIDTH_MM,
  buildAnchoredProfilePoints,
  getSegmentEndWidthMm,
  getSegmentStartWidthMm,
  isSegmentTapered,
  normalizePaintSide,
  validateSegmentTaper
} from '../../utils/flashingKinematics';

interface QuickShapeItem {
  preset: FlashingTemplatePreset;
  shortLabel: string;
}

const QUICK_TEMPLATE_ORDER: { id: string; shortLabel: string }[] = [
  { id: 'preset-apron-kick', shortLabel: 'Apron' },
  { id: 'preset-barge-roll', shortLabel: 'Barge' },
  { id: 'preset-ventilated-ridge', shortLabel: 'Ridge' },
  { id: 'preset-valley-gutter', shortLabel: 'Valley' },
  { id: 'preset-eave-drip-starter', shortLabel: 'Drip / Eave' },
  { id: 'preset-parapet-capping', shortLabel: 'Parapet' },
  { id: 'preset-simple-l', shortLabel: 'Simple L' },
  { id: 'preset-simple-z', shortLabel: 'Z-Flashing' },
  { id: 'preset-u-channel', shortLabel: 'U-Channel' }
];

const FIELD_LEG_KINDS: { value: FlashingSegmentKind; label: string }[] = [
  { value: 'leg', label: 'Leg' },
  { value: 'crush_fold', label: 'Crush 0°' },
  { value: 'closed_hem', label: 'Closed Hem' },
  { value: 'open_hem', label: 'Open Hem 5°' },
  { value: 'drip', label: 'Drip Kick' },
  { value: 'return', label: 'Return' },
  { value: 'safety_fold', label: 'Safety Edge' }
];

const QUICK_BEND_PRESETS: { label: string; angleDeg: number; kind?: FlashingSegmentKind }[] = [
  { label: '90°', angleDeg: 90 },
  { label: '45°', angleDeg: 45 },
  { label: '135°', angleDeg: 135 },
  { label: 'Crush 0°', angleDeg: 0, kind: 'crush_fold' },
  { label: 'Hem 5°', angleDeg: 5, kind: 'open_hem' }
];

const COLORSTEEL_SWATCHES = [
  'FlaxPod',
  'Ebony',
  'Slate Grey',
  'Grey Friars',
  'Titania',
  'Sandstone',
  'Ironsand',
  'Karaka',
  'Thunder'
];

function buildQuickShapeMiniSvgPoints(preset: FlashingTemplatePreset): string {
  const segs: FlashingSegment[] = (preset.legs || []).map((l, idx) => ({
    id: `m-${idx}`,
    lengthMm: l.lengthMm,
    angleDeg: l.interiorAngleDeg ?? 90,
    turnDirection: l.turnDirection ?? 1,
    kind: (l.kind || 'leg') as FlashingSegmentKind
  }));
  const pts = buildAnchoredProfilePoints(segs, { x: 0, y: 0 }, 0);
  if (pts.length < 2) return '3,13 21,13';
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  const scale = Math.min(20 / w, 12 / h);
  const ox = (24 - w * scale) / 2;
  const oy = (16 - h * scale) / 2;
  return pts
    .map((p) => `${(ox + (p.x - minX) * scale).toFixed(1)},${(oy + (p.y - minY) * scale).toFixed(1)}`)
    .join(' ');
}

interface TaperInputDraft {
  startText: string;
  endText: string;
  error: string | null;
}

export interface FieldLegListPanelProps {
  activeTemplateId?: string | null;
  segments: FlashingSegment[];
  selectedSegIndex: number | null;
  onSelectSegment: (segIndex: number) => void;
  onSelectTemplate: (preset: FlashingTemplatePreset) => void;
  onOpenAllTemplates: () => void;
  onSwitchToDraw: () => void;
  onOpenShopAdvanced: () => void;
  paintSide: CanonicalPaintSide;
  onChangePaintSide: (side: CanonicalPaintSide) => void;
  materialKey: string;
  onChangeMaterialKey: (key: string) => void;
  colorName: string;
  onChangeColorName: (name: string) => void;
  pieceLengthLm: number;
  onChangePieceLengthLm: (val: number) => void;
  pieceCount: number;
  onChangePieceCount: (val: number) => void;
  onChangeLegLength: (segIndex: number, newLengthMm: number) => void;
  onChangeLegKind: (segIndex: number, kind: FlashingSegmentKind) => void;
  onToggleLegLock: (segIndex: number) => void;
  onChangeLegTaper: (segIndex: number, taper: SegmentTaper | null) => void;
  onChangeBendAngle: (bendIndex: number, angleDeg: number, kind?: FlashingSegmentKind) => void;
  onFlipBendDirection: (bendIndex: number) => void;
  onAddLeg: () => void;
  onDeleteLeg: (segIndex: number) => void;
  engineeringSummary: FlashingCalculationSummary | null;
  validationReport: FlashingManufacturabilityReport | null;
  assignmentContext?: {
    lineLabel: string;
    flashingKindLabel: string;
  };
  onPrimarySubmit: () => void;
  onSaveProfileOnly?: () => void;
  canSubmit: boolean;
  isMobile?: boolean;
}

export const FieldLegListPanel: React.FC<FieldLegListPanelProps> = ({
  activeTemplateId,
  segments,
  selectedSegIndex,
  onSelectSegment,
  onSelectTemplate,
  onOpenAllTemplates,
  onSwitchToDraw,
  onOpenShopAdvanced,
  paintSide,
  onChangePaintSide,
  materialKey,
  onChangeMaterialKey,
  colorName,
  onChangeColorName,
  pieceLengthLm,
  onChangePieceLengthLm,
  pieceCount,
  onChangePieceCount,
  onChangeLegLength,
  onChangeLegKind,
  onToggleLegLock,
  onChangeLegTaper,
  onChangeBendAngle,
  onFlipBendDirection,
  onAddLeg,
  onDeleteLeg,
  engineeringSummary,
  validationReport,
  assignmentContext,
  onPrimarySubmit,
  onSaveProfileOnly,
  canSubmit,
  isMobile = false
}) => {
  const normalizedPaint = normalizePaintSide(paintSide);
  const paintHex = resolveColorsteelHex(colorName, '#2c2f2c');

  const [templatesExpanded, setTemplatesExpanded] = useState<boolean>(() => !isMobile);
  const [taperDrafts, setTaperDrafts] = useState<Record<string, TaperInputDraft>>({});
  const [taperOpenMap, setTaperOpenMap] = useState<Record<string, boolean>>({});
  const legRowRefs = useRef<Record<number, HTMLDivElement | null>>({});

  useEffect(() => {
    if (selectedSegIndex === null) return;
    const el = legRowRefs.current[selectedSegIndex];
    if (!el) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
  }, [selectedSegIndex]);

  useEffect(() => {
    setTaperDrafts((prev) => {
      const next: Record<string, TaperInputDraft> = {};
      segments.forEach((seg) => {
        const startW = getSegmentStartWidthMm(seg);
        const endW = getSegmentEndWidthMm(seg);
        const existing = prev[seg.id];
        if (existing && existing.error) {
          next[seg.id] = existing;
        } else {
          next[seg.id] = {
            startText: String(Math.round(startW)),
            endText: String(Math.round(endW)),
            error: null
          };
        }
      });
      return next;
    });
  }, [segments]);

  const quickItems: QuickShapeItem[] = QUICK_TEMPLATE_ORDER.map((item) => {
    const found = ARCHITECTURAL_FLASHING_PRESETS.find((p) => p.id === item.id);
    return found ? { preset: found, shortLabel: item.shortLabel } : null;
  }).filter((x): x is QuickShapeItem => Boolean(x));

  const activeTemplateShort =
    quickItems.find((item) => item.preset.id === activeTemplateId)?.shortLabel || 'Custom';

  const handleEnableTaper = (segIndex: number, seg: FlashingSegment, enable: boolean) => {
    if (!enable) {
      setTaperOpenMap((prev) => ({ ...prev, [seg.id]: false }));
      setTaperDrafts((prev) => ({
        ...prev,
        [seg.id]: {
          startText: String(Math.round(seg.lengthMm)),
          endText: String(Math.round(seg.lengthMm)),
          error: null
        }
      }));
      onChangeLegTaper(segIndex, null);
      return;
    }
    const startW = getSegmentStartWidthMm(seg);
    const endW = getSegmentEndWidthMm(seg);
    setTaperOpenMap((prev) => ({ ...prev, [seg.id]: true }));
    setTaperDrafts((prev) => ({
      ...prev,
      [seg.id]: {
        startText: String(Math.round(startW)),
        endText: String(Math.round(endW)),
        error: null
      }
    }));
    onChangeLegTaper(segIndex, { startWidthMm: startW, endWidthMm: endW });
  };

  const handleTaperInputChange = (
    segIndex: number,
    seg: FlashingSegment,
    field: 'start' | 'end',
    rawValue: string
  ) => {
    const currentDraft = taperDrafts[seg.id] || {
      startText: String(Math.round(getSegmentStartWidthMm(seg))),
      endText: String(Math.round(getSegmentEndWidthMm(seg))),
      error: null
    };
    const nextStartText = field === 'start' ? rawValue : currentDraft.startText;
    const nextEndText = field === 'end' ? rawValue : currentDraft.endText;

    const startNum = Number(nextStartText);
    const endNum = Number(nextEndText);

    const validation = validateSegmentTaper(
      { startWidthMm: startNum, endWidthMm: endNum },
      MIN_LEG_WIDTH_MM,
      MAX_LEG_WIDTH_MM
    );

    if (nextStartText.trim() === '' || nextEndText.trim() === '') {
      setTaperDrafts((prev) => ({
        ...prev,
        [seg.id]: {
          startText: nextStartText,
          endText: nextEndText,
          error: 'Enter both start and end widths (mm).'
        }
      }));
      return;
    }

    if (!validation.valid) {
      setTaperDrafts((prev) => ({
        ...prev,
        [seg.id]: {
          startText: nextStartText,
          endText: nextEndText,
          error: validation.error || 'Invalid taper width.'
        }
      }));
      return;
    }

    setTaperDrafts((prev) => ({
      ...prev,
      [seg.id]: {
        startText: nextStartText,
        endText: nextEndText,
        error: null
      }
    }));
    onChangeLegTaper(segIndex, {
      startWidthMm: Math.round(startNum * 10) / 10,
      endWidthMm: Math.round(endNum * 10) / 10
    });
  };

  const hasTaperValidationErrors = Object.values(taperDrafts).some((d) => Boolean(d?.error));
  const totalRunLm = Math.round(Math.max(1, pieceCount) * Math.max(0.2, pieceLengthLm) * 100) / 100;

  return (
    <div className="flex flex-col h-full bg-slate-950 text-slate-100">
      <div className="flex-1 overflow-y-auto px-2.5 sm:px-3 py-2 space-y-2">
        {/* 1. COMPACT QUICK TEMPLATES STRIP */}
        <section className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setTemplatesExpanded((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-slate-300 hover:text-white cursor-pointer"
            >
              <span>Templates</span>
              {!templatesExpanded && (
                <span className="text-sky-400 font-semibold normal-case tracking-normal">
                  ({activeTemplateShort})
                </span>
              )}
              {templatesExpanded ? (
                <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenAllTemplates}
                className="text-[11px] font-semibold text-sky-400 hover:text-sky-300 cursor-pointer whitespace-nowrap"
              >
                All Presets
              </button>
              <button
                type="button"
                onClick={onSwitchToDraw}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-300 hover:text-white cursor-pointer whitespace-nowrap"
              >
                <PenTool className="w-3 h-3 text-slate-400" />
                <span>Draw</span>
              </button>
            </div>
          </div>

          {templatesExpanded && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {quickItems.map(({ preset, shortLabel }) => {
                const isCurrent = activeTemplateId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onSelectTemplate(preset)}
                    className={`shrink-0 h-9 px-2.5 rounded-lg border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      isCurrent
                        ? 'bg-sky-950/90 border-sky-400 text-white'
                        : 'bg-slate-900 border-slate-800 hover:border-slate-600 text-slate-200'
                    }`}
                  >
                    <svg viewBox="0 0 24 16" className="w-5 h-3.5 shrink-0" aria-hidden="true">
                      <polyline
                        points={buildQuickShapeMiniSvgPoints(preset)}
                        fill="none"
                        stroke={isCurrent ? '#38bdf8' : '#94a3b8'}
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span className="text-[11px] font-bold leading-none">{shortLabel}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* 2. COMPACT FIELD SPEC STRIP (PAINT TOGGLE CHIPS, MATERIAL, COLOUR, RUN) */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/90 p-2 sm:p-2.5 space-y-2">
          {/* Compact Paint Side Segmented Chips */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300 whitespace-nowrap">
              Paint Face
            </span>
            <div className="inline-flex items-center bg-slate-950 border border-slate-800 rounded-lg p-0.5 gap-0.5">
              {(['outside', 'inside'] as const).map((side) => {
                const active = normalizedPaint === side;
                return (
                  <button
                    key={side}
                    type="button"
                    onClick={() => onChangePaintSide(side)}
                    className={`min-h-8 px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-red-600 text-white shadow-xs'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-xs shrink-0 ${
                        active ? 'bg-white' : 'bg-red-500/65'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{side === 'outside' ? 'Outside' : 'Inside'}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Coil Material + Colour */}
          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">
                Gauge / Spec
              </label>
              <select
                value={materialKey}
                onChange={(e) => onChangeMaterialKey(e.target.value)}
                className="w-full min-h-9 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-white outline-none focus:border-sky-500"
              >
                {Object.values(STANDARD_SHEET_MATERIALS).map((mat) => (
                  <option key={mat.id} value={mat.id}>
                    {mat.thicknessMm.toFixed(2)}mm · {mat.name.replace(/Kiwicolour®|The Roofing Store|Architectural/g, '').trim()}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">
                Colour
              </label>
              <div className="relative flex items-center">
                <span
                  className="w-3 h-3 rounded-sm border border-white/30 absolute left-2 pointer-events-none"
                  style={{ backgroundColor: paintHex }}
                />
                <select
                  value={colorName}
                  onChange={(e) => onChangeColorName(e.target.value)}
                  className="w-full min-h-9 bg-slate-950 border border-slate-700 rounded-lg pl-7 pr-2 py-1 text-xs font-semibold text-white outline-none focus:border-sky-500"
                >
                  {COLORSTEEL_SWATCHES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  {!COLORSTEEL_SWATCHES.includes(colorName) && (
                    <option value={colorName}>{colorName}</option>
                  )}
                </select>
              </div>
            </div>
          </div>

          {/* Run Length & Quantity */}
          <div className="grid grid-cols-3 gap-1.5 items-end">
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">
                Sticks
              </label>
              <input
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                value={pieceCount}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  onChangePieceCount(Number.isFinite(val) && val >= 1 ? val : 1);
                }}
                className="w-full min-h-9 bg-slate-950 border border-slate-700 focus:border-sky-500 rounded-lg px-2 py-1 font-mono text-sm font-bold text-white tabular-nums outline-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">
                Len (m)
              </label>
              <input
                type="number"
                inputMode="decimal"
                min="0.3"
                max="12"
                step="0.1"
                value={pieceLengthLm}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  if (Number.isFinite(val) && val > 0) {
                    onChangePieceLengthLm(val);
                  }
                }}
                className="w-full min-h-9 bg-slate-950 border border-slate-700 focus:border-sky-500 rounded-lg px-2 py-1 font-mono text-sm font-bold text-white tabular-nums outline-none"
              />
            </div>
            <div className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 min-h-9 flex flex-col justify-center">
              <span className="text-[9px] text-slate-400 leading-none uppercase">Run</span>
              <span className="font-mono text-xs font-bold text-emerald-400 tabular-nums mt-0.5 whitespace-nowrap">
                {totalRunLm.toFixed(2)} lm
              </span>
            </div>
          </div>

          {engineeringSummary && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800 text-[11px] font-mono tabular-nums">
              <span className="text-slate-300">
                Blank:{' '}
                <strong className="text-emerald-400">
                  {engineeringSummary.isTapered
                    ? `${engineeringSummary.startBlankWidthMm}→${engineeringSummary.endBlankWidthMm}mm`
                    : `${engineeringSummary.developedBlankWidthMm}mm`}
                </strong>
              </span>
              <span className="text-slate-400">
                Slit {engineeringSummary.recommendedSlitWidthMm}mm · {engineeringSummary.girthTier}
              </span>
            </div>
          )}
        </section>

        {/* 3. ORDERED LEG LIST (ANCHORED KINEMATICS) */}
        <section className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Legs &amp; Bends ({segments.length})
            </h2>
            <button
              type="button"
              onClick={onOpenShopAdvanced}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-300 hover:text-sky-300 cursor-pointer whitespace-nowrap"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Shop / Advanced</span>
            </button>
          </div>

          {segments.map((seg, idx) => {
            const isSelected = selectedSegIndex === idx;
            const isLocked = Boolean(seg.locked);
            const hasBendAfter = idx < segments.length - 1;
            const tapered = isSegmentTapered(seg) || Boolean(taperOpenMap[seg.id]);
            const draft = taperDrafts[seg.id] || {
              startText: String(Math.round(getSegmentStartWidthMm(seg))),
              endText: String(Math.round(getSegmentEndWidthMm(seg))),
              error: null
            };
            const bendAngle = typeof seg.angleDeg === 'number' ? seg.angleDeg : 90;
            const bendDir = seg.turnDirection === -1 ? 'DOWN' : 'UP';

            return (
              <div
                key={seg.id}
                ref={(el) => {
                  legRowRefs.current[idx] = el;
                }}
                onClick={() => onSelectSegment(idx)}
                className={`rounded-xl border p-2 sm:p-2.5 space-y-2 transition-colors ${
                  isSelected
                    ? 'bg-slate-900 border-sky-500/80 ring-1 ring-sky-500/40'
                    : 'bg-slate-900/65 border-slate-800 hover:border-slate-700'
                }`}
              >
                {/* Leg Card Top Row */}
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono text-xs font-extrabold text-white px-1.5 py-0.5 rounded bg-slate-800 tabular-nums">
                      L{idx + 1}
                    </span>
                    <select
                      value={seg.kind === 'hem' ? 'open_hem' : seg.kind || 'leg'}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => onChangeLegKind(idx, e.target.value as FlashingSegmentKind)}
                      aria-label={`Leg ${idx + 1} type`}
                      className="min-h-8 bg-slate-950 border border-slate-700 rounded-lg px-2 py-0.5 text-xs font-semibold text-slate-100 outline-none focus:border-sky-500 cursor-pointer"
                    >
                      {FIELD_LEG_KINDS.map((k) => (
                        <option key={k.value} value={k.value}>
                          {k.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleEnableTaper(idx, seg, !tapered);
                      }}
                      className={`min-h-8 px-2 py-0.5 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                        tapered
                          ? 'bg-amber-600/90 border-amber-400 text-white'
                          : 'bg-slate-950 border-slate-700 text-slate-300 hover:text-white'
                      }`}
                      title="Toggle start/end taper on this leg"
                    >
                      {tapered ? 'Tapered' : 'Taper'}
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleLegLock(idx);
                      }}
                      className={`min-h-8 min-w-8 flex items-center justify-center rounded-lg border cursor-pointer transition-colors ${
                        isLocked
                          ? 'bg-amber-950/90 border-amber-500/80 text-amber-300'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                      title={isLocked ? 'Unlock leg length' : 'Lock leg length against accidental edit'}
                      aria-label={isLocked ? `Unlock leg ${idx + 1}` : `Lock leg ${idx + 1}`}
                    >
                      {isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                    </button>

                    {segments.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteLeg(idx);
                        }}
                        className="min-h-8 min-w-8 flex items-center justify-center rounded-lg border border-slate-800 bg-slate-950 text-slate-400 hover:text-rose-400 hover:border-rose-700 cursor-pointer transition-colors"
                        title={`Delete leg ${idx + 1}`}
                        aria-label={`Delete leg ${idx + 1}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Primary Width Input(s) */}
                {!tapered ? (
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        type="number"
                        inputMode="decimal"
                        min="1"
                        max={MAX_LEG_WIDTH_MM}
                        disabled={isLocked}
                        value={Math.round(seg.lengthMm)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          const parsed = parseFloat(e.target.value);
                          if (Number.isFinite(parsed) && parsed > 0) {
                            onChangeLegLength(idx, Math.round(parsed));
                          }
                        }}
                        aria-label={`Leg ${idx + 1} width in mm`}
                        className={`w-full min-h-10 bg-slate-950 border rounded-lg pl-3 pr-11 py-1.5 font-mono text-base font-bold tabular-nums outline-none ${
                          isLocked
                            ? 'border-amber-800/60 text-amber-200/70 cursor-not-allowed'
                            : 'border-slate-700 focus:border-sky-400 text-white'
                        }`}
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-400 pointer-events-none">
                        {isLocked ? 'Locked' : 'mm'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] font-bold text-slate-400 block mb-0.5">
                          Start Width (mm)
                        </label>
                        <input
                          type="number"
                          inputMode="decimal"
                          disabled={isLocked}
                          value={draft.startText}
                          onChange={(e) => handleTaperInputChange(idx, seg, 'start', e.target.value)}
                          className={`w-full min-h-10 bg-slate-950 border rounded-lg px-2.5 py-1.5 font-mono text-sm font-bold tabular-nums outline-none ${
                            draft.error
                              ? 'border-rose-500 text-rose-200'
                              : isLocked
                              ? 'border-amber-800/60 text-amber-200/70 cursor-not-allowed'
                              : 'border-slate-700 focus:border-amber-400 text-white'
                          }`}
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-400 block mb-0.5">
                          End Width (mm)
                        </label>
                        <input
                          type="number"
                          inputMode="decimal"
                          disabled={isLocked}
                          value={draft.endText}
                          onChange={(e) => handleTaperInputChange(idx, seg, 'end', e.target.value)}
                          className={`w-full min-h-10 bg-slate-950 border rounded-lg px-2.5 py-1.5 font-mono text-sm font-bold tabular-nums outline-none ${
                            draft.error
                              ? 'border-rose-500 text-rose-200'
                              : isLocked
                              ? 'border-amber-800/60 text-amber-200/70 cursor-not-allowed'
                              : 'border-slate-700 focus:border-amber-400 text-white'
                          }`}
                        />
                      </div>
                    </div>
                    {draft.error && (
                      <p className="text-[11px] font-semibold text-rose-400 flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{draft.error}</span>
                      </p>
                    )}
                  </div>
                )}

                {/* Bend After Leg Row (anchored pivot at vertex idx + 1) */}
                {hasBendAfter && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="pt-1.5 border-t border-slate-800/80 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Bend {idx + 1} (After L{idx + 1})
                      </span>

                      <button
                        type="button"
                        onClick={() => onFlipBendDirection(idx)}
                        className={`min-h-7 px-2 py-0.5 rounded-md border text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                          bendDir === 'UP'
                            ? 'bg-sky-950/80 border-sky-700 text-sky-200'
                            : 'bg-amber-950/80 border-amber-700 text-amber-200'
                        }`}
                        title="Flip fold turn direction (UP / DOWN)"
                      >
                        <ArrowUpDown className="w-3 h-3" />
                        <span>{bendDir}</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      <div className="relative w-18 shrink-0">
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          max="179"
                          value={Math.round(bendAngle)}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            if (Number.isFinite(val) && val >= 0 && val <= 179) {
                              onChangeBendAngle(idx, Math.round(val));
                            }
                          }}
                          aria-label={`Bend ${idx + 1} interior angle in degrees`}
                          className="w-full min-h-9 bg-slate-950 border border-slate-700 focus:border-amber-400 rounded-lg pl-2 pr-5 py-1 font-mono text-sm font-bold text-white tabular-nums outline-none"
                        />
                        <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-400 pointer-events-none">
                          °
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1 flex-1">
                        {QUICK_BEND_PRESETS.map((preset) => {
                          const isCurrentAngle = Math.round(bendAngle) === preset.angleDeg;
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => onChangeBendAngle(idx, preset.angleDeg, preset.kind)}
                              className={`min-h-9 px-2 py-1 rounded-lg font-mono text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                                isCurrentAngle
                                  ? 'bg-amber-500 text-slate-950'
                                  : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                              }`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={onAddLeg}
            className="w-full min-h-10 rounded-xl border border-dashed border-slate-700 hover:border-sky-500 bg-slate-900/40 hover:bg-slate-900 text-sky-300 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Add Leg</span>
          </button>
        </section>

        {/* Manufacturability quick summary */}
        {validationReport && (
          <div>
            {!validationReport.isValid ? (
              <div className="p-2 rounded-xl bg-rose-950/60 border border-rose-700/70 text-rose-200 text-[11px] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">{validationReport.errors[0]?.message}</div>
                  <div className="opacity-85 mt-0.5">{validationReport.errors[0]?.remedy}</div>
                </div>
              </div>
            ) : validationReport.hasWarnings ? (
              <div className="p-2 rounded-xl bg-amber-950/50 border border-amber-700/60 text-amber-200 text-[11px] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>{validationReport.warnings[0]?.message}</span>
              </div>
            ) : (
              <div className="px-2.5 py-1.5 rounded-xl bg-emerald-950/35 border border-emerald-800/50 text-emerald-300 text-[11px] flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Passes NZ folder limits ({engineeringSummary?.materialSpec.thicknessMm ?? 0.55}mm).</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 4. SLEEK PERSISTENT BOTTOM ACTION BAR */}
      <div
        className={`border-t border-slate-800 bg-slate-950 px-2.5 sm:px-3 py-2 shrink-0 flex items-center gap-2 ${
          isMobile ? 'pb-[max(0.5rem,env(safe-area-inset-bottom))]' : ''
        }`}
      >
        {!assignmentContext && onSaveProfileOnly && (
          <button
            type="button"
            onClick={onSaveProfileOnly}
            disabled={!canSubmit || hasTaperValidationErrors}
            className="min-h-10 px-3 py-2 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-slate-200 font-bold text-xs cursor-pointer transition-colors whitespace-nowrap shrink-0"
            title="Save profile to project library without adding an order line"
          >
            Save Library
          </button>
        )}

        <button
          type="button"
          onClick={onPrimarySubmit}
          disabled={!canSubmit || hasTaperValidationErrors}
          className="flex-1 min-h-10 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-md cursor-pointer transition-colors whitespace-nowrap"
        >
          {assignmentContext ? (
            <>
              <Check className="w-4 h-4 shrink-0" />
              <span className="truncate">Save &amp; Assign to {assignmentContext.lineLabel}</span>
            </>
          ) : (
            <>
              <ShoppingCart className="w-4 h-4 shrink-0" />
              <span>Save &amp; Add to Order</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
