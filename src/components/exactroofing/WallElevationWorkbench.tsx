import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Copy,
  DoorOpen,
  Eye,
  EyeOff,
  Grid,
  Image as ImageIcon,
  Layers,
  Link2,
  Maximize,
  Maximize2,
  Plus,
  Ruler,
  Sparkles,
  Square,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import { ArchitecturalPlan } from '../../types/crm';
import {
  Point2D,
  RoofLevel,
  RoofPlane,
  WallCladdingRegion,
  WallCladdingType,
  WallElevationUnderlay,
  WallFacet,
  WallFacetKind,
  WallOpening,
  WallOpeningType,
  WallSecondaryZone
} from '../../types/exactRoofing';
import {
  calibrateUnderlayFromTwoPoints,
  clampWallOpeningToFacet,
  clampWallRegionToFacet,
  computeWallFacetMetrics,
  createDefaultWallOpening,
  createHorizontalBandSplit,
  createHorizontalDadoSplit,
  createVerticalBaySplit,
  duplicateWallOpening,
  findOpeningOverlaps,
  fitWallFacetTopToRoof,
  getFacetPrimaryDisplayCladding,
  getWallCladdingMeta,
  getWallFacetKind,
  getWallFacetKindMeta,
  resolveOpeningOverlap,
  resolveRoofTopForWallFacet,
  switchWallOpeningType,
  updateWallFacetKind,
  WALL_CLADDING_OPTIONS,
  WALL_FACET_KIND_OPTIONS
} from '../../utils/wallCladdingEngine';
import { SAMPLE_PROJECT_PLANS } from '../../data/sampleArchitecturalPlans';
import { computeWallSheetLayout } from '../../utils/wallSheetLayout';
import {
  getActiveWallProfiles,
  resolveWallProfile,
  resolveWallProfileForFacet,
  WALL_PROFILE_EVENT
} from '../../utils/wallProfileLibrary';
import { WALL_PROFILE_CATEGORY_LABELS } from '../../types/wallProfiles';
import {
  ACTIVE_WALL_ITEM_CLASS,
  IDLE_WALL_ITEM_CLASS,
  useWallSelection
} from './wallSelection';
import { formatAngleDeg, formatAreaM2, formatLengthM } from '../../ui/measureFormat';

interface Props {
  facet: WallFacet;
  facets: WallFacet[];
  projectPlans?: ArchitecturalPlan[];
  roofLevels?: RoofLevel[];
  roofPlanes?: RoofPlane[];
  onSelectFacet: (facetId: string) => void;
  onUpdateFacet: (updatedFacet: WallFacet) => void;
  onBackToPlan?: () => void;
  onPromoteVoidToSecondary?: (facetId: string, openingId: string, depthM: number) => void;
  secondaryZones?: WallSecondaryZone[];
  readOnly?: boolean;
}

const OPENING_STYLE: Record<
  WallOpeningType,
  { fill: string; stroke: string; label: string }
> = {
  window: { fill: 'rgba(56, 189, 248, 0.28)', stroke: '#38bdf8', label: 'Win' },
  door: { fill: 'rgba(245, 158, 11, 0.28)', stroke: '#f59e0b', label: 'Door' },
  garage: { fill: 'rgba(168, 85, 247, 0.28)', stroke: '#c084fc', label: 'Garage' },
  void: { fill: 'rgba(244, 63, 94, 0.22)', stroke: '#fb7185', label: 'Void' }
};

