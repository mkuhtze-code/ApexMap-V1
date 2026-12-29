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
  Maximize2,
  X,
  Plus,
  Trash2,
  Undo2,
  Check,
  ChevronLeft,
  ChevronUp,
  ChevronDown,
  BookOpen,
  Sliders,
  Layers,
  Eye,
  EyeOff,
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
  FlashingScaleMode,
  buildDisplayProfileGeometry,
  computeLegDimensions,
  computeBendAngleAnnotations,
  computeFixedScaleView,
  computeScaleBarSpec,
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
import { ProfileCanvas2D, SnapAngleMode } from './flashing/ProfileCanvas2D';
import { Button } from '../ui/primitives';

interface Props {
  project: Project;
  activeMemberName?: string;
  onUpdateProject: (project: Project) => void;
  onClose: () => void;
  initialProfileId?: string | null;
  onSelectProfileId?: (profileId: string | null) => void;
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
  hideBack?: boolean;
  designerFocus?: boolean;
  onBackToJob?: () => void;
  onOpenStages?: () => void;
}

type Mode = 'field' | 'draw';
type ViewMode = 'profile' | 'blank' | '3d';
type InspectorTab = 'geometry' | 'spec' | 'bends';

const FLASHING_ORDER_STORAGE_KEY = 'archtech_flashing_orders';

const SEGMENT_KINDS: {
  value: FlashingSegment['kind'];
  label: string;
  shortLabel: string;
  defaultMm: number;
}[] = [
  { value: 'leg', label: 'Standard Leg', shortLabel: 'Leg', defaultMm: 100 },
  { value: 'crush_fold', label: 'Crush Fold (0 °)', shortLabel: 'Crush 0°', defaultMm: 14 },
  { value: 'closed_hem', label: 'Closed Hem (0 °)', shortLabel: 'Closed Hem', defaultMm: 14 },
  { value: 'open_hem', label: 'Open Hem (5 °)', shortLabel: 'Open Hem', defaultMm: 15 },
  { value: 'drip', label: 'Drip Edge / Kick', shortLabel: 'Drip', defaultMm: 18 },
  { value: 'return', label: 'Return Upstand', shortLabel: 'Return', defaultMm: 15 },
  { value: 'safety_fold', label: 'Safety Edge', shortLabel: 'Safety', defaultMm: 15 }
];

function formatSegmentKindShort(kind?: FlashingSegment['kind']): string {
  const found = SEGMENT_KINDS.find((k) => k.value === kind);
  return found ? found.shortLabel : 'Leg';
}

