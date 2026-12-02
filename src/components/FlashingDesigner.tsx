import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Project,
  FlashingProfile,
  FlashingSegment,
  FlashingSegmentKind,
  FlashingEndTreatment,
  FlashingEndTreatmentType,
  CanonicalPaintSide,
  SegmentTaper
} from '../types/crm';
import {
  X,
  Plus,
  Trash2,
  Undo2,
  Check,
  ChevronLeft,
  BookOpen,
  ZoomIn,
  ZoomOut,
  Maximize2,
  RotateCcw,
  Sliders,
  FlipHorizontal,
  ArrowLeftRight,
  Scissors,
  AlertTriangle,
  CheckCircle2,
  ArrowRight
} from 'lucide-react';
import {
  ARCHITECTURAL_FLASHING_PRESETS,
  FlashingTemplatePreset,
  STANDARD_SHEET_MATERIALS,
  calculateDevelopedBlankWidth,
  classifyGirthTier,
  calculateFlashingEngineering,
  computeUnfoldedBlankLayout,
  validateFlashingManufacturability,
  resolveMaterialKeyFromName,
  resolveColorsteelHex,
  reverseFlashingSegments,
  splitFlashingSegment
} from '../utils/sheetMetalGeometry';
import {
  Point2D,
  buildDisplayProfileGeometry,
  computeLegDimensions,
  computeBendAngleAnnotations,
  fitProfileToView,
  fitSegmentToView,
  orthoSnapPoint,
  dist
} from '../utils/flashingDrawingEngine';
import {
  DEFAULT_PROFILE_ORIGIN,
  addLegToChain,
  applyBendAngleChange,
  applyBendTurnDirectionChange,
  applyLegLengthChange,
  applyLegTaperChange,
  buildAnchoredProfilePoints,
  canonicalizeProfileForSave,
  extractStartHeadingDeg,
  getSegmentEndWidthMm,
  getSegmentStartWidthMm,
  isSegmentTapered,
  normalizeFlashingSegments,
  normalizePaintSide,
  toggleLegLock
} from '../utils/flashingKinematics';
import { useDeviceDetection } from '../hooks/useDeviceDetection';
import { FlashingThreeViewer } from './flashing/FlashingThreeViewer';
import { FieldLegListPanel } from './flashing/FieldLegListPanel';

interface Props {
  project: Project;
  activeMemberName?: string;
  onUpdateProject: (project: Project) => void;
  onClose: () => void;
  initialProfileId?: string | null;
  onSaveToLibrary?: (profile: FlashingProfile) => 'saved' | 'duplicate' | 'storage-error';
  onAddOrderLine?: (
    profile: FlashingProfile,
    quantity: number,
    pieceLengthLm: number,
    notes?: string
  ) => void;
  assignmentContext?: {
    lineLabel: string;
    flashingKindLabel: string;
    trueSlopeLengthM: number;
    defaultCategory?: string;
    defaultName?: string;
  };
  onAssignProfile?: (profile: FlashingProfile) => void;
  embedded?: boolean;
}

type Mode = 'field' | 'draw';
type ViewMode = 'profile' | 'blank' | '3d';
type SnapAngleMode = 'free' | 'angle45' | 'ortho90';
type InspectorTab = 'geometry' | 'spec' | 'bends';

const FLASHING_ORDER_STORAGE_KEY = 'archtech_flashing_orders';

const SEGMENT_KINDS: {
  value: FlashingSegment['kind'];
  label: string;
  shortLabel: string;
  defaultMm: number;
}[] = [
  { value: 'leg', label: 'Standard Leg', shortLabel: 'Leg', defaultMm: 100 },
  { value: 'crush_fold', label: 'Crush Fold (0°)', shortLabel: 'Crush 0°', defaultMm: 14 },
  { value: 'closed_hem', label: 'Closed Hem (0°)', shortLabel: 'Closed Hem', defaultMm: 14 },
  { value: 'open_hem', label: 'Open Hem (5°)', shortLabel: 'Open Hem', defaultMm: 15 },
  { value: 'drip', label: 'Drip Edge / Kick', shortLabel: 'Drip', defaultMm: 18 },
  { value: 'return', label: 'Return Upstand', shortLabel: 'Return', defaultMm: 15 },
  { value: 'safety_fold', label: 'Safety Edge', shortLabel: 'Safety', defaultMm: 15 }
];

function formatSegmentKindShort(kind?: FlashingSegment['kind']): string {
  const found = SEGMENT_KINDS.find((k) => k.value === kind);
  return found ? found.shortLabel : 'Leg';
}

const END_TREATMENT_OPTIONS: { type: FlashingEndTreatmentType; label: string; defaultTurnMm?: number }[] = [
  { type: 'square', label: 'Square Cut (0mm)' },
  { type: 'mitre_left_45', label: '45° Left Mitre' },
  { type: 'mitre_right_45', label: '45° Right Mitre' },
  { type: 'stop_end', label: '25mm Folded Stop-End', defaultTurnMm: 25 },
  { type: 'kick_out', label: '20mm Kick-Out Apron', defaultTurnMm: 20 }
];