export const WallElevationWorkbench: React.FC<Props> = ({
  facet,
  facets,
  projectPlans = [],
  roofLevels = [],
  roofPlanes = [],
  onSelectFacet,
  onUpdateFacet,
  onBackToPlan,
  onPromoteVoidToSecondary,
  secondaryZones = [],
  readOnly = false
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedOpeningId, setSelectedOpeningId] = useState<string | null>(
    facet.openings[0]?.id || null
  );
  const [clickPlaceType, setClickPlaceType] = useState<WallOpeningType | null>(null);
  const [showUnderlayPanel, setShowUnderlayPanel] = useState<boolean>(Boolean(facet.underlay));
  const [calibratingTwoPt, setCalibratingTwoPt] = useState<boolean>(false);
  const [calPtsNorm, setCalPtsNorm] = useState<Point2D[]>([]);
  const [calDistM, setCalDistM] = useState<string>('2.10');
  const [imageAspect, setImageAspect] = useState<number>(1.45);
  const [promoteDepthM, setPromoteDepthM] = useState<string>('2.4');

  const focusedFieldRef = useRef<string | null>(null);
  const [wallHeightDraft, setWallHeightDraft] = useState<string>(String(+facet.heightM.toFixed(2)));
  const [wallBottomZDraft, setWallBottomZDraft] = useState<string>(String(+facet.bottomZ.toFixed(2)));
  const [regionSplitDraft, setRegionSplitDraft] = useState<string>('');
  const [opWidthDraft, setOpWidthDraft] = useState<string>('');
  const [opHeightDraft, setOpHeightDraft] = useState<string>('');
  const [opOffsetXDraft, setOpOffsetXDraft] = useState<string>('');
  const [opSillZDraft, setOpSillZDraft] = useState<string>('');

  // Zoom & Pan state for inspecting underlay scans & parametric openings
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanDragging, setIsPanDragging] = useState<boolean>(false);
  const [isOpeningDragging, setIsOpeningDragging] = useState<boolean>(false);
  const zoomRef = useRef<number>(1);
  const panRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  zoomRef.current = zoom;
  panRef.current = pan;
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const lastPinchDistRef = useRef<number | null>(null);
  const panDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originPanX: number;
    originPanY: number;
    moved: boolean;
  } | null>(null);
  const openingDragRef = useRef<{
    pointerId: number;
    openingId: string;
    mode: 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';
    startU: number;
    startV: number;
    startW: number;
    startH: number;
    startSvgX: number;
    startSvgY: number;
    moved: boolean;
  } | null>(null);
  const suppressNextClickRef = useRef<boolean>(false);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setSelectedOpeningId(facet.openings[0]?.id || null);
    setCalibratingTwoPt(false);
    setCalPtsNorm([]);
    openingDragRef.current = null;
    setIsOpeningDragging(false);
    focusedFieldRef.current = null;
  }, [facet.id]);

  useEffect(() => {
    if (focusedFieldRef.current !== 'wallHeight') {
      setWallHeightDraft(String(+facet.heightM.toFixed(2)));
    }
    if (focusedFieldRef.current !== 'wallBottomZ') {
      setWallBottomZDraft(String(+facet.bottomZ.toFixed(2)));
    }
    if (focusedFieldRef.current !== 'regionSplit' && facet.regions && facet.regions.length > 0) {
      const r0 = facet.regions[0];
      const isHorizDado =
        facet.regions.length === 2 &&
        Math.abs(facet.regions[0].uEndM - facet.lengthM) < 0.05 &&
        Math.abs(facet.regions[1].uEndM - facet.lengthM) < 0.05;
      setRegionSplitDraft(String(+(isHorizDado ? r0.vEndM : r0.uEndM).toFixed(2)));
    }
  }, [facet.id, facet.heightM, facet.bottomZ, facet.lengthM, facet.regions]);

  const selectedOpForDraftSync = useMemo(
    () => facet.openings.find((o) => o.id === selectedOpeningId) || null,
    [facet.openings, selectedOpeningId]
  );

  useEffect(() => {
    if (!selectedOpForDraftSync) return;
    if (focusedFieldRef.current !== 'opWidth') {
      setOpWidthDraft(String(+selectedOpForDraftSync.widthM.toFixed(2)));
    }
    if (focusedFieldRef.current !== 'opHeight') {
      setOpHeightDraft(String(+selectedOpForDraftSync.heightM.toFixed(2)));
    }
    if (focusedFieldRef.current !== 'opOffsetX') {
      setOpOffsetXDraft(String(+selectedOpForDraftSync.distFromStartM.toFixed(2)));
    }
    if (focusedFieldRef.current !== 'opSillZ') {
      setOpSillZDraft(String(+selectedOpForDraftSync.sillHeightM.toFixed(2)));
    }
  }, [
    selectedOpForDraftSync?.id,
    selectedOpForDraftSync?.widthM,
    selectedOpForDraftSync?.heightM,
    selectedOpForDraftSync?.distFromStartM,
    selectedOpForDraftSync?.sillHeightM
  ]);

  useEffect(() => {
    if (selectedOpeningId && !facet.openings.some((o) => o.id === selectedOpeningId)) {
      setSelectedOpeningId(facet.openings[0]?.id || null);
    }
  }, [facet.openings, selectedOpeningId]);

  const metrics = useMemo(() => computeWallFacetMetrics(facet), [facet]);
  const wallProfile = useMemo(() => resolveWallProfileForFacet(facet), [facet]);
  // Keep the picker in step with the shared library (for example after a CSV import).
  const [profileOptions, setProfileOptions] = useState(() => getActiveWallProfiles());
  useEffect(() => {
    const sync = () => setProfileOptions(getActiveWallProfiles());
    window.addEventListener(WALL_PROFILE_EVENT, sync);
    sync();
    return () => window.removeEventListener(WALL_PROFILE_EVENT, sync);
  }, []);
  const faceLayout = useMemo(
    () => computeWallSheetLayout([facet], () => wallProfile).faces[0],
    [facet, wallProfile]
  );
  const primaryCladding = useMemo(() => getFacetPrimaryDisplayCladding(facet), [facet]);
  const claddingMeta = useMemo(() => getWallCladdingMeta(primaryCladding), [primaryCladding]);
  const roofMatchInfo = useMemo(
    () => resolveRoofTopForWallFacet(facet, roofLevels, roofPlanes),
    [facet, roofLevels, roofPlanes]
  );

  const availableSheets = useMemo(() => {
    return projectPlans.length > 0 ? projectPlans : SAMPLE_PROJECT_PLANS;
  }, [projectPlans]);

  const { activeWallId, selectWall } = useWallSelection(facets, facet.id, (id) => {
    if (id) onSelectFacet(id);
  });
  const currentIdx = facets.findIndex((f) => f.id === (activeWallId || facet.id));
  const prevFacet = currentIdx > 0 ? facets[currentIdx - 1] : facets[facets.length - 1];
  const nextFacet =
    currentIdx >= 0 && currentIdx < facets.length - 1 ? facets[currentIdx + 1] : facets[0];

  const selectedOpening = useMemo(
    () => facet.openings.find((o) => o.id === selectedOpeningId) || null,
    [facet.openings, selectedOpeningId]
  );

  const probeImageAspect = (src: string, onAspect: (ratio: number) => void) => {
    const img = new window.Image();
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        onAspect(img.naturalWidth / img.naturalHeight);
      }
    };
    img.src = src;
  };

  const attachUnderlayUrl = (name: string, imageUrl: string, planId?: string) => {
    if (readOnly) return;
    probeImageAspect(imageUrl, (ratio) => setImageAspect(ratio));
    const nextUnderlay: WallElevationUnderlay = {
      id: `wu-${Date.now().toString(36)}`,
      name,
      imageUrl,
      opacity: facet.underlay?.opacity ?? 0.45,
      visible: true,
      worldWidthM: +facet.lengthM.toFixed(3),
      worldHeightM: +facet.heightM.toFixed(3),
      offsetXM: 0,
      offsetYM: 0,
      calibrationMode: 'fit_face',
      calibratedAt: new Date().toISOString(),
      planId
    };
    onUpdateFacet({ ...facet, underlay: nextUnderlay });
    setShowUnderlayPanel(true);
    setCalibratingTwoPt(false);
    setCalPtsNorm([]);
  };

  const handleUploadUnderlayFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        attachUnderlayUrl(file.name, reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const updateUnderlay = (patch: Partial<WallElevationUnderlay>) => {
    if (!facet.underlay || readOnly) return;
    onUpdateFacet({
      ...facet,
      underlay: {
        ...facet.underlay,
        ...patch
      }
    });
  };

  const handleFitUnderlayToFace = () => {
    if (!facet.underlay || readOnly) return;
    updateUnderlay({
      worldWidthM: +facet.lengthM.toFixed(3),
      worldHeightM: +facet.heightM.toFixed(3),
      offsetXM: 0,
      offsetYM: 0,
      calibrationMode: 'fit_face',
      calibratedAt: new Date().toISOString()
    });
    setCalibratingTwoPt(false);
    setCalPtsNorm([]);
  };

  const handleApplyTwoPointScale = () => {
    if (!facet.underlay || calPtsNorm.length < 2 || readOnly) return;
    const distVal = parseFloat(calDistM);
    if (!Number.isFinite(distVal) || distVal <= 0.05) return;
    const cal = calibrateUnderlayFromTwoPoints({
      imageAspect,
      p1Norm: calPtsNorm[0],
      p2Norm: calPtsNorm[1],
      knownDistanceM: distVal,
      facetLengthM: facet.lengthM,
      facetHeightM: facet.heightM
    });
    updateUnderlay({
      ...cal,
      calibrationMode: 'two_point',
      calibrationPtsNorm: [calPtsNorm[0], calPtsNorm[1]],
      calibratedDistanceM: +distVal.toFixed(3),
      calibratedAt: new Date().toISOString()
    });
    setCalibratingTwoPt(false);
    setCalPtsNorm([]);
  };

  const handleSetCladding = (claddingType: WallCladdingType) => {
    if (readOnly) return;
    onUpdateFacet({
      ...facet,
      claddingType,
      detailConfirmed: claddingType !== 'none',
      derivedDefaultCladding: undefined,
      regions: undefined
    });
  };

  const handleEnableDadoSplit = () => {
    if (readOnly) return;
    const regions = createHorizontalDadoSplit(facet, Math.min(1.2, facet.heightM * 0.45));
    onUpdateFacet({
      ...facet,
      detailConfirmed: true,
      derivedDefaultCladding: undefined,
      regions
    });
  };

  const handleEnableBandSplit = () => {
    if (readOnly) return;
    const regions = createHorizontalBandSplit(facet);
    onUpdateFacet({
      ...facet,
      detailConfirmed: true,
      derivedDefaultCladding: undefined,
      regions
    });
  };

  const handleEnableBaySplit = () => {
    if (readOnly) return;
    const regions = createVerticalBaySplit(facet, facet.lengthM * 0.5);
    onUpdateFacet({
      ...facet,
      detailConfirmed: true,
      derivedDefaultCladding: undefined,
      regions
    });
  };

  const handleUpdateRegion = (regId: string, patch: Partial<WallCladdingRegion>) => {
    if (readOnly || !facet.regions) return;
    const next = facet.regions.map((r) =>
      r.id === regId ? clampWallRegionToFacet(facet, { ...r, ...patch }) : r
    );
    // Keep synchronized shared boundary if 2 dado, 2 bay, or 3 band regions share horizontal seams
    if (next.length === 2) {
      if (patch.vEndM !== undefined && next[0].id === regId) {
        next[1] = clampWallRegionToFacet(facet, { ...next[1], vStartM: next[0].vEndM });
      } else if (patch.uEndM !== undefined && next[0].id === regId) {
        next[1] = clampWallRegionToFacet(facet, { ...next[1], uStartM: next[0].uEndM });
      }
    } else if (next.length === 3 && patch.vEndM !== undefined) {
      if (next[0].id === regId) {
        const clampedMidEnd = Math.max(next[0].vEndM + 0.15, next[1].vEndM);
        next[1] = clampWallRegionToFacet(facet, {
          ...next[1],
          vStartM: next[0].vEndM,
          vEndM: clampedMidEnd
        });
        next[2] = clampWallRegionToFacet(facet, { ...next[2], vStartM: next[1].vEndM });
      } else if (next[1].id === regId) {
        next[2] = clampWallRegionToFacet(facet, { ...next[2], vStartM: next[1].vEndM });
      }
    }
    onUpdateFacet({ ...facet, regions: next });
  };

  const handleSetHeight = (nextHeightM: number) => {
    if (readOnly || !Number.isFinite(nextHeightM)) return;
    const h = +Math.max(0.4, Math.min(12, nextHeightM)).toFixed(3);
    const topZ = +(facet.bottomZ + h).toFixed(3);
    const nextBase = { lengthM: facet.lengthM, heightM: h };
    const updatedOpenings = facet.openings.map((op) => clampWallOpeningToFacet(nextBase, op));
    const updatedRegions = facet.regions
      ? facet.regions.map((r) => clampWallRegionToFacet(nextBase, r))
      : undefined;
    onUpdateFacet({
      ...facet,
      heightM: h,
      topZ,
      heightSource: 'manual',
      roofProfile: undefined,
      openings: updatedOpenings,
      regions: updatedRegions
    });
  };

  const handleFitTopToRoof = () => {
    if (readOnly) return;
    const fitted = fitWallFacetTopToRoof(facet, roofLevels, roofPlanes);
    onUpdateFacet(fitted);
  };

  const handleSetBottomZ = (nextBottomZ: number) => {
    if (readOnly || !Number.isFinite(nextBottomZ)) return;
    const bz = +Math.max(-2, Math.min(12, nextBottomZ)).toFixed(3);
    onUpdateFacet({
      ...facet,
      bottomZ: bz,
      topZ: +(bz + facet.heightM).toFixed(3)
    });
  };

  const handleAddOpening = (type: WallOpeningType, distFromStartM?: number) => {
    if (readOnly) return;
    const newOp = createDefaultWallOpening(facet, type, distFromStartM);
    onUpdateFacet({
      ...facet,
      openings: [...facet.openings, newOp]
    });
    setSelectedOpeningId(newOp.id);
    setClickPlaceType(null);
  };

  const handleUpdateOpening = (opId: string, patch: Partial<WallOpening>) => {
    if (readOnly) return;
    const updated = facet.openings.map((op) =>
      op.id === opId ? clampWallOpeningToFacet(facet, { ...op, ...patch }) : op
    );
    onUpdateFacet({ ...facet, openings: updated });
  };

  const handleSwitchOpeningType = (opId: string, nextType: WallOpeningType) => {
    if (readOnly) return;
    const updated = facet.openings.map((op) =>
      op.id === opId ? switchWallOpeningType(facet, op, nextType) : op
    );
    onUpdateFacet({ ...facet, openings: updated });
  };

  const handleNudgeOpening = (opId: string, duM: number, dvM: number) => {
    if (readOnly) return;
    const target = facet.openings.find((o) => o.id === opId);
    if (!target) return;
    handleUpdateOpening(opId, {
      distFromStartM: +(target.distFromStartM + duM).toFixed(3),
      sillHeightM: +(target.sillHeightM + dvM).toFixed(3)
    });
  };

  const handleDuplicateOpening = (opId: string) => {
    if (readOnly) return;
    const res = duplicateWallOpening(facet, opId);
    if (!res) return;
    onUpdateFacet({ ...facet, openings: res.openings });
    setSelectedOpeningId(res.created.id);
  };

  const handleResolveOverlap = (opId: string) => {
    if (readOnly) return;
    onUpdateFacet({ ...facet, openings: resolveOpeningOverlap(facet, opId) });
  };

  const handleDeleteOpening = (opId: string) => {
    if (readOnly) return;
    const remaining = facet.openings.filter((o) => o.id !== opId);
    onUpdateFacet({ ...facet, openings: remaining });
    if (selectedOpeningId === opId) {
      setSelectedOpeningId(remaining[0]?.id || null);
    }
  };

  const facetRef = useRef(facet);
  facetRef.current = facet;
  const selectedOpeningOverlap = useMemo(() => {
    if (!selectedOpening) return { hasOverlap: false, overlappingIds: [] };
    return findOpeningOverlaps(facet, selectedOpening, selectedOpening.id);
  }, [facet, selectedOpening]);

  useEffect(() => {
    if (readOnly || !selectedOpeningId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const curFacet = facetRef.current;
      const curOp = curFacet.openings.find((o) => o.id === selectedOpeningId);
      if (!curOp) return;

      const step = e.shiftKey ? 0.1 : 0.01;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleNudgeOpening(curOp.id, -step, 0);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNudgeOpening(curOp.id, step, 0);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleNudgeOpening(curOp.id, 0, step);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleNudgeOpening(curOp.id, 0, -step);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteOpening(curOp.id);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [readOnly, selectedOpeningId]);

  // True-scale SVG elevation layout (1 unit = 100 px per metre)
  const pxPerM = 100;
  const maxProfileHeight =
    facet.heightSource === 'roof' &&
    facet.kind !== 'parapet' &&
    facet.roofProfile &&
    facet.roofProfile.length > 0
      ? Math.max(facet.heightM, ...facet.roofProfile.map((p) => p.topZ - facet.bottomZ))
      : facet.heightM;
  const padL = 78;
  const padR = 44;
  const padT = 38;
  const padB = 64;
  const wallW = Math.max(20, facet.lengthM * pxPerM);
  const wallH = Math.max(20, maxProfileHeight * pxPerM);
  const svgW = padL + wallW + padR;
  const svgH = padT + wallH + padB;
  const vbW = +(svgW / zoom).toFixed(2);
  const vbH = +(svgH / zoom).toFixed(2);
  const vbX = +((svgW - vbW) / 2 + pan.x).toFixed(2);
  const vbY = +((svgH - vbH) / 2 + pan.y).toFixed(2);

  const toSvgX = (uM: number) => padL + uM * pxPerM;
  const toSvgY = (vM: number) => padT + (maxProfileHeight - vM) * pxPerM;

  // Underlay SVG placement
  const underlayBox = useMemo(() => {
    if (!facet.underlay) return null;
    const ux = toSvgX(facet.underlay.offsetXM);
    const uy = toSvgY(facet.underlay.offsetYM + facet.underlay.worldHeightM);
    const uw = Math.max(10, facet.underlay.worldWidthM * pxPerM);
    const uh = Math.max(10, facet.underlay.worldHeightM * pxPerM);
    return { x: ux, y: uy, width: uw, height: uh };
  }, [facet.underlay, maxProfileHeight]);

  // Cursor-anchored wheel zoom on the elevation canvas
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const handleWheel = (e: WheelEvent) => {
      const svg = svgRef.current;
      if (!svg) return;
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const oldZoom = zoomRef.current;
      const oldPan = panRef.current;
      const oldVbW = svgW / oldZoom;
      const oldVbH = svgH / oldZoom;
      const oldVbX = (svgW - oldVbW) / 2 + oldPan.x;
      const oldVbY = (svgH - oldVbH) / 2 + oldPan.y;

      const fitScale = Math.min(rect.width / oldVbW, rect.height / oldVbH) || 1;
      const renderedW = oldVbW * fitScale;
      const renderedH = oldVbH * fitScale;
      const padLeftPx = (rect.width - renderedW) / 2;
      const padTopPx = (rect.height - renderedH) / 2;

      const fx = (e.clientX - rect.left - padLeftPx) / Math.max(1, renderedW);
      const fy = (e.clientY - rect.top - padTopPx) / Math.max(1, renderedH);
      const cursorSvgX = oldVbX + fx * oldVbW;
      const cursorSvgY = oldVbY + fy * oldVbH;

      const delta = -e.deltaY * (e.deltaMode === 1 ? 18 : 1);
      const factor = Math.exp(delta * 0.0014);
      const nextZoom = Math.max(0.5, Math.min(8.0, +(oldZoom * factor).toFixed(3)));
      if (Math.abs(nextZoom - oldZoom) < 1e-4) return;

      const nextVbW = svgW / nextZoom;
      const nextVbH = svgH / nextZoom;
      const nextVbX = cursorSvgX - fx * nextVbW;
      const nextVbY = cursorSvgY - fy * nextVbH;
      const nextPanX = nextVbX - (svgW - nextVbW) / 2;
      const nextPanY = nextVbY - (svgH - nextVbH) / 2;

      setZoom(nextZoom);
      setPan({ x: +nextPanX.toFixed(2), y: +nextPanY.toFixed(2) });
    };

    viewport.addEventListener('wheel', handleWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', handleWheel);
  }, [svgW, svgH]);

  const clientToSvgPoint = (clientX: number, clientY: number): Point2D | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const fitScale = Math.min(rect.width / vbW, rect.height / vbH) || 1;
    const renderedW = vbW * fitScale;
    const renderedH = vbH * fitScale;
    const padLeftPx = (rect.width - renderedW) / 2;
    const padTopPx = (rect.height - renderedH) / 2;
    return {
      x: vbX + (clientX - rect.left - padLeftPx) / Math.max(0.01, fitScale),
      y: vbY + (clientY - rect.top - padTopPx) / Math.max(0.01, fitScale)
    };
  };

  const startOpeningDrag = (
    e: React.PointerEvent<SVGElement>,
    op: WallOpening,
    mode: 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'
  ) => {
    if (readOnly || calibratingTwoPt) return;
    e.stopPropagation();
    const svgPt = clientToSvgPoint(e.clientX, e.clientY);
    if (!svgPt) return;
    const c = clampWallOpeningToFacet(facet, op);
    setSelectedOpeningId(c.id);
    svgRef.current?.setPointerCapture?.(e.pointerId);
    openingDragRef.current = {
      pointerId: e.pointerId,
      openingId: c.id,
      mode,
      startU: c.distFromStartM,
      startV: c.sillHeightM,
      startW: c.widthM,
      startH: c.heightM,
      startSvgX: svgPt.x,
      startSvgY: svgPt.y,
      moved: false
    };
    setIsOpeningDragging(true);
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      lastPinchDistRef.current = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      panDragRef.current = null;
      openingDragRef.current = null;
      setIsOpeningDragging(false);
      setIsPanDragging(false);
      return;
    }
    if ((e.button === 0 || e.button === 1) && activePointersRef.current.size === 1) {
      panDragRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        originPanX: panRef.current.x,
        originPanY: panRef.current.y,
        moved: false
      };
      setIsPanDragging(false);
    }
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const fitScale = Math.min(rect.width / vbW, rect.height / vbH) || 1;

    if (openingDragRef.current && openingDragRef.current.pointerId === e.pointerId) {
      const drag = openingDragRef.current;
      const svgPt = clientToSvgPoint(e.clientX, e.clientY);
      if (!svgPt) return;
      const duM = (svgPt.x - drag.startSvgX) / pxPerM;
      const dvM = -(svgPt.y - drag.startSvgY) / pxPerM;
      if (Math.hypot(duM, dvM) > 0.005) {
        drag.moved = true;
      }

      const snap = (v: number) => Math.round(v * 100) / 100; // 10mm precision
      let u0 = drag.startU;
      let u1 = drag.startU + drag.startW;
      let v0 = drag.startV;
      let v1 = drag.startV + drag.startH;

      if (drag.mode === 'move') {
        const nextU = Math.max(0, Math.min(facet.lengthM - drag.startW, snap(drag.startU + duM)));
        const nextV = Math.max(0, Math.min(facet.heightM - drag.startH, snap(drag.startV + dvM)));
        u0 = nextU;
        u1 = nextU + drag.startW;
        v0 = nextV;
        v1 = nextV + drag.startH;
      } else {
        if (drag.mode.includes('w')) {
          u0 = Math.max(0, Math.min(u1 - 0.2, snap(drag.startU + duM)));
        }
        if (drag.mode.includes('e')) {
          u1 = Math.min(facet.lengthM, Math.max(u0 + 0.2, snap(drag.startU + drag.startW + duM)));
        }
        if (drag.mode.includes('s')) {
          v0 = Math.max(0, Math.min(v1 - 0.2, snap(drag.startV + dvM)));
        }
        if (drag.mode.includes('n')) {
          v1 = Math.min(facet.heightM, Math.max(v0 + 0.2, snap(drag.startV + drag.startH + dvM)));
        }
      }

      handleUpdateOpening(drag.openingId, {
        distFromStartM: +u0.toFixed(3),
        sillHeightM: +v0.toFixed(3),
        widthM: +(u1 - u0).toFixed(3),
        heightM: +(v1 - v0).toFixed(3)
      });
      return;
    }

    if (activePointersRef.current.has(e.pointerId)) {
      const prev = activePointersRef.current.get(e.pointerId)!;
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointersRef.current.size === 2) {
        const pts = Array.from(activePointersRef.current.values());
        const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (lastPinchDistRef.current !== null && lastPinchDistRef.current > 0) {
          const ratio = d / lastPinchDistRef.current;
          setZoom((z) => Math.max(0.5, Math.min(8.0, +(z * ratio).toFixed(3))));
        }
        lastPinchDistRef.current = d;
        setPan((p) => ({
          x: +(p.x - ((e.clientX - prev.x) * 0.6) / fitScale).toFixed(2),
          y: +(p.y - ((e.clientY - prev.y) * 0.6) / fitScale).toFixed(2)
        }));
        return;
      }
    }

    if (panDragRef.current && panDragRef.current.pointerId === e.pointerId) {
      const dxScreen = e.clientX - panDragRef.current.startClientX;
      const dyScreen = e.clientY - panDragRef.current.startClientY;
      if (Math.hypot(dxScreen, dyScreen) > 4) {
        panDragRef.current.moved = true;
        setIsPanDragging(true);
      }
      if (panDragRef.current.moved) {
        setPan({
          x: +(panDragRef.current.originPanX - dxScreen / fitScale).toFixed(2),
          y: +(panDragRef.current.originPanY - dyScreen / fitScale).toFixed(2)
        });
      }
    }
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (svgRef.current?.hasPointerCapture?.(e.pointerId)) {
      svgRef.current.releasePointerCapture(e.pointerId);
    }
    if (openingDragRef.current && openingDragRef.current.pointerId === e.pointerId) {
      if (openingDragRef.current.moved) {
        suppressNextClickRef.current = true;
      }
      openingDragRef.current = null;
      setIsOpeningDragging(false);
    }
    if (panDragRef.current && panDragRef.current.pointerId === e.pointerId) {
      if (panDragRef.current.moved) {
        suppressNextClickRef.current = true;
      }
      panDragRef.current = null;
      setIsPanDragging(false);
    }
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      lastPinchDistRef.current = null;
    }
  };

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    if (readOnly || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const fitScale = Math.min(rect.width / vbW, rect.height / vbH) || 1;
    const renderedW = vbW * fitScale;
    const renderedH = vbH * fitScale;
    const padLeftPx = (rect.width - renderedW) / 2;
    const padTopPx = (rect.height - renderedH) / 2;
    const svgX = vbX + (e.clientX - rect.left - padLeftPx) / Math.max(0.01, fitScale);
    const svgY = vbY + (e.clientY - rect.top - padTopPx) / Math.max(0.01, fitScale);

    if (calibratingTwoPt && underlayBox) {
      const nx = Math.max(0, Math.min(1, (svgX - underlayBox.x) / underlayBox.width));
      const ny = Math.max(0, Math.min(1, (svgY - underlayBox.y) / underlayBox.height));
      setCalPtsNorm((curr) => (curr.length >= 2 ? [{ x: nx, y: ny }] : [...curr, { x: nx, y: ny }]));
      return;
    }

    if (!clickPlaceType) return;
    const uM = (svgX - padL) / pxPerM;
    const probe = createDefaultWallOpening(facet, clickPlaceType, 0);
    const centeredU = Math.max(0, Math.min(facet.lengthM - probe.widthM, uM - probe.widthM / 2));
    handleAddOpening(clickPlaceType, +centeredU.toFixed(2));
  };

  const xTicks = useMemo(() => {
    const step = facet.lengthM > 10 ? 2 : 1;
    const arr: number[] = [];
    for (let x = 0; x <= facet.lengthM + 1e-4; x += step) {
      arr.push(+x.toFixed(2));
    }
    if (arr.length === 0 || Math.abs(arr[arr.length - 1] - facet.lengthM) > 0.15) {
      arr.push(+facet.lengthM.toFixed(2));
    }
    return arr;
  }, [facet.lengthM]);

  const yTicks = useMemo(() => {
    const arr: number[] = [];
    for (let y = 0; y <= maxProfileHeight + 1e-4; y += 1) {
      arr.push(+y.toFixed(2));
    }
    if (arr.length === 0 || Math.abs(arr[arr.length - 1] - maxProfileHeight) > 0.15) {
      arr.push(+maxProfileHeight.toFixed(2));
    }
    return arr;
  }, [maxProfileHeight]);

  return (
    <div className="flex flex-col gap-3 h-full text-ink">
      {/* Top Facet Header & Stepper */}
      <div className="bg-surface border border-line rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {onBackToPlan && (
            <button
              type="button"
              onClick={onBackToPlan}
              className="px-2.5 py-1.5 rounded-xl bg-surface hover:bg-raised border border-line text-xs font-bold text-ink flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Floor Plan</span>
            </button>
          )}
          <span
            className="w-7 h-7 rounded-lg flex items-center justify-center font-mono font-bold text-xs text-ink border border-line shrink-0"
            style={{ backgroundColor: claddingMeta.hex }}
          >
            {facet.code}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-sm text-ink truncate">
                Wall {facet.code} Elevation
              </span>
              {facet.roofEdgeId && (
                <span className="text-[11px] font-bold text-cobalt">
                  {facet.heightSource === 'roof' ? '· Synced to Roof Eave' : '· Roof Edge Linked'}
                </span>
              )}
            </div>
            <div className="text-[11px] text-muted font-mono tabular-nums">
              {formatLengthM(facet.lengthM)} L × {formatLengthM(facet.heightM)} H ·{' '}
              {facet.regions && facet.regions.length > 1
                ? `${facet.regions.length} cladding regions`
                : claddingMeta.label}
            </div>
          </div>
        </div>

        {/* Underlay Toggle & Face Stepper (< Prev / Next >) */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setShowUnderlayPanel((v) => !v)}
            className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              showUnderlayPanel || facet.underlay
                ? 'bg-cobalt-tint border-line-strong text-cobalt'
                : 'bg-surface hover:bg-raised border-line text-ink'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>{facet.underlay ? 'Underlay' : '+ Elevation Scan'}</span>
          </button>

          {facets.length > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => prevFacet && selectWall(prevFacet.id)}
                className="px-2 py-1.5 rounded-xl bg-surface hover:bg-raised border border-line text-xs font-bold text-ink flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>{prevFacet?.code}</span>
              </button>
              <span className="px-2 py-1 rounded-lg bg-paper border border-line text-[11px] font-mono text-ink-2 tabular-nums">
                {currentIdx + 1} / {facets.length}
              </span>
              <button
                type="button"
                onClick={() => nextFacet && selectWall(nextFacet.id)}
                className="px-2 py-1.5 rounded-xl bg-surface hover:bg-raised border border-line text-xs font-bold text-ink flex items-center gap-1 cursor-pointer"
              >
                <span>{nextFacet?.code}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Plain purpose, need and next step */}
      <p data-testid="wall-purpose" className="text-xs text-muted leading-relaxed">
        Wall elevation. Shows the selected wall flat, with its openings, cladding regions and sheet
        layout. Needs wall faces from the wall plan. Next: pick a wall below, add any openings, then
        check the net area.
      </p>

      {/* One wall list shared with Wall Plan */}
      <div className="bg-surface border border-line rounded-xl p-2 flex flex-col gap-1.5" aria-label="Walls">
        <span className="text-[11px] font-bold uppercase tracking-wider text-muted px-1">Walls</span>
        <div className="flex flex-wrap gap-1.5">
          {facets.map((f) => {
            const isActive = f.id === (activeWallId || facet.id);
            return (
              <button
                key={f.id}
                type="button"
                aria-current={isActive ? 'true' : undefined}
                onClick={() => selectWall(f.id)}
                className={`flex items-center gap-2 rounded-lg border border-line px-2.5 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                  isActive ? ACTIVE_WALL_ITEM_CLASS : IDLE_WALL_ITEM_CLASS
                }`}
              >
                <span className="w-4 h-4 rounded flex items-center justify-center font-mono text-[11px] text-ink" style={{ backgroundColor: getWallCladdingMeta(getFacetPrimaryDisplayCladding(f)).hex }}>{f.code}</span>
                <span>Wall {f.code}</span>
                <span className="font-mono tabular-nums">{formatLengthM(f.lengthM)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Elevation Image Underlay Setup & Calibration Strip */}
      {showUnderlayPanel && (
        <div className="bg-surface border border-line rounded-xl p-3 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-cobalt" />
              <span className="font-bold text-ink">
                Elevation Scan / Tracing Underlay
              </span>
              {facet.underlay && (
                <span className="text-[11px] font-mono text-muted truncate max-w-[200px]">
                  {facet.underlay.name}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {!readOnly && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleUploadUnderlayFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-2.5 py-1.5 rounded-xl bg-surface hover:bg-raised border border-line text-[11px] font-bold text-ink flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-cobalt" />
                    <span>Upload Image</span>
                  </button>

                  <select
                    value=""
                    onChange={(e) => {
                      const plan = availableSheets.find((s) => s.id === e.target.value);
                      if (plan) {
                        attachUnderlayUrl(`${plan.sheetNumber} · ${plan.title}`, plan.fileUrl, plan.id);
                      }
                    }}
                    className="bg-surface border border-line rounded-xl px-2.5 py-1.5 text-[11px] font-bold text-ink cursor-pointer"
                  >
                    <option value="">Attach Project Sheet...</option>
                    {availableSheets.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.sheetNumber} · {s.title}
                      </option>
                    ))}
                  </select>
                </>
              )}

              {facet.underlay && (
                <>
                  <button
                    type="button"
                    onClick={() => updateUnderlay({ visible: !facet.underlay!.visible })}
                    className="px-2 py-1.5 rounded-xl bg-surface hover:bg-raised border border-line text-[11px] font-bold text-ink flex items-center gap-1 cursor-pointer"
                  >
                    {facet.underlay.visible ? (
                      <>
                        <Eye className="w-3.5 h-3.5 text-success" />
                        <span>Visible</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5 text-muted" />
                        <span>Hidden</span>
                      </>
                    )}
                  </button>

                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateFacet({ ...facet, underlay: null });
                        setCalibratingTwoPt(false);
                        setCalPtsNorm([]);
                      }}
                      className="p-1.5 rounded-xl bg-surface hover:bg-raised border border-line text-muted hover:text-danger cursor-pointer"
                      title="Remove Elevation Underlay"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {facet.underlay && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-line">
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-[11px] text-muted font-bold">
                  <span>Opacity</span>
                  <input
                    type="range"
                    min="0.1"
                    max="0.9"
                    step="0.05"
                    value={facet.underlay.opacity}
                    onChange={(e) => updateUnderlay({ opacity: parseFloat(e.target.value) })}
                    className="w-20 accent-cobalt cursor-pointer"
                  />
                  <span className="font-mono text-ink-2 tabular-nums w-8">
                    {Math.round(facet.underlay.opacity * 100)}%
                  </span>
                </label>

                {!readOnly && (
                  <>
                    <button
                      type="button"
                      onClick={handleFitUnderlayToFace}
                      className={`px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                        facet.underlay.calibrationMode === 'fit_face' && !calibratingTwoPt
                          ? 'bg-cobalt-tint border-cobalt text-cobalt'
                          : 'bg-surface border-line text-ink-2'
                      }`}
                    >
                      Fit to Face ({formatLengthM(facet.lengthM)} × {formatLengthM(facet.heightM)})
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setCalibratingTwoPt((v) => !v);
                        setCalPtsNorm([]);
                        setClickPlaceType(null);
                      }}
                      className={`px-2 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                        calibratingTwoPt
                          ? 'bg-cobalt border-warning text-white'
                          : 'bg-surface border-line text-warning hover:bg-raised'
                      }`}
                    >
                      <Ruler className="w-3 h-3" />
                      <span>{calibratingTwoPt ? 'Cancel 2-Pt Scale' : '2-Pt Calibrate'}</span>
                    </button>
                  </>
                )}
              </div>

              {!readOnly && (
                <div className="flex items-center gap-1.5 text-[11px] tabular-nums">
                  <label className="flex items-center gap-1 bg-paper border border-line rounded-lg px-2 py-1">
                    <span className="text-muted">W</span>
                    <input
                      type="number"
                      step="0.1"
                      min="0.5"
                      value={+facet.underlay.worldWidthM.toFixed(2)}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v) && v >= 0.5) {
                          updateUnderlay({ worldWidthM: v, calibrationMode: 'manual_size' });
                        }
                      }}
                      className="w-12 bg-surface border border-line rounded px-1 text-ink font-mono font-bold text-[11px]"
                    />
                  </label>
                  <label className="flex items-center gap-1 bg-paper border border-line rounded-lg px-2 py-1">
                    <span className="text-muted">H</span>
                    <input
                      type="number"
                      step="0.1"
                      min="0.5"
                      value={+facet.underlay.worldHeightM.toFixed(2)}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v) && v >= 0.5) {
                          updateUnderlay({ worldHeightM: v, calibrationMode: 'manual_size' });
                        }
                      }}
                      className="w-12 bg-surface border border-line rounded px-1 text-ink font-mono font-bold text-[11px]"
                    />
                  </label>
                  <label className="flex items-center gap-1 bg-paper border border-line rounded-lg px-2 py-1">
                    <span className="text-muted">dX</span>
                    <input
                      type="number"
                      step="0.1"
                      value={+facet.underlay.offsetXM.toFixed(2)}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v)) updateUnderlay({ offsetXM: v });
                      }}
                      className="w-12 bg-surface border border-line rounded px-1 text-ink font-mono font-bold text-[11px]"
                    />
                  </label>
                  <label className="flex items-center gap-1 bg-paper border border-line rounded-lg px-2 py-1">
                    <span className="text-muted">dY</span>
                    <input
                      type="number"
                      step="0.1"
                      value={+facet.underlay.offsetYM.toFixed(2)}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v)) updateUnderlay({ offsetYM: v });
                      }}
                      className="w-12 bg-surface border border-line rounded px-1 text-ink font-mono font-bold text-[11px]"
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          {calibratingTwoPt && facet.underlay && (
            <div className="bg-warning-tint border border-warning/30 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-warning">
                {calPtsNorm.length < 2
                  ? `Click ${2 - calPtsNorm.length} known reference point${calPtsNorm.length === 1 ? '' : 's'} on the underlay image (${calPtsNorm.length}/2 picked)`
                  : 'Enter real-world span between the 2 points (m) and apply'}
              </span>
              {calPtsNorm.length === 2 && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="0.05"
                    min="0.1"
                    value={calDistM}
                    onChange={(e) => setCalDistM(e.target.value)}
                    className="w-16 bg-surface border border-warning/30 rounded-lg px-2 py-1 text-ink font-mono font-bold text-xs tabular-nums"
                  />
                  <span className="text-[11px] text-warning">m</span>
                  <button
                    type="button"
                    onClick={handleApplyTwoPointScale}
                    className="px-2.5 py-1 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white font-bold text-xs cursor-pointer"
                  >
                    Apply Scale
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Main Split: True-Scale Elevation Canvas + Cladding/Opening Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0">
        {/* Left/Top: True-Scale 2D Elevation Canvas */}
        <div className="lg:col-span-8 bg-surface border border-line rounded-xl p-3 flex flex-col gap-2.5 min-h-[300px]">
          {/* Quick Opening Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { type: 'window' as const, label: '+ Window', icon: Grid },
                  { type: 'door' as const, label: '+ Door', icon: DoorOpen },
                  { type: 'garage' as const, label: '+ Garage', icon: Maximize },
                  { type: 'void' as const, label: '+ Void', icon: Square }
                ]
              ).map((item) => {
                const Icon = item.icon;
                const isPlacing = clickPlaceType === item.type;
                return (
                  <div key={item.type} className="inline-flex items-center">
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => handleAddOpening(item.type)}
                      className={`px-2.5 py-1.5 rounded-l-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                        isPlacing
                          ? 'bg-cobalt border-cobalt text-white'
                          : 'bg-surface hover:bg-raised border-line text-ink'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 text-cobalt" />
                      <span>{item.label}</span>
                    </button>
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => {
                        setCalibratingTwoPt(false);
                        setClickPlaceType((prev) => (prev === item.type ? null : item.type));
                      }}
                      title={`Tap on elevation to place ${item.type}`}
                      className={`px-1.5 py-1.5 rounded-r-xl border-y border-r text-[11px] font-bold cursor-pointer disabled:opacity-50 ${
                        isPlacing
                          ? 'bg-cobalt border-cobalt text-white'
                          : 'bg-paper hover:bg-raised border-line text-muted'
                      }`}
                    >
                      Tap
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {clickPlaceType && (
                <span className="text-[11px] font-bold text-cobalt">
                  Tap Wall {facet.code} to place {clickPlaceType}
                </span>
              )}
              <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-paper border border-line">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.35).toFixed(2)))}
                  className="p-1.5 rounded-lg text-ink-2 hover:text-ink hover:bg-raised cursor-pointer"
                  title="Zoom Out"
                  aria-label="Zoom Out Elevation"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                  className="px-2 py-1 rounded-lg text-[11px] font-mono font-bold text-ink-2 hover:text-ink hover:bg-raised tabular-nums cursor-pointer"
                  title="Reset Fit Face"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(8.0, +(z + 0.35).toFixed(2)))}
                  className="p-1.5 rounded-lg text-ink-2 hover:text-ink hover:bg-raised cursor-pointer"
                  title="Zoom In"
                  aria-label="Zoom In Elevation"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                {(zoom !== 1 || pan.x !== 0 || pan.y !== 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      setZoom(1);
                      setPan({ x: 0, y: 0 });
                    }}
                    className="px-2 py-1 rounded-lg text-cobalt hover:text-ink hover:bg-raised text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    title="Fit Face"
                  >
                    <Maximize2 className="w-3 h-3" />
                    <span>Fit</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* True-Scale Elevation SVG */}
          <div
            ref={viewportRef}
            className="flex-1 bg-paper border border-line rounded-xl p-2 flex items-center justify-center overflow-hidden min-h-[260px] touch-none"
          >
            <svg
              ref={svgRef}
              viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
              className={`w-full h-full max-h-[400px] select-none ${
                isPanDragging
                  ? 'cursor-grabbing'
                  : clickPlaceType || calibratingTwoPt
                  ? 'cursor-crosshair'
                  : 'cursor-grab'
              }`}
              onPointerDown={handleSvgPointerDown}
              onPointerMove={handleSvgPointerMove}
              onPointerUp={handleSvgPointerUp}
              onPointerCancel={handleSvgPointerUp}
              onClick={handleSvgClick}
              preserveAspectRatio="xMidYMid meet"
            >
              <defs>
                <pattern
                  id={`hatch-${facet.id}`}
                  width={primaryCladding === 'profiled_metal' ? 14 : 24}
                  height={primaryCladding === 'weatherboard' ? 16 : 24}
                  patternUnits="userSpaceOnUse"
                >
                  {primaryCladding === 'weatherboard' && (
                    <line x1="0" y1="15" x2="24" y2="15" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
                  )}
                  {primaryCladding === 'profiled_metal' && (
                    <line x1="7" y1="0" x2="7" y2="24" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
                  )}
                  {primaryCladding === 'brick' && (
                    <>
                      <line x1="0" y1="12" x2="24" y2="12" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
                      <line x1="12" y1="0" x2="12" y2="12" stroke="rgba(255,255,255,0.1)" strokeWidth="1" />
                      <line x1="0" y1="12" x2="0" y2="24" stroke="rgba(255,255,255,0.1)" strokeWidth="1" />
                    </>
                  )}
                  {primaryCladding === 'fibre_cement' && (
                    <rect
                      x="0"
                      y="0"
                      width="24"
                      height="24"
                      fill="none"
                      stroke="rgba(255,255,255,0.1)"
                      strokeWidth="1"
                    />
                  )}
                </pattern>
              </defs>

              {/* Layer 1: Elevation Tracing Image Underlay (strictly behind wall/openings) */}
              {facet.underlay && facet.underlay.visible && underlayBox && (
                <image
                  href={facet.underlay.imageUrl}
                  x={underlayBox.x}
                  y={underlayBox.y}
                  width={underlayBox.width}
                  height={underlayBox.height}
                  opacity={facet.underlay.opacity}
                  preserveAspectRatio="none"
                  pointerEvents="none"
                />
              )}

              {/* Ground Datum Line */}
              <line
                x1={padL - 28}
                y1={toSvgY(0)}
                x2={padL + wallW + 24}
                y2={toSvgY(0)}
                stroke="#475569"
                strokeWidth="1.5"
                strokeDasharray="6 4"
              />

              {/* Layer 2: Main Wall Cladding Regions or Full Face */}
              {facet.regions && facet.regions.length > 0 ? (
                facet.regions.slice(0, 3).map((reg) => {
                  const cr = clampWallRegionToFacet(facet, reg);
                  const regMeta = getWallCladdingMeta(cr.claddingType);
                  const rx = toSvgX(cr.uStartM);
                  const ry = toSvgY(cr.vEndM);
                  const rw = Math.max(4, (cr.uEndM - cr.uStartM) * pxPerM);
                  const rh = Math.max(4, (cr.vEndM - cr.vStartM) * pxPerM);
                  return (
                    <g key={cr.id} pointerEvents="none">
                      <rect
                        x={rx}
                        y={ry}
                        width={rw}
                        height={rh}
                        fill={regMeta.hex}
                        fillOpacity={
                          facet.underlay && facet.underlay.visible
                            ? 0.34
                            : cr.claddingType === 'none'
                            ? 0.28
                            : 0.72
                        }
                        stroke="#cbd5e1"
                        strokeWidth="1.4"
                        strokeDasharray="4 3"
                      />
                      <text
                        x={rx + 8}
                        y={ry + 18}
                        fill="#f8fafc"
                        fontSize="12"
                        fontWeight="bold"
                        fontFamily="sans-serif"
                        opacity="0.9"
                      >
                        {cr.label || regMeta.shortLabel} ({regMeta.shortLabel})
                      </text>
                    </g>
                  );
                })
              ) : (
                <rect
                  x={padL}
                  y={toSvgY(facet.heightM)}
                  width={wallW}
                  height={facet.heightM * pxPerM}
                  fill={claddingMeta.hex}
                  fillOpacity={
                    facet.underlay && facet.underlay.visible
                      ? 0.32
                      : facet.claddingType === 'none'
                      ? 0.28
                      : 0.72
                  }
                  stroke={facet.claddingType === 'none' ? '#64748b' : '#e2e8f0'}
                  strokeWidth="2.5"
                />
              )}
              <rect
                x={padL}
                y={toSvgY(facet.heightM)}
                width={wallW}
                height={facet.heightM * pxPerM}
                fill={`url(#hatch-${facet.id})`}
                stroke="#e2e8f0"
                strokeWidth="2"
                pointerEvents="none"
              />

              {/* Layer 2A: Real sheet layout for this face (courses, sheets, off-cuts) */}
              <g pointerEvents="none" opacity="0.9">
                {Array.from(new Set(faceLayout.pieces.map((p) => +p.bandStartM.toFixed(3))))
                  .filter((v) => v > 0.001)
                  .map((v) => (
                    <line
                      key={`hl-${v}`}
                      x1={padL}
                      y1={toSvgY(v)}
                      x2={padL + wallW}
                      y2={toSvgY(v)}
                      stroke="rgba(15,23,42,0.5)"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                  ))}
                {faceLayout.pieces.map((p) => (
                  <line
                    key={`pj-${p.id}`}
                    x1={toSvgX(p.runStartM)}
                    y1={toSvgY(p.bandStartM)}
                    x2={toSvgX(p.runStartM)}
                    y2={toSvgY(p.bandEndM)}
                    stroke={p.isOffcut ? '#f59e0b' : 'rgba(15,23,42,0.5)'}
                    strokeWidth={p.isOffcut ? 1.3 : 0.8}
                    strokeDasharray={p.isOffcut ? '2 2' : undefined}
                  />
                ))}
                <text
                  x={padL + 6}
                  y={padT + 14}
                  fill="#0f172a"
                  fontSize="11"
                  fontFamily="monospace"
                  fontWeight="bold"
                >
                  {faceLayout.sheetCount} sheets · {faceLayout.orderedLm.toFixed(2)} lm ·{' '}
                  {faceLayout.wastePercent.toFixed(1)}% waste
                </text>
              </g>

              {/* Layer 2B: Roof-Linked Top Rake/Eave Profile Overlay */}
              {facet.heightSource === 'roof' &&
                facet.kind !== 'parapet' &&
                facet.roofProfile &&
                facet.roofProfile.length >= 2 && (
                  <polyline
                    points={facet.roofProfile
                      .map((p) => `${toSvgX(p.distM)},${toSvgY(Math.max(0.2, p.topZ - facet.bottomZ))}`)
                      .join(' ')}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="3"
                    strokeDasharray="8 4"
                    pointerEvents="none"
                  />
                )}

              {/* Layer 2C: Parapet Metal Coping Flashing Cap */}
              {facet.kind === 'parapet' && facet.hasCopingFlashing !== false && (
                <rect
                  x={padL - 3}
                  y={toSvgY(facet.heightM) - 7}
                  width={wallW + 6}
                  height={7}
                  rx={1.5}
                  fill="#c084fc"
                  fillOpacity="0.88"
                  stroke="#f3e8ff"
                  strokeWidth="1.2"
                  pointerEvents="none"
                />
              )}

              {/* Metric X Axis Ticks */}
              {xTicks.map((t) => {
                const sx = toSvgX(t);
                return (
                  <g key={`xt-${t}`} pointerEvents="none">
                    <line
                      x1={sx}
                      y1={padT + wallH}
                      x2={sx}
                      y2={padT + wallH + 7}
                      stroke="#64748b"
                      strokeWidth="1.5"
                    />
                    <text
                      x={sx}
                      y={padT + wallH + 22}
                      textAnchor="middle"
                      fill="#94a3b8"
                      fontSize="14"
                      fontFamily="monospace"
                    >
                      {t} m
                    </text>
                  </g>
                );
              })}

              {/* Metric Y Axis Ticks */}
              {yTicks.map((t) => {
                const sy = toSvgY(t);
                return (
                  <g key={`yt-${t}`} pointerEvents="none">
                    <line
                      x1={padL - 7}
                      y1={sy}
                      x2={padL}
                      y2={sy}
                      stroke="#64748b"
                      strokeWidth="1.5"
                    />
                    <text
                      x={padL - 12}
                      y={sy + 4}
                      textAnchor="end"
                      fill="#94a3b8"
                      fontSize="14"
                      fontFamily="monospace"
                    >
                      {t} m
                    </text>
                  </g>
                );
              })}

              {/* Bottom Overall Width Dimension */}
              <g pointerEvents="none">
                <line
                  x1={padL}
                  y1={padT + wallH + 42}
                  x2={padL + wallW}
                  y2={padT + wallH + 42}
                  stroke="#38bdf8"
                  strokeWidth="1.6"
                />
                <text
                  x={padL + wallW / 2}
                  y={padT + wallH + 56}
                  textAnchor="middle"
                  fill="#38bdf8"
                  fontSize="16"
                  fontWeight="bold"
                  fontFamily="monospace"
                >
                  {formatLengthM(facet.lengthM)}
                </text>
              </g>

              {/* Layer 3: Interactive Parametric Openings Cutouts + 8-Handle Resize Gizmo */}
              {facet.openings.map((op) => {
                const c = clampWallOpeningToFacet(facet, op);
                const ox = toSvgX(c.distFromStartM);
                const oy = toSvgY(c.sillHeightM + c.heightM);
                const ow = Math.max(8, c.widthM * pxPerM);
                const oh = Math.max(8, c.heightM * pxPerM);
                const style = OPENING_STYLE[c.type];
                const isSel = c.id === selectedOpeningId;
                const opOverlap = findOpeningOverlaps(facet, c, c.id).hasOverlap;
                const handleR = Math.max(4.5, Math.min(7, 6 / Math.sqrt(Math.max(1, zoom))));

                const resizeHandles: Array<{
                  mode: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
                  hx: number;
                  hy: number;
                  cursor: string;
                }> = [
                  { mode: 'nw', hx: ox, hy: oy, cursor: 'nwse-resize' },
                  { mode: 'n', hx: ox + ow / 2, hy: oy, cursor: 'ns-resize' },
                  { mode: 'ne', hx: ox + ow, hy: oy, cursor: 'nesw-resize' },
                  { mode: 'e', hx: ox + ow, hy: oy + oh / 2, cursor: 'ew-resize' },
                  { mode: 'se', hx: ox + ow, hy: oy + oh, cursor: 'nwse-resize' },
                  { mode: 's', hx: ox + ow / 2, hy: oy + oh, cursor: 'ns-resize' },
                  { mode: 'sw', hx: ox, hy: oy + oh, cursor: 'nesw-resize' },
                  { mode: 'w', hx: ox, hy: oy + oh / 2, cursor: 'ew-resize' }
                ];

                return (
                  <g
                    key={c.id}
                    className={
                      calibratingTwoPt
                        ? 'pointer-events-none'
                        : readOnly
                        ? 'cursor-pointer'
                        : isOpeningDragging
                        ? 'cursor-grabbing'
                        : 'cursor-move'
                    }
                    onPointerDown={(ev) => {
                      if (calibratingTwoPt) return;
                      if (readOnly) {
                        ev.stopPropagation();
                        setSelectedOpeningId(c.id);
                        return;
                      }
                      startOpeningDrag(ev, c, 'move');
                    }}
                    onClick={(ev) => {
                      if (calibratingTwoPt || suppressNextClickRef.current) return;
                      ev.stopPropagation();
                      setSelectedOpeningId(c.id);
                    }}
                  >
                    <rect
                      x={ox}
                      y={oy}
                      width={ow}
                      height={oh}
                      fill={opOverlap ? 'rgba(244, 63, 94, 0.36)' : style.fill}
                      stroke={opOverlap ? '#fb7185' : isSel ? '#ffffff' : style.stroke}
                      strokeWidth={isSel ? 3.5 : 2}
                      strokeDasharray={c.type === 'void' ? '6 4' : undefined}
                    />
                    {c.type === 'window' && (
                      <line
                        x1={ox + ow / 2}
                        y1={oy}
                        x2={ox + ow / 2}
                        y2={oy + oh}
                        stroke={style.stroke}
                        strokeWidth="1.2"
                        opacity="0.7"
                        pointerEvents="none"
                      />
                    )}
                    {c.type === 'garage' && (
                      <>
                        <line x1={ox} y1={oy + oh * 0.33} x2={ox + ow} y2={oy + oh * 0.33} stroke={style.stroke} strokeWidth="1" opacity="0.65" pointerEvents="none" />
                        <line x1={ox} y1={oy + oh * 0.66} x2={ox + ow} y2={oy + oh * 0.66} stroke={style.stroke} strokeWidth="1" opacity="0.65" pointerEvents="none" />
                      </>
                    )}
                    <text
                      x={ox + ow / 2}
                      y={oy + oh / 2 - 4}
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize="14"
                      fontWeight="bold"
                      fontFamily="sans-serif"
                      pointerEvents="none"
                    >
                      {c.label || style.label}
                    </text>
                    <text
                      x={ox + ow / 2}
                      y={oy + oh / 2 + 14}
                      textAnchor="middle"
                      fill="#e2e8f0"
                      fontSize="13"
                      fontFamily="monospace"
                      pointerEvents="none"
                    >
                      {formatLengthM(c.widthM)} × {formatLengthM(c.heightM)}
                    </text>
                    {isSel && !readOnly && !calibratingTwoPt &&
                      resizeHandles.map((h) => (
                        <rect
                          key={`${c.id}-${h.mode}`}
                          x={h.hx - handleR}
                          y={h.hy - handleR}
                          width={handleR * 2}
                          height={handleR * 2}
                          rx={1.5}
                          fill="#ffffff"
                          stroke="#0284c7"
                          strokeWidth="2"
                          style={{ cursor: h.cursor }}
                          onPointerDown={(ev) => startOpeningDrag(ev, c, h.mode)}
                          onClick={(ev) => ev.stopPropagation()}
                        />
                      ))}
                  </g>
                );
              })}

              {/* 2-Point Underlay Calibration Markers */}
              {calibratingTwoPt && underlayBox && calPtsNorm.length > 0 && (
                <g pointerEvents="none">
                  {calPtsNorm.map((pt, i) => {
                    const cx = underlayBox.x + pt.x * underlayBox.width;
                    const cy = underlayBox.y + pt.y * underlayBox.height;
                    return (
                      <g key={`calpt-${i}`}>
                        <circle cx={cx} cy={cy} r="7" fill="#f59e0b" stroke="#0f172a" strokeWidth="2.5" />
                        <text
                          x={cx}
                          y={cy - 11}
                          textAnchor="middle"
                          fill="#fde68a"
                          fontSize="13"
                          fontWeight="bold"
                          fontFamily="monospace"
                        >
                          P{i + 1}
                        </text>
                      </g>
                    );
                  })}
                  {calPtsNorm.length === 2 && (
                    <line
                      x1={underlayBox.x + calPtsNorm[0].x * underlayBox.width}
                      y1={underlayBox.y + calPtsNorm[0].y * underlayBox.height}
                      x2={underlayBox.x + calPtsNorm[1].x * underlayBox.width}
                      y2={underlayBox.y + calPtsNorm[1].y * underlayBox.height}
                      stroke="#f59e0b"
                      strokeWidth="2.5"
                      strokeDasharray="5 3"
                    />
                  )}
                </g>
              )}
            </svg>
          </div>

          {/* Live Facet Area & Regional Cladding Breakdown */}
          <div className="space-y-1.5">
            <div className="grid grid-cols-4 gap-2 text-xs tabular-nums">
              <div className="bg-paper border border-line rounded-xl px-2.5 py-2">
                <div className="text-[11px] uppercase font-bold text-muted">Gross Wall</div>
                <div className="font-mono font-bold text-ink text-sm">
                  {formatAreaM2(metrics.grossAreaM2)}
                </div>
              </div>
              <div className="bg-paper border border-line rounded-xl px-2.5 py-2">
                <div className="text-[11px] uppercase font-bold text-muted">Openings</div>
                <div className="font-mono font-bold text-warning text-sm">
                  −{formatAreaM2(metrics.openingsAreaM2)}
                </div>
              </div>
              <div className="bg-paper border border-line rounded-xl px-2.5 py-2">
                <div className="text-[11px] uppercase font-bold text-muted">Net Cladding</div>
                <div className="font-mono font-bold text-success text-sm">
                  {formatAreaM2(metrics.netCladdingAreaM2)}
                </div>
              </div>
              <div className="bg-paper border border-line rounded-xl px-2.5 py-2">
                <div className="text-[11px] uppercase font-bold text-muted">Cutouts</div>
                <div className="font-mono font-bold text-cobalt text-sm">
                  {metrics.openingsCount} pcs
                </div>
              </div>
            </div>

            {metrics.regionBreakdown.length > 1 && (
              <div className="bg-paper border border-line rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
                {metrics.regionBreakdown.map((rb, idx) => (
                  <div key={rb.regionId || idx} className="flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-xs border border-line"
                      style={{ backgroundColor: getWallCladdingMeta(rb.claddingType).hex }}
                    />
                    <span className="font-bold text-ink-2">
                      {rb.label || getWallCladdingMeta(rb.claddingType).shortLabel}:
                    </span>
                    <span className="font-mono font-bold text-success">
                      {formatAreaM2(rb.netAreaM2)} net
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right/Bottom: Wall Cladding, Roof Link & Opening Parameters */}
        <div className="lg:col-span-4 flex flex-col gap-3">
          {/* Wall Dimensions, Kind / Parapet, Roof Link & Cladding Regions */}
          <div className="bg-surface border border-line rounded-xl p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-ink-2">
                Face {facet.code} Role, Height &amp; Finish
              </span>
              <span
                className={`text-[11px] font-bold ${
                  facet.heightSource === 'roof' ? 'text-cobalt' : 'text-muted'
                }`}
              >
                {facet.heightSource === 'roof' ? 'Source: Roof Eave' : 'Source: Manual'}
              </span>
            </div>

            {/* Wall Role / Kind selector */}
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-[11px] font-bold uppercase text-muted">Wall Kind</span>
              <select
                disabled={readOnly}
                value={getWallFacetKind(facet)}
                onChange={(e) => {
                  const nextKind = e.target.value as WallFacetKind;
                  onUpdateFacet(updateWallFacetKind(facet, nextKind));
                }}
                className="bg-surface border border-line rounded-lg px-2 py-1 text-xs font-bold text-ink cursor-pointer disabled:opacity-60"
              >
                {WALL_FACET_KIND_OPTIONS.map((kOpt) => (
                  <option key={kOpt.kind} value={kOpt.kind}>
                    {kOpt.label}
                  </option>
                ))}
              </select>
            </div>

            {facet.kind === 'parapet' && (
              <div className="bg-cobalt-tint border border-line rounded-xl p-2.5 space-y-2 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-ink-2">
                    Parapet Coping Flashing
                  </span>
                  <span className="font-mono font-bold text-ink-2 tabular-nums">
                    {facet.hasCopingFlashing !== false ? `${facet.lengthM.toFixed(2)} lm` : '0.00 lm'}
                  </span>
                </div>
                <label className="flex items-center gap-2 text-ink-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={facet.hasCopingFlashing !== false}
                    onChange={(e) =>
                      onUpdateFacet({ ...facet, hasCopingFlashing: e.target.checked })
                    }
                    className="accent-cobalt cursor-pointer"
                  />
                  <span>Include metal parapet coping capping on takeoff</span>
                </label>
              </div>
            )}

            {!readOnly && roofMatchInfo && facet.kind !== 'parapet' && facet.kind !== 'wing' && facet.kind !== 'secondary' && (
              <button
                type="button"
                onClick={handleFitTopToRoof}
                className="w-full py-1.5 px-2.5 rounded-xl bg-cobalt-tint hover:bg-cobalt-tint border border-line-strong text-cobalt text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Fit Top to Roof Eave ({formatLengthM(roofMatchInfo.topZ)} Z)</span>
              </button>
            )}

            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="bg-paper border border-line rounded-xl p-2 space-y-1">
                <span className="text-[11px] font-bold text-muted block">Wall Height (m)</span>
                <input
                  type="number"
                  step="0.05"
                  min="0.4"
                  max="12"
                  disabled={readOnly}
                  value={wallHeightDraft}
                  onFocus={(e) => {
                    focusedFieldRef.current = 'wallHeight';
                    e.currentTarget.select();
                  }}
                  onChange={(e) => setWallHeightDraft(e.target.value)}
                  onBlur={() => {
                    focusedFieldRef.current = null;
                    const v = parseFloat(wallHeightDraft);
                    if (Number.isFinite(v)) {
                      handleSetHeight(v);
                      setWallHeightDraft(String(+Math.max(0.4, Math.min(12, v)).toFixed(2)));
                    } else {
                      setWallHeightDraft(String(+facet.heightM.toFixed(2)));
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                    if (e.key === 'Escape') {
                      focusedFieldRef.current = null;
                      setWallHeightDraft(String(+facet.heightM.toFixed(2)));
                      (e.currentTarget as HTMLInputElement).blur();
                    }
                  }}
                  className="w-full bg-surface border border-line rounded-lg px-2 py-1 text-ink font-mono font-bold text-xs tabular-nums focus:outline-hidden focus:border-cobalt disabled:opacity-60"
                />
              </label>

              <label className="bg-paper border border-line rounded-xl p-2 space-y-1">
                <span className="text-[11px] font-bold text-muted block">Bottom Z (m)</span>
                <input
                  type="number"
                  step="0.05"
                  min="-2"
                  max="12"
                  disabled={readOnly}
                  value={wallBottomZDraft}
                  onFocus={(e) => {
                    focusedFieldRef.current = 'wallBottomZ';
                    e.currentTarget.select();
                  }}
                  onChange={(e) => setWallBottomZDraft(e.target.value)}
                  onBlur={() => {
                    focusedFieldRef.current = null;
                    const v = parseFloat(wallBottomZDraft);
                    if (Number.isFinite(v)) {
                      handleSetBottomZ(v);
                      setWallBottomZDraft(String(+Math.max(-2, Math.min(12, v)).toFixed(2)));
                    } else {
                      setWallBottomZDraft(String(+facet.bottomZ.toFixed(2)));
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                    if (e.key === 'Escape') {
                      focusedFieldRef.current = null;
                      setWallBottomZDraft(String(+facet.bottomZ.toFixed(2)));
                      (e.currentTarget as HTMLInputElement).blur();
                    }
                  }}
                  className="w-full bg-surface border border-line rounded-lg px-2 py-1 text-ink font-mono font-bold text-xs tabular-nums focus:outline-hidden focus:border-cobalt disabled:opacity-60"
                />
              </label>
            </div>

            {/* Wall profile library selection for this face */}
            <div className="bg-paper border border-line rounded-xl p-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-muted uppercase tracking-wider">
                  Cladding Profile
                </span>
                <span className="text-[11px] font-mono text-muted">
                  {wallProfile.coverWidthMm} mm cover · {wallProfile.finish.replace('_', ' ')}
                </span>
              </div>
              <select
                value={facet.profileId || wallProfile.id}
                disabled={readOnly}
                onChange={(e) => {
                  const next = resolveWallProfile(e.target.value);
                  onUpdateFacet({ ...facet, profileId: next.id, claddingType: next.claddingType });
                }}
                className="w-full bg-surface border border-line rounded-lg px-2 py-1 text-xs font-bold text-ink cursor-pointer disabled:opacity-60"
              >
                {profileOptions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {WALL_PROFILE_CATEGORY_LABELS[p.category]}
                  </option>
                ))}
              </select>
              <div className="text-[11px] text-muted font-mono leading-relaxed">
                {faceLayout.sheetCount} sheets · {faceLayout.orderedLm.toFixed(2)} lm ·{' '}
                {faceLayout.wastePercent.toFixed(1)}% waste · {faceLayout.offcutLm.toFixed(2)} lm
                off-cuts
                <br />
                {faceLayout.sheetOrder.map((s) => `${s.count}×${s.lengthMm}`).join(' · ') || 'No sheets'}
              </div>
            </div>

            {/* Single vs Mixed Cladding Regions Mode */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-muted uppercase tracking-wider">
                  Cladding Layout
                </span>
                {!readOnly && (
                  <div className="flex items-center gap-1">
                    {facet.regions && facet.regions.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => onUpdateFacet({ ...facet, regions: undefined })}
                        className="px-2 py-0.5 rounded-lg bg-surface hover:bg-raised border border-line text-[11px] font-bold text-ink-2 cursor-pointer"
                      >
                        Single Finish
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={handleEnableDadoSplit}
                          className="px-2 py-0.5 rounded-lg bg-surface hover:bg-raised border border-line text-[11px] font-bold text-cobalt flex items-center gap-1 cursor-pointer"
                        >
                          <Layers className="w-3 h-3" />
                          <span>Dado</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleEnableBandSplit}
                          className="px-2 py-0.5 rounded-lg bg-surface hover:bg-raised border border-line text-[11px] font-bold text-cobalt cursor-pointer"
                        >
                          3-Band
                        </button>
                        <button
                          type="button"
                          onClick={handleEnableBaySplit}
                          className="px-2 py-0.5 rounded-lg bg-surface hover:bg-raised border border-line text-[11px] font-bold text-ink-2 cursor-pointer"
                        >
                          Bay
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {facet.regions && facet.regions.length > 0 ? (
                <div className="space-y-1.5">
                  {facet.regions.slice(0, 3).map((reg, rIdx) => {
                    const isHorizMulti =
                      facet.regions!.length >= 2 &&
                      facet.regions!.every(
                        (r) => Math.abs(r.uEndM - r.uStartM - facet.lengthM) < 0.08
                      );
                    const showSplitControl = isHorizMulti ? rIdx < facet.regions!.length - 1 : rIdx === 0;
                    return (
                      <div
                        key={reg.id}
                        className="bg-paper border border-line rounded-xl p-2 space-y-1.5 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-ink">
                            {reg.label || `Region ${rIdx + 1}`}
                          </span>
                          <select
                            disabled={readOnly}
                            value={reg.claddingType}
                            onChange={(e) =>
                              handleUpdateRegion(reg.id, {
                                claddingType: e.target.value as WallCladdingType
                              })
                            }
                            className="bg-surface border border-line rounded-lg px-2 py-0.5 text-[11px] font-bold text-ink cursor-pointer"
                          >
                            {WALL_CLADDING_OPTIONS.map((opt) => (
                              <option key={opt.type} value={opt.type}>
                                {opt.shortLabel}
                              </option>
                            ))}
                          </select>
                        </div>

                        {showSplitControl && (
                          <div className="flex items-center gap-2 text-[11px] text-muted tabular-nums">
                            {isHorizMulti ? (
                              <label className="flex items-center gap-1.5">
                                <span>{rIdx === 0 ? 'Split 1 Z (m)' : 'Split 2 Z (m)'}</span>
                                <input
                                  type="number"
                                  step="0.05"
                                  min="0.25"
                                  max={+(facet.heightM - 0.25).toFixed(2)}
                                  disabled={readOnly}
                                  value={
                                    rIdx === 0
                                      ? regionSplitDraft || String(+reg.vEndM.toFixed(2))
                                      : String(+reg.vEndM.toFixed(2))
                                  }
                                  onFocus={(e) => {
                                    if (rIdx === 0) focusedFieldRef.current = 'regionSplit';
                                    e.currentTarget.select();
                                  }}
                                  onChange={(e) => {
                                    if (rIdx === 0) {
                                      setRegionSplitDraft(e.target.value);
                                    } else {
                                      const v = parseFloat(e.target.value);
                                      if (Number.isFinite(v) && v > reg.vStartM + 0.15) {
                                        handleUpdateRegion(reg.id, { vEndM: v });
                                      }
                                    }
                                  }}
                                  onBlur={(e) => {
                                    if (rIdx === 0) {
                                      focusedFieldRef.current = null;
                                      const v = parseFloat(regionSplitDraft);
                                      if (Number.isFinite(v)) {
                                        handleUpdateRegion(reg.id, { vEndM: v });
                                      } else {
                                        setRegionSplitDraft(String(+reg.vEndM.toFixed(2)));
                                      }
                                    } else {
                                      const v = parseFloat(e.currentTarget.value);
                                      if (Number.isFinite(v)) {
                                        handleUpdateRegion(reg.id, { vEndM: v });
                                      }
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                                    if (e.key === 'Escape' && rIdx === 0) {
                                      focusedFieldRef.current = null;
                                      setRegionSplitDraft(String(+reg.vEndM.toFixed(2)));
                                      (e.currentTarget as HTMLInputElement).blur();
                                    }
                                  }}
                                  className="w-16 bg-surface border border-line rounded px-1.5 py-0.5 text-ink font-mono font-bold"
                                />
                              </label>
                            ) : (
                              <label className="flex items-center gap-1.5">
                                <span>Bay Split X (m)</span>
                                <input
                                  type="number"
                                  step="0.1"
                                  min="0.3"
                                  max={+(facet.lengthM - 0.3).toFixed(2)}
                                  disabled={readOnly}
                                  value={regionSplitDraft || String(+reg.uEndM.toFixed(2))}
                                  onFocus={(e) => {
                                    focusedFieldRef.current = 'regionSplit';
                                    e.currentTarget.select();
                                  }}
                                  onChange={(e) => setRegionSplitDraft(e.target.value)}
                                  onBlur={() => {
                                    focusedFieldRef.current = null;
                                    const v = parseFloat(regionSplitDraft);
                                    if (Number.isFinite(v)) {
                                      handleUpdateRegion(reg.id, { uEndM: v });
                                    } else {
                                      setRegionSplitDraft(String(+reg.uEndM.toFixed(2)));
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                                    if (e.key === 'Escape') {
                                      focusedFieldRef.current = null;
                                      setRegionSplitDraft(String(+reg.uEndM.toFixed(2)));
                                      (e.currentTarget as HTMLInputElement).blur();
                                    }
                                  }}
                                  className="w-16 bg-surface border border-line rounded px-1.5 py-0.5 text-ink font-mono font-bold"
                                />
                              </label>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
                  {WALL_CLADDING_OPTIONS.map((opt) => {
                    const active = facet.claddingType === opt.type;
                    return (
                      <button
                        key={opt.type}
                        type="button"
                        disabled={readOnly}
                        onClick={() => handleSetCladding(opt.type)}
                        className={`px-2 py-1.5 rounded-xl border text-left text-[11px] font-bold flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-60 ${
                          active
                            ? 'bg-cobalt-tint border-cobalt text-ink'
                            : 'bg-paper border-line text-ink-2 hover:border-line'
                        }`}
                      >
                        <span
                          className="w-3 h-3 rounded-xs shrink-0 border border-line"
                          style={{ backgroundColor: opt.hex }}
                        />
                        <span className="truncate">{opt.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Openings List & Interactive Selected Opening Editor */}
          <div className="bg-surface border border-line rounded-xl p-3 space-y-2.5 flex-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-ink-2">
                Openings ({facet.openings.length})
              </span>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => handleAddOpening('window')}
                  className="px-2 py-1 rounded-lg bg-surface hover:bg-raised border border-line text-[11px] font-bold text-cobalt flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add Window</span>
                </button>
              )}
            </div>

            {facet.openings.length === 0 ? (
              <div className="bg-paper border border-line rounded-xl p-3 text-[11px] text-muted">
                No windows or doors on Wall {facet.code}. Attach an elevation scan or click + Window/Door/Garage/Void above to place, then drag edges directly on the wall.
              </div>
            ) : (
              <div className="space-y-1 max-h-32 overflow-y-auto pr-0.5">
                {facet.openings.map((op) => {
                  const isSel = op.id === selectedOpeningId;
                  const opHasOverlap = findOpeningOverlaps(facet, op, op.id).hasOverlap;
                  return (
                    <div
                      key={op.id}
                      onClick={() => setSelectedOpeningId(op.id)}
                      className={`p-2 rounded-xl border flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors ${
                        opHasOverlap
                          ? 'bg-danger-tint border-danger/30 text-ink'
                          : isSel
                          ? 'bg-cobalt-tint border-line-strong text-ink'
                          : 'bg-paper border-line text-ink-2 hover:border-line'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[11px] truncate flex items-center gap-1.5">
                          <span>{op.label || OPENING_STYLE[op.type].label}</span>
                          {opHasOverlap && (
                            <AlertTriangle className="w-3 h-3 text-danger shrink-0" />
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-muted tabular-nums">
                          {formatLengthM(op.widthM)} × {formatLengthM(op.heightM)} @ {formatLengthM(op.distFromStartM)}
                        </div>
                      </div>
                      {!readOnly && (
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              handleDuplicateOpening(op.id);
                            }}
                            className="p-1 text-muted hover:text-cobalt cursor-pointer"
                            title="Duplicate opening"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              handleDeleteOpening(op.id);
                            }}
                            className="p-1 text-muted hover:text-danger cursor-pointer"
                            title="Delete opening"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {selectedOpening && (
              <div className="bg-paper border border-line rounded-xl p-2.5 space-y-2">
                {selectedOpeningOverlap.hasOverlap && (
                  <div className="bg-danger-tint border border-danger/30 rounded-lg px-2 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-danger font-bold flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 text-danger shrink-0" />
                      <span>Overlaps another opening</span>
                    </span>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => handleResolveOverlap(selectedOpening.id)}
                        className="px-2 py-0.5 rounded bg-cobalt hover:bg-danger text-white font-bold text-[11px] cursor-pointer"
                      >
                        Resolve
                      </button>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between gap-1.5">
                  <input
                    type="text"
                    disabled={readOnly}
                    value={selectedOpening.label || ''}
                    placeholder="Opening label"
                    onChange={(e) =>
                      handleUpdateOpening(selectedOpening.id, { label: e.target.value })
                    }
                    className="flex-1 min-w-0 bg-surface border border-line rounded-lg px-2 py-1 text-xs font-bold text-ink focus:outline-hidden focus:border-cobalt"
                  />
                  <select
                    disabled={readOnly}
                    value={selectedOpening.type}
                    onChange={(e) =>
                      handleSwitchOpeningType(
                        selectedOpening.id,
                        e.target.value as WallOpeningType
                      )
                    }
                    className="bg-surface border border-line rounded-lg px-2 py-1 text-xs font-bold text-ink cursor-pointer"
                  >
                    <option value="window">Window</option>
                    <option value="door">Door</option>
                    <option value="garage">Garage</option>
                    <option value="void">Void</option>
                  </select>
                </div>

                {/* 10mm Nudge + Duplicate + Delete Quick Bar */}
                {!readOnly && (
                  <div className="flex items-center justify-between gap-1 pt-0.5">
                    <div className="flex items-center gap-1">
                      <span className="text-[11px] font-bold text-muted mr-0.5">10mm:</span>
                      <button
                        type="button"
                        onClick={() => handleNudgeOpening(selectedOpening.id, -0.01, 0)}
                        className="p-1 rounded bg-surface hover:bg-raised border border-line text-ink cursor-pointer"
                        title="Nudge Left 10mm (Left Arrow)"
                      >
                        <ArrowLeft className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleNudgeOpening(selectedOpening.id, 0.01, 0)}
                        className="p-1 rounded bg-surface hover:bg-raised border border-line text-ink cursor-pointer"
                        title="Nudge Right 10mm (Right Arrow)"
                      >
                        <ArrowRight className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleNudgeOpening(selectedOpening.id, 0, 0.01)}
                        className="p-1 rounded bg-surface hover:bg-raised border border-line text-ink cursor-pointer"
                        title="Nudge Up 10mm (Up Arrow)"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleNudgeOpening(selectedOpening.id, 0, -0.01)}
                        className="p-1 rounded bg-surface hover:bg-raised border border-line text-ink cursor-pointer"
                        title="Nudge Down 10mm (Down Arrow)"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleDuplicateOpening(selectedOpening.id)}
                        className="px-2 py-1 rounded bg-surface hover:bg-raised border border-line text-[11px] font-bold text-cobalt flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Dup</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteOpening(selectedOpening.id)}
                        className="px-2 py-1 rounded bg-surface hover:bg-danger-tint border border-line hover:border-danger/30 text-[11px] font-bold text-danger cursor-pointer"
                      >
                        Del
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5 text-[11px] tabular-nums">
                  <label className="space-y-0.5">
                    <span className="text-[11px] text-muted font-bold block">Width (m)</span>
                    <input
                      type="number"
                      step="0.05"
                      min="0.2"
                      max={facet.lengthM}
                      disabled={readOnly}
                      value={opWidthDraft}
                      onFocus={(e) => {
                        focusedFieldRef.current = 'opWidth';
                        e.currentTarget.select();
                      }}
                      onChange={(e) => setOpWidthDraft(e.target.value)}
                      onBlur={() => {
                        focusedFieldRef.current = null;
                        const v = parseFloat(opWidthDraft);
                        if (Number.isFinite(v)) {
                          handleUpdateOpening(selectedOpening.id, { widthM: v });
                        } else {
                          setOpWidthDraft(String(+selectedOpening.widthM.toFixed(2)));
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                        if (e.key === 'Escape') {
                          focusedFieldRef.current = null;
                          setOpWidthDraft(String(+selectedOpening.widthM.toFixed(2)));
                          (e.currentTarget as HTMLInputElement).blur();
                        }
                      }}
                      className="w-full bg-surface border border-line rounded-lg px-2 py-1 text-ink font-mono font-bold text-xs focus:outline-hidden focus:border-cobalt"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[11px] text-muted font-bold block">Height (m)</span>
                    <input
                      type="number"
                      step="0.05"
                      min="0.2"
                      max={facet.heightM}
                      disabled={readOnly}
                      value={opHeightDraft}
                      onFocus={(e) => {
                        focusedFieldRef.current = 'opHeight';
                        e.currentTarget.select();
                      }}
                      onChange={(e) => setOpHeightDraft(e.target.value)}
                      onBlur={() => {
                        focusedFieldRef.current = null;
                        const v = parseFloat(opHeightDraft);
                        if (Number.isFinite(v)) {
                          handleUpdateOpening(selectedOpening.id, { heightM: v });
                        } else {
                          setOpHeightDraft(String(+selectedOpening.heightM.toFixed(2)));
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                        if (e.key === 'Escape') {
                          focusedFieldRef.current = null;
                          setOpHeightDraft(String(+selectedOpening.heightM.toFixed(2)));
                          (e.currentTarget as HTMLInputElement).blur();
                        }
                      }}
                      className="w-full bg-surface border border-line rounded-lg px-2 py-1 text-ink font-mono font-bold text-xs focus:outline-hidden focus:border-cobalt"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[11px] text-muted font-bold block">Offset X (m)</span>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max={facet.lengthM}
                      disabled={readOnly}
                      value={opOffsetXDraft}
                      onFocus={(e) => {
                        focusedFieldRef.current = 'opOffsetX';
                        e.currentTarget.select();
                      }}
                      onChange={(e) => setOpOffsetXDraft(e.target.value)}
                      onBlur={() => {
                        focusedFieldRef.current = null;
                        const v = parseFloat(opOffsetXDraft);
                        if (Number.isFinite(v)) {
                          handleUpdateOpening(selectedOpening.id, { distFromStartM: v });
                        } else {
                          setOpOffsetXDraft(String(+selectedOpening.distFromStartM.toFixed(2)));
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                        if (e.key === 'Escape') {
                          focusedFieldRef.current = null;
                          setOpOffsetXDraft(String(+selectedOpening.distFromStartM.toFixed(2)));
                          (e.currentTarget as HTMLInputElement).blur();
                        }
                      }}
                      className="w-full bg-surface border border-line rounded-lg px-2 py-1 text-ink font-mono font-bold text-xs focus:outline-hidden focus:border-cobalt"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[11px] text-muted font-bold block">Sill Z (m)</span>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max={facet.heightM}
                      disabled={readOnly}
                      value={opSillZDraft}
                      onFocus={(e) => {
                        focusedFieldRef.current = 'opSillZ';
                        e.currentTarget.select();
                      }}
                      onChange={(e) => setOpSillZDraft(e.target.value)}
                      onBlur={() => {
                        focusedFieldRef.current = null;
                        const v = parseFloat(opSillZDraft);
                        if (Number.isFinite(v)) {
                          handleUpdateOpening(selectedOpening.id, { sillHeightM: v });
                        } else {
                          setOpSillZDraft(String(+selectedOpening.sillHeightM.toFixed(2)));
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                        if (e.key === 'Escape') {
                          focusedFieldRef.current = null;
                          setOpSillZDraft(String(+selectedOpening.sillHeightM.toFixed(2)));
                          (e.currentTarget as HTMLInputElement).blur();
                        }
                      }}
                      className="w-full bg-surface border border-line rounded-lg px-2 py-1 text-ink font-mono font-bold text-xs focus:outline-hidden focus:border-cobalt"
                    />
                  </label>
                </div>

                {/* Quick Sill Presets & Center Horizontal Alignment */}
                {!readOnly && (
                  <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-line">
                    <div className="flex items-center gap-1">
                      <span className="text-[11px] font-bold text-muted">Sill:</span>
                      {[0, 0.6, 0.9, 2.1].map((sillVal) => (
                        <button
                          key={sillVal}
                          type="button"
                          onClick={() =>
                            handleUpdateOpening(selectedOpening.id, {
                              sillHeightM: Math.min(
                                sillVal,
                                Math.max(0, +(facet.heightM - selectedOpening.heightM).toFixed(2))
                              )
                            })
                          }
                          className={`px-1.5 py-0.5 rounded border text-[11px] font-mono font-bold cursor-pointer ${
                            Math.abs(selectedOpening.sillHeightM - sillVal) < 0.03
                              ? 'bg-cobalt-tint border-cobalt text-cobalt'
                              : 'bg-surface border-line text-ink-2 hover:bg-raised'
                          }`}
                        >
                          {sillVal === 0 ? '0.0' : sillVal.toFixed(1)}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateOpening(selectedOpening.id, {
                          distFromStartM: +Math.max(
                            0,
                            (facet.lengthM - selectedOpening.widthM) / 2
                          ).toFixed(3)
                        })
                      }
                      className="px-2 py-0.5 rounded bg-surface hover:bg-raised border border-line text-[11px] font-bold text-cobalt cursor-pointer"
                      title="Center opening horizontally on this wall"
                    >
                      Center X
                    </button>
                  </div>
                )}

                {/* Void Promotion -> Secondary Wall Section (e.g. Patio Alcove / Entry Court) */}
                {selectedOpening.type === 'void' && onPromoteVoidToSecondary && (
                  <div className="pt-2 border-t border-line space-y-1.5">
                    {selectedOpening.linkedSecondaryZoneId ? (
                      <div className="flex items-center justify-between gap-2 bg-cobalt-tint border border-line rounded-lg px-2.5 py-1.5 text-[11px]">
                        <span className="font-bold text-ink-2 truncate">
                          Linked:{' '}
                          {secondaryZones.find((z) => z.id === selectedOpening.linkedSecondaryZoneId)
                            ?.name || 'Secondary Alcove'}
                        </span>
                        {(() => {
                          const z = secondaryZones.find(
                            (zn) => zn.id === selectedOpening.linkedSecondaryZoneId
                          );
                          const firstChildId = z?.facetIds[0];
                          return firstChildId ? (
                            <button
                              type="button"
                              onClick={() => onSelectFacet(firstChildId)}
                              className="px-2 py-0.5 rounded bg-cobalt hover:bg-cobalt-hover text-white font-bold text-[11px] cursor-pointer shrink-0"
                            >
                              Open Walls
                            </button>
                          ) : null;
                        })()}
                      </div>
                    ) : (
                      !readOnly && (
                        <div className="bg-cobalt-tint border border-line rounded-lg p-2 space-y-1.5">
                          <div className="text-[11px] font-bold text-ink-2 flex items-center gap-1">
                            <Sparkles className="w-3 h-3 text-ink-2" />
                            <span>Promote Void to Secondary Wall Section</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <label className="flex items-center gap-1 text-[11px] text-ink-2 font-bold">
                              <span>Depth (m)</span>
                              <input
                                type="number"
                                step="0.2"
                                min="0.4"
                                max="12"
                                value={promoteDepthM}
                                onChange={(e) => setPromoteDepthM(e.target.value)}
                                className="w-14 bg-surface border border-line rounded px-1.5 py-0.5 text-ink font-mono font-bold text-[11px]"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                const d = parseFloat(promoteDepthM);
                                onPromoteVoidToSecondary(
                                  facet.id,
                                  selectedOpening.id,
                                  Number.isFinite(d) && d >= 0.4 ? d : 2.4
                                );
                              }}
                              className="flex-1 py-1 px-2 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white font-bold text-[11px] cursor-pointer"
                            >
                              Create Secondary Section
                            </button>
                          </div>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