const END_TREATMENT_OPTIONS: { type: FlashingEndTreatmentType; label: string; defaultTurnMm?: number }[] = [
  { type: 'square', label: 'Square Cut (0 mm)' },
  { type: 'mitre_left_45', label: '45 ° Left Mitre' },
  { type: 'mitre_right_45', label: '45 ° Right Mitre' },
  { type: 'stop_end', label: '25 mm Folded Stop-End', defaultTurnMm: 25 },
  { type: 'kick_out', label: '20 mm Kick-Out Apron', defaultTurnMm: 20 }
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
  onSelectProfileId,
  onSaveToLibrary,
  onAddOrderLine,
  assignmentContext,
  onAssignProfile,
  embedded = false,
  hideBack = false,
  designerFocus = false,
  onBackToJob,
  onOpenStages
}) => {
  const anyProj = project as Project & { flashingProfiles?: FlashingProfile[] };
  const profiles = anyProj.flashingProfiles || [];

  const starterPreset = useMemo(
    () =>
      (initialProfileId
        ? ARCHITECTURAL_FLASHING_PRESETS.find((p) => p.id === initialProfileId)
        : undefined) || matchStarterPreset(assignmentContext?.flashingKindLabel),
    [assignmentContext?.flashingKindLabel, initialProfileId]
  );

  const [selectedId, setSelectedId] = useState<string | null>(() => {
    if (initialProfileId && profiles.some((p) => p.id === initialProfileId)) {
      return initialProfileId;
    }
    if (
      initialProfileId &&
      ARCHITECTURAL_FLASHING_PRESETS.some((p) => p.id === initialProfileId)
    ) {
      return null;
    }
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

  const { isMobile, isTablet, viewportHeight } = useDeviceDetection();
  const compactLayout = isMobile || isTablet || viewportHeight < 520;
  const shortLandscape = compactLayout && viewportHeight < 520;
  const wideLayout = !compactLayout;

  // Shop / Advanced drawer collapsed by default so field chrome stays minimal
  const [showInspector, setShowInspector] = useState<boolean>(false);
  // Mobile bottom sheet state for FieldLegListPanel: 'peek' maximises canvas, 'half' is split, 'full' is full editing
  const [mobileSheetState, setMobileSheetState] = useState<'peek' | 'half' | 'full'>('peek');
  const [taperValidationError, setTaperValidationError] = useState(false);

  const [showPresetsModal, setShowPresetsModal] = useState(false);
  const [presetCategoryFilter, setPresetCategoryFilter] = useState<string>('all');
  const [showSavedSheet, setShowSavedSheet] = useState(false);
  const [showHelpSheet, setShowHelpSheet] = useState(false);
  const [compactMenuOpen, setCompactMenuOpen] = useState(false);
  const [showAnnotations, setShowAnnotations] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!compactLayout || mobileSheetState === 'peek') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileSheetState('peek');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [compactLayout, mobileSheetState]);

  // Drawing constraints (used inside Advanced Draw + canvas vertex drag)
  const [snapAngleMode, setSnapAngleMode] = useState<SnapAngleMode>('angle45');
  const [snapToGrid, setSnapToGrid] = useState(true);

  // Viewport, True Workshop Scale Mode ('fit' | '1:2' | '1:5' | '1:10') & Zoom
  const [scaleMode, setScaleMode] = useState<FlashingScaleMode>('fit');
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
  }, [viewMode, showInspector, mode, isMobile, mobileSheetState]);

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

  // Sync incoming initialProfileId from parent stream host
  const lastAppliedInitialProfileRef = useRef<string | null>(initialProfileId);
  useEffect(() => {
    if (!initialProfileId || initialProfileId === lastAppliedInitialProfileRef.current) return;
    lastAppliedInitialProfileRef.current = initialProfileId;
    if (profiles.some((p) => p.id === initialProfileId)) {
      if (initialProfileId !== selectedId) {
        setSelectedId(initialProfileId);
      }
      return;
    }
    const matchedPreset = ARCHITECTURAL_FLASHING_PRESETS.find((p) => p.id === initialProfileId);
    if (matchedPreset && activeTemplateId !== matchedPreset.id) {
      handleLoadPreset(matchedPreset);
    }
  }, [initialProfileId, profiles, selectedId, activeTemplateId]);

  // Notify parent when selected profile ID changes inside Designer
  const lastNotifiedProfileIdRef = useRef<string | null>(selected ? selected.id : null);
  useEffect(() => {
    if (selectedId === lastNotifiedProfileIdRef.current) return;
    lastNotifiedProfileIdRef.current = selectedId;
    if (selectedId) {
      onSelectProfileId?.(selectedId);
    }
  }, [selectedId, onSelectProfileId]);

  // Fit starter points on initial mount
  useEffect(() => {
    if (points.length >= 2) {
      hasManualViewportTransformRef.current = false;
      const t = setTimeout(() => handleFitToProfile(points), 60);
      return () => clearTimeout(t);
    }
  }, []);

  // Keep 2D profile well-framed automatically on resize without overriding locked fixed scale
  useEffect(() => {
    if (
      viewMode === 'profile' &&
      points.length >= 2 &&
      svgViewportSize.w > 120 &&
      svgViewportSize.h > 120
    ) {
      if (scaleMode !== 'fit') {
        const fixed = computeFixedScaleView({
          scaleMode,
          points,
          viewportWidth: svgViewportSize.w,
          viewportHeight: svgViewportSize.h,
          preserveCenter: { x: viewBox.x + viewBox.w / 2, y: viewBox.y + viewBox.h / 2 }
        });
        setViewBox({ x: fixed.x, y: fixed.y, w: fixed.w, h: fixed.h });
        setZoomPercent(fixed.zoomPercent);
      } else if (!hasManualViewportTransformRef.current) {
        handleFitToProfile(points);
      }
    }
  }, [svgViewportSize.w, svgViewportSize.h, viewMode]);

  const activeMaterialSpec = STANDARD_SHEET_MATERIALS[materialKey] || STANDARD_SHEET_MATERIALS['vitor_055'];
  const paintedHex = useMemo(() => resolveColorsteelHex(colorName, '#2c2f2c'), [colorName]);

  const selectViewMode = (next: 'field' | '3d' | 'blank' | 'draw') => {
    setCompactMenuOpen(false);
    if (next === 'field') {
      drawBackupRef.current = null;
      setMode('field');
      setViewMode('profile');
      return;
    }
    if (next === '3d') {
      setMode('field');
      setViewMode('3d');
      return;
    }
    if (next === 'blank') {
      setMode('field');
      setViewMode('blank');
      return;
    }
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
  };

  const handleSelectScaleMode = (nextScale: FlashingScaleMode) => {
    setScaleMode(nextScale);
    if (nextScale === 'fit') {
      hasManualViewportTransformRef.current = false;
      handleFitToProfile(points);
      return;
    }
    hasManualViewportTransformRef.current = true;
    const clientW = svgRef.current?.clientWidth || svgViewportSize.w || window.innerWidth;
    const clientH = svgRef.current?.clientHeight || svgViewportSize.h || window.innerHeight;
    const fixed = computeFixedScaleView({
      scaleMode: nextScale,
      points,
      viewportWidth: clientW,
      viewportHeight: clientH
    });
    setViewBox({ x: fixed.x, y: fixed.y, w: fixed.w, h: fixed.h });
    setZoomPercent(fixed.zoomPercent);
  };

  const handleFitToProfile = (pts: Point2D[] = points) => {
    if (pts.length < 2 || !svgRef.current) return;
    setScaleMode('fit');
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
    setScaleMode('fit');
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
    setScaleMode('fit');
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
      setScaleMode('fit');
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

    const runSummary = `${pieceCount} pcs × ${pieceLengthLm} m`;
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
    // Keep locked fixed shop scale (1:2 / 1:5 / 1:10) unbroken when adding legs
    if (scaleMode === 'fit') {
      setTimeout(() => handleFitToProfile(res.points), 40);
    }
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
      setScaleMode('fit');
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

  const scaleBarSpec = useMemo(
    () => computeScaleBarSpec(scaleMode, modelUnitsPerScreenPixel),
    [scaleMode, modelUnitsPerScreenPixel]
  );

  const legDimensions = useMemo(() => {
    return computeLegDimensions(
      points,
      segments,
      modelUnitsPerScreenPixel,
      selectedSegIndex,
      displayGeometry,
      {
        compact: isMobile || svgViewportSize.w <= 480,
        viewportWidthPx: svgViewportSize.w
      }
    );
  }, [points, segments, modelUnitsPerScreenPixel, selectedSegIndex, displayGeometry, isMobile, svgViewportSize.w]);

  const bendAngles = useMemo(() => {
    return computeBendAngleAnnotations(
      points,
      segments,
      modelUnitsPerScreenPixel,
      selectedBendIndex,
      displayGeometry
    );
  }, [points, segments, modelUnitsPerScreenPixel, selectedBendIndex, displayGeometry]);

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
            selectedSegIndex={selectedSegIndex}
            onSelectSegment={(idx) => {
              setSelectedSegIndex(idx);
              setSelectedBendIndex(null);
            }}
          />
        </div>
      );
    }

    if (viewMode === 'blank') {
      return (
        <div className="w-full h-full relative overflow-auto bg-paper flex flex-col items-center justify-center p-3 sm:p-6">
          {unfoldedBlank.legSpans.length === 0 ? (
            <p className="text-xs text-muted">
              Select a template or add legs to view the unfolded sheet blank.
            </p>
          ) : (
            <div className="w-full max-w-4xl bg-surface border border-line rounded-xl p-4 sm:p-6 space-y-5 shadow-none">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
                <div>
                  <div className="text-xs font-mono uppercase tracking-wider text-success font-bold">
                    Unfolded Flat Pattern · Workshop Slit &amp; Backgauge Sheet
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-ink mt-0.5">
                    {profileName || 'Custom Architectural Profile'} · {activeMaterialSpec.name} ({activeMaterialSpec.thicknessMm} mm)
                  </h3>
                  <div className="text-[11px] font-mono text-ink-2 mt-1 tabular-nums">
                    Run: {pieceCount} pcs × {pieceLengthLm.toFixed(2)} m ({Math.round(pieceLengthLm * 1000)} mm stick) ={' '}
                    <strong className="text-ink">
                      {(Math.round(pieceCount * pieceLengthLm * 100) / 100).toFixed(2)} lm
                    </strong>
                  </div>
                </div>
                <div className="text-right font-mono text-xs tabular-nums space-y-0.5">
                  <div className="text-success font-bold">
                    {unfoldedBlank.isTapered
                      ? `Tapered Blank: ${unfoldedBlank.startBlankWidthMm} mm → ${unfoldedBlank.endBlankWidthMm} mm (Max ${unfoldedBlank.totalBlankWidthMm} mm)`
                      : `Developed Blank: ${unfoldedBlank.totalBlankWidthMm} mm`}
                  </div>
                  <div className="text-[11px] text-muted">
                    Recommended Slit: {unfoldedBlank.recommendedSlitWidthMm} mm · Paint:{' '}
                    <span className="text-danger font-bold">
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
                    Run {Math.round(pieceLengthLm * 1000)} mm × {pieceCount} · Slit {unfoldedBlank.recommendedSlitWidthMm} mm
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
                            : `${span.flatWidthMm} mm`}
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
                        F{b.recommendedFoldOrder} {b.bendDirection} {b.bendAngleDeg} °
                      </text>
                      <text
                        x={b.endXMm}
                        y={118}
                        textAnchor="middle"
                        fill="#94a3b8"
                        fontSize="8"
                        fontFamily="ui-monospace, monospace"
                      >
                        {b.xMm !== b.endXMm ? `${b.xMm}→${b.endXMm} mm` : `${b.xMm} mm`}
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
                      ? `TAPERED BLANK: ${unfoldedBlank.startBlankWidthMm} mm → ${unfoldedBlank.endBlankWidthMm} mm (SLIT ${unfoldedBlank.recommendedSlitWidthMm} mm)`
                      : `TOTAL BLANK WIDTH = ${unfoldedBlank.totalBlankWidthMm} mm (NOM ${unfoldedBlank.nominalSumMm} mm)`}
                  </text>
                </svg>
              </div>

              {/* Bend Sequence Quick Strip (Ordered by Recommended Brake Fold Sequence) */}
              <div className="space-y-1.5">
                <div className="text-xs font-mono uppercase tracking-wider text-muted">
                  Recommended Brake Folding Order:{' '}
                  <span className="text-cobalt font-bold">
                    {engineeringSummary?.optimalFoldSequence.map((s) => `#${s}`).join(' -> ')}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
                  {[...(engineeringSummary?.bendSteps || [])]
                    .sort((a, b) => a.recommendedFoldOrder - b.recommendedFoldOrder)
                    .map((st) => (
                      <div
                        key={st.stepNumber}
                        className="p-2.5 rounded-xl bg-surface border border-line space-y-0.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-ink">
                            Fold {st.recommendedFoldOrder}{' '}
                            <span className="text-muted text-xs">(#{st.stepNumber})</span>
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-xs font-bold ${
                              st.bendDirection === 'UP'
                                ? 'bg-cobalt text-cobalt'
                                : 'bg-warning-tint text-warning'
                            }`}
                          >
                            {st.bendDirection} {st.bendAngleDeg} °
                          </span>
                        </div>
                        <div className="text-muted text-xs">
                          Stop:{' '}
                          {st.endStopPositionMm !== undefined && st.endStopPositionMm !== st.stopPositionMm
                            ? `${st.stopPositionMm}/${st.endStopPositionMm} mm`
                            : `${st.stopPositionMm} mm`}{' '}
                          · BD -{st.bendDeductionMm} mm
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

    // 2D PROFILE CAD CANVAS (Delegated to ProfileCanvas2D with True Scale + Calibrated Scale Bar)
    return (
      <ProfileCanvas2D
        containerRef={containerRef}
        svgRef={svgRef}
        mode={mode}
        isMobile={isMobile}
        compact={compactLayout}
        showAnnotations={showAnnotations}
        viewBox={viewBox}
        scaleMode={scaleMode}
        onChangeScaleMode={handleSelectScaleMode}
        scaleBar={scaleBarSpec}
        zoomPercent={zoomPercent}
        modelUnitsPerScreenPixel={modelUnitsPerScreenPixel}
        gridStep={gridStep}
        snapToGrid={snapToGrid}
        onChangeSnapToGrid={setSnapToGrid}
        snapAngleMode={snapAngleMode}
        onChangeSnapAngleMode={setSnapAngleMode}
        points={points}
        segments={segments}
        displayGeometry={displayGeometry}
        endDisplayGeometry={endDisplayGeometry}
        isTapered={Boolean(engineeringSummary?.isTapered)}
        paintedFacePath={paintedFaceData.path}
        paintedFaceData={paintedFaceData}
        legDimensions={legDimensions}
        bendAngles={bendAngles}
        liveDrawSegment={liveDrawSegment}
        selectedSegIndex={selectedSegIndex}
        selectedBendIndex={selectedBendIndex}
        inlineLengthOverlay={inlineLengthOverlay}
        inlineBendOverlay={inlineBendOverlay}
        onCloseInlineLengthOverlay={() => setInlineLengthOverlay(null)}
        onChangeInlineLengthValue={(raw) => {
          setInlineLengthOverlay((prev) => (prev ? { ...prev, value: raw } : null));
          const parsed = parseFloat(raw);
          if (inlineLengthOverlay && Number.isFinite(parsed) && parsed >= 1 && parsed <= 3000) {
            applySegmentLengthFromBaseline(
              inlineLengthOverlay.segIndex,
              Math.round(parsed),
              inlineLengthOverlay.basePoints,
              inlineLengthOverlay.baseSegments
            );
          }
        }}
        onStepInlineLength={(step) => {
          if (!inlineLengthOverlay) return;
          const cur =
            parseFloat(inlineLengthOverlay.value) ||
            inlineLengthOverlay.baseSegments[inlineLengthOverlay.segIndex]?.lengthMm ||
            50;
          const next = Math.max(1, Math.min(3000, Math.round(cur + step)));
          setInlineLengthOverlay((prev) => (prev ? { ...prev, value: String(next) } : null));
          applySegmentLengthFromBaseline(
            inlineLengthOverlay.segIndex,
            next,
            inlineLengthOverlay.basePoints,
            inlineLengthOverlay.baseSegments
          );
        }}
        onChangeSegmentKind={changeSegmentKind}
        onOpenInlineLengthOverlay={openInlineLengthOverlay}
        onCloseInlineBendOverlay={() => setInlineBendOverlay(null)}
        onChangeInlineBendValue={(raw) => {
          setInlineBendOverlay((prev) => (prev ? { ...prev, value: raw } : null));
          const parsed = parseFloat(raw);
          if (inlineBendOverlay && Number.isFinite(parsed) && parsed >= 0 && parsed <= 179) {
            handleChangeBendAngle(inlineBendOverlay.bendIndex, Math.round(parsed));
          }
        }}
        onSelectInlineBendPreset={(ang) => {
          if (!inlineBendOverlay) return;
          setInlineBendOverlay((prev) => (prev ? { ...prev, value: String(ang) } : null));
          handleChangeBendAngle(
            inlineBendOverlay.bendIndex,
            ang,
            ang === 0 ? 'crush_fold' : undefined
          );
        }}
        onOpenInlineBendOverlay={openInlineBendOverlay}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onZoom={handleZoom}
        onFitToProfile={() => handleFitToProfile()}
        onResetView={handleResetView}
        onUndoDrawPoint={() => {
          pushUndoSnapshot(points);
          setPoints((prev) => prev.slice(0, -1));
        }}
        onCommitDrawToField={() => {
          if (points.length < 2) return;
          const drawnSegs = normalizeFlashingSegments(pointsToSegments(points, 1.0));
          setWorkingSegments(drawnSegs);
          drawBackupRef.current = null;
          setMode('field');
          setSelectedSegIndex(0);
          setSelectedBendIndex(null);
          toast('Polyline committed to Field Leg List');
        }}
        onCancelOrClearDraw={() => {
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
        canCancelDrawRestore={Boolean(drawBackupRef.current && drawBackupRef.current.points.length >= 2)}
        formatSegmentKindShort={formatSegmentKindShort}
      />
    );
  };

  const renderFieldPanel = (mobilePanel: boolean) => (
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
      isMobile={mobilePanel}
      hidePrimarySubmit
      onTaperValidationChange={setTaperValidationError}
    />
  );

  const canSubmitProfile = workingSegments.length > 0 && points.length >= 2 && !taperValidationError;
  const panelOpen = !compactLayout || mobileSheetState !== 'peek';

  useEffect(() => {
    if (!compactMenuOpen && !showHelpSheet) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCompactMenuOpen(false);
        setShowHelpSheet(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [compactMenuOpen, showHelpSheet]);

  const currentViewLabel =
    viewMode === '3d'
      ? '3D Fold'
      : viewMode === 'blank'
      ? 'Flat Blank'
      : mode === 'draw'
      ? 'Advanced Draw'
      : 'Field 2D';
  const currentScaleLabel = scaleMode === 'fit' ? 'Fit' : scaleMode;
  const activeViewId =
    mode === 'draw' ? 'draw' : viewMode === '3d' ? '3d' : viewMode === 'blank' ? 'blank' : 'field';
  const VIEW_OPTIONS: { id: 'field' | '3d' | 'blank' | 'draw'; label: string }[] = [
    { id: 'field', label: 'Field 2D' },
    { id: '3d', label: '3D Fold' },
    { id: 'blank', label: 'Flat Blank' },
    { id: 'draw', label: 'Advanced Draw' }
  ];
  const COMPACT_SCALE_OPTIONS: { id: FlashingScaleMode; label: string }[] = [
    { id: 'fit', label: 'Fit' },
    { id: '1:2', label: '1:2' },
    { id: '1:5', label: '1:5' },
    { id: '1:10', label: '1:10' }
  ];

  const renderCompactCanvasControls = () => {
    if (!compactLayout || mode === 'draw') return null;
    return (
      <>
        {compactMenuOpen && (
          <div
            className="absolute inset-0 z-30"
            aria-hidden="true"
            onClick={() => setCompactMenuOpen(false)}
            onPointerDown={(e) => e.stopPropagation()}
          />
        )}
        <div
          data-testid="flashing-canvas-controls"
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute top-1.5 left-1.5 z-30 flex items-center gap-1"
        >
          <button
            type="button"
            data-testid="flashing-view-scale-button"
            onClick={() => setCompactMenuOpen((prev) => !prev)}
            aria-haspopup="menu"
            aria-expanded={compactMenuOpen}
            aria-label={`View and scale: ${currentViewLabel}${viewMode === 'profile' ? `, ${currentScaleLabel}` : ''}`}
            className="min-h-11 h-11 px-2.5 rounded-lg border border-line bg-surface text-ink text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <span>{currentViewLabel}</span>
            {viewMode === 'profile' && (
              <span className="text-muted font-mono tabular-nums">{currentScaleLabel}</span>
            )}
            <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${compactMenuOpen ? 'rotate-180' : ''}`} />
          </button>
          {viewMode === 'profile' && (
            <button
              type="button"
              data-testid="flashing-labels-toggle"
              onClick={() => setShowAnnotations((prev) => !prev)}
              aria-label={showAnnotations ? 'Hide drawing labels' : 'Show drawing labels'}
              aria-pressed={showAnnotations}
              title={showAnnotations ? 'Hide drawing labels' : 'Show drawing labels'}
              className={`min-h-11 min-w-11 h-11 flex items-center justify-center rounded-lg border text-xs font-bold transition-colors cursor-pointer shrink-0 ${
                showAnnotations
                  ? 'bg-cobalt-tint border-cobalt/40 text-cobalt'
                  : 'bg-surface border-line text-ink-2'
              }`}
            >
              {showAnnotations ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            </button>
          )}
          <button
            type="button"
            data-testid="flashing-help-button"
            onClick={() => setShowHelpSheet(true)}
            aria-label="Designer help"
            title="Designer help"
            className="min-h-11 min-w-11 h-11 flex items-center justify-center rounded-lg border border-line bg-surface text-ink text-base font-bold cursor-pointer shrink-0"
          >
            <span aria-hidden="true">?</span>
          </button>
        </div>
        {compactMenuOpen && (
          <div
            role="menu"
            data-testid="flashing-view-scale-menu"
            aria-label="View and scale"
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute top-14 left-1.5 z-40 w-56 max-w-[calc(100%-12px)] rounded-xl border border-line bg-surface p-2 space-y-2"
          >
            <div className="space-y-1">
              <div className="text-xs font-bold uppercase tracking-wider text-muted px-1">View</div>
              <div className="grid grid-cols-2 gap-1">
                {VIEW_OPTIONS.map((opt) => {
                  const active = activeViewId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitem"
                      onClick={() => selectViewMode(opt.id)}
                      aria-pressed={active}
                      className={`min-h-11 px-2 rounded-lg text-xs font-semibold cursor-pointer ${
                        active ? 'bg-cobalt text-white font-bold' : 'bg-paper border border-line text-ink-2'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
            {viewMode === 'profile' && (
              <div className="space-y-1">
                <div className="text-xs font-bold uppercase tracking-wider text-muted px-1">Scale</div>
                <div className="grid grid-cols-4 gap-1">
                  {COMPACT_SCALE_OPTIONS.map((opt) => {
                    const active = scaleMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setCompactMenuOpen(false);
                          handleSelectScaleMode(opt.id);
                        }}
                        aria-pressed={active}
                        className={`min-h-11 px-1 rounded-lg text-xs font-mono font-bold tabular-nums cursor-pointer ${
                          active ? 'bg-cobalt text-white' : 'bg-paper border border-line text-ink-2'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </>
    );
  };

  return (
    <div
      data-testid="flashing-designer-root"
      className={
        embedded
          ? 'relative flex-1 min-h-0 w-full h-full bg-paper text-ink flex flex-col select-none font-sans overflow-hidden rounded-xl border border-line [&_button]:min-h-11 [&_button]:min-w-11 [&_a]:min-h-11 [&_a]:min-w-11 [&_input]:min-h-11 [&_input]:min-w-11 [&_select]:min-h-11 [&_select]:min-w-11 [&_textarea]:min-h-11'
          : 'relative fixed inset-0 z-[90] bg-paper text-ink flex flex-col select-none font-sans overflow-hidden [&_button]:min-h-11 [&_button]:min-w-11 [&_a]:min-h-11 [&_a]:min-w-11 [&_input]:min-h-11 [&_input]:min-w-11 [&_select]:min-h-11 [&_select]:min-w-11 [&_textarea]:min-h-11'
      }
    >
      {/* ONE COMPACT DESIGNER BAR: back, title, saved, book, tune, Save. */}
      <header
        data-testid={embedded ? 'flashing-designer-bar' : 'flashing-designer-header'}
        className={`shrink-0 border-b border-line bg-surface z-20 ${
          compactLayout ? 'flex flex-row items-center gap-0.5 px-1 py-1' : 'flex flex-row items-center gap-2 px-2 py-1'
        }`}
      >
        <div className={`flex min-w-0 items-center ${compactLayout ? 'gap-0.5 flex-1' : 'gap-1.5 flex-1'}`}>
          {!hideBack && (
            <button
              type="button"
              onClick={() => (onBackToJob ? onBackToJob() : onClose())}
              className={`min-h-11 min-w-11 flex items-center justify-center text-ink-2 hover:text-ink hover:bg-raised rounded-lg transition-colors cursor-pointer shrink-0 ${
                compactLayout ? '' : '-ml-1'
              }`}
              title={onBackToJob ? 'Back to job' : 'Return to workshop'}
              aria-label={onBackToJob ? 'Back to job' : 'Return to workshop'}
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}
          {onOpenStages && (
            <button
              type="button"
              onClick={onOpenStages}
              aria-haspopup="dialog"
              aria-label="Stages"
              title="Stages and job tools"
              className="min-h-11 min-w-11 flex items-center justify-center gap-1.5 rounded-lg border border-line bg-surface text-ink-2 hover:bg-raised hover:text-ink text-xs font-semibold shrink-0"
            >
              <Layers className="h-4 w-4 shrink-0" />
              {!compactLayout && <span>Stages</span>}
            </button>
          )}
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
            aria-label="Flashing profile name"
            data-testid="flashing-designer-title"
            className={`bg-transparent font-bold text-xs text-ink placeholder:text-muted outline-none min-w-0 flex-1 border-b border-transparent focus:border-cobalt min-h-11 truncate ${
              compactLayout ? 'px-0.5' : 'px-1 sm:text-sm'
            }`}
          />
          <button
            type="button"
            onClick={() => setShowSavedSheet(true)}
            data-testid="flashing-saved-count"
            className="tabular-nums min-h-11 min-w-11 px-1 rounded-lg text-xs font-semibold text-ink-2 hover:text-ink hover:bg-raised transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            {profiles.length} Saved
          </button>
          <button
            type="button"
            onClick={() => setShowPresetsModal(true)}
            data-testid="flashing-presets-button"
            aria-label="Flashing presets"
            title="Flashing presets"
            className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-ink-2 hover:text-ink hover:bg-raised transition-colors cursor-pointer shrink-0"
          >
            <BookOpen className="w-4 h-4" />
          </button>
          {compactLayout && (
            <button
              type="button"
              onClick={() =>
                setMobileSheetState((prev) => (prev === 'peek' ? 'half' : 'peek'))
              }
              className={`min-h-11 min-w-11 px-1 flex items-center justify-center gap-1 rounded-lg border text-xs font-bold transition-colors cursor-pointer shrink-0 ${
                panelOpen
                  ? 'bg-cobalt-tint border-cobalt/40 text-cobalt'
                  : 'bg-surface border-line text-ink-2 hover:text-ink'
              }`}
              title="Flashing settings and presets"
              aria-label={panelOpen ? 'Close flashing settings' : 'Open flashing settings'}
              aria-expanded={panelOpen}
            >
              <Sliders className="w-4 h-4" />
            </button>
          )}
          {wideLayout && (
            <button
              type="button"
              onClick={() => setShowAnnotations((prev) => !prev)}
              aria-label={showAnnotations ? 'Hide drawing labels' : 'Show drawing labels'}
              aria-pressed={showAnnotations}
              title={showAnnotations ? 'Hide drawing labels' : 'Show drawing labels'}
              className={`min-h-11 min-w-11 flex items-center justify-center rounded-lg border text-xs font-bold transition-colors cursor-pointer shrink-0 ${
                showAnnotations
                  ? 'bg-cobalt-tint border-cobalt/40 text-cobalt'
                  : 'bg-surface border-line text-ink-2 hover:text-ink'
              }`}
            >
              {showAnnotations ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={handleCommitAndAssign}
            disabled={!canSubmitProfile}
            data-testid="flashing-save-button"
            title={
              assignmentContext
                ? `Save & assign to ${assignmentContext.lineLabel}`
                : 'Save & Add to Order'
            }
            className={`min-h-11 rounded-lg bg-cobalt hover:bg-cobalt-hover disabled:bg-raised disabled:text-muted text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap ${
              compactLayout ? 'px-2' : 'px-3 sm:text-sm'
            }`}
          >
            {assignmentContext ? (
              <>
                <Check className="w-4 h-4 shrink-0" />
                {wideLayout ? (
                  <span className="truncate max-w-[170px]">Save &amp; Assign to {assignmentContext.lineLabel}</span>
                ) : (
                  <span>Assign</span>
                )}
              </>
            ) : wideLayout ? (
              <span>Save &amp; Add to Order</span>
            ) : (
              <span>Save</span>
            )}
          </button>
        </div>

        {wideLayout && (
          <div
            data-testid="flashing-view-tabs"
            className="grid grid-cols-[0.95fr_0.8fr_1fr_1.22fr] gap-1 bg-paper border border-line p-0.5 rounded-lg text-xs font-semibold w-[430px] shrink-0"
          >
            <button
              type="button"
              onClick={() => selectViewMode('field')}
              aria-pressed={mode === 'field' && viewMode === 'profile'}
              className={`min-h-11 min-w-0 px-0.5 py-1.5 rounded-md transition-all cursor-pointer whitespace-nowrap flex items-center justify-center ${
                mode === 'field' && viewMode === 'profile'
                  ? 'bg-cobalt text-white font-bold'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Field 2D
            </button>
            <button
              type="button"
              onClick={() => selectViewMode('3d')}
              aria-pressed={viewMode === '3d'}
              className={`min-h-11 min-w-0 px-0.5 py-1.5 rounded-md transition-all cursor-pointer whitespace-nowrap flex items-center justify-center ${
                viewMode === '3d'
                  ? 'bg-cobalt text-white font-bold'
                  : 'text-muted hover:text-ink'
              }`}
            >
              3D Fold
            </button>
            <button
              type="button"
              onClick={() => selectViewMode('blank')}
              aria-pressed={viewMode === 'blank'}
              className={`min-h-11 min-w-0 px-0.5 py-1.5 rounded-md transition-all cursor-pointer whitespace-nowrap flex items-center justify-center ${
                viewMode === 'blank'
                  ? 'bg-cobalt text-white font-bold'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Flat Blank
            </button>
            <button
              type="button"
              onClick={() => selectViewMode('draw')}
              aria-pressed={viewMode === 'profile' && mode === 'draw'}
              className={`min-h-11 min-w-0 px-0.5 py-1.5 rounded-md transition-all cursor-pointer whitespace-nowrap flex items-center justify-center ${
                viewMode === 'profile' && mode === 'draw'
                  ? 'bg-cobalt text-white font-bold'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Advanced Draw
            </button>
          </div>
        )}
      </header>

      {!compactLayout && (
        <p
          data-testid="flashing-designer-purpose"
          className="shrink-0 border-b border-line bg-surface px-2.5 py-1 text-xs leading-4 text-ink-2 whitespace-nowrap overflow-hidden text-ellipsis"
        >
          <span className="font-semibold text-ink">Flashing designer.</span> Edit legs, check blank, then Save.
        </p>
      )}
      {/* TOAST NOTICE */}
      {notice && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-50 bg-surface border border-line-strong text-ink text-xs font-semibold px-4 py-2 rounded-xl shadow-none flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-cobalt shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* FIELD-FIRST MAIN WORKSPACE: drawing first, panel opened on demand */}
      <div
        className={`flex-1 min-h-0 flex relative overflow-hidden ${
          mode === 'field' && compactLayout ? 'flex-col' : 'flex-row'
        }`}
      >
        {mode === 'draw' ? (
          <div className="flex-1 min-w-0 h-full relative overflow-hidden">
            {renderViewport()}
            {renderCompactCanvasControls()}
          </div>
        ) : compactLayout ? (
          <>
            <div className="flex-1 min-w-0 h-full relative overflow-hidden">
              {renderViewport()}
              {renderCompactCanvasControls()}
            </div>

            {panelOpen && (
              <>
                <div
                  onClick={() => setMobileSheetState('peek')}
                  className="absolute inset-0 z-20 bg-ink/35"
                  aria-hidden="true"
                />
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="Flashing settings and presets"
                  data-testid="flashing-designer-panel"
                  onClick={(event) => event.stopPropagation()}
                  className={`absolute inset-x-0 bottom-0 z-30 bg-paper border-t border-line rounded-t-2xl flex flex-col overflow-hidden transition-[height] pb-[env(safe-area-inset-bottom)] max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_select]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_textarea]:min-h-11 ${
                    mobileSheetState === 'full'
                      ? 'h-[86dvh]'
                      : 'h-[68dvh] min-h-[260px]'
                  }`}
                >
                  <div className="shrink-0 border-b border-line bg-surface px-3 py-1.5 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="font-bold text-xs text-ink">Flashing settings</span>
                      <span className="font-mono text-[11px] text-muted tabular-nums truncate">
                        {workingSegments.length} legs · {developedBlankWidth} mm blank
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMobileSheetState('peek')}
                      aria-label="Close flashing settings"
                      className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-raised shrink-0"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  {shortLandscape && (
                    <p className="shrink-0 border-b border-line bg-surface px-3 py-1 text-[11px] leading-4 text-ink-2 truncate">
                      <span className="font-semibold text-ink">Flashing designer.</span> Edit legs, check blank, then Save.
                    </p>
                  )}
                  <div className="flex-1 min-h-0 overflow-hidden">
                    {renderFieldPanel(true)}
                  </div>
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <div className="w-[320px] xl:w-[380px] border-r border-line shrink-0 min-h-0 flex flex-col overflow-hidden z-10">
              {renderFieldPanel(false)}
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
            className="fixed inset-0 bg-ink/40 z-20"
            aria-hidden="true"
          />
        )}

        {/* COLLAPSIBLE SHOP / ADVANCED DRAWER (SECONDARY CAD & BRAKE DETAILS) */}
        {showInspector && (
          <aside
            className={
              isMobile
                ? 'fixed inset-x-0 bottom-0 max-h-[75dvh] rounded-t-3xl border-t border-line bg-paper flex flex-col overflow-hidden z-30 shadow-none pb-[env(safe-area-inset-bottom)]'
                : 'w-84 border-l border-line bg-paper flex flex-col shrink-0 overflow-hidden z-20'
            }
          >
            {isMobile && (
              <div className="pt-2.5 pb-1 flex justify-center shrink-0">
                <div className="w-10 h-1.5 rounded-full bg-sunken" />
              </div>
            )}

            <div className="px-3.5 py-2.5 border-b border-line space-y-2 shrink-0">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-ink uppercase tracking-wider flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-cobalt" />
                  Shop / Advanced
                </span>
                <button
                  onClick={() => setShowInspector(false)}
                  className="min-h-8 min-w-11 md:min-w-8 flex items-center justify-center text-muted hover:text-ink rounded-lg cursor-pointer"
                  aria-label="Close Shop Drawer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1 bg-surface p-0.5 rounded-lg border border-line text-[11px] font-semibold">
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
                    className={`min-h-11 min-w-11 md:min-h-0 md:min-w-0 py-1 rounded-md cursor-pointer transition-colors ${
                      inspectorTab === t.id
                        ? 'bg-raised text-ink font-bold'
                        : 'text-muted hover:text-ink'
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
                  <div className="bg-surface border border-line rounded-xl p-3 space-y-2.5 text-xs">
                    <span className="text-xs font-bold text-muted uppercase tracking-wide block">
                      Profile Actions &amp; Snap
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={handleUndo}
                        disabled={undoPointsStack.length === 0}
                        className="min-h-11 min-w-11 md:min-h-0 md:min-w-0 py-1.5 px-2 rounded-lg bg-raised hover:bg-sunken disabled:opacity-40 text-ink text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Undo2 className="w-3.5 h-3.5" /> Undo
                      </button>
                      <button
                        type="button"
                        onClick={flipProfile}
                        className="min-h-11 min-w-11 md:min-h-0 md:min-w-0 py-1.5 px-2 rounded-lg bg-raised hover:bg-sunken text-ink text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <FlipHorizontal className="w-3.5 h-3.5" /> Mirror
                      </button>
                      <button
                        type="button"
                        onClick={reverseProfileDirection}
                        className="min-h-11 min-w-11 md:min-h-0 md:min-w-0 py-1.5 px-2 rounded-lg bg-raised hover:bg-sunken text-ink text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" /> Reverse
                      </button>
                    </div>

                    <div className="flex items-center justify-between pt-1 border-t border-line">
                      <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-ink-2">
                        <input
                          type="checkbox"
                          checked={snapToGrid}
                          onChange={(e) => setSnapToGrid(e.target.checked)}
                          className="accent-cobalt w-3.5 h-3.5"
                        />
                        <span>Snap Grid ({Math.round(gridStep)} mm)</span>
                      </label>
                      <select
                        value={snapAngleMode}
                        onChange={(e) => setSnapAngleMode(e.target.value as SnapAngleMode)}
                        className="min-h-11 md:min-h-0 bg-paper border border-line rounded px-2 py-1 text-[11px] text-ink outline-none"
                      >
                        <option value="free">Free Angle</option>
                        <option value="angle45">45 ° Snap</option>
                        <option value="ortho90">Ortho 90°</option>
                      </select>
                    </div>
                  </div>

                  {/* Selected Leg Shop Detail */}
                  {activeSegment && selectedSegIndex !== null ? (
                    <div className="bg-surface border border-line rounded-xl p-3 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-cobalt text-cobalt border border-cobalt">
                            LEG {selectedSegIndex + 1} OF {segments.length}
                          </span>
                          <span className="text-xs font-mono font-semibold text-warning truncate">
                            {formatSegmentKindShort(activeSegment.kind)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleFitSelected}
                          className="min-h-11 min-w-11 md:min-h-0 md:min-w-0 text-[11px] font-semibold text-cobalt hover:underline flex items-center gap-0.5 cursor-pointer shrink-0"
                        >
                          Focus <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={handleSplitSelectedEdge}
                          className="min-h-11 min-w-11 md:min-h-0 md:min-w-0 py-1.5 px-2 bg-raised hover:bg-sunken text-ink rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Scissors className="w-3 h-3 text-cobalt" />
                          Split Leg
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteEdgeAt(selectedSegIndex)}
                          className="min-h-11 min-w-11 md:min-h-0 md:min-w-0 py-1.5 px-2 bg-raised hover:bg-danger-tint text-danger rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          Delete Leg
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {/* Quick Summary Strip */}
                  {engineeringSummary && (
                    <div className="bg-surface border border-line rounded-xl p-3 space-y-1.5 text-xs font-mono tabular-nums">
                      <div className="flex justify-between text-ink-2">
                        <span>Nominal Leg Sum:</span>
                        <strong className="text-ink">{engineeringSummary.nominalSumMm} mm</strong>
                      </div>
                      <div className="flex justify-between text-ink-2">
                        <span>Bend Deduction:</span>
                        <strong className="text-warning">
                          -{engineeringSummary.totalBendDeductionMm} mm
                        </strong>
                      </div>
                      <div className="flex justify-between text-ink-2">
                        <span>Developed Blank:</span>
                        <strong className="text-success">
                          {engineeringSummary.isTapered
                            ? `${engineeringSummary.startBlankWidthMm}→${engineeringSummary.endBlankWidthMm} mm`
                            : `${engineeringSummary.developedBlankWidthMm} mm`}
                        </strong>
                      </div>
                      <div className="flex justify-between text-ink-2">
                        <span>Girth Tier / Slit:</span>
                        <strong className="text-cobalt">
                          {engineeringSummary.girthTier} ({engineeringSummary.recommendedSlitWidthMm} mm)
                        </strong>
                      </div>
                    </div>
                  )}
                </>
              )}

              {inspectorTab === 'spec' && (
                <div className="space-y-3 text-xs">
                  {/* End Treatments & Mitres */}
                  <div className="bg-surface border border-line rounded-xl p-3 space-y-2.5">
                    <span className="text-xs font-bold text-muted uppercase tracking-wide block">
                      End Treatments (Mitre / Stop-End)
                    </span>
                    <div className="space-y-2">
                      <div>
                        <label className="text-xs text-muted block mb-1">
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
                          className="min-h-11 md:min-h-0 w-full bg-paper border border-line rounded-lg px-2.5 py-1.5 text-xs text-ink font-semibold outline-none"
                        >
                          {END_TREATMENT_OPTIONS.map((opt) => (
                            <option key={opt.type} value={opt.type}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="text-xs text-muted block mb-1">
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
                          className="min-h-11 md:min-h-0 w-full bg-paper border border-line rounded-lg px-2.5 py-1.5 text-xs text-ink font-semibold outline-none"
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
                  <div className="bg-surface border border-line rounded-xl p-3 space-y-2">
                    <span className="text-xs font-bold text-muted uppercase tracking-wide block">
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
                        className={`min-h-11 min-w-11 md:min-h-0 md:min-w-0 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                          libraryScope === 'job'
                            ? 'bg-cobalt text-white'
                            : 'bg-raised text-ink-2'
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
                        className={`min-h-11 min-w-11 md:min-h-0 md:min-w-0 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                          libraryScope === 'company'
                            ? 'bg-cobalt text-white'
                            : 'bg-raised text-ink-2'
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
                        <div className="p-2.5 rounded-xl bg-success-tint border border-success/30 text-success flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                          <span className="text-[11px] font-semibold">
                            Passes NZ brake press limits ({activeMaterialSpec.thicknessMm} mm gauge).
                          </span>
                        </div>
                      ) : (
                        validationReport.issues.map((issue) => (
                          <div
                            key={issue.id}
                            className={`p-2.5 rounded-xl border space-y-1 ${
                              issue.severity === 'error'
                                ? 'bg-danger-tint border-danger/30 text-danger'
                                : 'bg-warning-tint border-warning/30 text-warning'
                            }`}
                          >
                            <div className="flex items-start gap-1.5 font-bold text-[11px]">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{issue.message}</span>
                            </div>
                            <p className="text-xs opacity-85 pl-5">{issue.remedy}</p>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* Step-by-Step Bend Schedule */}
                  <div className="bg-surface border border-line rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-muted uppercase tracking-wide">
                        Bend Sequence ({engineeringSummary?.bendSteps.length || 0} folds)
                      </span>
                      <span className="text-xs font-mono text-muted tabular-nums">
                        K={activeMaterialSpec.kFactor} · R={activeMaterialSpec.defaultInsideRadiusMm} mm
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1 bg-paper p-0.5 rounded-lg border border-line text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => setBendSortMode('recommended')}
                        className={`min-h-11 min-w-11 md:min-h-0 md:min-w-0 py-1 rounded cursor-pointer transition-colors ${
                          bendSortMode === 'recommended'
                            ? 'bg-cobalt text-white font-bold'
                            : 'text-muted hover:text-ink'
                        }`}
                      >
                        Recommended Seq
                      </button>
                      <button
                        type="button"
                        onClick={() => setBendSortMode('draw')}
                        className={`min-h-11 min-w-11 md:min-h-0 md:min-w-0 py-1 rounded cursor-pointer transition-colors ${
                          bendSortMode === 'draw'
                            ? 'bg-raised text-ink font-bold'
                            : 'text-muted hover:text-ink'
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
                              className="p-2 rounded-lg bg-paper border border-line hover:border-cobalt cursor-pointer transition-colors space-y-0.5 font-mono text-[11px] tabular-nums"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-ink">
                                  {bendSortMode === 'recommended'
                                    ? `Fold ${step.recommendedFoldOrder} (#${step.stepNumber}) `
                                    : `#${step.stepNumber} `}
                                  {step.foldType}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-xs font-bold ${
                                    step.bendDirection === 'UP'
                                      ? 'bg-cobalt text-cobalt'
                                      : 'bg-warning-tint text-warning'
                                  }`}
                                >
                                  {step.bendDirection} {step.bendAngleDeg} °
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-xs text-muted">
                                <span>
                                  Stop:{' '}
                                  {step.endStopPositionMm !== undefined &&
                                  step.endStopPositionMm !== step.stopPositionMm
                                    ? `${step.stopPositionMm}/${step.endStopPositionMm} mm`
                                    : `${step.stopPositionMm} mm`}
                                </span>
                                <span>
                                  BD: -{step.bendDeductionMm} mm · {step.faceOrientation}
                                </span>
                              </div>
                            </div>
                          ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-muted">No folds on this profile yet.</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* SHORT HELP SHEET BEHIND THE ? BUTTON */}
      {showHelpSheet && (
        <div
          className="absolute inset-0 z-40 flex items-end sm:items-center justify-center bg-ink/40"
          onClick={() => setShowHelpSheet(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Designer help"
            data-testid="flashing-help-sheet"
            onClick={(event) => event.stopPropagation()}
            className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-xl border border-line bg-surface p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-ink">Flashing designer</h2>
              <button
                type="button"
                onClick={() => setShowHelpSheet(false)}
                aria-label="Close help"
                title="Close help"
                className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-raised cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p data-testid="flashing-designer-purpose" className="text-xs leading-5 text-ink-2">
              <span className="font-semibold text-ink">Flashing designer.</span> Edit legs, check blank, then Save.
            </p>
            <p className="text-xs leading-5 text-muted">
              Drag to pan. Pinch or use the zoom pill to zoom. Open the view menu to change view or scale.
            </p>
          </div>
        </div>
      )}

      {/* NZBC E2/AS1 ARCHITECTURAL PRESETS MODAL */}
      {showPresetsModal && (
        <div className="absolute inset-y-0 right-0 z-40 w-full max-w-2xl border-l border-line bg-surface overflow-y-auto p-4">
          <div className="w-full space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
              <div>
                <h3 className="text-sm font-bold text-ink flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-cobalt" />
                  NZBC E2/AS1 &amp; Flashing Presets ({filteredPresets.length})
                </h3>
                <p className="text-[11px] text-muted mt-0.5">
                  Pre-engineered profiles with true bend deductions, hem reliefs, and end details.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={presetCategoryFilter}
                  onChange={(e) => setPresetCategoryFilter(e.target.value)}
                  className="min-h-11 md:min-h-0 bg-paper border border-line rounded-lg px-2.5 py-1 text-xs font-semibold text-ink outline-none"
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
                  className="min-h-11 min-w-11 md:min-h-0 md:min-w-0 text-muted hover:text-ink p-1 cursor-pointer"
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
                    className="min-h-11 min-w-11 md:min-h-0 md:min-w-0 p-3 rounded-xl bg-raised hover:bg-raised border border-line hover:border-cobalt text-left transition-all space-y-1.5 cursor-pointer group"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold text-ink group-hover:text-cobalt transition-colors">
                        {preset.name}
                      </span>
                      <span className="text-xs font-bold px-1.5 py-0.5 rounded bg-cobalt text-cobalt font-mono shrink-0">
                        {preset.girthTier || '301-450mm'}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted line-clamp-2">
                      {preset.description}
                    </p>
                    <div className="text-xs text-ink-2 font-mono tabular-nums pt-0.5">
                      Blank {blank} mm · {(preset.segments || []).length} legs · {mat.thicknessMm} mm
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
        <div className="absolute inset-y-0 right-0 z-40 w-full max-w-md border-l border-line bg-surface overflow-y-auto p-4">
          <div className="w-full space-y-3">
            <div className="flex items-center justify-between border-b border-line pb-2">
              <span className="text-sm font-bold text-ink">Saved Project Profiles</span>
              <button
                onClick={() => setShowSavedSheet(false)}
                className="min-h-11 min-w-11 md:min-h-0 md:min-w-0 text-muted hover:text-ink p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <ul className="divide-y divide-line">
              {profiles.length === 0 ? (
                <li className="py-8 text-center text-xs text-muted">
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
                      className="min-h-11 min-w-11 md:min-h-0 md:min-w-0 w-full text-left py-2.5 px-2 hover:bg-raised rounded-lg transition-colors cursor-pointer"
                    >
                      <div className="text-xs font-bold text-ink">{p.name}</div>
                      <div className="text-xs text-muted font-mono mt-0.5 tabular-nums">
                        {p.segments.length} legs · Blank {p.developedBlankWidthMm || p.developedLengthMm || 0} mm ·{' '}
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