const COLORSTEEL_SWATCH_OPTIONS = [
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

function uid(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function matchStarterPreset(flashingKindLabel?: string): FlashingTemplatePreset {
  const q = (flashingKindLabel || '').toLowerCase();
  const findById = (id: string) => ARCHITECTURAL_FLASHING_PRESETS.find((p) => p.id === id);
  if (q.includes('barge')) return findById('preset-barge-roll') || ARCHITECTURAL_FLASHING_PRESETS[0];
  if (q.includes('ridge') || q.includes('hip')) return findById('preset-ventilated-ridge') || ARCHITECTURAL_FLASHING_PRESETS[0];
  if (q.includes('valley')) return findById('preset-valley-gutter') || ARCHITECTURAL_FLASHING_PRESETS[0];
  if (q.includes('drip') || q.includes('eave')) return findById('preset-eave-drip-starter') || ARCHITECTURAL_FLASHING_PRESETS[0];
  if (q.includes('parapet') || q.includes('cap')) return findById('preset-parapet-capping') || ARCHITECTURAL_FLASHING_PRESETS[0];
  return findById('preset-apron-kick') || ARCHITECTURAL_FLASHING_PRESETS[0];
}

function angleBetween(a: Point2D, b: Point2D, c: Point2D): number {
  const v1 = { x: a.x - b.x, y: a.y - b.y };
  const v2 = { x: c.x - b.x, y: c.y - b.y };
  const dotVal = v1.x * v2.x + v1.y * v2.y;
  const crossVal = v1.x * v2.y - v1.y * v2.x;
  const ang = (Math.atan2(Math.abs(crossVal), dotVal) * 180) / Math.PI;
  return Math.round(Math.abs(ang));
}

function pointsToSegments(points: Point2D[], pxPerMm: number = 1.0): FlashingSegment[] {
  if (points.length < 2) return [];
  const segs: FlashingSegment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const lengthMm = Math.max(1, Math.round(dist(points[i], points[i + 1]) / pxPerMm));
    let angleDeg = 90;
    let turnDirection: -1 | 1 = 1;

    if (i < points.length - 2) {
      const a = points[i];
      const b = points[i + 1];
      const c = points[i + 2];
      angleDeg = angleBetween(a, b, c);
      const headingIn = Math.atan2(-(b.y - a.y), b.x - a.x);
      const headingOut = Math.atan2(-(c.y - b.y), c.x - b.x);
      let delta = ((headingOut - headingIn) * 180) / Math.PI;
      while (delta > 180) delta -= 360;
      while (delta < -180) delta += 360;
      turnDirection = delta < 0 ? -1 : 1;
    }

    segs.push({
      id: uid('seg'),
      lengthMm,
      angleDeg,
      turnDirection,
      kind: 'leg',
      taper: null
    });
  }
  return segs;
}

function segmentsToPoints(
  segments: FlashingSegment[],
  origin: Point2D = DEFAULT_PROFILE_ORIGIN,
  pxPerMm: number = 1.0,
  startHeadingDeg: number = 0
): Point2D[] {
  const pts = buildAnchoredProfilePoints(segments, origin, startHeadingDeg, false);
  if (Math.abs(pxPerMm - 1.0) < 1e-6) return pts;
  return pts.map((p) => ({
    x: origin.x + (p.x - origin.x) * pxPerMm,
    y: origin.y + (p.y - origin.y) * pxPerMm
  }));
}

function pointsToGeometryMm(points: Point2D[], pxPerMm: number = 1.0): { x: number; y: number }[] {
  if (!points.length) return [];
  const origin = points[0];
  return points.map((p) => ({
    x: (p.x - origin.x) / pxPerMm,
    y: -(p.y - origin.y) / pxPerMm
  }));
}

function geometryMmToPoints(
  geometry: { x: number; y: number }[],
  origin: Point2D = DEFAULT_PROFILE_ORIGIN,
  pxPerMm: number = 1.0
): Point2D[] {
  return geometry.map((p) => ({
    x: origin.x + p.x * pxPerMm,
    y: origin.y - p.y * pxPerMm
  }));
}

export const FlashingDesigner: React.FC<Props> = ({
  project,
  activeMemberName = 'Lead Detailer',
  onUpdateProject,
  onClose,
  initialProfileId = null,
  onSaveToLibrary,
  onAddOrderLine,
  assignmentContext,
  onAssignProfile,
  embedded = false
}) => {
  const anyProj = project as Project & { flashingProfiles?: FlashingProfile[] };
  const profiles = anyProj.flashingProfiles || [];

  const starterPreset = useMemo(
    () => matchStarterPreset(assignmentContext?.flashingKindLabel),
    [assignmentContext?.flashingKindLabel]
  );

  const [selectedId, setSelectedId] = useState<string | null>(() => {
    if (initialProfileId) return initialProfileId;
    return profiles.length > 0 ? profiles[0].id : null;
  });
  const selected = profiles.find((p) => p.id === selectedId) || null;

  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(() =>
    selected ? null : starterPreset.id
  );

  const [mode, setMode] = useState<Mode>('field');
  const [viewMode, setViewMode] = useState<ViewMode>('profile');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('geometry');
  const [bendSortMode, setBendSortMode] = useState<'draw' | 'recommended'>('recommended');

  const [profileName, setProfileName] = useState<string>(
    () => selected?.name || assignmentContext?.defaultName || starterPreset.name
  );

  // Canonical working segments & points (synced from selected profile or starter preset)
  const [workingSegments, setWorkingSegments] = useState<FlashingSegment[]>(() => {
    if (selected?.segments?.length) {
      return normalizeFlashingSegments(selected.segments);
    }
    return normalizeFlashingSegments(starterPreset.segments || []);
  });

  const [points, setPoints] = useState<Point2D[]>(() => {
    if (
      selected &&
      selected.segments?.length &&
      selected.geometryPointsMm?.length === selected.segments.length + 1
    ) {
      return geometryMmToPoints(selected.geometryPointsMm, DEFAULT_PROFILE_ORIGIN, 1.0);
    }
    const segs = selected?.segments?.length
      ? normalizeFlashingSegments(selected.segments)
      : normalizeFlashingSegments(starterPreset.segments || []);
    return buildAnchoredProfilePoints(
      segs,
      DEFAULT_PROFILE_ORIGIN,
      selected?.startHeadingDeg ?? 0,
      false
    );
  });

  const [undoPointsStack, setUndoPointsStack] = useState<Point2D[][]>([]);
  const [cursor, setCursor] = useState<Point2D | null>(null);

  // Material, colour, paint side & run length state
  const [materialKey, setMaterialKey] = useState<string>(() =>
    selected?.materialKey ||
    starterPreset.materialKey ||
    resolveMaterialKeyFromName(selected?.material || project.material, selected?.thicknessMm)
  );
  const [colorName, setColorName] = useState<string>(
    () => selected?.colorName || project.colorName || starterPreset.colorName || 'FlaxPod'
  );
  const [paintSide, setPaintSide] = useState<CanonicalPaintSide>(() =>
    normalizePaintSide(selected?.paintSide ?? starterPreset.paintSide)
  );
  const [pieceCount, setPieceCount] = useState<number>(() =>
    Math.max(1, selected?.pieceCount || 4)
  );
  const [pieceLengthLm, setPieceLengthLm] = useState<number>(() => {
    if (selected?.pieceLengthLm && selected.pieceLengthLm > 0) return selected.pieceLengthLm;
    if (assignmentContext?.trueSlopeLengthM) {
      return Math.round(Math.min(12, Math.max(0.5, assignmentContext.trueSlopeLengthM)) * 10) / 10;
    }
    return 3.0;
  });
  const [libraryScope, setLibraryScope] = useState<'company' | 'job'>(
    () => selected?.libraryScope || 'job'
  );
  const [leftEnd, setLeftEnd] = useState<FlashingEndTreatment>(
    () =>
      selected?.endTreatments?.left ||
      starterPreset.endTreatments?.left || { type: 'square', label: 'Square Cut' }
  );
  const [rightEnd, setRightEnd] = useState<FlashingEndTreatment>(
    () =>
      selected?.endTreatments?.right ||
      starterPreset.endTreatments?.right || { type: 'square', label: 'Square Cut' }
  );

  // Active selection & inline canvas popovers
  const [selectedSegIndex, setSelectedSegIndex] = useState<number | null>(0);
  const [selectedBendIndex, setSelectedBendIndex] = useState<number | null>(null);
  const [inlineLengthOverlay, setInlineLengthOverlay] = useState<{
    segIndex: number;
    value: string;
    leftPx: number;
    topPx: number;
    basePoints: Point2D[];
    baseSegments: FlashingSegment[];
  } | null>(null);
  const [inlineBendOverlay, setInlineBendOverlay] = useState<{
    bendIndex: number;
    value: string;
    leftPx: number;
    topPx: number;
  } | null>(null);

  const { isMobile } = useDeviceDetection();

  // Shop / Advanced drawer collapsed by default so field chrome stays minimal
  const [showInspector, setShowInspector] = useState<boolean>(false);

  const [showPresetsModal, setShowPresetsModal] = useState(false);
  const [presetCategoryFilter, setPresetCategoryFilter] = useState<string>('all');
  const [showSavedSheet, setShowSavedSheet] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Drawing constraints (used inside Advanced Draw + canvas vertex drag)
  const [snapAngleMode, setSnapAngleMode] = useState<SnapAngleMode>('angle45');
  const [snapToGrid, setSnapToGrid] = useState(true);

  // Viewport & Zoom
  const [viewBox, setViewBox] = useState({ x: -50, y: -50, w: 500, h: 400 });
  const [zoomPercent, setZoomPercent] = useState(100);

  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Interaction pointers & pinch
  const activePointers = useRef(new Map<number, { x: number; y: number }>());
  const gestureStart = useRef<{
    distance: number;
    midpoint: Point2D;
    viewBox: { x: number; y: number; w: number; h: number };
  } | null>(null);
  const draggedVertex = useRef<number | null>(null);
  const isPanning = useRef(false);
  const panStart = useRef<{ x: number; y: number; viewBoxX: number; viewBoxY: number } | null>(null);
  const pendingDrawTap = useRef<{ pointerId: number; point: Point2D } | null>(null);
  const drawBackupRef = useRef<{ points: Point2D[]; segments: FlashingSegment[] } | null>(null);
  const hasManualViewportTransformRef = useRef<boolean>(false);

  const toast = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 2800);
  };

  const persistProfiles = (next: FlashingProfile[]) => {
    onUpdateProject({ ...project, flashingProfiles: next } as Project);
  };

  const pushUndoSnapshot = (pts: Point2D[]) => {
    if (pts.length === 0) return;
    setUndoPointsStack((prev) => [...prev.slice(-19), pts.map((pt) => ({ ...pt }))]);
  };

  const [svgViewportSize, setSvgViewportSize] = useState<{ w: number; h: number }>({
    w: 600,
    h: 420
  });

  useEffect(() => {
    const el = svgRef.current || containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = svgRef.current?.clientWidth || containerRef.current?.clientWidth || 600;
      const h = svgRef.current?.clientHeight || containerRef.current?.clientHeight || 420;
      if (w > 0 && h > 0) {
        setSvgViewportSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [viewMode, showInspector, mode, isMobile]);

  const modelUnitsPerScreenPixel = useMemo(() => {
    const scaleX = viewBox.w / Math.max(1, svgViewportSize.w);
    const scaleY = viewBox.h / Math.max(1, svgViewportSize.h);
    return Math.max(0.02, Math.max(scaleX, scaleY));
  }, [viewBox.w, viewBox.h, svgViewportSize.w, svgViewportSize.h]);

  const segments = useMemo(() => {
    if (mode === 'draw') return pointsToSegments(points, 1.0);
    return workingSegments;
  }, [mode, points, workingSegments]);

  const displayGeometry = useMemo(() => {
    return buildDisplayProfileGeometry(points, segments, modelUnitsPerScreenPixel, paintSide);
  }, [points, segments, modelUnitsPerScreenPixel, paintSide]);

  const clientToSvg = useCallback(
    (clientX: number, clientY: number): Point2D | null => {
      const svg = svgRef.current;
      if (!svg) return null;
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const ctm = svg.getScreenCTM();
      if (!ctm) return null;
      const sp = pt.matrixTransform(ctm.inverse());
      return { x: sp.x, y: sp.y };
    },
    []
  );

  const gridStep = useMemo(() => {
    const targetMm = modelUnitsPerScreenPixel * 28;
    const magnitude = Math.pow(10, Math.floor(Math.log10(Math.max(1, targetMm))));
    const normalized = targetMm / magnitude;
    const niceMm = (normalized < 1.5 ? 1 : normalized < 3.5 ? 2 : normalized < 7.5 ? 5 : 10) * magnitude;
    return Math.max(5, niceMm);
  }, [modelUnitsPerScreenPixel]);

  const snapPoint = (p: Point2D): Point2D => {
    if (!snapToGrid) return p;
    return {
      x: Math.round(p.x / gridStep) * gridStep,
      y: Math.round(p.y / gridStep) * gridStep
    };
  };

  // Load selected profile when `selectedId` changes
  useEffect(() => {
    if (!selected) return;
    const normSegs = normalizeFlashingSegments(selected.segments || []);
    setProfileName(selected.name);
    setPaintSide(normalizePaintSide(selected.paintSide));
    setMaterialKey(
      selected.materialKey ||
        resolveMaterialKeyFromName(selected.material || project.material, selected.thicknessMm)
    );
    setColorName(selected.colorName || project.colorName || 'FlaxPod');
    setLibraryScope(selected.libraryScope || (selected.isTemplate ? 'company' : 'job'));
    setLeftEnd(selected.endTreatments?.left || { type: 'square', label: 'Square Cut' });
    setRightEnd(selected.endTreatments?.right || { type: 'square', label: 'Square Cut' });
    if (selected.pieceCount && selected.pieceCount > 0) setPieceCount(selected.pieceCount);
    if (selected.pieceLengthLm && selected.pieceLengthLm > 0) setPieceLengthLm(selected.pieceLengthLm);
    setWorkingSegments(normSegs);
    setSelectedSegIndex(0);
    setSelectedBendIndex(null);

    const pts =
      selected.geometryPointsMm?.length === normSegs.length + 1
        ? geometryMmToPoints(selected.geometryPointsMm, DEFAULT_PROFILE_ORIGIN, 1.0)
        : buildAnchoredProfilePoints(
            normSegs,
            DEFAULT_PROFILE_ORIGIN,
            selected.startHeadingDeg ?? 0,
            false
          );
    setPoints(pts);

    if (pts.length >= 2) {
      hasManualViewportTransformRef.current = false;
      setTimeout(() => {
        handleFitToProfile(pts);
      }, 50);
    }
  }, [selectedId]);

  // Fit starter points on initial mount
  useEffect(() => {
    if (points.length >= 2) {
      hasManualViewportTransformRef.current = false;
      const t = setTimeout(() => handleFitToProfile(points), 60);
      return () => clearTimeout(t);
    }
  }, []);

  // Keep 2D profile well-framed automatically when viewport height/width or view mode changes
  useEffect(() => {
    if (
      viewMode === 'profile' &&
      points.length >= 2 &&
      !hasManualViewportTransformRef.current &&
      svgViewportSize.w > 120 &&
      svgViewportSize.h > 120
    ) {
      handleFitToProfile(points);
    }
  }, [svgViewportSize.w, svgViewportSize.h, viewMode]);

  const activeMaterialSpec = STANDARD_SHEET_MATERIALS[materialKey] || STANDARD_SHEET_MATERIALS['vitor_055'];
  const paintedHex = useMemo(() => resolveColorsteelHex(colorName, '#2c2f2c'), [colorName]);

  const handleFitToProfile = (pts: Point2D[] = points) => {
    if (pts.length < 2 || !svgRef.current) return;
    hasManualViewportTransformRef.current = false;
    const clientW = svgRef.current.clientWidth || svgViewportSize.w || window.innerWidth;
    const clientH = svgRef.current.clientHeight || svgViewportSize.h || window.innerHeight;
    const fitPts =
      pts === points && displayGeometry.displayVertices.length >= 2
        ? [...pts, ...displayGeometry.displayVertices]
        : pts;
    const fit = fitProfileToView(fitPts, clientW, clientH, 0.15);
    setViewBox({ x: fit.x, y: fit.y, w: fit.w, h: fit.h });
    setZoomPercent(fit.zoomPercent);
  };

  const handleFitSelected = () => {
    if (selectedSegIndex === null || points.length < 2 || !svgRef.current) {
      handleFitToProfile();
      return;
    }
    hasManualViewportTransformRef.current = true;
    const dispSeg = displayGeometry.displaySegments[selectedSegIndex];
    const p1 = dispSeg ? dispSeg.p1 : points[selectedSegIndex];
    const p2 = dispSeg ? dispSeg.p2 : points[selectedSegIndex + 1];
    if (!p1 || !p2) return;
    const clientW = svgRef.current.clientWidth || svgViewportSize.w || window.innerWidth;
    const clientH = svgRef.current.clientHeight || svgViewportSize.h || window.innerHeight;
    const fit = fitSegmentToView(p1, p2, clientW, clientH);
    setViewBox({ x: fit.x, y: fit.y, w: fit.w, h: fit.h });
    setZoomPercent(fit.zoomPercent);
    toast(`Focused on Leg ${selectedSegIndex + 1}`);
  };

  const handleResetView = () => {
    hasManualViewportTransformRef.current = false;
    if (points.length >= 2) {
      handleFitToProfile();
    } else {
      const aspect = svgViewportSize.h / Math.max(1, svgViewportSize.w);
      const w = 500;
      const h = Math.round(w * aspect);
      setViewBox({ x: -50, y: -50, w, h });
      setZoomPercent(Math.round((svgViewportSize.w / w) * 100));
    }
  };

  const applyZoomAtSvgPoint = useCallback(
    (factor: number, anchor?: Point2D) => {
      hasManualViewportTransformRef.current = true;
      const minW = Math.max(18, svgViewportSize.w * 0.04);
      const maxW = Math.max(6000, svgViewportSize.w * 16);
      setViewBox((v) => {
        const aspect = v.h / Math.max(1e-4, v.w);
        const newW = Math.max(minW, Math.min(maxW, v.w * factor));
        const newH = newW * aspect;
        const ax = anchor ? anchor.x : v.x + v.w / 2;
        const ay = anchor ? anchor.y : v.y + v.h / 2;
        const rx = (ax - v.x) / Math.max(1e-4, v.w);
        const ry = (ay - v.y) / Math.max(1e-4, v.h);
        setZoomPercent(Math.round((svgViewportSize.w / newW) * 100));
        return {
          x: ax - rx * newW,
          y: ay - ry * newH,
          w: newW,
          h: newH
        };
      });
    },
    [svgViewportSize.w]
  );

  const handleZoom = (factor: number) => {
    applyZoomAtSvgPoint(factor);
  };

  const buildProfileSnapshot = (
    segsInput: FlashingSegment[],
    ptsInput: Point2D[],
    overrides?: Partial<FlashingProfile>
  ): FlashingProfile => {
    const cleanSegs = normalizeFlashingSegments(segsInput);
    const matKey = overrides?.materialKey || materialKey;
    const matSpec = STANDARD_SHEET_MATERIALS[matKey] || activeMaterialSpec;
    const normPaint = normalizePaintSide(overrides?.paintSide ?? paintSide);
    const lenLm = overrides?.pieceLengthLm ?? pieceLengthLm;
    const qty = overrides?.pieceCount ?? pieceCount;

    const engCalc = calculateFlashingEngineering(
      cleanSegs.map((s, idx) => ({
        id: s.id || `l-${idx}`,
        lengthMm: s.lengthMm,
        taper: s.taper ?? null,
        interiorAngleDeg: idx < cleanSegs.length - 1 ? s.angleDeg ?? 90 : undefined,
        turnDirection: s.turnDirection ?? 1,
        kind: (s.kind === 'hem' ? 'open_hem' : s.kind) as any,
        hemGapMm: s.hemGapMm
      })),
      matKey,
      lenLm,
      qty,
      { paintSide: normPaint, endTreatments: overrides?.endTreatments || { left: leftEnd, right: rightEnd } }
    );
    const blank = engCalc.developedBlankWidthMm;
    const tier = classifyGirthTier(blank);
    const taperMeta = engCalc.isTapered
      ? {
          enabled: true,
          startBlankWidthMm: engCalc.startBlankWidthMm,
          endBlankWidthMm: engCalc.endBlankWidthMm
        }
      : undefined;

    const endPayload = overrides?.endTreatments || {
      left: leftEnd,
      right: rightEnd
    };

    const startHeading = extractStartHeadingDeg(ptsInput, selected?.startHeadingDeg ?? 0);

    const base: FlashingProfile = selected
      ? {
          ...selected,
          name: profileName.trim() || selected.name,
          category: selected.category || assignmentContext?.defaultCategory || 'Barge & Edge',
          segments: cleanSegs,
          geometryPointsMm: pointsToGeometryMm(ptsInput, 1.0),
          startHeadingDeg: startHeading,
          material: matSpec.name,
          materialKey: matKey,
          thicknessMm: matSpec.thicknessMm,
          insideRadiusMm: matSpec.defaultInsideRadiusMm,
          kFactor: matSpec.kFactor,
          colorName,
          paintSide: normPaint,
          pieceCount: qty,
          pieceLengthLm: lenLm,
          libraryScope,
          linkedProjectId: libraryScope === 'job' ? project.id : selected.linkedProjectId,
          endTreatments: endPayload,
          taper: taperMeta,
          developedLengthMm: blank,
          developedBlankWidthMm: blank,
          girthTier: tier,
          updatedAt: new Date().toISOString(),
          ...overrides
        }
      : {
          id: uid('fp'),
          name:
            profileName.trim() ||
            assignmentContext?.defaultName ||
            `Custom Flashing ${profiles.length + 1}`,
          category: assignmentContext?.defaultCategory || 'Barge & Edge',
          segments: cleanSegs,
          geometryPointsMm: pointsToGeometryMm(ptsInput, 1.0),
          startHeadingDeg: startHeading,
          material: matSpec.name,
          materialKey: matKey,
          colorName,
          thicknessMm: matSpec.thicknessMm,
          insideRadiusMm: matSpec.defaultInsideRadiusMm,
          kFactor: matSpec.kFactor,
          paintSide: normPaint,
          pieceCount: qty,
          pieceLengthLm: lenLm,
          libraryScope,
          linkedProjectId: libraryScope === 'job' ? project.id : undefined,
          endTreatments: endPayload,
          taper: taperMeta,
          developedLengthMm: blank,
          developedBlankWidthMm: blank,
          girthTier: tier,
          status: 'approved',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          ...overrides
        };

    return canonicalizeProfileForSave(base);
  };

  const commitPointsAsProfile = (
    pts: Point2D[],
    overrides?: Partial<FlashingProfile>,
    explicitSegs?: FlashingSegment[]
  ): FlashingProfile | null => {
    if (pts.length < 2) return null;
    const baseSegs =
      explicitSegs ||
      pointsToSegments(pts, 1.0).map((segment, index) => ({
        ...segment,
        id: workingSegments[index]?.id || segment.id,
        kind: workingSegments[index]?.kind || segment.kind,
        hemGapMm: workingSegments[index]?.hemGapMm,
        locked: workingSegments[index]?.locked,
        taper: workingSegments[index]?.taper ?? null
      }));

    const canonical = buildProfileSnapshot(baseSegs, pts, overrides);
    setWorkingSegments(canonical.segments);

    if (selected) {
      persistProfiles(profiles.map((p) => (p.id === selected.id ? canonical : p)));
    } else {
      persistProfiles([canonical, ...profiles]);
      setSelectedId(canonical.id);
    }
    return canonical;
  };

  /**
   * Commits any active Field/Draw edit cleanly to project profiles & library.
   */
  const commitCurrentProfile = (): FlashingProfile | null => {
    if (points.length < 2 || segments.length === 0) return null;
    const saved = commitPointsAsProfile(
      points,
      undefined,
      mode === 'draw' ? undefined : workingSegments
    );
    return saved;
  };

  const handleSaveAndAddOrder = () => {
    const saved = commitCurrentProfile();
    if (!saved) {
      toast('Add at least one leg or choose a template first');
      return;
    }
    onSaveToLibrary?.(saved);

    if (onAssignProfile && assignmentContext) {
      onAssignProfile(saved);
      return;
    }

    const runSummary = `${pieceCount} pcs × ${pieceLengthLm}m`;
    const notesText = `${colorName} · Paint ${saved.paintSide}${saved.taper?.enabled ? ' · Tapered' : ''} (${runSummary})`;

    if (onAddOrderLine) {
      onAddOrderLine(saved, pieceCount, pieceLengthLm, notesText);
      toast(`Saved & added ${saved.name} (${runSummary}) to order`);
      return;
    }

    try {
      const raw = localStorage.getItem(FLASHING_ORDER_STORAGE_KEY);
      const existing: unknown[] = raw ? JSON.parse(raw) : [];
      const line = {
        id: uid('fl-order'),
        projectId: project.id,
        projectName: project.title,
        profileId: saved.id,
        profileName: saved.name,
        quantity: pieceCount,
        pieceLengthLm,
        totalLinearMetres: Math.round(pieceCount * pieceLengthLm * 100) / 100,
        girthTier: saved.girthTier,
        developedBlankWidthMm: saved.developedBlankWidthMm,
        notes: notesText,
        createdAt: new Date().toISOString(),
        status: 'Ready for production'
      };
      localStorage.setItem(FLASHING_ORDER_STORAGE_KEY, JSON.stringify([line, ...(Array.isArray(existing) ? existing : [])]));
      toast(`Saved & queued ${line.totalLinearMetres} lm of ${saved.name} in Production Orders`);
    } catch {
      toast(`Saved ${saved.name} to Flashing Library`);
    }
  };

  const handleSaveProfileOnly = () => {
    const saved = commitCurrentProfile();
    if (!saved) return;
    onSaveToLibrary?.(saved);
    toast(`Saved ${saved.name} to Flashing Library`);
  };

  const handleCommitAndAssign = () => {
    handleSaveAndAddOrder();
  };

  const applyWorkingMutation = (
    nextSegs: FlashingSegment[],
    nextPts: Point2D[],
    extraMeta?: Partial<FlashingProfile>
  ) => {
    setWorkingSegments(nextSegs);
    setPoints(nextPts);
    if (selected) {
      const updated = buildProfileSnapshot(nextSegs, nextPts, extraMeta);
      persistProfiles(profiles.map((p) => (p.id === selected.id ? updated : p)));
    }
  };

  const updateSelectedSpecMetadata = (patch: Partial<FlashingProfile>) => {
    if (!selected) return;
    const updated = buildProfileSnapshot(workingSegments, points, patch);
    persistProfiles(profiles.map((p) => (p.id === selected.id ? updated : p)));
  };

  // ANCHORED KINEMATIC HANDLERS
  const handleChangeLegLength = (segIndex: number, newLengthMm: number) => {
    pushUndoSnapshot(points);
    const res = applyLegLengthChange(workingSegments, points, segIndex, newLengthMm, {
      respectLock: true
    });
    if (res.blockedByLock) {
      toast(res.reason || `Leg ${segIndex + 1} is locked`);
      return;
    }
    applyWorkingMutation(res.segments, res.points);
  };

  const handleChangeBendAngle = (
    bendIndex: number,
    angleDeg: number,
    kind?: FlashingSegmentKind
  ) => {
    pushUndoSnapshot(points);
    const res = applyBendAngleChange(workingSegments, points, bendIndex, angleDeg, {
      kind
    });
    applyWorkingMutation(res.segments, res.points);
  };

  const handleFlipBendDirection = (bendIndex: number) => {
    pushUndoSnapshot(points);
    const res = applyBendTurnDirectionChange(workingSegments, points, bendIndex);
    applyWorkingMutation(res.segments, res.points);
  };

  const handleToggleLegLock = (segIndex: number) => {
    const nextSegs = toggleLegLock(workingSegments, segIndex);
    const isNowLocked = Boolean(nextSegs[segIndex]?.locked);
    applyWorkingMutation(nextSegs, points);
    toast(isNowLocked ? `Leg ${segIndex + 1} locked` : `Leg ${segIndex + 1} unlocked`);
  };

  const handleChangeLegTaper = (segIndex: number, taper: SegmentTaper | null) => {
    pushUndoSnapshot(points);
    const res = applyLegTaperChange(workingSegments, points, segIndex, taper);
    if (res.blockedByLock) {
      toast(res.reason || `Leg ${segIndex + 1} is locked`);
      return;
    }
    if (res.validationError) {
      toast(res.validationError);
      return;
    }
    applyWorkingMutation(res.segments, res.points);
  };

  const handleAddLeg = () => {
    pushUndoSnapshot(points);
    const res = addLegToChain(workingSegments, points, { lengthMm: 50, prevBendAngleDeg: 90 });
    applyWorkingMutation(res.segments, res.points);
    setSelectedSegIndex(res.segments.length - 1);
    setTimeout(() => handleFitToProfile(res.points), 40);
  };

  const updateSegmentAt = (index: number, patch: Partial<FlashingSegment>) => {
    if (index < 0 || index >= workingSegments.length) return;
    if (typeof patch.lengthMm === 'number') {
      handleChangeLegLength(index, patch.lengthMm);
    }
    if (typeof patch.angleDeg === 'number' || typeof patch.turnDirection === 'number') {
      const nextAngle =
        typeof patch.angleDeg === 'number'
          ? patch.angleDeg
          : workingSegments[index]?.angleDeg ?? 90;
      pushUndoSnapshot(points);
      const res = applyBendAngleChange(workingSegments, points, index, nextAngle, {
        turnDirection: patch.turnDirection,
        kind: patch.kind
      });
      applyWorkingMutation(res.segments, res.points);
      return;
    }
    if ('endLengthMm' in patch || 'taper' in patch) {
      if (patch.taper !== undefined) {
        handleChangeLegTaper(index, patch.taper);
      } else if (typeof patch.endLengthMm === 'number') {
        handleChangeLegTaper(index, {
          startWidthMm: getSegmentStartWidthMm(workingSegments[index]),
          endWidthMm: patch.endLengthMm
        });
      } else {
        handleChangeLegTaper(index, null);
      }
      return;
    }
    if (patch.kind) {
      changeSegmentKind(index, patch.kind);
    }
  };

  /**
   * Switches a segment's Detail Kind (leg -> crush_fold -> open_hem) while keeping vertex 0..i anchored.
   */
  const changeSegmentKind = (segIndex: number, nextKind: FlashingSegment['kind']) => {
    if (segIndex < 0 || segIndex >= workingSegments.length) return;
    pushUndoSnapshot(points);

    const bendIdx =
      segIndex === workingSegments.length - 1 && segIndex > 0 ? segIndex - 1 : segIndex;
    const currentBendAngle = workingSegments[bendIdx]?.angleDeg ?? 90;
    let nextBendAngle: number | undefined = undefined;

    if (nextKind === 'crush_fold' || nextKind === 'closed_hem') {
      nextBendAngle = 0;
    } else if (nextKind === 'open_hem') {
      nextBendAngle = currentBendAngle > 15 || currentBendAngle <= 2 ? 5 : currentBendAngle;
    } else if (nextKind === 'safety_fold') {
      if (currentBendAngle > 45 || currentBendAngle <= 2) nextBendAngle = 15;
    } else if (nextKind === 'drip') {
      if (currentBendAngle <= 15) nextBendAngle = 135;
    } else if (nextKind === 'leg' || nextKind === 'return') {
      if (currentBendAngle <= 5) nextBendAngle = 90;
    }

    let nextSegs = workingSegments.map((s, i) => {
      if (i !== segIndex) return s;
      return {
        ...s,
        kind: nextKind,
        ...(nextKind === 'open_hem' && !s.hemGapMm ? { hemGapMm: 2.0 } : {})
      };
    });

    let nextPts = points;
    if (nextBendAngle !== undefined && bendIdx < nextSegs.length - 1) {
      const res = applyBendAngleChange(nextSegs, points, bendIdx, nextBendAngle, {
        kind: bendIdx === segIndex ? nextKind : undefined
      });
      nextSegs = res.segments;
      nextPts = res.points;
    }

    applyWorkingMutation(nextSegs, nextPts);
    toast(`Leg ${segIndex + 1} -> ${formatSegmentKindShort(nextKind)}`);
  };

  const applySegmentLengthFromBaseline = (
    index: number,
    newLengthMm: number,
    basePts: Point2D[],
    baseSegs: FlashingSegment[]
  ) => {
    const res = applyLegLengthChange(baseSegs, basePts, index, newLengthMm, {
      respectLock: true
    });
    if (res.blockedByLock) {
      toast(res.reason || `Leg ${index + 1} is locked`);
      return;
    }
    applyWorkingMutation(res.segments, res.points);
  };

  const projectSvgAnchorToOverlayPx = (anchorSvgPt: Point2D) => {
    let leftPx = 180;
    let topPx = 120;
    const svg = svgRef.current;
    const container = containerRef.current;
    if (svg && container) {
      const cRect = container.getBoundingClientRect();
      const ctm = svg.getScreenCTM();
      if (ctm) {
        const pt = svg.createSVGPoint();
        pt.x = anchorSvgPt.x;
        pt.y = anchorSvgPt.y;
        const screenPt = pt.matrixTransform(ctm);
        leftPx = Math.max(108, Math.min(cRect.width - 108, screenPt.x - cRect.left));
        topPx = Math.max(54, Math.min(cRect.height - 96, screenPt.y - cRect.top));
      } else {
        leftPx = Math.max(108, cRect.width / 2);
        topPx = Math.max(54, cRect.height / 2);
      }
    }
    return { leftPx, topPx };
  };

  const openInlineLengthOverlay = (
    segIndex: number,
    lengthMm: number,
    anchorSvgPt: Point2D
  ) => {
    setInlineBendOverlay(null);
    setSelectedSegIndex(segIndex);
    setSelectedBendIndex(null);
    const { leftPx, topPx } = projectSvgAnchorToOverlayPx(anchorSvgPt);
    setInlineLengthOverlay({
      segIndex,
      value: String(Math.round(lengthMm)),
      leftPx,
      topPx,
      basePoints: points.map((pt) => ({ ...pt })),
      baseSegments: segments.map((s) => ({ ...s }))
    });
  };

  const openInlineBendOverlay = (
    bendIndex: number,
    interiorAngleDeg: number,
    anchorSvgPt: Point2D
  ) => {
    setInlineLengthOverlay(null);
    setSelectedBendIndex(bendIndex);
    setSelectedSegIndex(bendIndex);
    const { leftPx, topPx } = projectSvgAnchorToOverlayPx(anchorSvgPt);
    setInlineBendOverlay({
      bendIndex,
      value: String(Math.round(interiorAngleDeg)),
      leftPx,
      topPx
    });
  };

  const handleLoadPreset = (preset: FlashingTemplatePreset) => {
    const segs = normalizeFlashingSegments(
      (preset.segments || []).map((s) => ({ ...s, id: uid('seg') }))
    );
    const matKey = preset.materialKey || preset.defaultMaterial || 'vitor_055';
    const side = normalizePaintSide(preset.paintSide);
    const nextColor = colorName || project.colorName || preset.colorName || 'FlaxPod';

    setActiveTemplateId(preset.id);
    setSelectedId(null);
    setProfileName(preset.name);
    setPaintSide(side);
    setMaterialKey(matKey);
    setColorName(nextColor);
    setLeftEnd(preset.endTreatments?.left || { type: 'square', label: 'Square Cut' });
    setRightEnd(preset.endTreatments?.right || { type: 'square', label: 'Square Cut' });
    setWorkingSegments(segs);

    const pts = buildAnchoredProfilePoints(segs, DEFAULT_PROFILE_ORIGIN, 0, false);
    setPoints(pts);
    setMode('field');
    setSelectedSegIndex(0);
    setSelectedBendIndex(null);
    setShowPresetsModal(false);
    toast(`Loaded ${preset.name}`);

    setTimeout(() => {
      handleFitToProfile(pts);
    }, 50);
  };

  const flipProfile = () => {
    if (points.length < 2) return;
    pushUndoSnapshot(points);
    const xs = points.map((p) => p.x);
    const centreX = (Math.min(...xs) + Math.max(...xs)) / 2;
    const flippedPoints = points.map((p) => ({ x: 2 * centreX - p.x, y: p.y }));
    const flippedSegs = workingSegments.map((s) => ({
      ...s,
      turnDirection: (s.turnDirection === -1 ? 1 : -1) as -1 | 1
    }));
    applyWorkingMutation(flippedSegs, flippedPoints);
    toast('Profile mirrored horizontally');
  };

  const reverseProfileDirection = () => {
    if (points.length < 2) return;
    pushUndoSnapshot(points);
    const reversedSegs = normalizeFlashingSegments(reverseFlashingSegments(workingSegments));
    const origin = points[points.length - 1] || DEFAULT_PROFILE_ORIGIN;
    const pPrev = points[points.length - 2];
    const startHeading =
      pPrev && origin
        ? (Math.atan2(-(pPrev.y - origin.y), pPrev.x - origin.x) * 180) / Math.PI
        : 0;
    const revPts = buildAnchoredProfilePoints(reversedSegs, origin, startHeading, false);
    applyWorkingMutation(reversedSegs, revPts, { startHeadingDeg: startHeading });
    setSelectedSegIndex(0);
    toast('Reversed leg sequence (L1 ↔ Last)');
  };

  const handleSplitSelectedEdge = () => {
    if (selectedSegIndex === null || workingSegments.length >= 16) return;
    if (workingSegments[selectedSegIndex]?.locked) {
      toast(`Unlock Leg ${selectedSegIndex + 1} before splitting`);
      return;
    }
    pushUndoSnapshot(points);
    const splitSegs = normalizeFlashingSegments(
      splitFlashingSegment(workingSegments, selectedSegIndex, 0.5)
    );
    const origin = points[0] || DEFAULT_PROFILE_ORIGIN;
    const startHeading = extractStartHeadingDeg(points, selected?.startHeadingDeg ?? 0);
    const newPts = buildAnchoredProfilePoints(splitSegs, origin, startHeading, false);
    applyWorkingMutation(splitSegs, newPts);
    toast(`Split Leg ${selectedSegIndex + 1} into two legs`);
  };

  const handleUndo = () => {
    if (undoPointsStack.length === 0) return;
    const prev = undoPointsStack[undoPointsStack.length - 1];
    setUndoPointsStack((s) => s.slice(0, -1));
    setPoints(prev);
    if (mode !== 'draw' && prev.length >= 2) {
      const rebuiltSegs = pointsToSegments(prev, 1.0).map((s, idx) => ({
        ...s,
        id: workingSegments[idx]?.id || s.id,
        kind: workingSegments[idx]?.kind || s.kind,
        locked: workingSegments[idx]?.locked,
        taper: workingSegments[idx]?.taper ?? null
      }));
      applyWorkingMutation(rebuiltSegs, prev);
    }
    toast('Undid last geometry change');
  };

  const deleteEdgeAt = (targetIdx?: number) => {
    if (mode === 'draw') {
      if (points.length === 0) return;
      pushUndoSnapshot(points);
      setPoints((prev) => prev.slice(0, -1));
      return;
    }
    if (workingSegments.length <= 1) {
      toast('Cannot delete the only leg');
      return;
    }
    pushUndoSnapshot(points);
    const idxToRemove =
      typeof targetIdx === 'number' && targetIdx >= 0 && targetIdx < workingSegments.length
        ? targetIdx
        : workingSegments.length - 1;
    const nextSegments = workingSegments.filter((_, idx) => idx !== idxToRemove);
    const origin = points[0] || DEFAULT_PROFILE_ORIGIN;
    const startHeading = extractStartHeadingDeg(points, selected?.startHeadingDeg ?? 0);
    const nextPoints = buildAnchoredProfilePoints(nextSegments, origin, startHeading, false);
    applyWorkingMutation(nextSegments, nextPoints);
    setSelectedSegIndex(Math.max(0, Math.min(idxToRemove, nextSegments.length - 1)));
    toast(`Removed Leg ${idxToRemove + 1}`);
  };

  // Canvas pointer event handlers
  const handlePointerDown = (e: React.PointerEvent) => {
    const svg = svgRef.current;
    if (svg) {
      try {
        svg.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.current.size >= 2) {
      pendingDrawTap.current = null;
      isPanning.current = false;
      const pair = Array.from(activePointers.current.values()).slice(0, 2);
      gestureStart.current = {
        distance: Math.max(1, dist(pair[0], pair[1])),
        midpoint: { x: (pair[0].x + pair[1].x) / 2, y: (pair[0].y + pair[1].y) / 2 },
        viewBox: { ...viewBox }
      };
      return;
    }

    const p = clientToSvg(e.clientX, e.clientY);
    if (!p) return;

    if (e.button === 1 || e.buttons === 4) {
      isPanning.current = true;
      panStart.current = { x: e.clientX, y: e.clientY, viewBoxX: viewBox.x, viewBoxY: viewBox.y };
      return;
    }

    if (viewMode === 'blank') {
      isPanning.current = true;
      panStart.current = { x: e.clientX, y: e.clientY, viewBoxX: viewBox.x, viewBoxY: viewBox.y };
      return;
    }

    if (mode === 'draw') {
      if (inlineLengthOverlay) setInlineLengthOverlay(null);
      if (inlineBendOverlay) setInlineBendOverlay(null);
      pendingDrawTap.current = { pointerId: e.pointerId, point: snapPoint(p) };
      return;
    }

    // Field interactive canvas editing
    const hitR = 14 * modelUnitsPerScreenPixel;
    const dispVerts =
      displayGeometry.displayVertices.length === points.length
        ? displayGeometry.displayVertices
        : points;

    for (let i = 0; i < dispVerts.length; i++) {
      if (dist(dispVerts[i], p) < hitR || dist(points[i], p) < hitR) {
        pushUndoSnapshot(points);
        draggedVertex.current = i;
        if (i > 0 && i < points.length) {
          setSelectedBendIndex(i - 1);
          setSelectedSegIndex(i - 1);
        } else {
          setSelectedSegIndex(0);
        }
        return;
      }
    }

    // Hit test against separated display segments first so crushed parallel legs select cleanly
    const dispSegs = displayGeometry.displaySegments;
    let bestSegIdx: number | null = null;
    let bestDist = hitR + 6 * modelUnitsPerScreenPixel;
    for (let i = 0; i < dispSegs.length; i++) {
      const s = dispSegs[i];
      const ab = { x: s.p2.x - s.p1.x, y: s.p2.y - s.p1.y };
      const l2 = ab.x * ab.x + ab.y * ab.y;
      const t =
        l2 > 1e-6 ? Math.max(0, Math.min(1, ((p.x - s.p1.x) * ab.x + (p.y - s.p1.y) * ab.y) / l2)) : 0;
      const proj = { x: s.p1.x + t * ab.x, y: s.p1.y + t * ab.y };
      const dSeg = dist(p, proj);
      if (dSeg < bestDist) {
        bestDist = dSeg;
        bestSegIdx = i;
      }
    }
    if (bestSegIdx !== null) {
      setSelectedSegIndex(bestSegIdx);
      setSelectedBendIndex(null);
      return;
    }

    isPanning.current = true;
    panStart.current = { x: e.clientX, y: e.clientY, viewBoxX: viewBox.x, viewBoxY: viewBox.y };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (activePointers.current.has(e.pointerId)) {
      activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    const svg = svgRef.current;
    const gesture = gestureStart.current;
    if (svg && gesture && activePointers.current.size >= 2) {
      const pair = Array.from(activePointers.current.values()).slice(0, 2);
      const currentDistance = Math.max(1, dist(pair[0], pair[1]));
      const midpoint = { x: (pair[0].x + pair[1].x) / 2, y: (pair[0].y + pair[1].y) / 2 };
      const rect = svg.getBoundingClientRect();
      const aspect = gesture.viewBox.h / Math.max(1e-4, gesture.viewBox.w);
      const minW = Math.max(18, svgViewportSize.w * 0.04);
      const maxW = Math.max(6000, svgViewportSize.w * 16);
      const scale = gesture.distance / currentDistance;
      const w = Math.max(minW, Math.min(maxW, gesture.viewBox.w * scale));
      const h = w * aspect;
      const nx = (gesture.midpoint.x - rect.left) / Math.max(1, rect.width);
      const ny = (gesture.midpoint.y - rect.top) / Math.max(1, rect.height);
      const anchorX = gesture.viewBox.x + nx * gesture.viewBox.w;
      const anchorY = gesture.viewBox.y + ny * gesture.viewBox.h;
      const dx = ((midpoint.x - gesture.midpoint.x) * gesture.viewBox.w) / Math.max(1, rect.width);
      const dy = ((midpoint.y - gesture.midpoint.y) * gesture.viewBox.h) / Math.max(1, rect.height);
      hasManualViewportTransformRef.current = true;
      setViewBox({ x: anchorX - nx * w - dx, y: anchorY - ny * h - dy, w, h });
      setZoomPercent(Math.round((svgViewportSize.w / w) * 100));
      return;
    }

    if (isPanning.current && panStart.current && svg) {
      hasManualViewportTransformRef.current = true;
      const pan = panStart.current;
      const rect = svg.getBoundingClientRect();
      const dxPx = e.clientX - pan.x;
      const dyPx = e.clientY - pan.y;
      const dxModel = (dxPx / Math.max(1, rect.width)) * viewBox.w;
      const dyModel = (dyPx / Math.max(1, rect.height)) * viewBox.h;
      const nextX = pan.viewBoxX - dxModel;
      const nextY = pan.viewBoxY - dyModel;
      setViewBox((v) => ({ ...v, x: nextX, y: nextY }));
      return;
    }

    const p = clientToSvg(e.clientX, e.clientY);
    if (!p) return;

    // Anchored vertex drag in field mode: never distorts legs 0..vIndex-2
    if (mode === 'field' && draggedVertex.current !== null && points.length >= 2) {
      const vIndex = draggedVertex.current;
      let nextPt = snapPoint(p);
      if (snapAngleMode !== 'free' && vIndex > 0) {
        nextPt = orthoSnapPoint(
          points[vIndex - 1],
          nextPt,
          snapAngleMode === 'ortho90' ? 'ortho90' : 'angle45',
          10
        );
      }

      if (vIndex === 0) {
        const dx = nextPt.x - points[0].x;
        const dy = nextPt.y - points[0].y;
        setPoints(points.map((pt) => ({ x: pt.x + dx, y: pt.y + dy })));
        return;
      }

      const segIdx = vIndex - 1;
      const targetSeg = workingSegments[segIdx];
      const newLen = targetSeg?.locked
        ? targetSeg.lengthMm
        : Math.max(5, Math.round(dist(points[segIdx], nextPt)));

      if (vIndex === 1) {
        const newHeading =
          (Math.atan2(-(nextPt.y - points[0].y), nextPt.x - points[0].x) * 180) / Math.PI;
        const nextSegs = workingSegments.map((s, idx) =>
          idx === 0
            ? {
                ...s,
                lengthMm: newLen,
                ...(s.taper ? { taper: { startWidthMm: newLen, endWidthMm: s.taper.endWidthMm } } : {})
              }
            : s
        );
        const nextPts = buildAnchoredProfilePoints(nextSegs, points[0], newHeading, false);
        setWorkingSegments(nextSegs);
        setPoints(nextPts);
        return;
      }

      const bendIdx = vIndex - 2;
      const a = points[bendIdx];
      const b = points[bendIdx + 1];
      const headingIn = Math.atan2(-(b.y - a.y), b.x - a.x);
      const headingOut = Math.atan2(-(nextPt.y - b.y), nextPt.x - b.x);
      let deltaDeg = ((headingOut - headingIn) * 180) / Math.PI;
      while (deltaDeg > 180) deltaDeg -= 360;
      while (deltaDeg < -180) deltaDeg += 360;
      const turnDir: -1 | 1 = deltaDeg < 0 ? -1 : 1;
      const interiorDeg = Math.max(0, Math.min(179, Math.round(180 - Math.abs(deltaDeg))));

      const lenRes = targetSeg?.locked
        ? { segments: workingSegments, points }
        : applyLegLengthChange(workingSegments, points, segIdx, newLen, { respectLock: false });
      const bendRes = applyBendAngleChange(lenRes.segments, lenRes.points, bendIdx, interiorDeg, {
        turnDirection: turnDir
      });
      setWorkingSegments(bendRes.segments);
      setPoints(bendRes.points);
      return;
    }

    setCursor(p);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    activePointers.current.delete(e.pointerId);
    if (activePointers.current.size < 2) gestureStart.current = null;
    isPanning.current = false;
    panStart.current = null;

    if (draggedVertex.current !== null) {
      draggedVertex.current = null;
      if (points.length >= 2 && selected) {
        commitPointsAsProfile(points, undefined, workingSegments);
      }
    }

    const pending = pendingDrawTap.current;
    if (pending && pending.pointerId === e.pointerId && mode === 'draw' && viewMode === 'profile') {
      pendingDrawTap.current = null;
      let nextPt = pending.point;

      if (snapAngleMode !== 'free' && points.length > 0) {
        nextPt = orthoSnapPoint(
          points[points.length - 1],
          nextPt,
          snapAngleMode === 'ortho90' ? 'ortho90' : 'angle45',
          12
        );
      }

      pushUndoSnapshot(points);
      setPoints((prev) => [...prev, nextPt]);
      setSelectedSegIndex(points.length > 0 ? points.length - 1 : 0);
    }
  };

  // Native non-passive wheel listener for trackpad pinch, pan, and mouse wheel zoom
  useEffect(() => {
    const el = containerRef.current;
    if (!el || viewMode === '3d') return;
    const onWheelNative = (e: WheelEvent) => {
      e.preventDefault();
      if (!e.ctrlKey && !e.metaKey && e.deltaMode === 0 && (Math.abs(e.deltaX) > 1.5 || e.shiftKey)) {
        hasManualViewportTransformRef.current = true;
        const dx = (e.shiftKey && Math.abs(e.deltaX) < 1 ? e.deltaY : e.deltaX) * modelUnitsPerScreenPixel;
        const dy = (e.shiftKey && Math.abs(e.deltaX) < 1 ? 0 : e.deltaY) * modelUnitsPerScreenPixel;
        setViewBox((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
        return;
      }

      const p = clientToSvg(e.clientX, e.clientY);
      if (!p) return;
      const rawDelta = e.deltaMode === 1 ? e.deltaY * 18 : e.deltaY;
      const clampedDelta = Math.max(-55, Math.min(55, rawDelta));
      const sensitivity = e.ctrlKey || e.metaKey ? 0.011 : 0.0034;
      const factor = Math.exp(clampedDelta * sensitivity);
      applyZoomAtSvgPoint(factor, p);
    };
    el.addEventListener('wheel', onWheelNative, { passive: false });
    return () => el.removeEventListener('wheel', onWheelNative);
  }, [viewMode, clientToSvg, applyZoomAtSvgPoint, modelUnitsPerScreenPixel]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if (e.key === 'f' || e.key === 'F') {
        handleFitToProfile();
      } else if (e.key === 'Escape') {
        setSelectedSegIndex(null);
        setSelectedBendIndex(null);
        setInlineLengthOverlay(null);
        setInlineBendOverlay(null);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        deleteEdgeAt(selectedSegIndex ?? undefined);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        if (segments.length > 0) {
          setSelectedSegIndex((prev) =>
            prev === null
              ? 0
              : (prev + (e.shiftKey ? -1 : 1) + segments.length) % segments.length
          );
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [points, segments, selectedSegIndex, undoPointsStack]);

  const legsForEng = useMemo(
    () =>
      segments.map((s, idx) => ({
        id: s.id || `l-${idx}`,
        lengthMm: getSegmentStartWidthMm(s),
        taper: s.taper ?? null,
        endLengthMm: s.endLengthMm,
        interiorAngleDeg: idx < segments.length - 1 ? s.angleDeg ?? 90 : undefined,
        turnDirection: s.turnDirection ?? 1,
        kind: (s.kind === 'hem' ? 'open_hem' : s.kind) as any,
        hemGapMm: s.hemGapMm
      })),
    [segments]
  );

  const pieceLengthForValidation = Math.min(12, Math.max(0.3, pieceLengthLm));

  const engineeringSummary = useMemo(() => {
    if (!legsForEng.length) return null;
    return calculateFlashingEngineering(
      legsForEng,
      materialKey,
      pieceLengthForValidation,
      pieceCount,
      {
        paintSide,
        endTreatments: { left: leftEnd, right: rightEnd }
      }
    );
  }, [legsForEng, materialKey, pieceLengthForValidation, pieceCount, paintSide, leftEnd, rightEnd]);

  const endPoints = useMemo(() => {
    if (!engineeringSummary?.isTapered || points.length < 2) return points;
    const origin = points[0] || DEFAULT_PROFILE_ORIGIN;
    const startHeading = extractStartHeadingDeg(points, selected?.startHeadingDeg ?? 0);
    return buildAnchoredProfilePoints(segments, origin, startHeading, true);
  }, [engineeringSummary?.isTapered, points, segments, selected?.startHeadingDeg]);

  const endDisplayGeometry = useMemo(() => {
    if (!engineeringSummary?.isTapered || endPoints.length < 2) return null;
    return buildDisplayProfileGeometry(endPoints, segments, modelUnitsPerScreenPixel, paintSide);
  }, [engineeringSummary?.isTapered, endPoints, segments, modelUnitsPerScreenPixel, paintSide]);

  const validationReport = useMemo(() => {
    if (!legsForEng.length) return null;
    return validateFlashingManufacturability(legsForEng, materialKey, pieceLengthForValidation);
  }, [legsForEng, materialKey, pieceLengthForValidation]);

  const unfoldedBlank = useMemo(() => {
    return computeUnfoldedBlankLayout(
      legsForEng,
      materialKey,
      paintSide,
      Math.round(pieceLengthForValidation * 1000),
      { left: leftEnd, right: rightEnd }
    );
  }, [legsForEng, materialKey, paintSide, pieceLengthForValidation, leftEnd, rightEnd]);

  const developedBlankWidth = engineeringSummary?.developedBlankWidthMm ?? 0;
  const girthTier = engineeringSummary?.girthTier ?? '0-150mm';

  const legDimensions = useMemo(() => {
    return computeLegDimensions(
      points,
      segments,
      modelUnitsPerScreenPixel,
      selectedSegIndex,
      displayGeometry
    );
  }, [points, segments, modelUnitsPerScreenPixel, selectedSegIndex, displayGeometry]);

  const bendAngles = useMemo(() => {
    return computeBendAngleAnnotations(
      points,
      segments,
      modelUnitsPerScreenPixel,
      selectedBendIndex,
      displayGeometry
    );
  }, [points, segments, modelUnitsPerScreenPixel, selectedBendIndex, displayGeometry]);

  const profilePath = displayGeometry.displayPath;

  const liveDrawSegment = useMemo(() => {
    if (mode !== 'draw' || viewMode !== 'profile' || points.length === 0 || !cursor) return null;
    const prev = points[points.length - 1];
    let nextPt = snapPoint(cursor);
    if (snapAngleMode !== 'free') {
      nextPt = orthoSnapPoint(
        prev,
        nextPt,
        snapAngleMode === 'ortho90' ? 'ortho90' : 'angle45',
        12
      );
    }
    const lengthMm = Math.max(1, Math.round(dist(prev, nextPt)));
    return {
      from: prev,
      to: nextPt,
      midpoint: { x: (prev.x + nextPt.x) / 2, y: (prev.y + nextPt.y) / 2 },
      lengthMm,
      path: `M ${prev.x} ${prev.y} L ${nextPt.x} ${nextPt.y}`
    };
  }, [mode, viewMode, points, cursor, snapToGrid, gridStep, snapAngleMode]);

  const paintedFaceData = useMemo(
    () => ({
      path: displayGeometry.paintSidePath,
      labelPt: displayGeometry.paintLabelPt,
      targetPt: displayGeometry.paintTargetPt
    }),
    [displayGeometry]
  );
  const paintedFacePath = paintedFaceData.path;

  const activeSegment = selectedSegIndex !== null ? segments[selectedSegIndex] : null;
  const activeBend =
    selectedBendIndex !== null ? bendAngles.find((b) => b.bendIndex === selectedBendIndex) : null;

  const filteredPresets = useMemo(() => {
    if (presetCategoryFilter === 'all') return ARCHITECTURAL_FLASHING_PRESETS;
    return ARCHITECTURAL_FLASHING_PRESETS.filter((p) => p.category === presetCategoryFilter);
  }, [presetCategoryFilter]);

  // Reusable Interactive Viewport Renderer (2D Profile CAD / 3D Fold / Unfolded Flat Blank)
  const renderViewport = () => {
    if (viewMode === '3d') {
      return (
        <div className="w-full h-full relative overflow-hidden">
          <FlashingThreeViewer
            points={points}
            endPoints={endPoints}
            segments={segments}
            isTapered={engineeringSummary?.isTapered}
            startBlankWidthMm={engineeringSummary?.startBlankWidthMm}
            endBlankWidthMm={engineeringSummary?.endBlankWidthMm}
            thicknessMm={activeMaterialSpec.thicknessMm}
            paintSide={paintSide}
            colorName={colorName}
            leftEnd={leftEnd}
            rightEnd={rightEnd}
            developedBlankWidthMm={developedBlankWidth}
          />
        </div>
      );
    }

    if (viewMode === 'blank') {
      return (
        <div className="w-full h-full relative overflow-auto bg-[#070b12] flex flex-col items-center justify-center p-3 sm:p-6">
          {unfoldedBlank.legSpans.length === 0 ? (
            <p className="text-xs text-slate-400">
              Select a template or add legs to view the unfolded sheet blank.
            </p>
          ) : (
            <div className="w-full max-w-4xl bg-[#0b101d] border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-5 shadow-2xl">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-400 font-bold">
                    Unfolded Flat Pattern · Workshop Slit &amp; Backgauge Sheet
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-white mt-0.5">
                    {profileName || 'Custom Architectural Profile'} · {activeMaterialSpec.name} ({activeMaterialSpec.thicknessMm}mm)
                  </h3>
                  <div className="text-[11px] font-mono text-slate-300 mt-1 tabular-nums">
                    Run: {pieceCount} pcs × {pieceLengthLm.toFixed(2)} m ({Math.round(pieceLengthLm * 1000)} mm stick) ={' '}
                    <strong className="text-white">
                      {(Math.round(pieceCount * pieceLengthLm * 100) / 100).toFixed(2)} lm
                    </strong>
                  </div>
                </div>
                <div className="text-right font-mono text-xs tabular-nums space-y-0.5">
                  <div className="text-emerald-400 font-bold">
                    {unfoldedBlank.isTapered
                      ? `Tapered Blank: ${unfoldedBlank.startBlankWidthMm}mm → ${unfoldedBlank.endBlankWidthMm}mm (Max ${unfoldedBlank.totalBlankWidthMm}mm)`
                      : `Developed Blank: ${unfoldedBlank.totalBlankWidthMm} mm`}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Recommended Slit: {unfoldedBlank.recommendedSlitWidthMm} mm · Paint:{' '}
                    <span className="text-red-400 font-bold">
                      {unfoldedBlank.paintSide === 'inside' ? 'INSIDE UP (Flip for Brake)' : 'OUTSIDE UP'}
                    </span>
                  </div>
                </div>
              </div>

              {/* SVG Unfolded Flat Sheet Strip (Supports Tapered Trapezoids) */}
              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`-30 -45 ${Math.max(200, unfoldedBlank.recommendedSlitWidthMm + 60)} 195`}
                  className="w-full min-w-[540px] h-56"
                >
                  {/* Master Slit Coil Strip Shadow */}
                  <rect
                    x={0}
                    y={20}
                    width={unfoldedBlank.recommendedSlitWidthMm}
                    height={74}
                    fill="#111827"
                    stroke="#334155"
                    strokeDasharray="4 4"
                    strokeWidth="1.2"
                  />
                  <text
                    x={0}
                    y={14}
                    textAnchor="start"
                    fill="#f87171"
                    fontSize="8.5"
                    fontWeight="bold"
                    fontFamily="ui-monospace, monospace"
                  >
                    PAINT FACE: {unfoldedBlank.paintSide.toUpperCase()} ({colorName})
                  </text>
                  <text
                    x={unfoldedBlank.recommendedSlitWidthMm - 4}
                    y={14}
                    textAnchor="end"
                    fill="#94a3b8"
                    fontSize="8.5"
                    fontFamily="ui-monospace, monospace"
                  >
                    Run {Math.round(pieceLengthLm * 1000)}mm × {pieceCount} · Slit {unfoldedBlank.recommendedSlitWidthMm}mm
                  </text>

                  {/* Active Blank Sheet with leg span polygons */}
                  {unfoldedBlank.legSpans.map((span, idx) => {
                    const midTopX = (span.startXMm + span.endXMm) / 2;
                    const midBotX = (span.finishStartXMm + span.finishEndXMm) / 2;
                    const cxSpan = (midTopX + midBotX) / 2;
                    const isSpanTapered = Math.abs(span.flatWidthMm - span.endFlatWidthMm) >= 0.5;
                    return (
                      <g key={span.segIndex}>
                        <polygon
                          points={`${span.startXMm},20 ${span.endXMm},20 ${span.finishEndXMm},94 ${span.finishStartXMm},94`}
                          fill={idx % 2 === 0 ? paintedHex : '#1e293b'}
                          fillOpacity={idx % 2 === 0 ? 0.55 : 0.75}
                          stroke="#94a3b8"
                          strokeWidth="1"
                        />
                        <text
                          x={cxSpan}
                          y={52}
                          textAnchor="middle"
                          fill="#f8fafc"
                          fontSize="10"
                          fontWeight="bold"
                          fontFamily="ui-monospace, monospace"
                        >
                          L{idx + 1}
                        </text>
                        <text
                          x={cxSpan}
                          y={66}
                          textAnchor="middle"
                          fill="#cbd5e1"
                          fontSize="8"
                          fontFamily="ui-monospace, monospace"
                        >
                          {isSpanTapered
                            ? `${span.flatWidthMm}→${span.endFlatWidthMm}`
                            : `${span.flatWidthMm}mm`}
                        </text>
                      </g>
                    );
                  })}

                  {/* Left & Right End Treatment Markers */}
                  {leftEnd.type !== 'square' && (
                    <text
                      x={0}
                      y={108}
                      textAnchor="start"
                      fill="#fbbf24"
                      fontSize="8.5"
                      fontFamily="ui-monospace, monospace"
                    >
                      L-END: {leftEnd.label || leftEnd.type}
                    </text>
                  )}
                  {rightEnd.type !== 'square' && (
                    <text
                      x={unfoldedBlank.totalBlankWidthMm}
                      y={108}
                      textAnchor="end"
                      fill="#fbbf24"
                      fontSize="8.5"
                      fontFamily="ui-monospace, monospace"
                    >
                      R-END: {rightEnd.label || rightEnd.type}
                    </text>
                  )}

                  {/* Bend Centerlines & UP/DOWN + Recommended Sequence callouts */}
                  {unfoldedBlank.bendLines.map((b) => (
                    <g key={b.stepNumber}>
                      <line
                        x1={b.xMm}
                        y1={12}
                        x2={b.endXMm}
                        y2={104}
                        stroke={b.bendDirection === 'UP' ? '#38bdf8' : '#f59e0b'}
                        strokeWidth="1.5"
                        strokeDasharray="3 2"
                      />
                      <text
                        x={b.xMm}
                        y={-6}
                        textAnchor="middle"
                        fill={b.bendDirection === 'UP' ? '#38bdf8' : '#fbbf24'}
                        fontSize="8.5"
                        fontWeight="bold"
                        fontFamily="ui-monospace, monospace"
                      >
                        F{b.recommendedFoldOrder} {b.bendDirection} {b.bendAngleDeg}°
                      </text>
                      <text
                        x={b.endXMm}
                        y={118}
                        textAnchor="middle"
                        fill="#94a3b8"
                        fontSize="8"
                        fontFamily="ui-monospace, monospace"
                      >
                        {b.xMm !== b.endXMm ? `${b.xMm}→${b.endXMm}mm` : `${b.xMm}mm`}
                      </text>
                    </g>
                  ))}

                  {/* Overall Developed Blank Width Dimension Line */}
                  <line
                    x1={0}
                    y1={-24}
                    x2={unfoldedBlank.totalBlankWidthMm}
                    y2={-24}
                    stroke="#10b981"
                    strokeWidth="1.5"
                  />
                  <line x1={0} y1={-30} x2={0} y2={16} stroke="#10b981" strokeWidth="1" />
                  <line
                    x1={unfoldedBlank.totalBlankWidthMm}
                    y1={-30}
                    x2={unfoldedBlank.totalBlankWidthMm}
                    y2={16}
                    stroke="#10b981"
                    strokeWidth="1"
                  />
                  <text
                    x={unfoldedBlank.totalBlankWidthMm / 2}
                    y={-29}
                    textAnchor="middle"
                    fill="#34d399"
                    fontSize="10"
                    fontWeight="bold"
                    fontFamily="ui-monospace, monospace"
                  >
                    {unfoldedBlank.isTapered
                      ? `TAPERED BLANK: ${unfoldedBlank.startBlankWidthMm}mm → ${unfoldedBlank.endBlankWidthMm}mm (SLIT ${unfoldedBlank.recommendedSlitWidthMm}mm)`
                      : `TOTAL BLANK WIDTH = ${unfoldedBlank.totalBlankWidthMm} mm (NOM ${unfoldedBlank.nominalSumMm} mm)`}
                  </text>
                </svg>
              </div>

              {/* Bend Sequence Quick Strip (Ordered by Recommended Brake Fold Sequence) */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                  Recommended Brake Folding Order:{' '}
                  <span className="text-sky-300 font-bold">
                    {engineeringSummary?.optimalFoldSequence.map((s) => `#${s}`).join(' -> ')}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
                  {[...(engineeringSummary?.bendSteps || [])]
                    .sort((a, b) => a.recommendedFoldOrder - b.recommendedFoldOrder)
                    .map((st) => (
                      <div
                        key={st.stepNumber}
                        className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 space-y-0.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-white">
                            Fold {st.recommendedFoldOrder}{' '}
                            <span className="text-slate-400 text-[10px]">(#{st.stepNumber})</span>
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                              st.bendDirection === 'UP'
                                ? 'bg-sky-950 text-sky-300'
                                : 'bg-amber-950 text-amber-300'
                            }`}
                          >
                            {st.bendDirection} {st.bendAngleDeg}°
                          </span>
                        </div>
                        <div className="text-slate-400 text-[10px]">
                          Stop:{' '}
                          {st.endStopPositionMm !== undefined && st.endStopPositionMm !== st.stopPositionMm
                            ? `${st.stopPositionMm}/${st.endStopPositionMm}mm`
                            : `${st.stopPositionMm}mm`}{' '}
                          · BD -{st.bendDeductionMm}mm
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          )}
        </div>
      );
    }

    // 2D PROFILE CAD CANVAS (Field Interactive Preview + Advanced Draw)
    return (
      <div
        ref={containerRef}
        className={`w-full h-full relative overflow-hidden bg-[#070b12] touch-none ${
          mode === 'draw' ? 'cursor-crosshair' : 'cursor-default'
        }`}
      >
        {/* ADVANCED DRAW TOP TOOLBAR */}
        {mode === 'draw' && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 bg-[#0b101d]/95 border border-sky-500/50 rounded-xl px-3 py-2 shadow-xl"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-mono font-bold text-sky-300 tabular-nums">
                ADVANCED DRAW · {Math.max(0, points.length - 1)} {points.length === 2 ? 'leg' : 'legs'}
              </span>

              <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={snapToGrid}
                  onChange={(e) => setSnapToGrid(e.target.checked)}
                  className="accent-sky-500 w-3.5 h-3.5"
                />
                <span>Grid ({Math.round(gridStep)}mm)</span>
              </label>

              <div className="flex items-center gap-0.5 bg-slate-950 border border-slate-800 rounded-md p-0.5">
                {(
                  [
                    { id: 'free', label: 'Free' },
                    { id: 'angle45', label: '45°' },
                    { id: 'ortho90', label: 'Ortho 90°' }
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSnapAngleMode(opt.id)}
                    className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                      snapAngleMode === opt.id
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-400 hover:text-white'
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
                  onClick={() => {
                    pushUndoSnapshot(points);
                    setPoints((prev) => prev.slice(0, -1));
                  }}
                  className="min-h-8 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>Undo Pt</span>
                </button>
              )}
              <button
                type="button"
                disabled={points.length < 2}
                onClick={() => {
                  if (points.length < 2) return;
                  const drawnSegs = normalizeFlashingSegments(pointsToSegments(points, 1.0));
                  setWorkingSegments(drawnSegs);
                  drawBackupRef.current = null;
                  setMode('field');
                  setSelectedSegIndex(0);
                  setSelectedBendIndex(null);
                  toast('Polyline committed to Field Leg List');
                }}
                className={`min-h-8 px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                  points.length >= 2
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                <span>Done to Field</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (drawBackupRef.current && drawBackupRef.current.points.length >= 2) {
                    setPoints(drawBackupRef.current.points);
                    setWorkingSegments(drawBackupRef.current.segments);
                    drawBackupRef.current = null;
                    setMode('field');
                    setSelectedSegIndex(0);
                    toast('Cancelled sketch · Restored previous legs');
                  } else {
                    setPoints([]);
                    setUndoPointsStack([]);
                    toast('Cleared canvas');
                  }
                }}
                className="min-h-8 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {drawBackupRef.current && drawBackupRef.current.points.length >= 2 ? 'Cancel' : 'Clear'}
              </button>
            </div>
          </div>
        )}

        {/* TAPER DUAL-END LEGEND BADGE */}
        {engineeringSummary?.isTapered && mode !== 'draw' && (
          <div className="absolute top-3 left-3 z-20 pointer-events-none bg-slate-950/90 border border-amber-500/60 px-2.5 py-1 rounded-lg text-[11px] font-mono text-amber-300">
            Tapered: Solid = Start · Dashed = Far End
          </div>
        )}

        <svg
          ref={svgRef}
          viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
          className="w-full h-full touch-none select-none"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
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
                stroke="#172033"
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
                stroke="#23324d"
                strokeWidth={1.0 * modelUnitsPerScreenPixel}
              />
            </pattern>
          </defs>

          <rect x={viewBox.x} y={viewBox.y} width={viewBox.w} height={viewBox.h} fill="#070b12" />
          <rect x={viewBox.x} y={viewBox.y} width={viewBox.w} height={viewBox.h} fill="url(#tech-grid-minor)" />
          <rect x={viewBox.x} y={viewBox.y} width={viewBox.w} height={viewBox.h} fill="url(#tech-grid-major)" />

          {liveDrawPathFallback(liveDrawSegment)}

          {/* TAPER FAR-END CROSS-SECTION + DASHED CONNECTORS */}
          {engineeringSummary?.isTapered && endDisplayGeometry && (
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
                    stroke="#f59e0b"
                    strokeWidth={1.1 * modelUnitsPerScreenPixel}
                    strokeDasharray={`${3 * modelUnitsPerScreenPixel} ${3 * modelUnitsPerScreenPixel}`}
                    opacity={0.55}
                  />
                );
              })}
              <path
                d={endDisplayGeometry.displayPath}
                fill="none"
                stroke="#f59e0b"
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
                stroke="#ef4444"
                strokeWidth={5.5 * modelUnitsPerScreenPixel}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={0.22}
              />
              <path
                d={paintedFacePath}
                fill="none"
                stroke="#ef4444"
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
                    stroke="#ef4444"
                    strokeWidth={1.3 * modelUnitsPerScreenPixel}
                  />
                  <circle
                    cx={paintedFaceData.targetPt.x}
                    cy={paintedFaceData.targetPt.y}
                    r={2.8 * modelUnitsPerScreenPixel}
                    fill="#ef4444"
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
                      fill="#991b1b"
                      stroke="#ef4444"
                      strokeWidth="1.2"
                    />
                    <text
                      x="0"
                      y="3"
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="8.5"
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

          {/* MAIN SHEET STEEL PROFILE PATH (WITH CRUSH PAPER-CLIP & 1-8° SEPARATION) */}
          {profilePath && (
            <path
              d={profilePath}
              fill="none"
              stroke="#e2e8f0"
              strokeWidth={3.4 * modelUnitsPerScreenPixel}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* VARIOBEND CRUSH FOLD PAPER-CLIP ACCENT ARCS */}
          {displayGeometry.crushGlyphs.map((glyph) => (
            <path
              key={`crush-${glyph.bendIndex}`}
              d={glyph.loopPath}
              fill="none"
              stroke={glyph.isClosedCrush ? '#fbbf24' : '#38bdf8'}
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
                stroke="#38bdf8"
                strokeWidth={9 * modelUnitsPerScreenPixel}
                strokeLinecap="round"
                opacity={0.28}
              />
              <line
                x1={displayGeometry.displaySegments[selectedSegIndex].p1.x}
                y1={displayGeometry.displaySegments[selectedSegIndex].p1.y}
                x2={displayGeometry.displaySegments[selectedSegIndex].p2.x}
                y2={displayGeometry.displaySegments[selectedSegIndex].p2.y}
                stroke="#38bdf8"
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
                fill="#0c4a6e"
                stroke="#38bdf8"
                strokeWidth="1.2"
              />
              <text
                x="0"
                y="3.5"
                textAnchor="middle"
                fill="#ffffff"
                fontSize="10.5"
                fontFamily="ui-monospace, monospace"
                fontWeight="bold"
              >
                {liveDrawSegment.lengthMm}mm
              </text>
            </g>
          )}

          {legDimensions.map((dim) => {
            const isSelected = selectedSegIndex === dim.segIndex;
            const isEditingThis = inlineLengthOverlay?.segIndex === dim.segIndex;
            const u = modelUnitsPerScreenPixel;
            const seg = segments[dim.segIndex];
            const startWidth = seg ? getSegmentStartWidthMm(seg) : dim.lengthMm;
            const endWidth = seg ? getSegmentEndWidthMm(seg) : dim.lengthMm;
            const isSegTapered = seg ? isSegmentTapered(seg) : false;
            const baseLenText = isSegTapered
              ? `${Math.round(startWidth)}→${Math.round(endWidth)}mm`
              : `${Math.round(startWidth)}mm`;
            const isSafetyFold = seg?.kind === 'safety_fold';
            const showKindTag = seg?.kind && seg.kind !== 'leg' && (isSelected || isEditingThis || isSafetyFold);
            const labelText = showKindTag
              ? isSafetyFold
                ? `${baseLenText} Safety`
                : `${baseLenText} · ${formatSegmentKindShort(seg?.kind)}`
              : baseLenText;
            const badgeW = Math.max(44, labelText.length * 6.8 + 14);
            const badgeH = 19;
            const anchorPt =
              !dim.visible || dim.isShortSegment
                ? dim.textAnchor
                : dim.dimP1
                ? { x: (dim.dimP1.x + dim.dimP2.x) / 2, y: (dim.dimP1.y + dim.dimP2.y) / 2 }
                : dim.midpoint;

            return (
              <g key={`dim-${dim.segIndex}`}>
                {(isSelected || !dim.isShortSegment) && (
                  <g pointerEvents="none" opacity={isSelected ? 0.85 : 0.45}>
                    <line
                      x1={dim.witness1Start.x}
                      y1={dim.witness1Start.y}
                      x2={dim.witness1End.x}
                      y2={dim.witness1End.y}
                      stroke={isSelected ? '#38bdf8' : '#475569'}
                      strokeWidth={0.9 * u}
                    />
                    <line
                      x1={dim.witness2Start.x}
                      y1={dim.witness2Start.y}
                      x2={dim.witness2End.x}
                      y2={dim.witness2End.y}
                      stroke={isSelected ? '#38bdf8' : '#475569'}
                      strokeWidth={0.9 * u}
                    />
                    <line
                      x1={dim.dimP1.x}
                      y1={dim.dimP1.y}
                      x2={dim.dimP2.x}
                      y2={dim.dimP2.y}
                      stroke={isSelected ? '#38bdf8' : '#475569'}
                      strokeWidth={0.9 * u}
                    />
                  </g>
                )}
                {dim.isShortSegment && dim.arrowLeaderPath && (
                  <path
                    d={dim.arrowLeaderPath}
                    stroke={isSelected || isEditingThis ? '#38bdf8' : '#475569'}
                    strokeWidth={1 * u}
                    strokeDasharray={`${2 * u} ${2 * u}`}
                    pointerEvents="none"
                  />
                )}
                <g
                  transform={`translate(${anchorPt.x} ${anchorPt.y}) scale(${u})`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    openInlineLengthOverlay(dim.segIndex, startWidth, anchorPt);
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
                        ? '#0284c7'
                        : isSegTapered
                        ? '#78350f'
                        : '#0b0f19'
                    }
                    stroke={
                      isEditingThis
                        ? '#ffffff'
                        : isSelected
                        ? '#7dd3fc'
                        : isSegTapered
                        ? '#f59e0b'
                        : '#475569'
                    }
                    strokeWidth={isEditingThis ? '1.6' : '1.2'}
                    className="transition-colors group-hover:stroke-sky-400"
                  />
                  <text
                    x="0"
                    y="3.5"
                    textAnchor="middle"
                    fill="#ffffff"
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

          {bendAngles.map((bend) => {
            const isSelected = selectedBendIndex === bend.bendIndex;
            if (!bend.visible && !isSelected) return null;

            const isCrush = bend.interiorAngleDeg <= 2;
            const arcColor = isSelected ? '#38bdf8' : isCrush ? '#fbbf24' : '#64748b';
            const textColor = isSelected ? '#ffffff' : isCrush ? '#fde68a' : '#cbd5e1';
            const u = modelUnitsPerScreenPixel;
            const bendLabel = isCrush ? 'CRUSH 0°' : `${bend.interiorAngleDeg}°`;
            const bw = isCrush ? 56 : 34;

            return (
              <g
                key={`bend-${bend.bendIndex}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  openInlineBendOverlay(bend.bendIndex, bend.interiorAngleDeg, bend.labelPos);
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
                    fill={isSelected ? '#b45309' : isCrush ? '#451a03' : '#0b0f19'}
                    stroke={isSelected ? '#fbbf24' : isCrush ? '#f59e0b' : '#334155'}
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
                  fill={isSelected ? '#38bdf8' : '#0f172a'}
                  stroke={isSelected ? '#ffffff' : '#64748b'}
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
              fill="#94a3b8"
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
            className="absolute z-40 w-56 rounded-xl bg-[#0b101d] border border-sky-500/70 shadow-2xl p-2.5 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-sky-300">
                Leg {inlineLengthOverlay.segIndex + 1} Width
              </span>
              <button
                type="button"
                onClick={() => setInlineLengthOverlay(null)}
                className="text-slate-400 hover:text-white p-0.5 rounded cursor-pointer"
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
                  onChange={(e) => {
                    const raw = e.target.value;
                    setInlineLengthOverlay((prev) => (prev ? { ...prev, value: raw } : null));
                    const parsed = parseFloat(raw);
                    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 3000) {
                      applySegmentLengthFromBaseline(
                        inlineLengthOverlay.segIndex,
                        Math.round(parsed),
                        inlineLengthOverlay.basePoints,
                        inlineLengthOverlay.baseSegments
                      );
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') setInlineLengthOverlay(null);
                    else if (e.key === 'Escape') {
                      e.stopPropagation();
                      setInlineLengthOverlay(null);
                    }
                  }}
                  className="w-full bg-slate-950 border border-slate-700 focus:border-sky-400 rounded-lg pl-2.5 pr-8 py-1.5 font-mono text-sm font-bold text-white tabular-nums outline-none"
                />
                <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-mono text-slate-400 font-bold pointer-events-none">
                  mm
                </span>
              </div>
              <button
                type="button"
                onClick={() => setInlineLengthOverlay(null)}
                className="p-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white cursor-pointer shrink-0"
              >
                <Check className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1">
              {[-10, -1, 1, 10].map((step) => (
                <button
                  key={step}
                  type="button"
                  onClick={() => {
                    const cur =
                      parseFloat(inlineLengthOverlay.value) ||
                      inlineLengthOverlay.baseSegments[inlineLengthOverlay.segIndex]?.lengthMm ||
                      50;
                    const next = Math.max(1, Math.min(3000, Math.round(cur + step)));
                    setInlineLengthOverlay((prev) =>
                      prev ? { ...prev, value: String(next) } : null
                    );
                    applySegmentLengthFromBaseline(
                      inlineLengthOverlay.segIndex,
                      next,
                      inlineLengthOverlay.basePoints,
                      inlineLengthOverlay.baseSegments
                    );
                  }}
                  className="py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono text-[10px] font-bold tabular-nums cursor-pointer"
                >
                  {step > 0 ? `+${step}` : step}
                </button>
              ))}
            </div>

            <div className="pt-1 border-t border-slate-800/80 grid grid-cols-4 gap-1">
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
                    onClick={() => changeSegmentKind(inlineLengthOverlay.segIndex, k.value)}
                    className={`py-1 rounded text-[10px] font-bold cursor-pointer transition-colors ${
                      isCur
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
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
            className="absolute z-40 w-52 rounded-xl bg-[#0b101d] border border-amber-500/70 shadow-2xl p-2.5 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-300">
                Bend {inlineBendOverlay.bendIndex + 1} Angle
              </span>
              <button
                type="button"
                onClick={() => setInlineBendOverlay(null)}
                className="text-slate-400 hover:text-white p-0.5 rounded cursor-pointer"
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
                  onChange={(e) => {
                    const raw = e.target.value;
                    setInlineBendOverlay((prev) => (prev ? { ...prev, value: raw } : null));
                    const parsed = parseFloat(raw);
                    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 179) {
                      handleChangeBendAngle(inlineBendOverlay.bendIndex, Math.round(parsed));
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === 'Escape') {
                      setInlineBendOverlay(null);
                    }
                  }}
                  className="w-full bg-slate-950 border border-slate-700 focus:border-amber-400 rounded-lg pl-2.5 pr-8 py-1.5 font-mono text-sm font-bold text-white tabular-nums outline-none"
                />
                <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-mono text-slate-400 font-bold pointer-events-none">
                  deg
                </span>
              </div>
              <button
                type="button"
                onClick={() => setInlineBendOverlay(null)}
                className="p-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white cursor-pointer shrink-0"
              >
                <Check className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-5 gap-1">
              {[0, 45, 90, 135, 150].map((ang) => (
                <button
                  key={ang}
                  type="button"
                  onClick={() => {
                    setInlineBendOverlay((prev) => (prev ? { ...prev, value: String(ang) } : null));
                    handleChangeBendAngle(
                      inlineBendOverlay.bendIndex,
                      ang,
                      ang === 0 ? 'crush_fold' : undefined
                    );
                  }}
                  className="py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono text-[10px] font-bold cursor-pointer"
                >
                  {ang === 0 ? 'Hem' : `${ang}°`}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* FLOATING VIEWPORT ZOOM / FIT HUD */}
        <div className="absolute bottom-3 right-3 z-20 flex items-center gap-0.5 bg-slate-900/95 border border-slate-800 p-1 rounded-xl shadow-xl">
          <button
            onClick={() => handleZoom(1.25)}
            className="p-1.5 sm:p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            title="Zoom Out (−)"
          >
            <ZoomOut className="w-4 h-4" />
          </button>

          <span className="font-mono text-[11px] font-bold text-slate-200 px-1 min-w-9 text-center tabular-nums">
            {zoomPercent}%
          </span>

          <button
            onClick={() => handleZoom(0.8)}
            className="p-1.5 sm:p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            title="Zoom In (+)"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          <div className="h-4 w-px bg-slate-800 mx-0.5" />

          <button
            onClick={() => handleFitToProfile()}
            className="p-1.5 sm:p-2 text-sky-400 hover:text-sky-300 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            title="Fit Entire Profile (F key)"
          >
            <Maximize2 className="w-4 h-4" />
          </button>

          <button
            onClick={handleResetView}
            className="p-1.5 sm:p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            title="Reset View"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      className={
        embedded
          ? 'flex-1 min-h-0 w-full h-full bg-slate-950 text-white flex flex-col select-none font-sans overflow-hidden rounded-xl border border-slate-800'
          : 'fixed inset-0 z-[90] bg-slate-950 text-white flex flex-col select-none font-sans overflow-hidden'
      }
    >
      {/* STREAMLINED FIELD-FIRST HEADER */}
      <header className="min-h-12 border-b border-slate-800 bg-slate-950 px-2.5 sm:px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0 z-20">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 sm:flex-initial">
          <button
            onClick={onClose}
            className="min-h-9 min-w-9 flex items-center justify-center -ml-1 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer shrink-0"
            title="Return to workshop"
            aria-label="Return to workshop"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span className="hidden sm:inline font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 shrink-0">
              {project.projectNumber}
            </span>
            <input
              type="text"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              onBlur={() => {
                if (selected && profileName.trim()) {
                  persistProfiles(
                    profiles.map((p) =>
                      p.id === selected.id ? { ...p, name: profileName.trim() } : p
                    )
                  );
                }
              }}
              placeholder="Flashing Profile Name"
              className="bg-transparent font-bold text-xs sm:text-sm text-white placeholder-slate-500 outline-none min-w-0 w-full sm:w-48 border-b border-transparent focus:border-sky-500 px-1 py-0.5"
            />
          </div>
        </div>

        {/* Mode & View Switcher: Field (default) / 3D Fold / Flat Blank / Advanced Draw */}
        <div className="order-3 sm:order-2 w-full sm:w-auto flex items-center justify-center gap-1 bg-slate-900 border border-slate-800 p-0.5 rounded-lg text-[11px] sm:text-xs font-semibold">
          <button
            onClick={() => {
              drawBackupRef.current = null;
              setMode('field');
              setViewMode('profile');
            }}
            className={`flex-1 sm:flex-initial px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-md transition-all cursor-pointer whitespace-nowrap ${
              mode === 'field' && viewMode === 'profile'
                ? 'bg-white text-slate-950 font-bold shadow-xs'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Field 2D
          </button>
          <button
            onClick={() => {
              setMode('field');
              setViewMode('3d');
            }}
            className={`flex-1 sm:flex-initial px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-md transition-all cursor-pointer whitespace-nowrap ${
              viewMode === '3d'
                ? 'bg-sky-500 text-slate-950 font-bold shadow-xs'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            3D Fold
          </button>
          <button
            onClick={() => {
              setMode('field');
              setViewMode('blank');
            }}
            className={`flex-1 sm:flex-initial px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-md transition-all cursor-pointer whitespace-nowrap ${
              viewMode === 'blank'
                ? 'bg-emerald-500 text-slate-950 font-bold shadow-xs'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Flat Blank
          </button>
          <button
            onClick={() => {
              if (mode !== 'draw') {
                drawBackupRef.current = {
                  points: points.map((pt) => ({ ...pt })),
                  segments: workingSegments.map((s) => ({ ...s }))
                };
              }
              setInlineLengthOverlay(null);
              setInlineBendOverlay(null);
              setViewMode('profile');
              setMode('draw');
            }}
            className={`flex-1 sm:flex-initial px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-md transition-all cursor-pointer whitespace-nowrap ${
              viewMode === 'profile' && mode === 'draw'
                ? 'bg-sky-500 text-slate-950 font-bold shadow-xs'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Advanced Draw
          </button>
        </div>

        {/* Right Tools */}
        <div className="order-2 sm:order-3 flex items-center gap-1.5 shrink-0">
          {assignmentContext && onAssignProfile && (
            <button
              onClick={handleCommitAndAssign}
              disabled={points.length < 2 && workingSegments.length === 0}
              className="min-h-9 flex items-center gap-1 px-2.5 sm:px-3 py-1.5 text-xs font-extrabold rounded-lg transition-colors cursor-pointer shadow-md bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white whitespace-nowrap"
              title={`Save & assign to ${assignmentContext.lineLabel}`}
            >
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-[110px] sm:max-w-[170px]">
                Assign {isMobile ? '' : `to ${assignmentContext.lineLabel}`}
              </span>
            </button>
          )}

          <button
            onClick={() => setShowPresetsModal(true)}
            className="min-h-9 flex items-center gap-1 px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sky-300 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            title="Browse all E2/AS1 Presets"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Presets</span>
          </button>

          <button
            onClick={() => setShowSavedSheet(true)}
            className="min-h-9 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg transition-colors cursor-pointer tabular-nums whitespace-nowrap"
          >
            {profiles.length} Saved
          </button>

          <button
            onClick={() => setShowInspector(!showInspector)}
            className={`min-h-9 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
              showInspector
                ? 'bg-sky-950 border-sky-700 text-sky-200'
                : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white'
            }`}
            title="Shop / Advanced CAD Tools, Ends & Brake Checks"
            aria-label="Shop / Advanced CAD Tools"
          >
            <Sliders className="w-4 h-4" />
            <span className="hidden md:inline">Shop</span>
          </button>
        </div>
      </header>

      {/* TOAST NOTICE */}
      {notice && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-50 bg-slate-900 border border-sky-500/60 text-white text-xs font-semibold px-4 py-2 rounded-xl shadow-2xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* FIELD-FIRST MAIN WORKSPACE */}
      <div
        className={`flex-1 min-h-0 flex relative overflow-hidden ${
          mode === 'field' && isMobile ? 'flex-col' : 'flex-row'
        }`}
      >
        {mode === 'draw' ? (
          <div className="flex-1 min-w-0 h-full relative overflow-hidden">
            {renderViewport()}
          </div>
        ) : isMobile ? (
          <>
            {/* Mobile: Generous Interactive Preview Stacked On Top */}
            <div className="h-[48dvh] min-h-[260px] sm:h-[52dvh] shrink-0 border-b border-slate-800 relative overflow-hidden">
              {renderViewport()}
            </div>
            {/* Mobile: Thumb-friendly Leg List Below */}
            <div className="flex-1 min-h-0 overflow-hidden">
              <FieldLegListPanel
                activeTemplateId={activeTemplateId}
                segments={workingSegments}
                selectedSegIndex={selectedSegIndex}
                onSelectSegment={(idx) => {
                  setSelectedSegIndex(idx);
                  setSelectedBendIndex(null);
                }}
                onSelectTemplate={handleLoadPreset}
                onOpenAllTemplates={() => setShowPresetsModal(true)}
                onSwitchToDraw={() => {
                  drawBackupRef.current = {
                    points: points.map((pt) => ({ ...pt })),
                    segments: workingSegments.map((s) => ({ ...s }))
                  };
                  setViewMode('profile');
                  setMode('draw');
                }}
                onOpenShopAdvanced={() => setShowInspector(true)}
                paintSide={paintSide}
                onChangePaintSide={(side) => {
                  setPaintSide(side);
                  updateSelectedSpecMetadata({ paintSide: side });
                }}
                materialKey={materialKey}
                onChangeMaterialKey={(key) => {
                  setMaterialKey(key);
                  updateSelectedSpecMetadata({ materialKey: key });
                }}
                colorName={colorName}
                onChangeColorName={(col) => {
                  setColorName(col);
                  updateSelectedSpecMetadata({ colorName: col });
                }}
                pieceLengthLm={pieceLengthLm}
                onChangePieceLengthLm={(val) => setPieceLengthLm(val)}
                pieceCount={pieceCount}
                onChangePieceCount={(val) => setPieceCount(val)}
                onChangeLegLength={handleChangeLegLength}
                onChangeLegKind={changeSegmentKind}
                onToggleLegLock={handleToggleLegLock}
                onChangeLegTaper={handleChangeLegTaper}
                onChangeBendAngle={handleChangeBendAngle}
                onFlipBendDirection={handleFlipBendDirection}
                onAddLeg={handleAddLeg}
                onDeleteLeg={(idx) => deleteEdgeAt(idx)}
                engineeringSummary={engineeringSummary}
                validationReport={validationReport}
                assignmentContext={
                  assignmentContext
                    ? {
                        lineLabel: assignmentContext.lineLabel,
                        flashingKindLabel: assignmentContext.flashingKindLabel
                      }
                    : undefined
                }
                onPrimarySubmit={handleSaveAndAddOrder}
                onSaveProfileOnly={handleSaveProfileOnly}
                canSubmit={workingSegments.length > 0 && points.length >= 2}
                isMobile
              />
            </div>
          </>
        ) : (
          <>
            {/* Desktop: Compact Field Leg List Sidebar Side-by-Side with Generous Live Viewport */}
            <div className="w-[345px] xl:w-[380px] border-r border-slate-800 shrink-0 min-h-0 flex flex-col overflow-hidden z-10">
              <FieldLegListPanel
                activeTemplateId={activeTemplateId}
                segments={workingSegments}
                selectedSegIndex={selectedSegIndex}
                onSelectSegment={(idx) => {
                  setSelectedSegIndex(idx);
                  setSelectedBendIndex(null);
                }}
                onSelectTemplate={handleLoadPreset}
                onOpenAllTemplates={() => setShowPresetsModal(true)}
                onSwitchToDraw={() => {
                  drawBackupRef.current = {
                    points: points.map((pt) => ({ ...pt })),
                    segments: workingSegments.map((s) => ({ ...s }))
                  };
                  setViewMode('profile');
                  setMode('draw');
                }}
                onOpenShopAdvanced={() => setShowInspector(true)}
                paintSide={paintSide}
                onChangePaintSide={(side) => {
                  setPaintSide(side);
                  updateSelectedSpecMetadata({ paintSide: side });
                }}
                materialKey={materialKey}
                onChangeMaterialKey={(key) => {
                  setMaterialKey(key);
                  updateSelectedSpecMetadata({ materialKey: key });
                }}
                colorName={colorName}
                onChangeColorName={(col) => {
                  setColorName(col);
                  updateSelectedSpecMetadata({ colorName: col });
                }}
                pieceLengthLm={pieceLengthLm}
                onChangePieceLengthLm={(val) => setPieceLengthLm(val)}
                pieceCount={pieceCount}
                onChangePieceCount={(val) => setPieceCount(val)}
                onChangeLegLength={handleChangeLegLength}
                onChangeLegKind={changeSegmentKind}
                onToggleLegLock={handleToggleLegLock}
                onChangeLegTaper={handleChangeLegTaper}
                onChangeBendAngle={handleChangeBendAngle}
                onFlipBendDirection={handleFlipBendDirection}
                onAddLeg={handleAddLeg}
                onDeleteLeg={(idx) => deleteEdgeAt(idx)}
                engineeringSummary={engineeringSummary}
                validationReport={validationReport}
                assignmentContext={
                  assignmentContext
                    ? {
                        lineLabel: assignmentContext.lineLabel,
                        flashingKindLabel: assignmentContext.flashingKindLabel
                      }
                    : undefined
                }
                onPrimarySubmit={handleSaveAndAddOrder}
                onSaveProfileOnly={handleSaveProfileOnly}
                canSubmit={workingSegments.length > 0 && points.length >= 2}
              />
            </div>

            <div className="flex-1 min-w-0 h-full relative overflow-hidden">
              {renderViewport()}
            </div>
          </>
        )}

        {/* MOBILE BACKDROP FOR SHOP / ADVANCED DRAWER */}
        {isMobile && showInspector && (
          <div
            onClick={() => setShowInspector(false)}
            className="fixed inset-0 bg-black/55 z-20"
            aria-hidden="true"
          />
        )}

        {/* COLLAPSIBLE SHOP / ADVANCED DRAWER (SECONDARY CAD & BRAKE DETAILS) */}
        {showInspector && (
          <aside
            className={
              isMobile
                ? 'fixed inset-x-0 bottom-0 max-h-[75dvh] rounded-t-3xl border-t border-slate-700 bg-slate-950 flex flex-col overflow-hidden z-30 shadow-2xl pb-[env(safe-area-inset-bottom)]'
                : 'w-84 border-l border-slate-800 bg-slate-950 flex flex-col shrink-0 overflow-hidden z-20'
            }
          >
            {isMobile && (
              <div className="pt-2.5 pb-1 flex justify-center shrink-0">
                <div className="w-10 h-1.5 rounded-full bg-slate-700" />
              </div>
            )}

            <div className="px-3.5 py-2.5 border-b border-slate-800 space-y-2 shrink-0">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-sky-400" />
                  Shop / Advanced
                </span>
                <button
                  onClick={() => setShowInspector(false)}
                  className="min-h-8 min-w-8 flex items-center justify-center text-slate-400 hover:text-white rounded-lg cursor-pointer"
                  aria-label="Close Shop Drawer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1 bg-slate-900 p-0.5 rounded-lg border border-slate-800 text-[11px] font-semibold">
                {(
                  [
                    { id: 'geometry', label: 'CAD Tools' },
                    { id: 'spec', label: 'Ends & Scope' },
                    { id: 'bends', label: 'Bend Seq' }
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setInspectorTab(t.id)}
                    className={`py-1 rounded-md cursor-pointer transition-colors ${
                      inspectorTab === t.id
                        ? 'bg-slate-800 text-white font-bold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3.5 space-y-3.5 flex-1 overflow-y-auto">
              {inspectorTab === 'geometry' && (
                <>
                  {/* Shop CAD Actions: Snap, Undo, Mirror, Reverse */}
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2.5 text-xs">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide block">
                      Profile Actions &amp; Snap
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={handleUndo}
                        disabled={undoPointsStack.length === 0}
                        className="py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Undo2 className="w-3.5 h-3.5" /> Undo
                      </button>
                      <button
                        type="button"
                        onClick={flipProfile}
                        className="py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <FlipHorizontal className="w-3.5 h-3.5" /> Mirror
                      </button>
                      <button
                        type="button"
                        onClick={reverseProfileDirection}
                        className="py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" /> Reverse
                      </button>
                    </div>

                    <div className="flex items-center justify-between pt-1 border-t border-slate-800">
                      <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-slate-300">
                        <input
                          type="checkbox"
                          checked={snapToGrid}
                          onChange={(e) => setSnapToGrid(e.target.checked)}
                          className="accent-sky-500 w-3.5 h-3.5"
                        />
                        <span>Snap Grid ({Math.round(gridStep)}mm)</span>
                      </label>
                      <select
                        value={snapAngleMode}
                        onChange={(e) => setSnapAngleMode(e.target.value as SnapAngleMode)}
                        className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-200 outline-none"
                      >
                        <option value="free">Free Angle</option>
                        <option value="angle45">45° Snap</option>
                        <option value="ortho90">Ortho 90°</option>
                      </select>
                    </div>
                  </div>

                  {/* Selected Leg Shop Detail */}
                  {activeSegment && selectedSegIndex !== null ? (
                    <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-800">
                            LEG {selectedSegIndex + 1} OF {segments.length}
                          </span>
                          <span className="text-[10px] font-mono font-semibold text-amber-300 truncate">
                            {formatSegmentKindShort(activeSegment.kind)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleFitSelected}
                          className="text-[11px] font-semibold text-sky-400 hover:underline flex items-center gap-0.5 cursor-pointer shrink-0"
                        >
                          Focus <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={handleSplitSelectedEdge}
                          className="py-1.5 px-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Scissors className="w-3 h-3 text-sky-400" />
                          Split Leg
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteEdgeAt(selectedSegIndex)}
                          className="py-1.5 px-2 bg-slate-800 hover:bg-rose-950 text-rose-300 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          Delete Leg
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {/* Quick Summary Strip */}
                  {engineeringSummary && (
                    <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3 space-y-1.5 text-xs font-mono tabular-nums">
                      <div className="flex justify-between text-slate-300">
                        <span>Nominal Leg Sum:</span>
                        <strong className="text-white">{engineeringSummary.nominalSumMm} mm</strong>
                      </div>
                      <div className="flex justify-between text-slate-300">
                        <span>Bend Deduction:</span>
                        <strong className="text-amber-400">
                          -{engineeringSummary.totalBendDeductionMm} mm
                        </strong>
                      </div>
                      <div className="flex justify-between text-slate-300">
                        <span>Developed Blank:</span>
                        <strong className="text-emerald-400">
                          {engineeringSummary.isTapered
                            ? `${engineeringSummary.startBlankWidthMm}→${engineeringSummary.endBlankWidthMm}mm`
                            : `${engineeringSummary.developedBlankWidthMm} mm`}
                        </strong>
                      </div>
                      <div className="flex justify-between text-slate-300">
                        <span>Girth Tier / Slit:</span>
                        <strong className="text-sky-400">
                          {engineeringSummary.girthTier} ({engineeringSummary.recommendedSlitWidthMm}mm)
                        </strong>
                      </div>
                    </div>
                  )}
                </>
              )}

              {inspectorTab === 'spec' && (
                <div className="space-y-3 text-xs">
                  {/* End Treatments & Mitres */}
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2.5">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide block">
                      End Treatments (Mitre / Stop-End)
                    </span>
                    <div className="space-y-2">
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-1">
                          Start / Left End
                        </label>
                        <select
                          value={leftEnd.type}
                          onChange={(e) => {
                            const opt = END_TREATMENT_OPTIONS.find((o) => o.type === e.target.value);
                            const nextLeft: FlashingEndTreatment = {
                              type: (opt?.type || 'square') as FlashingEndTreatmentType,
                              turnMm: opt?.defaultTurnMm,
                              label: opt?.label
                            };
                            setLeftEnd(nextLeft);
                            updateSelectedSpecMetadata({
                              endTreatments: { left: nextLeft, right: rightEnd }
                            });
                          }}
                          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-semibold outline-none"
                        >
                          {END_TREATMENT_OPTIONS.map((opt) => (
                            <option key={opt.type} value={opt.type}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="text-[10px] text-slate-400 block mb-1">
                          Finish / Right End
                        </label>
                        <select
                          value={rightEnd.type}
                          onChange={(e) => {
                            const opt = END_TREATMENT_OPTIONS.find((o) => o.type === e.target.value);
                            const nextRight: FlashingEndTreatment = {
                              type: (opt?.type || 'square') as FlashingEndTreatmentType,
                              turnMm: opt?.defaultTurnMm,
                              label: opt?.label
                            };
                            setRightEnd(nextRight);
                            updateSelectedSpecMetadata({
                              endTreatments: { left: leftEnd, right: nextRight }
                            });
                          }}
                          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-semibold outline-none"
                        >
                          {END_TREATMENT_OPTIONS.map((opt) => (
                            <option key={opt.type} value={opt.type}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Library Scope */}
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide block">
                      Library Ownership
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setLibraryScope('job');
                          updateSelectedSpecMetadata({
                            libraryScope: 'job',
                            linkedProjectId: project.id
                          });
                        }}
                        className={`py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                          libraryScope === 'job'
                            ? 'bg-sky-600 text-white'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        This Job Only
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLibraryScope('company');
                          updateSelectedSpecMetadata({ libraryScope: 'company' });
                        }}
                        className={`py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                          libraryScope === 'company'
                            ? 'bg-sky-600 text-white'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        Company Library
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {inspectorTab === 'bends' && (
                <div className="space-y-3 text-xs">
                  {validationReport && (
                    <div className="space-y-2">
                      {validationReport.isValid && !validationReport.hasWarnings ? (
                        <div className="p-2.5 rounded-xl bg-emerald-950/40 border border-emerald-700/50 text-emerald-200 flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          <span className="text-[11px] font-semibold">
                            Passes NZ brake press limits ({activeMaterialSpec.thicknessMm}mm gauge).
                          </span>
                        </div>
                      ) : (
                        validationReport.issues.map((issue) => (
                          <div
                            key={issue.id}
                            className={`p-2.5 rounded-xl border space-y-1 ${
                              issue.severity === 'error'
                                ? 'bg-rose-950/50 border-rose-700/60 text-rose-200'
                                : 'bg-amber-950/40 border-amber-700/50 text-amber-200'
                            }`}
                          >
                            <div className="flex items-start gap-1.5 font-bold text-[11px]">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{issue.message}</span>
                            </div>
                            <p className="text-[10px] opacity-85 pl-5">{issue.remedy}</p>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* Step-by-Step Bend Schedule */}
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">
                        Bend Sequence ({engineeringSummary?.bendSteps.length || 0} folds)
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                        K={activeMaterialSpec.kFactor} · R={activeMaterialSpec.defaultInsideRadiusMm}mm
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1 bg-slate-950 p-0.5 rounded-lg border border-slate-800 text-[10px] font-semibold">
                      <button
                        type="button"
                        onClick={() => setBendSortMode('recommended')}
                        className={`py-1 rounded cursor-pointer transition-colors ${
                          bendSortMode === 'recommended'
                            ? 'bg-sky-600 text-white font-bold'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Recommended Seq
                      </button>
                      <button
                        type="button"
                        onClick={() => setBendSortMode('draw')}
                        className={`py-1 rounded cursor-pointer transition-colors ${
                          bendSortMode === 'draw'
                            ? 'bg-slate-800 text-white font-bold'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Draw Order (L1..N)
                      </button>
                    </div>

                    {engineeringSummary && engineeringSummary.bendSteps.length > 0 ? (
                      <div className="space-y-1.5">
                        {[...engineeringSummary.bendSteps]
                          .sort((a, b) =>
                            bendSortMode === 'recommended'
                              ? a.recommendedFoldOrder - b.recommendedFoldOrder
                              : a.stepNumber - b.stepNumber
                          )
                          .map((step) => (
                            <div
                              key={step.stepNumber}
                              onClick={() => {
                                setSelectedBendIndex(step.legIndex);
                                setSelectedSegIndex(step.legIndex);
                              }}
                              className="p-2 rounded-lg bg-slate-950 border border-slate-800 hover:border-sky-600 cursor-pointer transition-colors space-y-0.5 font-mono text-[11px] tabular-nums"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-white">
                                  {bendSortMode === 'recommended'
                                    ? `Fold ${step.recommendedFoldOrder} (#${step.stepNumber}) `
                                    : `#${step.stepNumber} `}
                                  {step.foldType}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                    step.bendDirection === 'UP'
                                      ? 'bg-sky-900 text-sky-200'
                                      : 'bg-amber-900 text-amber-200'
                                  }`}
                                >
                                  {step.bendDirection} {step.bendAngleDeg}°
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-[10px] text-slate-400">
                                <span>
                                  Stop:{' '}
                                  {step.endStopPositionMm !== undefined &&
                                  step.endStopPositionMm !== step.stopPositionMm
                                    ? `${step.stopPositionMm}/${step.endStopPositionMm}mm`
                                    : `${step.stopPositionMm}mm`}
                                </span>
                                <span>
                                  BD: -{step.bendDeductionMm}mm · {step.faceOrientation}
                                </span>
                              </div>
                            </div>
                          ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500">No folds on this profile yet.</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* NZBC E2/AS1 ARCHITECTURAL PRESETS MODAL */}
      {showPresetsModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-slate-900 rounded-2xl border border-slate-700 max-w-2xl w-full max-h-[85vh] overflow-y-auto p-4 space-y-3 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-sky-400" />
                  NZBC E2/AS1 &amp; Flashing Presets ({filteredPresets.length})
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Pre-engineered profiles with true bend deductions, hem reliefs, and end details.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={presetCategoryFilter}
                  onChange={(e) => setPresetCategoryFilter(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-xs font-semibold text-white outline-none"
                >
                  <option value="all">All Categories</option>
                  <option value="Apron & Abutment">Apron &amp; Abutment</option>
                  <option value="Barge & Edge">Barge &amp; Edge</option>
                  <option value="Ridge & Hip">Ridge &amp; Hip</option>
                  <option value="Valley & Gutter">Valley &amp; Gutter</option>
                  <option value="Parapet & Cap">Parapet &amp; Cap</option>
                  <option value="Window & Penetration">Window &amp; Penetration</option>
                </select>
                <button
                  onClick={() => setShowPresetsModal(false)}
                  className="text-slate-400 hover:text-white p-1 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filteredPresets.map((preset) => {
                const matKey = preset.materialKey || preset.defaultMaterial || 'vitor_055';
                const mat = STANDARD_SHEET_MATERIALS[matKey] || STANDARD_SHEET_MATERIALS['vitor_055'];
                const blank = calculateDevelopedBlankWidth(
                  preset.segments || [],
                  mat.thicknessMm,
                  matKey
                );
                return (
                  <button
                    key={preset.id}
                    onClick={() => handleLoadPreset(preset)}
                    className="p-3 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700 hover:border-sky-500 text-left transition-all space-y-1.5 cursor-pointer group"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold text-white group-hover:text-sky-300 transition-colors">
                        {preset.name}
                      </span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-900 text-sky-300 font-mono shrink-0">
                        {preset.girthTier || '301-450mm'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 line-clamp-2">
                      {preset.description}
                    </p>
                    <div className="text-[10px] text-slate-300 font-mono tabular-nums pt-0.5">
                      Blank {blank}mm · {(preset.segments || []).length} legs · {mat.thicknessMm}mm
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* SAVED PROFILES SHEET */}
      {showSavedSheet && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-slate-900 rounded-2xl border border-slate-700 max-w-md w-full max-h-[80vh] overflow-y-auto p-4 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <span className="text-sm font-bold text-white">Saved Project Profiles</span>
              <button
                onClick={() => setShowSavedSheet(false)}
                className="text-slate-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <ul className="divide-y divide-slate-800">
              {profiles.length === 0 ? (
                <li className="py-8 text-center text-xs text-slate-500">
                  No saved profiles yet.
                </li>
              ) : (
                profiles.map((p) => (
                  <li key={p.id}>
                    <button
                      onClick={() => {
                        setSelectedId(p.id);
                        setShowSavedSheet(false);
                      }}
                      className="w-full text-left py-2.5 px-2 hover:bg-slate-800/60 rounded-lg transition-colors cursor-pointer"
                    >
                      <div className="text-xs font-bold text-white">{p.name}</div>
                      <div className="text-[10px] text-slate-400 font-mono mt-0.5 tabular-nums">
                        {p.segments.length} legs · Blank {p.developedBlankWidthMm || p.developedLengthMm || 0}mm ·{' '}
                        {p.girthTier || 'Standard'}
                      </div>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>
        </div>
      )}
    </div>
  );

  function liveDrawPathFallback(seg: typeof liveDrawSegment) {
    if (!seg) return null;
    return (
      <path
        d={seg.path}
        fill="none"
        stroke="#38bdf8"
        strokeWidth={2.5 * modelUnitsPerScreenPixel}
        strokeDasharray={`${6 * modelUnitsPerScreenPixel} ${4 * modelUnitsPerScreenPixel}`}
      />
    );
  }
};