import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  Polygon,
  Polyline,
  useMap
} from '@vis.gl/react-google-maps';
import {
  Bug,
  AlertTriangle,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  Layers,
  MapPin,
  Minus,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Scissors,
  Search,
  Sparkles,
  SquareDashed,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import type { Project } from '../types/crm';
import type { EnvelopeIntent, TriageVentedRidge, TriageWindZone } from '../planTriage/types';
import { importEnvelopeIntent, type ImportedEnvelopeModel } from '../planTriage/importToApexMap';
import { useAuth } from '../contexts/AuthContext';
import { canManageLearning } from '../lib/authority';
import { getGoogleDriveAccessToken } from '../lib/googleAuth';
import { uploadJobFile } from '../lib/googleDrive';
import { logProjectEvent } from '../lib/projectsRepository';
import {
  buildAerialEnvelopeIntent,
  classifyOutlineCandidates,
  compareAerialVsPlanArea,
  computeAerialSeedPreview,
  computeLatLngCentroid,
  computeLatLngRingsAreaM2,
  computeWebMercatorViewport,
  isProjectGeocodeCacheFresh,
  resolvePrimaryOutlineSelection,
  sanitizeWgs84RingsForRender,
  shouldRequeryOutlinesOnPinMove,
  worldPxToLatLng
} from './linzGeometry';
import { loadAerialLearningWorkspace, type AerialLearningWorkspaceState } from '../lib/aerialLearningRepository';
import {
  assessAerialIntakeConfidence,
  resolveActiveRegionForJob,
  shouldRecommendSplitWing,
  suggestTypologiesForSite
} from './learningEngine';
import type {
  AerialConfidenceAssessment,
  AerialConfidenceTier,
  FootprintClass,
  ResolvedRegionPrior,
  SuggestedTypologyOption
} from './learningTypes';
import {
  blendVisualIntoConfidence,
  runVisualVerificationPass,
  type AerialVisualVerificationState
} from './visualVerify';
import type {
  AerialRidgeHintLatLng,
  AerialTypologyTemplate,
  ClassifiedOutlineCandidate,
  LatLng,
  LinzGeocodeResult,
  LinzOutlineFeature,
  LinzStatusResponse
} from './types';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  project?: Project;
  actorId?: string | null;
  actorName?: string;
  onCacheProjectGeocode?: (geocode: NonNullable<Project['aerialGeocode']>) => void;
  onConfirmImport: (
    imported: ImportedEnvelopeModel,
    intent: EnvelopeIntent,
    options?: {
      runTakeoff?: boolean;
      typology?: AerialTypologyTemplate;
      regionId?: string | null;
      regionName?: string | null;
      confidenceTier?: AerialConfidenceTier;
      confidenceScore?: number;
      footprintClass?: FootprintClass;
      typologyAuto?: AerialTypologyTemplate | null;
      typologyChangedFromAuto?: boolean;
      autoSeeded?: boolean;
      overriddenAfterAutoSeed?: boolean;
      elapsedLocateToImportMs?: number | null;
      driveSnapshotFileId?: string;
      driveSnapshotLink?: string;
      driveGeoJsonFileId?: string;
      driveWarning?: string;
    }
  ) => void;
}

type ToolMode = 'select' | 'pin' | 'trace' | 'ridge' | 'void';
type BasemapProvider = 'google' | 'linz';

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
const DEFAULT_NZ_CENTER: LatLng = { lat: -36.8585, lng: 174.7633 };
const DEFAULT_ASSUMED_PITCH_DEG = 22.5;
const PIN_REQUERY_THRESHOLD_M = 12;

const TYPOLOGY_OPTIONS: Array<{ id: AerialTypologyTemplate; label: string; hint: string }> = [
  { id: 'hipped', label: 'Full Hip', hint: 'Eaves all around' },
  { id: 'gable', label: 'Simple Gable', hint: '2 gable ends' },
  { id: 'l_shape_hip', label: 'L-Shape Hip', hint: 'Hip + valley' },
  { id: 'l_shape_gable', label: 'L-Shape Gable', hint: 'Gable wings + valley' },
  { id: 't_shape', label: 'T-Shape Villa', hint: 'Cross-wing + valleys' },
  { id: 'mono', label: 'Mono-Pitch', hint: 'Single skillion slope' },
  { id: 'envelope_only', label: 'Envelope Only', hint: 'Classify in canvas' }
];

function mapProjectProfileToFamily(
  profileName?: string
): 'corrugate' | 'trapezoidal' | 'standing_seam' {
  const lower = (profileName || '').toLowerCase();
  if (lower.includes('seam') || lower.includes('tray') || lower.includes('euro')) {
    return 'standing_seam';
  }
  if (lower.includes('rib') || lower.includes('trap') || lower.includes('trough')) {
    return 'trapezoidal';
  }
  return 'corrugate';
}

function mapProjectWindZone(raw?: string): TriageWindZone {
  const upper = (raw || '').toUpperCase();
  if (upper.includes('EXTRA') || upper === 'EH') return 'EH';
  if (upper.includes('VERY') || upper === 'VH') return 'VH';
  if (upper.includes('HIGH') || upper === 'H') return 'H';
  if (upper.includes('LOW') || upper === 'L') return 'L';
  return 'M';
}

const GoogleMapCameraBridge: React.FC<{
  targetCenter: LatLng;
  targetZoom: number;
  cameraSyncTick: number;
  onCameraIdle?: (nextCenter: LatLng, nextZoom: number) => void;
}> = ({ targetCenter, targetZoom, cameraSyncTick, onCameraIdle }) => {
  const map = useMap();

  useEffect(() => {
    if (!map) return;
    map.panTo(targetCenter);
    map.setZoom(targetZoom);
    // Sync camera only on programmatic center/zoom changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, cameraSyncTick]);

  useEffect(() => {
    if (!map || !onCameraIdle) return;
    const listener = map.addListener('idle', () => {
      const c = map.getCenter();
      const z = map.getZoom();
      if (c && typeof z === 'number' && Number.isFinite(z)) {
        onCameraIdle({ lat: c.lat(), lng: c.lng() }, Math.round(z));
      }
    });
    return () => {
      listener.remove();
    };
  }, [map, onCameraIdle]);

  return null;
};

export const LinzAerialModal: React.FC<Props> = ({
  isOpen,
  onClose,
  project,
  actorId,
  actorName,
  onCacheProjectGeocode,
  onConfirmImport
}) => {
  const { activeRole } = useAuth();
  const canShowAlignmentQa = canManageLearning(activeRole) || import.meta.env.DEV;
  const [showAlignmentDebug, setShowAlignmentDebug] = useState<boolean>(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 760, height: 520 });

  // Server capability & Google Maps quota/fallback state
  const [linzStatus, setLinzStatus] = useState<LinzStatusResponse | null>(null);
  const [basemapProvider, setBasemapProvider] = useState<BasemapProvider>(() =>
    GOOGLE_MAPS_API_KEY ? 'google' : 'linz'
  );
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState<boolean>(() =>
    Boolean((window as unknown as { __gmpQuotaExceeded?: boolean }).__gmpQuotaExceeded)
  );
  const [googleMapsLoadError, setGoogleMapsLoadError] = useState<boolean>(false);

  // Location & camera state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [geocodeResults, setGeocodeResults] = useState<LinzGeocodeResult[]>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [geocodeError, setGeocodeError] = useState<string | null>(null);
  const [locateSourceLabel, setLocateSourceLabel] = useState<string>('Project address');

  const [center, setCenter] = useState<LatLng>(DEFAULT_NZ_CENTER);
  const [pin, setPin] = useState<LatLng>(DEFAULT_NZ_CENTER);
  const [zoom, setZoom] = useState<number>(19);
  const [cameraSyncTick, setCameraSyncTick] = useState<number>(0);
  const [resolvedAddress, setResolvedAddress] = useState<string>('');
  const lastQueriedPinRef = useRef<LatLng | null>(null);

  // Outlines state (two-stage tight search: 50m -> 95m if empty)
  const [rawOutlines, setRawOutlines] = useState<LinzOutlineFeature[]>([]);
  const [outlinesAvailable, setOutlinesAvailable] = useState<boolean>(true);
  const [outlinesReason, setOutlinesReason] = useState<string | null>(null);
  const [isLoadingOutlines, setIsLoadingOutlines] = useState<boolean>(false);
  const [activeSearchRadiusM, setActiveSearchRadiusM] = useState<number>(50);

  // Primary-only default & composition state
  const [primaryId, setPrimaryId] = useState<string | null>(null);
  const [includedIds, setIncludedIds] = useState<Set<string>>(new Set());
  const [showNearbyOutlines, setShowNearbyOutlines] = useState<boolean>(false);
  const [showAdvancedOverrides, setShowAdvancedOverrides] = useState<boolean>(false);

  // Trace, ridge hint & refine state
  const [toolMode, setToolMode] = useState<ToolMode>('select');
  const [traceDraft, setTraceDraft] = useState<LatLng[]>([]);
  const [customTraceLatLng, setCustomTraceLatLng] = useState<LatLng[] | null>(null);
  const [ridgeDraftStart, setRidgeDraftStart] = useState<LatLng | null>(null);
  const [ridgeHintLatLng, setRidgeHintLatLng] = useState<AerialRidgeHintLatLng | null>(null);
  const [voidDraft, setVoidDraft] = useState<LatLng[]>([]);
  const [customVoidsLatLng, setCustomVoidsLatLng] = useState<LatLng[][]>([]);
  const [ridgeOffsetM, setRidgeOffsetM] = useState<number>(0);
  const [splitWing, setSplitWing] = useState<boolean>(false);
  const [ignoreVoids, setIgnoreVoids] = useState<boolean>(false);

  // Spec & typology state
  const [pitchDeg, setPitchDeg] = useState<number>(DEFAULT_ASSUMED_PITCH_DEG);
  const [typology, setTypology] = useState<AerialTypologyTemplate>('hipped');
  const [windZone, setWindZone] = useState<TriageWindZone>('M');
  const [profileFamily, setProfileFamily] = useState<
    'corrugate' | 'trapezoidal' | 'standing_seam'
  >('corrugate');
  const [ventedRidge, setVentedRidge] = useState<TriageVentedRidge>('none');
  const [saveToDrive, setSaveToDrive] = useState<boolean>(true);

  const [isSeeding, setIsSeeding] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [tileErrors, setTileErrors] = useState<Set<string>>(new Set());
  const [learningWorkspace, setLearningWorkspace] = useState<AerialLearningWorkspaceState>(() =>
    loadAerialLearningWorkspace()
  );
  const hasExplicitStyleOverrideRef = useRef<boolean>(false);
  const autoSuggestedTypologyRef = useRef<AerialTypologyTemplate | null>(null);
  const autoSuggestedTierRef = useRef<AerialConfidenceTier | null>(null);
  const locatedAtMsRef = useRef<number | null>(null);
  const [seedReady, setSeedReady] = useState<boolean>(false);
  const [wasAutoSeeded, setWasAutoSeeded] = useState<boolean>(false);
  const [overriddenAfterAutoSeed, setOverriddenAfterAutoSeed] = useState<boolean>(false);
  const [showTypologyEditor, setShowTypologyEditor] = useState<boolean>(false);

  const [visualVerification, setVisualVerification] = useState<AerialVisualVerificationState>({
    status: 'idle',
    result: null,
    skippedReason: null,
    cached: false,
    reverified: false,
    vetoedHigh: false,
    switchedFromTypology: null,
    switchedToTypology: null,
    proposedTypology: null
  });
  const visualVerifyAbortRef = useRef<AbortController | null>(null);
  const visualVerifySeqRef = useRef<number>(0);
  const linzStatusRef = useRef<LinzStatusResponse | null>(null);
  const linzStatusPromiseRef = useRef<Promise<LinzStatusResponse | null> | null>(null);

  const ensureLinzStatus = useCallback(async (): Promise<LinzStatusResponse | null> => {
    if (linzStatusRef.current) return linzStatusRef.current;
    if (linzStatusPromiseRef.current) return linzStatusPromiseRef.current;
    try {
      const p = fetch('/api/linz/status')
        .then((r) => r.json() as Promise<LinzStatusResponse>)
        .then((data) => {
          linzStatusRef.current = data;
          setLinzStatus(data);
          return data;
        })
        .catch(() => null);
      linzStatusPromiseRef.current = p;
      return await p;
    } finally {
      linzStatusPromiseRef.current = null;
    }
  }, []);

  const resolvedPrior = useMemo<ResolvedRegionPrior | null>(
    () =>
      resolveActiveRegionForJob({
        address: resolvedAddress || searchQuery || project?.siteAddress,
        point: pin,
        regions: learningWorkspace.regions,
        profiles: learningWorkspace.profiles
      }),
    [
      learningWorkspace.profiles,
      learningWorkspace.regions,
      pin,
      project?.siteAddress,
      resolvedAddress,
      searchQuery
    ]
  );

  const resolvedPriorRef = useRef<ResolvedRegionPrior | null>(resolvedPrior);
  useEffect(() => {
    resolvedPriorRef.current = resolvedPrior;
  }, [resolvedPrior]);

  // Panning ref (LINZ fallback mode)
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    startWorldX: number;
    startWorldY: number;
  } | null>(null);

  useEffect(() => {
    const onQuota = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const emitAerialEvent = useCallback(
    (
      type:
        | 'aerial_located'
        | 'aerial_confidence_scored'
        | 'aerial_visual_verified'
        | 'aerial_primary_selected'
        | 'aerial_auto_seeded'
        | 'aerial_typology_chosen'
        | 'aerial_outline_overridden',
      title: string,
      details: Record<string, unknown>,
      priorOverride?: ResolvedRegionPrior | null
    ) => {
      if (!project?.id) return;
      const prior = priorOverride !== undefined ? priorOverride : resolvedPriorRef.current;
      void logProjectEvent({
        projectId: project.id,
        actorId: actorId ?? null,
        actorName: actorName || 'ApexMap Estimator',
        type,
        title,
        details: {
          ...details,
          region_id: prior?.region.id ?? null,
          region_name: prior?.region.name ?? null,
          prior_match_method: prior?.matchMethod ?? null
        }
      });
    },
    [actorId, actorName, project?.id]
  );

  const executeVisualHypothesisPipeline = useCallback(
    async (params: {
      primaryCandidate: ClassifiedOutlineCandidate;
      totalCandidates: number;
      deterministicAssessment: AerialConfidenceAssessment;
      initialTypology: AerialTypologyTemplate;
      initialPitchDeg: number;
      initialSplitWing: boolean;
      activePrior: ResolvedRegionPrior | null;
      allowTypologySwitch: boolean;
      preserveSeedReadyOnManual?: boolean;
    }) => {
      const {
        primaryCandidate,
        totalCandidates,
        deterministicAssessment,
        initialTypology,
        initialPitchDeg,
        initialSplitWing,
        activePrior,
        allowTypologySwitch,
        preserveSeedReadyOnManual = false
      } = params;

      const seq = ++visualVerifySeqRef.current;
      visualVerifyAbortRef.current?.abort();
      const controller = new AbortController();
      visualVerifyAbortRef.current = controller;

      const emitFinalConfidence = (
        finalAssessment: AerialConfidenceAssessment,
        vs: AerialVisualVerificationState
      ) => {
        emitAerialEvent(
          'aerial_confidence_scored',
          `Confidence ${finalAssessment.tier} (${finalAssessment.score}/100): ${finalAssessment.reasonSummary}`,
          {
            confidence_tier: finalAssessment.tier,
            confidence_score: finalAssessment.score,
            deterministic_tier: deterministicAssessment.tier,
            deterministic_score: deterministicAssessment.score,
            reason: finalAssessment.reasonSummary,
            footprint_class: finalAssessment.footprintClass,
            class_confidence_strong: finalAssessment.classConfidenceStrong,
            typology_auto: finalAssessment.recommendedTypology,
            primary_outline_id: primaryCandidate.id,
            primary_role: primaryCandidate.role,
            primary_structural_role: primaryCandidate.areaM2 >= 55 ? 'main' : 'secondary',
            total_candidates: totalCandidates,
            visual_overall: vs.result?.overall ?? null,
            visual_outline_fit: vs.result?.outlineFit ?? null,
            visual_structure_fit: vs.result?.structureFit ?? null,
            visual_preferred_family: vs.result?.preferredFamily ?? null,
            visual_agrees: vs.result?.agreesWithProposal ?? null,
            visual_veto_high: vs.vetoedHigh,
            visual_typology_switched: Boolean(
              vs.switchedFromTypology &&
                vs.switchedToTypology &&
                vs.switchedFromTypology !== vs.switchedToTypology
            ),
            visual_skipped: vs.skippedReason
          },
          activePrior
        );
      };

      if (deterministicAssessment.tier === 'low') {
        const skippedState: AerialVisualVerificationState = {
          status: 'skipped',
          result: null,
          skippedReason: 'low_confidence',
          cached: false,
          reverified: false,
          vetoedHigh: false,
          switchedFromTypology: null,
          switchedToTypology: null,
          proposedTypology: initialTypology
        };
        setVisualVerification(skippedState);
        emitAerialEvent(
          'aerial_visual_verified',
          'Visual verify skipped (deterministic Low confidence)',
          {
            outline_id: primaryCandidate.id,
            deterministic_tier: deterministicAssessment.tier,
            deterministic_score: deterministicAssessment.score,
            visual_skipped: 'low_confidence'
          },
          activePrior
        );
        emitFinalConfidence(deterministicAssessment, skippedState);

        if (!preserveSeedReadyOnManual) {
          setSplitWing(false);
          setSeedReady(false);
          setWasAutoSeeded(false);
          setOverriddenAfterAutoSeed(false);
          setShowTypologyEditor(true);
          setShowNearbyOutlines(true);
        }
        return;
      }

      if (!preserveSeedReadyOnManual) {
        setSeedReady(false);
        setWasAutoSeeded(false);
      }

      setVisualVerification({
        status: 'verifying',
        result: null,
        skippedReason: null,
        cached: false,
        reverified: false,
        vetoedHigh: false,
        switchedFromTypology: null,
        switchedToTypology: null,
        proposedTypology: initialTypology
      });

      const status = await ensureLinzStatus();
      if (seq !== visualVerifySeqRef.current || controller.signal.aborted) return;

      const passResult = await runVisualVerificationPass({
        outlineId: primaryCandidate.id,
        ringsLatLng: primaryCandidate.ringsLatLng,
        areaM2: primaryCandidate.areaM2,
        deterministicAssessment,
        initialTypology,
        initialPitchDeg,
        initialSplitWing,
        templates: learningWorkspace.typologies,
        regionLinks: learningWorkspace.regionLinks,
        activeRegionId: activePrior?.region.id ?? null,
        hasBasemapsKey: Boolean(status?.hasBasemapsKey),
        allowTypologySwitch,
        shouldSplitWing: shouldRecommendSplitWing,
        seedPreviewProvider: (typ, sw) =>
          computeAerialSeedPreview({
            selectedCandidates: [primaryCandidate],
            primaryCandidateId: primaryCandidate.id,
            pitchDeg: initialPitchDeg,
            typology: typ,
            refinement: {
              ridgeOffsetM,
              splitWing: sw,
              ignoreVoids,
              customVoidsLatLng
            }
          }),
        signal: controller.signal
      });

      if (seq !== visualVerifySeqRef.current || controller.signal.aborted) return;

      setVisualVerification(passResult.visualState);
      if (!preserveSeedReadyOnManual) {
        autoSuggestedTypologyRef.current = passResult.finalTypology;
      }
      autoSuggestedTierRef.current = passResult.assessment.tier;

      const vRes = passResult.visualState.result;
      const switched = Boolean(
        passResult.visualState.switchedFromTypology &&
          passResult.visualState.switchedToTypology &&
          passResult.visualState.switchedFromTypology !== passResult.visualState.switchedToTypology
      );

      if (passResult.visualState.status === 'verified' && vRes) {
        emitAerialEvent(
          'aerial_visual_verified',
          `Visual verify ${passResult.visualState.vetoedHigh ? 'vetoed High' : vRes.agreesWithProposal ? 'agreed' : 'graded'}: ${vRes.preferredFamily} (scale ${(vRes.outlineFit * 100).toFixed(0)}%, type ${(vRes.structureFit * 100).toFixed(0)}%)`,
          {
            outline_id: primaryCandidate.id,
            deterministic_tier: deterministicAssessment.tier,
            deterministic_score: deterministicAssessment.score,
            final_tier: passResult.assessment.tier,
            final_score: passResult.assessment.score,
            typology: passResult.finalTypology,
            visual_overall: vRes.overall,
            visual_outline_fit: vRes.outlineFit,
            visual_structure_fit: vRes.structureFit,
            visual_preferred_family: vRes.preferredFamily,
            visual_agrees: vRes.agreesWithProposal,
            visual_veto_high: passResult.visualState.vetoedHigh,
            visual_reason: vRes.reason,
            visual_typology_switched: switched,
            visual_switched_from: passResult.visualState.switchedFromTypology,
            visual_switched_to: passResult.visualState.switchedToTypology,
            visual_reverified: passResult.visualState.reverified,
            visual_cached: passResult.visualState.cached,
            visual_skipped: null
          },
          activePrior
        );
      } else {
        emitAerialEvent(
          'aerial_visual_verified',
          `Visual verify skipped (${passResult.visualState.skippedReason || 'unavailable'})`,
          {
            outline_id: primaryCandidate.id,
            deterministic_tier: deterministicAssessment.tier,
            deterministic_score: deterministicAssessment.score,
            visual_skipped: passResult.visualState.skippedReason || 'unavailable'
          },
          activePrior
        );
      }

      emitFinalConfidence(passResult.assessment, passResult.visualState);

      if (preserveSeedReadyOnManual) {
        return;
      }

      if (passResult.assessment.tier === 'high') {
        setTypology(passResult.finalTypology);
        setPitchDeg(passResult.finalPitchDeg);
        setSplitWing(passResult.finalSplitWing);
        setSeedReady(true);
        setWasAutoSeeded(true);
        setOverriddenAfterAutoSeed(false);
        setShowTypologyEditor(false);
        setShowNearbyOutlines(false);

        emitAerialEvent(
          'aerial_auto_seeded',
          `Auto-seeded ${passResult.finalTypology} (${passResult.finalPitchDeg}°) at High confidence`,
          {
            confidence_tier: passResult.assessment.tier,
            confidence_score: passResult.assessment.score,
            typology: passResult.finalTypology,
            typology_auto: passResult.finalTypology,
            typology_changed_from_auto: switched,
            pitch_deg: passResult.finalPitchDeg,
            split_wing: passResult.finalSplitWing,
            footprint_class: passResult.assessment.footprintClass,
            outline_id: primaryCandidate.id,
            visual_overall: vRes?.overall ?? null,
            visual_veto_high: false
          },
          activePrior
        );
        emitAerialEvent(
          'aerial_typology_chosen',
          `Auto typology: ${passResult.finalTypology} @ ${passResult.finalPitchDeg}°`,
          {
            typology: passResult.finalTypology,
            typology_auto: passResult.finalTypology,
            typology_changed_from_auto: switched,
            pitch_deg: passResult.finalPitchDeg,
            chosen_by: 'auto',
            confidence_tier: passResult.assessment.tier,
            confidence_score: passResult.assessment.score,
            footprint_class: passResult.assessment.footprintClass,
            split_wing: passResult.finalSplitWing
          },
          activePrior
        );
      } else {
        setTypology(passResult.finalTypology);
        setPitchDeg(passResult.finalPitchDeg);
        setSplitWing(passResult.finalSplitWing);
        setSeedReady(false);
        setWasAutoSeeded(false);
        setOverriddenAfterAutoSeed(false);
        setShowTypologyEditor(true);
        setShowNearbyOutlines(false);
      }
    },
    [
      customVoidsLatLng,
      emitAerialEvent,
      ensureLinzStatus,
      ignoreVoids,
      learningWorkspace.regionLinks,
      learningWorkspace.typologies,
      ridgeOffsetM
    ]
  );

  const fetchOutlinesAt = useCallback(
    async (
      lat: number,
      lng: number,
      requestedRadiusM?: number,
      addressOverride?: string
    ) => {
      setIsLoadingOutlines(true);
      setOutlinesReason(null);
      lastQueriedPinRef.current = { lat, lng };
      const activePrior = resolveActiveRegionForJob({
        address: addressOverride || resolvedAddress || searchQuery || project?.siteAddress,
        point: { lat, lng },
        regions: learningWorkspace.regions,
        profiles: learningWorkspace.profiles
      });
      try {
        const queryRadius = async (radius: number) => {
          const res = await fetch(
            `/api/linz/outlines?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}&radiusM=${radius}`
          );
          return (await res.json()) as {
            available: boolean;
            reason?: string;
            outlines?: LinzOutlineFeature[];
          };
        };

        let radiusUsed = requestedRadiusM ?? 50;
        let data = await queryRadius(radiusUsed);
        let outlines = data.outlines || [];

        // Tight-radius-first policy: expand 50m -> 95m only if tight box returns empty
        if (requestedRadiusM === undefined && data.available && outlines.length === 0) {
          radiusUsed = 95;
          data = await queryRadius(95);
          outlines = data.outlines || [];
        }

        setActiveSearchRadiusM(radiusUsed);
        setOutlinesAvailable(Boolean(data.available));
        setOutlinesReason(data.reason || null);
        setRawOutlines(outlines);

        if (outlines.length > 0) {
          const classified = classifyOutlineCandidates(
            outlines,
            { lat, lng },
            { maxCandidates: 5, activeProfile: activePrior?.profile ?? null }
          );
          const resolved = resolvePrimaryOutlineSelection(classified);
          const assessment = assessAerialIntakeConfidence({
            candidates: classified,
            primaryCandidate: resolved.primaryCandidate,
            resolvedPrior: activePrior,
            templates: learningWorkspace.typologies,
            regionLinks: learningWorkspace.regionLinks
          });

          autoSuggestedTypologyRef.current = assessment.recommendedTypology;
          autoSuggestedTierRef.current = assessment.tier;

          if (resolved.primaryCandidate) {
            setPrimaryId(resolved.primaryCandidate.id);
            setIncludedIds(new Set(resolved.includedIds));
            emitAerialEvent(
              'aerial_primary_selected',
              `Primary LINZ outline #${resolved.primaryCandidate.rank} (${resolved.primaryCandidate.areaM2.toFixed(1)} m²)`,
              {
                outline_id: resolved.primaryCandidate.id,
                rank: resolved.primaryCandidate.rank,
                footprint_m2: resolved.primaryCandidate.areaM2,
                footprint_class: assessment.footprintClass,
                primary_role: resolved.primaryCandidate.role,
                primary_structural_role:
                  resolved.primaryCandidate.areaM2 >= 55 ? 'main' : 'secondary',
                search_radius_m: radiusUsed,
                total_candidates: classified.length,
                confidence_tier: assessment.tier,
                confidence_score: assessment.score,
                selection_mode:
                  assessment.tier === 'high'
                    ? 'auto_high'
                    : assessment.tier === 'medium'
                    ? 'auto_medium'
                    : 'needs_confirm_low'
              },
              activePrior
            );

            const initialTyp =
              assessment.recommendedTypology ??
              (assessment.footprintClass === 'complex' ? 'envelope_only' : 'hipped');
            const initialPitch = assessment.recommendedPitchDeg ?? DEFAULT_ASSUMED_PITCH_DEG;
            const initialSplit = shouldRecommendSplitWing(assessment.footprintClass, initialTyp);

            if (hasExplicitStyleOverrideRef.current) {
              setSeedReady(true);
            } else {
              void executeVisualHypothesisPipeline({
                primaryCandidate: resolved.primaryCandidate,
                totalCandidates: classified.length,
                deterministicAssessment: assessment,
                initialTypology: initialTyp,
                initialPitchDeg: initialPitch,
                initialSplitWing: initialSplit,
                activePrior,
                allowTypologySwitch: true,
                preserveSeedReadyOnManual: false
              });
            }
          }
        } else {
          autoSuggestedTypologyRef.current = null;
          autoSuggestedTierRef.current = null;
          visualVerifyAbortRef.current?.abort();
          setVisualVerification({
            status: 'idle',
            result: null,
            skippedReason: null,
            cached: false,
            reverified: false,
            vetoedHigh: false,
            switchedFromTypology: null,
            switchedToTypology: null,
            proposedTypology: null
          });
          setPrimaryId(null);
          setIncludedIds(new Set());
          setSeedReady(false);
          setWasAutoSeeded(false);
        }
      } catch {
        setOutlinesAvailable(false);
        setOutlinesReason('network_error');
        setRawOutlines([]);
      } finally {
        setIsLoadingOutlines(false);
      }
    },
    [
      emitAerialEvent,
      executeVisualHypothesisPipeline,
      learningWorkspace.profiles,
      learningWorkspace.regionLinks,
      learningWorkspace.regions,
      learningWorkspace.typologies,
      project?.siteAddress,
      resolvedAddress,
      searchQuery
    ]
  );

  const selectGeocodeMatch = useCallback(
    (
      match: LinzGeocodeResult,
      options?: { queryText?: string; persistCache?: boolean; isCacheHit?: boolean }
    ) => {
      const nextCoord = { lat: match.lat, lng: match.lng };
      locatedAtMsRef.current = Date.now();
      hasExplicitStyleOverrideRef.current = false;
      autoSuggestedTypologyRef.current = null;
      autoSuggestedTierRef.current = null;
      setWasAutoSeeded(false);
      setOverriddenAfterAutoSeed(false);
      setSeedReady(false);
      setCenter(nextCoord);
      setPin(nextCoord);
      setZoom(19);
      setCameraSyncTick((t) => t + 1);
      setResolvedAddress(match.label);
      setGeocodeResults([]);
      setTileErrors(new Set());
      setLocateSourceLabel(
        options?.isCacheHit
          ? 'Cached project pin'
          : match.source === 'google_geocode'
          ? 'Google Maps Geocode'
          : match.source === 'linz_address'
          ? 'LINZ Address'
          : 'NZ Geocode'
      );

      if (options?.persistCache !== false && onCacheProjectGeocode) {
        onCacheProjectGeocode({
          lat: match.lat,
          lng: match.lng,
          formattedAddress: match.label,
          sourceAddressQuery: (options?.queryText || match.label).trim(),
          placeId: match.placeId || undefined,
          granularity: match.granularity || undefined,
          source: match.source,
          cachedAt: new Date().toISOString()
        });
      }

      const priorAtLocate = resolveActiveRegionForJob({
        address: match.label || project?.siteAddress,
        point: nextCoord,
        regions: learningWorkspace.regions,
        profiles: learningWorkspace.profiles
      });

      emitAerialEvent(
        'aerial_located',
        `Aerial located: ${match.label}`,
        {
          address: match.label,
          lat: match.lat,
          lng: match.lng,
          source: options?.isCacheHit ? 'project_cache' : match.source,
          place_id: match.placeId ?? null,
          granularity: match.granularity ?? null
        },
        priorAtLocate
      );

      void fetchOutlinesAt(nextCoord.lat, nextCoord.lng, undefined, match.label);
    },
    [
      emitAerialEvent,
      fetchOutlinesAt,
      learningWorkspace.profiles,
      learningWorkspace.regions,
      onCacheProjectGeocode,
      project?.siteAddress
    ]
  );

  const runGeocodeLookup = useCallback(
    async (queryText: string, autoPickFirst = true) => {
      const q = queryText.trim();
      if (q.length < 2) {
        setGeocodeError('Enter a NZ street address or suburb to locate.');
        return;
      }
      setIsSearching(true);
      setGeocodeError(null);
      try {
        let results: LinzGeocodeResult[] = [];

        // 1. Prefer Google Maps Platform Geocoding API v4 (proxied server-side)
        if (GOOGLE_MAPS_API_KEY && !gmpQuotaExceeded) {
          try {
            const gRes = await fetch(
              `/api/google/geocode?address=${encodeURIComponent(q)}`
            );
            const gData = (await gRes.json().catch(() => ({}))) as {
              quotaExceeded?: boolean;
              available?: boolean;
              results?: LinzGeocodeResult[];
            };
            if (gRes.status === 429 || gData.quotaExceeded) {
              (window as unknown as { __gmpQuotaExceeded?: boolean }).__gmpQuotaExceeded = true;
              window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
              setGmpQuotaExceeded(true);
            } else if (gRes.ok && Array.isArray(gData.results) && gData.results.length > 0) {
              results = gData.results;
            }
          } catch {
            // Fall through gracefully to LINZ / Nominatim NZ
          }
        }

        // 2. Fallback to LINZ / Nominatim NZ if Google geocode unavailable or returned empty
        if (results.length === 0) {
          const res = await fetch(`/api/linz/geocode?q=${encodeURIComponent(q)}`);
          const data = (await res.json()) as { results?: LinzGeocodeResult[] };
          results = data.results || [];
        }

        setGeocodeResults(results);
        if (results.length === 0) {
          setGeocodeError(
            'No matching NZ address found. Drag the pin or use Move Pin on the map.'
          );
        } else if (autoPickFirst) {
          selectGeocodeMatch(results[0], { queryText: q, persistCache: true });
        }
      } catch {
        setGeocodeError('Address lookup unavailable — drag the pin onto the roof instead.');
      } finally {
        setIsSearching(false);
      }
    },
    [gmpQuotaExceeded, selectGeocodeMatch]
  );

  // Load LINZ server status + initialize from project cache or geocode once
  useEffect(() => {
    if (!isOpen) {
      visualVerifyAbortRef.current?.abort();
      return;
    }

    let cancelled = false;
    const statusFetch = fetch('/api/linz/status')
      .then((r) => r.json() as Promise<LinzStatusResponse>)
      .then((data: LinzStatusResponse) => {
        linzStatusRef.current = data;
        if (!cancelled) setLinzStatus(data);
        return data;
      })
      .catch(() => {
        const fallbackStatus: LinzStatusResponse = {
          hasBasemapsKey: false,
          hasDataKey: false,
          hasGoogleMapsKey: Boolean(GOOGLE_MAPS_API_KEY),
          dataLayer: 101290,
          attribution: 'LINZ Data Service & LINZ Basemaps · CC BY 4.0'
        };
        linzStatusRef.current = fallbackStatus;
        if (!cancelled) setLinzStatus(fallbackStatus);
        return fallbackStatus;
      });
    linzStatusPromiseRef.current = statusFetch;

    setLearningWorkspace(loadAerialLearningWorkspace());
    const initialAddress = (project?.siteAddress || '').trim();
    const existingAerial = project?.roofPlanModel?.aerialMeasure;
    const hasExistingStyle = Boolean(existingAerial?.typology);
    hasExplicitStyleOverrideRef.current = hasExistingStyle;
    autoSuggestedTypologyRef.current = null;
    autoSuggestedTierRef.current = null;
    locatedAtMsRef.current = Date.now();
    setWasAutoSeeded(false);
    setOverriddenAfterAutoSeed(false);
    setSeedReady(hasExistingStyle);
    setShowTypologyEditor(false);
    setSearchQuery(initialAddress);
    setResolvedAddress(initialAddress);
    setWindZone(mapProjectWindZone(project?.windZone));
    setProfileFamily(mapProjectProfileToFamily(project?.profile));
    setPitchDeg(
      Number(existingAerial?.assumedPitchDeg) > 0
        ? Number(existingAerial.assumedPitchDeg)
        : DEFAULT_ASSUMED_PITCH_DEG
    );
    setTypology(existingAerial?.typology || 'hipped');
    setBasemapProvider(GOOGLE_MAPS_API_KEY && !gmpQuotaExceeded ? 'google' : 'linz');
    setShowNearbyOutlines(false);
    setShowAdvancedOverrides(false);
    setActionError(null);
    setGeocodeError(null);
    setGeocodeResults([]);
    setTraceDraft([]);
    setCustomTraceLatLng(null);
    setRidgeDraftStart(null);
    setRidgeHintLatLng(null);
    setVoidDraft([]);
    setCustomVoidsLatLng([]);
    setRidgeOffsetM(0);
    setSplitWing(false);
    setIgnoreVoids(false);
    setToolMode('select');

    const existingProvenance = existingAerial?.aerialProvenance;
    if (existingProvenance?.centerLatLng) {
      setCenter(existingProvenance.centerLatLng);
      setPin(existingProvenance.centerLatLng);
      setZoom(19);
      setCameraSyncTick((t) => t + 1);
      setLocateSourceLabel('Existing roof model');
      void fetchOutlinesAt(
        existingProvenance.centerLatLng.lat,
        existingProvenance.centerLatLng.lng,
        existingProvenance.searchRadiusM ?? undefined
      );
    } else if (isProjectGeocodeCacheFresh(project?.aerialGeocode, initialAddress, 30)) {
      const cached = project!.aerialGeocode!;
      selectGeocodeMatch(
        {
          label: cached.formattedAddress || initialAddress,
          lat: cached.lat,
          lng: cached.lng,
          source:
            cached.source === 'google_geocode' || cached.source === 'linz_address'
              ? cached.source
              : 'nominatim_nz',
          placeId: cached.placeId,
          granularity: cached.granularity
        },
        { queryText: initialAddress, persistCache: false, isCacheHit: true }
      );
    } else if (initialAddress) {
      void runGeocodeLookup(initialAddress, true);
    } else {
      setCenter(DEFAULT_NZ_CENTER);
      setPin(DEFAULT_NZ_CENTER);
      setCameraSyncTick((t) => t + 1);
      void fetchOutlinesAt(DEFAULT_NZ_CENTER.lat, DEFAULT_NZ_CENTER.lng);
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, project?.id]);

  // Measure viewport cleanly for exact WebMercator projection (LINZ fallback & PNG snapshot)
  useEffect(() => {
    if (!isOpen || !viewportRef.current) return;
    const el = viewportRef.current;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 120 && rect.height > 120) {
        setViewportSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isOpen]);

  // Ranked top-5 outline candidates (with optional regional profile bias)
  const classifiedCandidates = useMemo<ClassifiedOutlineCandidate[]>(
    () =>
      classifyOutlineCandidates(rawOutlines, pin, {
        maxCandidates: 5,
        activeProfile: resolvedPrior?.profile ?? null
      }),
    [rawOutlines, pin, resolvedPrior]
  );

  const selectedCandidates = useMemo(
    () => classifiedCandidates.filter((c) => includedIds.has(c.id)),
    [classifiedCandidates, includedIds]
  );

  const primaryCandidate = useMemo(
    () =>
      (primaryId && classifiedCandidates.find((c) => c.id === primaryId)) ||
      classifiedCandidates[0] ||
      null,
    [classifiedCandidates, primaryId]
  );

  const suggestedTypologies = useMemo<SuggestedTypologyOption[]>(() => {
    const rings =
      customTraceLatLng && customTraceLatLng.length >= 3
        ? [customTraceLatLng]
        : primaryCandidate?.ringsLatLng;
    return suggestTypologiesForSite({
      primaryRingsLatLng: rings,
      activeProfile: resolvedPrior?.profile ?? null,
      templates: learningWorkspace.typologies,
      regionLinks: learningWorkspace.regionLinks,
      limit: 3
    });
  }, [
    customTraceLatLng,
    learningWorkspace.regionLinks,
    learningWorkspace.typologies,
    primaryCandidate?.ringsLatLng,
    resolvedPrior?.profile
  ]);

  const deterministicConfidence = useMemo<AerialConfidenceAssessment | null>(() => {
    if (classifiedCandidates.length === 0) return null;
    return assessAerialIntakeConfidence({
      candidates: classifiedCandidates,
      primaryCandidate,
      resolvedPrior,
      templates: learningWorkspace.typologies,
      regionLinks: learningWorkspace.regionLinks,
      suggestedTypologies
    });
  }, [
    classifiedCandidates,
    learningWorkspace.regionLinks,
    learningWorkspace.typologies,
    primaryCandidate,
    resolvedPrior,
    suggestedTypologies
  ]);

  const confidenceAssessment = useMemo<AerialConfidenceAssessment | null>(() => {
    if (!deterministicConfidence) return null;
    if (visualVerification.status !== 'verified' || !visualVerification.result) {
      return deterministicConfidence;
    }
    return blendVisualIntoConfidence(deterministicConfidence, visualVerification.result, {
      switchedFromTypology: visualVerification.switchedFromTypology,
      finalTypology: visualVerification.switchedToTypology ?? typology
    });
  }, [deterministicConfidence, typology, visualVerification]);

  const secondaryCandidates = useMemo(
    () => classifiedCandidates.filter((c) => c.id !== primaryCandidate?.id),
    [classifiedCandidates, primaryCandidate?.id]
  );

  const attachedSecondaryCandidates = useMemo(
    () => secondaryCandidates.filter((c) => includedIds.has(c.id)),
    [includedIds, secondaryCandidates]
  );

  // Primary-only map display unless user explicitly enables Show nearby outlines
  const mapVisibleCandidates = useMemo(() => {
    if (showNearbyOutlines) return classifiedCandidates;
    return classifiedCandidates.filter((c) => includedIds.has(c.id));
  }, [classifiedCandidates, includedIds, showNearbyOutlines]);

  const customTraceAreaM2 = useMemo(() => {
    if (!customTraceLatLng || customTraceLatLng.length < 3) return 0;
    return computeLatLngRingsAreaM2([customTraceLatLng]);
  }, [customTraceLatLng]);

  const refinement = useMemo(
    () => ({
      ridgeOffsetM,
      splitWing,
      ignoreVoids,
      customVoidsLatLng
    }),
    [customVoidsLatLng, ignoreVoids, ridgeOffsetM, splitWing]
  );

  const hasCustomTraceReady = Boolean(customTraceLatLng && customTraceLatLng.length >= 3);
  const effectiveTypology: AerialTypologyTemplate =
    seedReady || hasCustomTraceReady ? typology : 'envelope_only';

  const seedPreview = useMemo(
    () =>
      computeAerialSeedPreview({
        selectedCandidates,
        primaryCandidateId: primaryId,
        customTraceLatLng,
        ridgeHintLatLng,
        pitchDeg,
        typology: effectiveTypology,
        refinement
      }),
    [
      customTraceLatLng,
      effectiveTypology,
      pitchDeg,
      primaryId,
      refinement,
      ridgeHintLatLng,
      selectedCandidates
    ]
  );

  const totalSelectedFootprintM2 = seedPreview.footprintAreaM2;

  const existingModelAreaM2 = useMemo(() => {
    const bomArea = Number(project?.roofPlanModel?.bom?.totalRoofAreaM2 || 0);
    if (bomArea > 0) return bomArea;
    if (project?.roofPlanModel?.planTriageImport && (project?.roofAreaM2 || 0) > 0) {
      return Number(project?.roofAreaM2 || 0);
    }
    return 0;
  }, [project]);

  const areaComparison = useMemo(() => {
    if (existingModelAreaM2 <= 0 || totalSelectedFootprintM2 <= 0) return null;
    return compareAerialVsPlanArea(totalSelectedFootprintM2, existingModelAreaM2, pitchDeg);
  }, [existingModelAreaM2, pitchDeg, totalSelectedFootprintM2]);

  // Canonical WebMercator (EPSG:3857) viewport shared identically with Gold Preview
  const viewport = useMemo(
    () =>
      computeWebMercatorViewport({
        center,
        zoom,
        width: viewportSize.width,
        height: viewportSize.height
      }),
    [center, viewportSize.height, viewportSize.width, zoom]
  );

  const latLngToViewportPx = viewport.latLngToViewportPx;
  const viewportPxToLatLng = viewport.viewportPxToLatLng;
  const mPerPx = viewport.mPerPx;
  const scaleBarMeters = zoom >= 20 ? 5 : zoom >= 18 ? 10 : zoom >= 16 ? 25 : 50;
  const scaleBarPx = Math.max(36, Math.round(scaleBarMeters / Math.max(0.01, mPerPx)));

  const handleGoogleCameraIdle = useCallback((nextCenter: LatLng, nextZoom: number) => {
    setCenter((prev) =>
      Math.abs(prev.lat - nextCenter.lat) > 1e-6 || Math.abs(prev.lng - nextCenter.lng) > 1e-6
        ? nextCenter
        : prev
    );
    if (Number.isFinite(nextZoom) && nextZoom >= 14 && nextZoom <= 22) {
      setZoom((prev) => (prev !== nextZoom ? nextZoom : prev));
    }
  }, []);

  const handlePinRepositioned = useCallback(
    (nextCoord: LatLng, shouldPanCenter = false) => {
      setPin(nextCoord);
      if (shouldPanCenter) {
        setCenter(nextCoord);
        setCameraSyncTick((t) => t + 1);
      }
      setLocateSourceLabel('Manual pin');
      if (onCacheProjectGeocode) {
        onCacheProjectGeocode({
          lat: nextCoord.lat,
          lng: nextCoord.lng,
          formattedAddress: resolvedAddress || project?.siteAddress || `${nextCoord.lat.toFixed(5)}, ${nextCoord.lng.toFixed(5)}`,
          sourceAddressQuery: (searchQuery || project?.siteAddress || '').trim(),
          source: 'pin_manual',
          cachedAt: new Date().toISOString()
        });
      }
      if (shouldRequeryOutlinesOnPinMove(lastQueriedPinRef.current, nextCoord, PIN_REQUERY_THRESHOLD_M)) {
        emitAerialEvent('aerial_located', 'Pin moved — re-querying LINZ outlines', {
          lat: nextCoord.lat,
          lng: nextCoord.lng,
          source: 'pin_manual'
        });
        void fetchOutlinesAt(nextCoord.lat, nextCoord.lng);
      }
    },
    [
      emitAerialEvent,
      fetchOutlinesAt,
      onCacheProjectGeocode,
      project?.siteAddress,
      resolvedAddress,
      searchQuery
    ]
  );

  const handleMapActionAtCoord = useCallback(
    (clickedCoord: LatLng) => {
      if (toolMode === 'pin') {
        setToolMode('select');
        handlePinRepositioned(clickedCoord);
        return;
      }
      if (toolMode === 'trace') {
        setTraceDraft((prev) => [...prev, clickedCoord]);
        return;
      }
      if (toolMode === 'void') {
        setVoidDraft((prev) => [...prev, clickedCoord]);
        return;
      }
      if (toolMode === 'ridge') {
        if (!ridgeDraftStart) {
          setRidgeDraftStart(clickedCoord);
        } else {
          setRidgeHintLatLng({ from: ridgeDraftStart, to: clickedCoord });
          setRidgeDraftStart(null);
          setToolMode('select');
          if (wasAutoSeeded) setOverriddenAfterAutoSeed(true);
          emitAerialEvent('aerial_outline_overridden', 'Applied aerial ridge hint override', {
            override_kind: 'ridge_hint',
            confidence_tier: confidenceAssessment?.tier ?? null
          });
        }
      }
    },
    [confidenceAssessment?.tier, emitAerialEvent, handlePinRepositioned, ridgeDraftStart, toolMode, wasAutoSeeded]
  );

  // LINZ Canvas pointer handlers (fallback when Google Maps not active)
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    dragStateRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      startWorldX: viewport.centerWorldPx.x,
      startWorldY: viewport.centerWorldPx.y
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || !drag.active) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.hypot(dx, dy) > 4) {
      drag.moved = true;
    }
    if (drag.moved && toolMode === 'select') {
      const nextCenter = worldPxToLatLng(
        drag.startWorldX - dx,
        drag.startWorldY - dy,
        zoom
      );
      setCenter(nextCenter);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    dragStateRef.current = null;
    if (!drag || drag.moved || !viewportRef.current) return;

    const rect = viewportRef.current.getBoundingClientRect();
    const vx = e.clientX - rect.left;
    const vy = e.clientY - rect.top;
    const clickedCoord = viewportPxToLatLng(vx, vy);
    handleMapActionAtCoord(clickedCoord);
  };

  const finishCustomTrace = () => {
    if (traceDraft.length < 3) return;
    setCustomTraceLatLng(traceDraft);
    setTraceDraft([]);
    setToolMode('select');
    setSeedReady(true);
    if (wasAutoSeeded) setOverriddenAfterAutoSeed(true);
    const c = computeLatLngCentroid(traceDraft);
    setPin(c);
    emitAerialEvent('aerial_outline_overridden', 'Finished custom aerial trace override', {
      override_kind: 'manual_trace',
      corners: traceDraft.length,
      confidence_tier: confidenceAssessment?.tier ?? null
    });
  };

  const finishVoidDraft = () => {
    if (voidDraft.length < 3) return;
    setCustomVoidsLatLng((prev) => [...prev, voidDraft]);
    setIgnoreVoids(false);
    setVoidDraft([]);
    setToolMode('select');
    if (wasAutoSeeded) setOverriddenAfterAutoSeed(true);
    emitAerialEvent('aerial_outline_overridden', 'Added custom courtyard void', {
      override_kind: 'custom_void',
      corners: voidDraft.length,
      confidence_tier: confidenceAssessment?.tier ?? null
    });
  };

  const toggleCandidateIncluded = (id: string) => {
    setCustomTraceLatLng(null);
    if (wasAutoSeeded) setOverriddenAfterAutoSeed(true);
    const willInclude = !includedIds.has(id);
    setIncludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        if (primaryId === id) {
          const remaining = Array.from(next);
          setPrimaryId(remaining[0] || null);
        }
      } else {
        next.add(id);
        if (!primaryId) setPrimaryId(id);
      }
      return next;
    });
    emitAerialEvent(
      'aerial_outline_overridden',
      willInclude ? `Attached secondary LINZ outline ${id}` : `Detached LINZ outline ${id}`,
      {
        override_kind: 'attach_secondary',
        outline_id: id,
        included: willInclude,
        confidence_tier: confidenceAssessment?.tier ?? null
      }
    );
  };

  const setCandidateAsPrimary = (id: string) => {
    setCustomTraceLatLng(null);
    setPrimaryId(id);
    setIncludedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    if (wasAutoSeeded) setOverriddenAfterAutoSeed(true);
    const chosen = classifiedCandidates.find((c) => c.id === id);
    emitAerialEvent('aerial_outline_overridden', `Switched primary LINZ outline to ${id}`, {
      override_kind: 'make_primary',
      outline_id: id,
      rank: chosen?.rank ?? null,
      confidence_tier: confidenceAssessment?.tier ?? null
    });

    if (chosen) {
      const nextDet = assessAerialIntakeConfidence({
        candidates: classifiedCandidates,
        primaryCandidate: chosen,
        resolvedPrior,
        templates: learningWorkspace.typologies,
        regionLinks: learningWorkspace.regionLinks
      });
      const initialTyp = nextDet.recommendedTypology ?? typology;
      const initialPitch = nextDet.recommendedPitchDeg ?? pitchDeg;
      const initialSplit = shouldRecommendSplitWing(nextDet.footprintClass, initialTyp);
      void executeVisualHypothesisPipeline({
        primaryCandidate: chosen,
        totalCandidates: classifiedCandidates.length,
        deterministicAssessment: nextDet,
        initialTypology: initialTyp,
        initialPitchDeg: initialPitch,
        initialSplitWing: initialSplit,
        activePrior: resolvedPrior,
        allowTypologySwitch: !hasExplicitStyleOverrideRef.current,
        preserveSeedReadyOnManual: hasExplicitStyleOverrideRef.current
      });
    }
  };

  const applyUserTypologySelection = (
    nextTypology: AerialTypologyTemplate,
    nextPitchDeg?: number,
    eventTitle?: string
  ) => {
    const fpClass = confidenceAssessment?.footprintClass ?? 'rect';
    const nextSplit = shouldRecommendSplitWing(fpClass, nextTypology);
    const resolvedPitch = nextPitchDeg ?? pitchDeg;
    const autoTyp = autoSuggestedTypologyRef.current;
    const changedFromAuto = Boolean(autoTyp && nextTypology !== autoTyp);

    hasExplicitStyleOverrideRef.current = true;
    if (wasAutoSeeded) setOverriddenAfterAutoSeed(true);
    setTypology(nextTypology);
    if (nextPitchDeg !== undefined) setPitchDeg(nextPitchDeg);
    setSplitWing(nextSplit);

    emitAerialEvent(
      'aerial_typology_chosen',
      eventTitle || `Changed typology to ${nextTypology} (${resolvedPitch}°)`,
      {
        typology: nextTypology,
        typology_auto: autoTyp,
        typology_changed_from_auto: changedFromAuto,
        pitch_deg: resolvedPitch,
        chosen_by: 'user',
        confidence_tier: confidenceAssessment?.tier ?? autoSuggestedTierRef.current ?? null,
        confidence_score: confidenceAssessment?.score ?? null,
        footprint_class: fpClass,
        split_wing: nextSplit
      }
    );

    if (primaryCandidate && deterministicConfidence) {
      void executeVisualHypothesisPipeline({
        primaryCandidate,
        totalCandidates: classifiedCandidates.length,
        deterministicAssessment: deterministicConfidence,
        initialTypology: nextTypology,
        initialPitchDeg: resolvedPitch,
        initialSplitWing: nextSplit,
        activePrior: resolvedPrior,
        allowTypologySwitch: false,
        preserveSeedReadyOnManual: true
      });
    }
  };

  const handleConfirmReviewBuild = (
    typologyOverride?: AerialTypologyTemplate,
    pitchOverride?: number
  ) => {
    const pickedTypology = typologyOverride ?? typology;
    const pickedPitch = pitchOverride ?? pitchDeg;
    const fpClass = confidenceAssessment?.footprintClass ?? 'rect';
    const nextSplit = shouldRecommendSplitWing(fpClass, pickedTypology);
    const autoTyp = autoSuggestedTypologyRef.current;
    const changedFromAuto = Boolean(autoTyp && pickedTypology !== autoTyp);

    if (typologyOverride) setTypology(typologyOverride);
    if (pitchOverride !== undefined) setPitchDeg(pitchOverride);
    setSplitWing(nextSplit);
    hasExplicitStyleOverrideRef.current = true;
    setSeedReady(true);
    emitAerialEvent('aerial_typology_chosen', `Confirmed typology: ${pickedTypology} @ ${pickedPitch}°`, {
      typology: pickedTypology,
      typology_auto: autoTyp,
      typology_changed_from_auto: changedFromAuto,
      pitch_deg: pickedPitch,
      chosen_by: 'user',
      confidence_tier: confidenceAssessment?.tier ?? 'medium',
      confidence_score: confidenceAssessment?.score ?? null,
      footprint_class: fpClass,
      split_wing: nextSplit
    });

    if (
      primaryCandidate &&
      deterministicConfidence &&
      visualVerification.proposedTypology !== pickedTypology
    ) {
      void executeVisualHypothesisPipeline({
        primaryCandidate,
        totalCandidates: classifiedCandidates.length,
        deterministicAssessment: deterministicConfidence,
        initialTypology: pickedTypology,
        initialPitchDeg: pickedPitch,
        initialSplitWing: nextSplit,
        activePrior: resolvedPrior,
        allowTypologySwitch: false,
        preserveSeedReadyOnManual: true
      });
    }
  };

  const handleUsePrimaryOnly = () => {
    const best = primaryCandidate || classifiedCandidates[0];
    if (!best) return;
    setCustomTraceLatLng(null);
    setPrimaryId(best.id);
    setIncludedIds(new Set([best.id]));
  };

  const handleResetToTypologySeed = () => {
    setRidgeOffsetM(0);
    setSplitWing(false);
    setIgnoreVoids(false);
    setRidgeHintLatLng(null);
    setRidgeDraftStart(null);
    setCustomVoidsLatLng([]);
    setVoidDraft([]);
    setToolMode('select');
  };

  const renderSnapshotPngBlob = async (): Promise<Blob | null> => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(640, Math.round(viewportSize.width));
    canvas.height = Math.max(420, Math.round(viewportSize.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (linzStatus?.hasBasemapsKey) {
      await Promise.all(
        viewport.tiles.map(
          (t) =>
            new Promise<void>((resolve) => {
              const img = new Image();
              img.onload = () => {
                ctx.drawImage(img, t.left, t.top, 256, 256);
                resolve();
              };
              img.onerror = () => resolve();
              img.src = `/api/linz/tiles/${zoom}/${t.x}/${t.y}`;
            })
        )
      );
    }

    const drawLatLngRing = (ring: LatLng[], stroke: string, fill: string) => {
      if (ring.length < 3) return;
      ctx.beginPath();
      ring.forEach((pt, idx) => {
        const px = latLngToViewportPx(pt);
        if (idx === 0) ctx.moveTo(px.x, px.y);
        else ctx.lineTo(px.x, px.y);
      });
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    };

    if (customTraceLatLng && customTraceLatLng.length >= 3) {
      drawLatLngRing(customTraceLatLng, '#38bdf8', 'rgba(56, 189, 248, 0.22)');
    } else {
      selectedCandidates.forEach((cand) => {
        const isPrimary = cand.id === primaryId;
        drawLatLngRing(
          cand.ringsLatLng[0],
          isPrimary ? '#38bdf8' : '#34d399',
          isPrimary ? 'rgba(56, 189, 248, 0.22)' : 'rgba(52, 211, 153, 0.18)'
        );
      });
    }

    seedPreview.segments.forEach((seg) => {
      const a = latLngToViewportPx(seg.from);
      const b = latLngToViewportPx(seg.to);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineWidth = seg.type === 'ridge' ? 3 : 2;
      ctx.strokeStyle =
        seg.type === 'ridge'
          ? '#fbbf24'
          : seg.type === 'valley'
          ? '#a78bfa'
          : '#38bdf8';
      ctx.stroke();
    });

    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fillRect(12, canvas.height - 40, canvas.width - 24, 28);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(
      `${resolvedAddress || `${center.lat.toFixed(5)}, ${center.lng.toFixed(5)}`} | Footprint ${seedPreview.footprintAreaM2.toFixed(1)} m2 | Pitched ${seedPreview.pitchedSurfaceAreaM2.toFixed(1)} m2 @ ${pitchDeg} deg (assumed) | LINZ CC BY 4.0`,
      22,
      canvas.height - 22
    );

    return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
  };

  const handleSeedModel = async (runTakeoff: boolean) => {
    setActionError(null);
    const hasTrace = Boolean(customTraceLatLng && customTraceLatLng.length >= 3);
    if (!hasTrace && selectedCandidates.length === 0) {
      setActionError(
        'Confirm a LINZ building outline or draw a roof footprint before importing.'
      );
      return;
    }

    setIsSeeding(true);
    try {
      const intent = buildAerialEnvelopeIntent({
        selectedCandidates,
        primaryCandidateId: primaryId,
        customTraceLatLng,
        ridgeHintLatLng,
        centerLatLng: pin,
        address: resolvedAddress || project?.siteAddress || undefined,
        pitchDeg,
        typology,
        windZone,
        profileFamily,
        ventedRidge,
        searchRadiusM: activeSearchRadiusM,
        refinement,
        imageryAttribution:
          linzStatus?.attribution || 'LINZ Data Service & LINZ Basemaps · CC BY 4.0'
      });

      const imported = importEnvelopeIntent(intent);

      let driveSnapshotFileId: string | undefined;
      let driveSnapshotLink: string | undefined;
      let driveGeoJsonFileId: string | undefined;
      let driveWarning: string | undefined;

      if (saveToDrive && project?.driveFolderId && getGoogleDriveAccessToken()) {
        try {
          const safeSlug = (project.title || project.siteAddress || 'roof')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .slice(0, 32);

          const pngBlob = await renderSnapshotPngBlob();
          if (pngBlob) {
            const pngFile = new File([pngBlob], `${safeSlug}-linz-aerial.png`, {
              type: 'image/png'
            });
            const uploadedPng = await uploadJobFile(project.driveFolderId, pngFile);
            driveSnapshotFileId = uploadedPng.id;
            driveSnapshotLink = uploadedPng.webViewLink;
          }

          const geoJsonFeatureCollection = {
            type: 'FeatureCollection',
            metadata: intent.aerialProvenance,
            features: hasTrace
              ? [
                  {
                    type: 'Feature',
                    properties: { role: 'manual_trace', areaM2: totalSelectedFootprintM2 },
                    geometry: {
                      type: 'Polygon',
                      coordinates: [
                        [...(customTraceLatLng || []), (customTraceLatLng || [])[0]].map((p) => [
                          p.lng,
                          p.lat
                        ])
                      ]
                    }
                  }
                ]
              : selectedCandidates.map((c) => ({
                  type: 'Feature',
                  properties: {
                    id: c.id,
                    role: c.id === primaryId ? 'primary_main' : c.role,
                    areaM2: c.areaM2,
                    captureFrom: c.captureFrom,
                    captureTo: c.captureTo
                  },
                  geometry: {
                    type: 'Polygon',
                    coordinates: c.ringsLatLng.map((r) =>
                      [...r, r[0]].map((p) => [p.lng, p.lat])
                    )
                  }
                }))
          };

          const jsonFile = new File(
            [JSON.stringify(geoJsonFeatureCollection, null, 2)],
            `${safeSlug}-linz-outlines.geojson`,
            { type: 'application/geo+json' }
          );
          const uploadedGeo = await uploadJobFile(project.driveFolderId, jsonFile);
          driveGeoJsonFileId = uploadedGeo.id;
        } catch (err) {
          driveWarning =
            err instanceof Error
              ? `Drive snapshot skipped: ${err.message}`
              : 'Drive snapshot could not be uploaded.';
        }
      }

      const elapsedLocateToImportMs =
        locatedAtMsRef.current !== null ? Math.max(0, Date.now() - locatedAtMsRef.current) : null;

      const autoTyp = autoSuggestedTypologyRef.current;
      const typologyChangedFromAuto = Boolean(autoTyp && typology !== autoTyp);

      onConfirmImport(imported, intent, {
        runTakeoff,
        typology,
        regionId: resolvedPrior?.region.id ?? null,
        regionName: resolvedPrior?.region.name ?? null,
        confidenceTier: confidenceAssessment?.tier,
        confidenceScore: confidenceAssessment?.score,
        footprintClass: confidenceAssessment?.footprintClass ?? 'rect',
        typologyAuto: autoTyp,
        typologyChangedFromAuto,
        autoSeeded: wasAutoSeeded,
        overriddenAfterAutoSeed,
        elapsedLocateToImportMs,
        driveSnapshotFileId,
        driveSnapshotLink,
        driveGeoJsonFileId,
        driveWarning
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to import aerial roof.');
    } finally {
      setIsSeeding(false);
    }
  };

  if (!isOpen) return null;

  const canUseTrace = Boolean(customTraceLatLng && customTraceLatLng.length >= 3);
  const needsReviewConfirmation = !canUseTrace && !seedReady && selectedCandidates.length > 0;
  const canSeed = (canUseTrace || (selectedCandidates.length > 0 && seedReady)) && !isSeeding;
  const hasRefinements =
    Math.abs(ridgeOffsetM) > 0.01 ||
    splitWing ||
    ignoreVoids ||
    Boolean(ridgeHintLatLng) ||
    customVoidsLatLng.length > 0;
  const googleMapsReady =
    Boolean(GOOGLE_MAPS_API_KEY) &&
    !gmpQuotaExceeded &&
    !googleMapsLoadError &&
    basemapProvider === 'google';

  const activeTypologyLabel =
    TYPOLOGY_OPTIONS.find((t) => t.id === typology)?.label || typology;

  const primaryCtaLabel = needsReviewConfirmation
    ? 'Build roof above first'
    : 'Import to ExactRoofing';

  return (
    <div
      className="fixed inset-0 z-[110] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Aerial Roof Intake"
    >
      <div className="w-full max-w-6xl max-h-[94dvh] bg-slate-900 border border-slate-700/90 rounded-xl shadow-2xl flex flex-col overflow-hidden text-slate-100">
        {/* Top Bar: Job Context & Explicit Locate Bar */}
        <header className="px-4 py-3 border-b border-slate-800 bg-slate-950/75 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center justify-between gap-3 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
                <Compass className="w-4 h-4 text-sky-400" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm flex-wrap">
                  <h2 className="font-semibold text-white truncate">
                    Aerial Roof Intake
                  </h2>
                  <span className="text-xs font-mono text-sky-400 whitespace-nowrap">
                    · LINZ 101290
                  </span>
                </div>
                <p className="text-xs text-slate-400 truncate">
                  {project
                    ? `${project.clientName} — ${project.siteAddress || project.title}`
                    : 'No job linked · Confirm right building footprint'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="Close Aerial Roof Intake"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runGeocodeLookup(searchQuery, true);
            }}
            className="flex items-center gap-2 flex-1 max-w-xl"
          >
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search NZ property address..."
                className="w-full pl-8 pr-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
              />
            </div>
            <button
              type="submit"
              disabled={isSearching}
              className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              {isSearching ? 'Locating...' : 'Locate'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="Close Aerial Roof Intake"
            >
              <X className="w-4 h-4" />
            </button>
          </form>
        </header>

        {/* Geocode Match Selector / Notice Strip */}
        {(geocodeResults.length > 1 || geocodeError) && (
          <div className="px-4 py-2 bg-slate-950/90 border-b border-slate-800 flex flex-wrap items-center gap-2 text-xs">
            {geocodeError && <span className="text-amber-300">{geocodeError}</span>}
            {geocodeResults.slice(0, 4).map((match, idx) => (
              <button
                key={`${match.lat}-${match.lng}-${idx}`}
                type="button"
                onClick={() =>
                  selectGeocodeMatch(match, { queryText: searchQuery, persistCache: true })
                }
                className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-left truncate max-w-sm cursor-pointer"
              >
                {match.label}
              </button>
            ))}
          </div>
        )}

        {/* Main Workspace Split */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
          {/* Left: Google Satellite / LINZ Basemap + Primary-Only LINZ Outline */}
          <div className="lg:col-span-8 flex flex-col min-h-[380px] lg:min-h-0 border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-950">
            {/* Compact Map Toolbar */}
            <div className="px-3 py-2 border-b border-slate-800 bg-slate-900/75 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setToolMode('select');
                    setRidgeDraftStart(null);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer border whitespace-nowrap ${
                    toolMode === 'select'
                      ? 'bg-sky-600/20 border-sky-500/60 text-sky-300'
                      : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Inspect</span>
                </button>
                <button
                  type="button"
                  onClick={() => setToolMode('pin')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer border whitespace-nowrap ${
                    toolMode === 'pin'
                      ? 'bg-amber-600/20 border-amber-500/60 text-amber-300'
                      : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Move Pin</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowNearbyOutlines((v) => !v)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer border whitespace-nowrap ${
                    showNearbyOutlines
                      ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-200'
                      : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>
                    {showNearbyOutlines
                      ? `Nearby outlines (${classifiedCandidates.length})`
                      : 'Show nearby outlines'}
                  </span>
                </button>

                {toolMode === 'trace' && traceDraft.length >= 3 && (
                  <button
                    type="button"
                    onClick={finishCustomTrace}
                    className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Finish Trace ({traceDraft.length} pts)</span>
                  </button>
                )}

                {toolMode === 'void' && voidDraft.length >= 3 && (
                  <button
                    type="button"
                    onClick={finishVoidDraft}
                    className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Finish Void ({voidDraft.length} pts)</span>
                  </button>
                )}

                {ridgeHintLatLng && (
                  <button
                    type="button"
                    onClick={() => setRidgeHintLatLng(null)}
                    className="px-2 py-1 rounded-md bg-slate-800 border border-slate-700 text-slate-300 hover:text-white text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear Ridge</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {canShowAlignmentQa && (
                  <button
                    type="button"
                    onClick={() => setShowAlignmentDebug((v) => !v)}
                    className={`px-2 py-1 rounded-md text-[11px] font-mono flex items-center gap-1 cursor-pointer border whitespace-nowrap ${
                      showAlignmentDebug
                        ? 'bg-violet-600/25 border-violet-400/70 text-violet-200 font-semibold'
                        : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white'
                    }`}
                    title="Toggle Alignment QA Debug Overlay (Pin, Vertex #0, Centroid, Area)"
                  >
                    <Bug className="w-3 h-3" />
                    <span>QA Debug</span>
                  </button>
                )}

                {GOOGLE_MAPS_API_KEY && !gmpQuotaExceeded && !googleMapsLoadError && linzStatus?.hasBasemapsKey && (
                  <div className="flex rounded-md overflow-hidden border border-slate-700 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setBasemapProvider('google')}
                      className={`px-2 py-1 cursor-pointer ${
                        basemapProvider === 'google'
                          ? 'bg-sky-600/30 text-sky-200 font-semibold'
                          : 'bg-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      Google
                    </button>
                    <button
                      type="button"
                      onClick={() => setBasemapProvider('linz')}
                      className={`px-2 py-1 cursor-pointer ${
                        basemapProvider === 'linz'
                          ? 'bg-sky-600/30 text-sky-200 font-semibold'
                          : 'bg-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      LINZ
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void fetchOutlinesAt(pin.lat, pin.lng)}
                  className="p-1.5 rounded-md bg-slate-800 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                  title="Reload tight-radius LINZ outlines at pin"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingOutlines ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom((z) => Math.max(15, z - 1));
                    setCameraSyncTick((t) => t + 1);
                  }}
                  className="p-1.5 rounded-md bg-slate-800 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                  aria-label="Zoom out"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-mono tabular-nums text-slate-300 px-1.5">
                  Z{zoom}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setZoom((z) => Math.min(21, z + 1));
                    setCameraSyncTick((t) => t + 1);
                  }}
                  className="p-1.5 rounded-md bg-slate-800 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                  aria-label="Zoom in"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Interactive Map Viewport (Google Maps Satellite Default or LINZ Fallback) */}
            <div
              ref={viewportRef}
              onPointerDown={googleMapsReady ? undefined : handlePointerDown}
              onPointerMove={googleMapsReady ? undefined : handlePointerMove}
              onPointerUp={googleMapsReady ? undefined : handlePointerUp}
              onWheel={
                googleMapsReady
                  ? undefined
                  : (e) => {
                      e.preventDefault();
                      if (e.deltaY < 0) setZoom((z) => Math.min(21, z + 1));
                      else setZoom((z) => Math.max(15, z - 1));
                    }
              }
              className={`relative flex-1 min-h-[340px] lg:min-h-[440px] overflow-hidden select-none bg-[#0b1220] ${
                !googleMapsReady && toolMode === 'select'
                  ? 'cursor-grab active:cursor-grabbing'
                  : !googleMapsReady
                  ? 'cursor-crosshair'
                  : ''
              }`}
            >
              {googleMapsReady ? (
                <APIProvider
                  apiKey={GOOGLE_MAPS_API_KEY}
                  region="NZ"
                  language="en"
                  libraries={['marker']}
                  onError={() => setGoogleMapsLoadError(true)}
                >
                  <GoogleMap
                    mapId="DEMO_MAP_ID"
                    defaultCenter={center}
                    defaultZoom={zoom}
                    mapTypeId="hybrid"
                    tilt={0}
                    gestureHandling="greedy"
                    streetViewControl={false}
                    mapTypeControl={false}
                    fullscreenControl={false}
                    internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                    style={{ width: '100%', height: '100%' }}
                    className="w-full h-full"
                    onZoomChanged={(ev) => {
                      const nextZ = Math.round(ev.detail.zoom);
                      if (Number.isFinite(nextZ) && nextZ >= 14 && nextZ <= 22) {
                        setZoom(nextZ);
                      }
                    }}
                    onClick={(ev) => {
                      if (toolMode === 'select' || !ev.detail.latLng) return;
                      handleMapActionAtCoord({
                        lat: ev.detail.latLng.lat,
                        lng: ev.detail.latLng.lng
                      });
                    }}
                  >
                    <GoogleMapCameraBridge
                      targetCenter={center}
                      targetZoom={zoom}
                      cameraSyncTick={cameraSyncTick}
                      onCameraIdle={handleGoogleCameraIdle}
                    />

                    {/* Property Pin (Draggable AdvancedMarker) */}
                    <AdvancedMarker
                      position={pin}
                      draggable={true}
                      title={resolvedAddress || 'Property Roof Pin (drag to adjust)'}
                      onDragEnd={(ev) => {
                        if (!ev.latLng) return;
                        handlePinRepositioned({
                          lat: ev.latLng.lat(),
                          lng: ev.latLng.lng()
                        });
                      }}
                    >
                      <Pin
                        background="#f59e0b"
                        borderColor="#78350f"
                        glyphColor="#ffffff"
                      />
                    </AdvancedMarker>

                    {/* LINZ Layer 101290 Building Polygons (Primary-only by default) */}
                    {mapVisibleCandidates.map((cand) => {
                      const isIncluded = includedIds.has(cand.id) && !canUseTrace;
                      const isPrimary = cand.id === primaryId && !canUseTrace;
                      const rawRings = ignoreVoids ? [cand.ringsLatLng[0]] : cand.ringsLatLng;
                      const ringsToRender = sanitizeWgs84RingsForRender(
                        rawRings,
                        `LinzModal.Google:${cand.id}`
                      );
                      if (ringsToRender.length === 0) return null;

                      return (
                        <Polygon
                          key={cand.id}
                          paths={ringsToRender}
                          strokeColor={
                            isPrimary ? '#38bdf8' : isIncluded ? '#34d399' : '#94a3b8'
                          }
                          strokeWeight={isPrimary ? 2.8 : isIncluded ? 2.2 : 1.5}
                          strokeOpacity={isIncluded ? 0.96 : 0.78}
                          fillColor={
                            isPrimary ? '#38bdf8' : isIncluded ? '#34d399' : '#0f172a'
                          }
                          fillOpacity={isPrimary ? 0.25 : isIncluded ? 0.19 : 0.16}
                          clickable={toolMode === 'select' && showNearbyOutlines}
                          onClick={() => {
                            if (toolMode !== 'select' || !showNearbyOutlines) return;
                            toggleCandidateIncluded(cand.id);
                          }}
                        />
                      );
                    })}

                    {/* Manual Trace Polygon Override */}
                    {customTraceLatLng && customTraceLatLng.length >= 3 && (
                      <Polygon
                        paths={[customTraceLatLng]}
                        strokeColor="#38bdf8"
                        strokeWeight={2.8}
                        strokeOpacity={0.96}
                        fillColor="#38bdf8"
                        fillOpacity={0.25}
                        clickable={false}
                      />
                    )}

                    {/* Custom Courtyard Voids */}
                    {customVoidsLatLng.map((voidRing, idx) => (
                      <Polygon
                        key={`gmp-void-${idx}`}
                        paths={[voidRing]}
                        strokeColor="#fb7185"
                        strokeWeight={2}
                        strokeOpacity={0.9}
                        fillColor="#f43f5e"
                        fillOpacity={0.24}
                        clickable={false}
                      />
                    ))}

                    {/* Gable / Apron Edge Highlights */}
                    {seedPreview.edges.map((edge, idx) => {
                      if (edge.type !== 'gable' && edge.type !== 'apron') return null;
                      return (
                        <Polyline
                          key={`gmp-edge-${idx}`}
                          path={[edge.from, edge.to]}
                          strokeColor={edge.type === 'gable' ? '#34d399' : '#f472b6'}
                          strokeWeight={3}
                          strokeOpacity={0.95}
                          clickable={false}
                        />
                      );
                    })}

                    {/* Deterministic Seed Roof Skeleton (Ridges / Hips / Valleys) */}
                    {seedPreview.segments.map((seg, idx) => (
                      <Polyline
                        key={`gmp-skel-${idx}`}
                        path={[seg.from, seg.to]}
                        strokeColor={
                          seg.type === 'ridge'
                            ? '#fbbf24'
                            : seg.type === 'valley'
                            ? '#a78bfa'
                            : '#38bdf8'
                        }
                        strokeWeight={seg.type === 'ridge' ? 3 : 2.1}
                        strokeOpacity={0.95}
                        clickable={false}
                      />
                    ))}

                    {/* In-progress Trace / Void / Ridge Drafts */}
                    {traceDraft.length >= 2 && (
                      <Polyline
                        path={traceDraft}
                        strokeColor="#34d399"
                        strokeWeight={2.5}
                        clickable={false}
                      />
                    )}
                    {voidDraft.length >= 2 && (
                      <Polyline
                        path={voidDraft}
                        strokeColor="#fb7185"
                        strokeWeight={2.2}
                        clickable={false}
                      />
                    )}
                    {ridgeHintLatLng && (
                      <Polyline
                        path={[ridgeHintLatLng.from, ridgeHintLatLng.to]}
                        strokeColor="#fbbf24"
                        strokeWeight={3}
                        clickable={false}
                      />
                    )}
                  </GoogleMap>
                </APIProvider>
              ) : (
                <>
                  {/* Calibrated Metric Grid Underlay */}
                  <div
                    className="absolute inset-0 pointer-events-none opacity-25"
                    style={{
                      backgroundImage:
                        'linear-gradient(to right, rgba(148,163,184,0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.22) 1px, transparent 1px)',
                      backgroundSize: `${Math.max(20, Math.round(5 / Math.max(0.01, mPerPx)))}px ${Math.max(
                        20,
                        Math.round(5 / Math.max(0.01, mPerPx))
                      )}px`
                    }}
                  />

                  {/* Live LINZ Basemaps Aerial Tiles (fallback when Google Maps not active) */}
                  {linzStatus?.hasBasemapsKey &&
                    viewport.tiles.map((tile) =>
                      tileErrors.has(tile.key) ? null : (
                        <img
                          key={tile.key}
                          src={`/api/linz/tiles/${zoom}/${tile.x}/${tile.y}`}
                          alt=""
                          draggable={false}
                          onError={() =>
                            setTileErrors((prev) => {
                              const next = new Set(prev);
                              next.add(tile.key);
                              return next;
                            })
                          }
                          style={{
                            position: 'absolute',
                            left: tile.left,
                            top: tile.top,
                            width: 256,
                            height: 256
                          }}
                          className="pointer-events-none select-none max-w-none"
                        />
                      )
                    )}

                  {/* SVG Vector Overlay */}
                  <svg
                    width={viewport.width}
                    height={viewport.height}
                    viewBox={`0 0 ${viewport.width} ${viewport.height}`}
                    className="absolute inset-0 pointer-events-none"
                  >
                    {mapVisibleCandidates.map((cand) => {
                      const isIncluded = includedIds.has(cand.id) && !canUseTrace;
                      const isPrimary = cand.id === primaryId && !canUseTrace;
                      const strokeColor = isPrimary
                        ? '#38bdf8'
                        : isIncluded
                        ? '#34d399'
                        : '#94a3b8';
                      const fillColor = isPrimary
                        ? 'rgba(56, 189, 248, 0.24)'
                        : isIncluded
                        ? 'rgba(52, 211, 153, 0.18)'
                        : 'rgba(15, 23, 42, 0.22)';

                      const rawRings = ignoreVoids ? [cand.ringsLatLng[0]] : cand.ringsLatLng;
                      const ringsToRender = sanitizeWgs84RingsForRender(
                        rawRings,
                        `LinzModal.Svg:${cand.id}`
                      );
                      if (ringsToRender.length === 0) return null;
                      const ringPath = ringsToRender
                        .map((ring) => {
                          const pts = ring.map(latLngToViewportPx);
                          return (
                            pts
                              .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
                              .join(' ') + ' Z'
                          );
                        })
                        .join(' ');

                      const labelPt = latLngToViewportPx(cand.centroid);

                      return (
                        <g key={cand.id} className="pointer-events-auto">
                          <path
                            d={ringPath}
                            fill={fillColor}
                            fillRule="evenodd"
                            stroke={strokeColor}
                            strokeWidth={isPrimary ? 2.6 : isIncluded ? 2.1 : 1.3}
                            strokeDasharray={isIncluded ? undefined : '4 3'}
                            className="cursor-pointer transition-opacity"
                            onClick={(ev) => {
                              if (toolMode !== 'select' || !showNearbyOutlines) return;
                              ev.stopPropagation();
                              toggleCandidateIncluded(cand.id);
                            }}
                          />
                          <g transform={`translate(${labelPt.x}, ${labelPt.y})`}>
                            <rect
                              x={-36}
                              y={-11}
                              width={72}
                              height={22}
                              rx={4}
                              fill="rgba(15, 23, 42, 0.88)"
                              stroke={strokeColor}
                              strokeWidth={1}
                            />
                            <text
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill="#f8fafc"
                              fontSize={10}
                              fontFamily="ui-monospace, monospace"
                              fontWeight={600}
                            >
                              #{cand.rank} · {cand.areaM2.toFixed(0)}m²
                            </text>
                          </g>
                        </g>
                      );
                    })}

                    {customTraceLatLng && customTraceLatLng.length >= 3 && (
                      <polygon
                        points={customTraceLatLng
                          .map((p) => {
                            const px = latLngToViewportPx(p);
                            return `${px.x.toFixed(1)},${px.y.toFixed(1)}`;
                          })
                          .join(' ')}
                        fill="rgba(56, 189, 248, 0.25)"
                        stroke="#38bdf8"
                        strokeWidth={2.8}
                      />
                    )}

                    {customVoidsLatLng.map((voidRing, vIdx) => (
                      <polygon
                        key={`custom-void-${vIdx}`}
                        points={voidRing
                          .map((p) => {
                            const px = latLngToViewportPx(p);
                            return `${px.x.toFixed(1)},${px.y.toFixed(1)}`;
                          })
                          .join(' ')}
                        fill="rgba(244, 63, 94, 0.22)"
                        stroke="#fb7185"
                        strokeWidth={2}
                        strokeDasharray="4 2"
                      />
                    ))}

                    {seedPreview.edges.map((edge, idx) => {
                      if (edge.type !== 'gable' && edge.type !== 'apron') return null;
                      const a = latLngToViewportPx(edge.from);
                      const b = latLngToViewportPx(edge.to);
                      return (
                        <line
                          key={`edge-cls-${idx}`}
                          x1={a.x}
                          y1={a.y}
                          x2={b.x}
                          y2={b.y}
                          stroke={edge.type === 'gable' ? '#34d399' : '#f472b6'}
                          strokeWidth={3}
                          strokeDasharray={edge.type === 'gable' ? '6 3' : undefined}
                        />
                      );
                    })}

                    {seedPreview.segments.map((seg, idx) => {
                      const a = latLngToViewportPx(seg.from);
                      const b = latLngToViewportPx(seg.to);
                      const stroke =
                        seg.type === 'ridge'
                          ? '#fbbf24'
                          : seg.type === 'valley'
                          ? '#a78bfa'
                          : '#38bdf8';
                      return (
                        <line
                          key={`skel-seg-${idx}`}
                          x1={a.x}
                          y1={a.y}
                          x2={b.x}
                          y2={b.y}
                          stroke={stroke}
                          strokeWidth={seg.type === 'ridge' ? 3 : 2.1}
                          strokeLinecap="round"
                        />
                      );
                    })}

                    {traceDraft.length > 0 && (
                      <g>
                        <polyline
                          points={traceDraft
                            .map((p) => {
                              const px = latLngToViewportPx(p);
                              return `${px.x.toFixed(1)},${px.y.toFixed(1)}`;
                            })
                            .join(' ')}
                          fill="none"
                          stroke="#34d399"
                          strokeWidth={2.5}
                          strokeDasharray="5 3"
                        />
                        {traceDraft.map((p, idx) => {
                          const px = latLngToViewportPx(p);
                          return (
                            <circle
                              key={idx}
                              cx={px.x}
                              cy={px.y}
                              r={4.5}
                              fill="#10b981"
                              stroke="#ffffff"
                              strokeWidth={1.5}
                            />
                          );
                        })}
                      </g>
                    )}

                    {voidDraft.length > 0 && (
                      <g>
                        <polyline
                          points={voidDraft
                            .map((p) => {
                              const px = latLngToViewportPx(p);
                              return `${px.x.toFixed(1)},${px.y.toFixed(1)}`;
                            })
                            .join(' ')}
                          fill="none"
                          stroke="#fb7185"
                          strokeWidth={2.2}
                          strokeDasharray="4 3"
                        />
                        {voidDraft.map((p, idx) => {
                          const px = latLngToViewportPx(p);
                          return (
                            <circle
                              key={idx}
                              cx={px.x}
                              cy={px.y}
                              r={4}
                              fill="#f43f5e"
                              stroke="#ffffff"
                              strokeWidth={1.5}
                            />
                          );
                        })}
                      </g>
                    )}

                    {ridgeHintLatLng && (
                      <line
                        x1={latLngToViewportPx(ridgeHintLatLng.from).x}
                        y1={latLngToViewportPx(ridgeHintLatLng.from).y}
                        x2={latLngToViewportPx(ridgeHintLatLng.to).x}
                        y2={latLngToViewportPx(ridgeHintLatLng.to).y}
                        stroke="#fbbf24"
                        strokeWidth={3}
                        strokeDasharray="3 3"
                      />
                    )}

                    {ridgeDraftStart && (
                      <circle
                        cx={latLngToViewportPx(ridgeDraftStart).x}
                        cy={latLngToViewportPx(ridgeDraftStart).y}
                        r={5}
                        fill="#fbbf24"
                        stroke="#0f172a"
                        strokeWidth={1.5}
                      />
                    )}

                    {(() => {
                      const pinPx = latLngToViewportPx(pin);
                      return (
                        <g transform={`translate(${pinPx.x}, ${pinPx.y})`}>
                          <circle r={12} fill="rgba(245, 158, 11, 0.18)" />
                          <circle r={5} fill="#f59e0b" stroke="#ffffff" strokeWidth={2} />
                        </g>
                      );
                    })()}

                    {showAlignmentDebug &&
                      (() => {
                        const pinPx = latLngToViewportPx(pin);
                        const safePrimary = primaryCandidate
                          ? sanitizeWgs84RingsForRender(primaryCandidate.ringsLatLng, 'ModalQA')
                          : [];
                        const v0 = safePrimary[0]?.[0] || null;
                        const v0Px = v0 ? latLngToViewportPx(v0) : null;
                        const cPx = primaryCandidate
                          ? latLngToViewportPx(primaryCandidate.centroid)
                          : null;
                        return (
                          <g className="pointer-events-none">
                            <line
                              x1={pinPx.x - 12}
                              y1={pinPx.y}
                              x2={pinPx.x + 12}
                              y2={pinPx.y}
                              stroke="#f59e0b"
                              strokeWidth={1.6}
                            />
                            <line
                              x1={pinPx.x}
                              y1={pinPx.y - 12}
                              x2={pinPx.x}
                              y2={pinPx.y + 12}
                              stroke="#f59e0b"
                              strokeWidth={1.6}
                            />
                            {cPx && (
                              <>
                                <line
                                  x1={cPx.x - 9}
                                  y1={cPx.y}
                                  x2={cPx.x + 9}
                                  y2={cPx.y}
                                  stroke="#38bdf8"
                                  strokeWidth={1.6}
                                />
                                <line
                                  x1={cPx.x}
                                  y1={cPx.y - 9}
                                  x2={cPx.x}
                                  y2={cPx.y + 9}
                                  stroke="#38bdf8"
                                  strokeWidth={1.6}
                                />
                              </>
                            )}
                            {v0Px && (
                              <g>
                                <circle
                                  cx={v0Px.x}
                                  cy={v0Px.y}
                                  r={5}
                                  fill="#a855f7"
                                  stroke="#ffffff"
                                  strokeWidth={1.5}
                                />
                                <text
                                  x={v0Px.x + 7}
                                  y={v0Px.y - 5}
                                  fill="#e9d5ff"
                                  fontSize={10}
                                  fontFamily="ui-monospace, monospace"
                                >
                                  V0
                                </text>
                              </g>
                            )}
                          </g>
                        );
                      })()}
                  </svg>
                </>
              )}

              {/* Alignment QA Debug Overlay Card (Admin/Dev toggle) */}
              {showAlignmentDebug && (
                <div className="absolute top-3 left-3 rounded-lg bg-slate-950/92 border border-violet-500/50 px-3 py-2 text-[11px] font-mono tabular-nums text-slate-200 space-y-0.5 shadow-lg pointer-events-none z-20">
                  <div className="text-violet-300 font-semibold">
                    Alignment QA ({googleMapsReady ? 'Google Satellite' : 'LINZ WebMercatorQuad'})
                  </div>
                  <div>
                    Pin: {pin.lat.toFixed(6)}, {pin.lng.toFixed(6)}
                  </div>
                  {primaryCandidate && (
                    <>
                      <div>
                        Centroid: {primaryCandidate.centroid.lat.toFixed(6)},{' '}
                        {primaryCandidate.centroid.lng.toFixed(6)}
                      </div>
                      {primaryCandidate.ringsLatLng[0]?.[0] && (
                        <div>
                          Vertex #0: {primaryCandidate.ringsLatLng[0][0].lat.toFixed(6)},{' '}
                          {primaryCandidate.ringsLatLng[0][0].lng.toFixed(6)}
                        </div>
                      )}
                      <div>
                        Computed: {primaryCandidate.areaM2.toFixed(1)} m²
                        {primaryCandidate.linzProvidedAreaM2
                          ? ` · LINZ Area: ${primaryCandidate.linzProvidedAreaM2.toFixed(1)} m²`
                          : ''}
                      </div>
                    </>
                  )}
                  <div className="text-slate-400">
                    Z{zoom} · {Math.round(viewport.width)}×{Math.round(viewport.height)}px ·{' '}
                    {viewport.mPerPx.toFixed(3)} m/px · CRS:{primaryCandidate?.sourceCrs || 'CRS:84'}
                  </div>
                  {confidenceAssessment && (
                    <div className="text-emerald-300">
                      Hypothesis: {confidenceAssessment.footprintClass} (
                      {confidenceAssessment.classConfidenceStrong ? 'strong' : 'ambig'}) ·{' '}
                      {confidenceAssessment.score}/100 {confidenceAssessment.tier} ·{' '}
                      {autoSuggestedTypologyRef.current || 'none'} → {typology} (
                      {seedPreview.planeCount}p)
                    </div>
                  )}
                  {visualVerification.status === 'verified' && visualVerification.result && (
                    <div
                      className={
                        visualVerification.vetoedHigh ? 'text-amber-300' : 'text-sky-300'
                      }
                    >
                      Visual: overall {visualVerification.result.overall.toFixed(2)} · scale{' '}
                      {visualVerification.result.outlineFit.toFixed(2)} · type{' '}
                      {visualVerification.result.structureFit.toFixed(2)} ·{' '}
                      {visualVerification.result.preferredFamily}
                      {visualVerification.result.agreesWithProposal ? ' (agrees)' : ' (mismatch)'}
                      {visualVerification.vetoedHigh ? ' · VETO HIGH' : ''}
                      {visualVerification.cached ? ' · cached' : ''}
                      {' · '}
                      {visualVerification.result.reason}
                    </div>
                  )}
                  {visualVerification.status === 'skipped' && (
                    <div className="text-slate-400">
                      Visual: skipped ({visualVerification.skippedReason})
                    </div>
                  )}
                </div>
              )}

              {/* Notice when LINZ Data key is missing */}
              {linzStatus && !linzStatus.hasDataKey && (
                <div className="absolute top-3 left-3 right-3 sm:right-auto sm:max-w-md bg-slate-900/92 border border-amber-500/40 rounded-lg px-3 py-2 text-xs text-slate-200 shadow-lg pointer-events-none">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-semibold text-amber-200">
                        LINZ Data key missing — manual trace active
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Configure <code className="font-mono text-slate-300">LINZ_DATA_API_KEY</code> on the server for LINZ Layer 101290 footprints, or trace directly.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Tool Helper Instruction */}
              {toolMode !== 'select' && (
                <div className="absolute top-3 right-3 bg-slate-900/95 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-200 shadow-md pointer-events-none">
                  {toolMode === 'pin' && 'Click on the property roof to move the pin'}
                  {toolMode === 'trace' &&
                    'Click roof corners around the perimeter, then Finish Trace'}
                  {toolMode === 'void' &&
                    'Click corners inside the roof for a courtyard void, then Finish Void'}
                  {toolMode === 'ridge' &&
                    (ridgeDraftStart
                      ? 'Click ridge end point'
                      : 'Click ridge start point across the roof')}
                </div>
              )}

              {/* Bottom Scale / Attribution Bar */}
              <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-end justify-between gap-2 pointer-events-none">
                <div className="bg-slate-950/88 border border-slate-700/80 rounded-md px-2.5 py-1.5 flex items-center gap-3 text-[11px] font-mono tabular-nums text-slate-200">
                  <div className="flex flex-col gap-0.5">
                    <span>{scaleBarMeters} m</span>
                    <div
                      style={{ width: scaleBarPx }}
                      className="h-1 border-b-2 border-l-2 border-r-2 border-sky-400"
                    />
                  </div>
                  <span className="text-slate-400">
                    {pin.lat.toFixed(5)}, {pin.lng.toFixed(5)} · {locateSourceLabel}
                  </span>
                </div>

                <div className="bg-slate-950/88 border border-slate-700/80 rounded-md px-2.5 py-1 text-[11px] text-slate-300 flex items-center gap-2.5">
                  <span className="text-amber-300">— Ridge</span>
                  <span className="text-sky-300">— Hip</span>
                  <span className="text-violet-300">— Valley</span>
                  <span className="text-slate-400">
                    · LINZ Layer 101290 (CC BY 4.0)
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Confidence-Gated Auto-Seed Review + Import */}
          <aside className="lg:col-span-4 flex flex-col min-h-0 bg-slate-900 overflow-y-auto">
            <div className="p-4 space-y-4 flex-1">
              {/* Confidence-Gated Banner & Quick Review Strip */}
              {!isLoadingOutlines && !canUseTrace && confidenceAssessment && (
                <div
                  className={`rounded-lg border p-3 text-xs space-y-2.5 ${
                    confidenceAssessment.tier === 'high'
                      ? 'border-emerald-500/45 bg-emerald-950/25'
                      : confidenceAssessment.tier === 'medium'
                      ? 'border-amber-500/45 bg-amber-950/25'
                      : 'border-rose-500/45 bg-rose-950/25'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div
                        className={`font-semibold ${
                          confidenceAssessment.tier === 'high'
                            ? 'text-emerald-200'
                            : confidenceAssessment.tier === 'medium'
                            ? 'text-amber-200'
                            : 'text-rose-200'
                        }`}
                      >
                        {confidenceAssessment.reasonSummary}
                      </div>
                      {visualVerification.status === 'verifying' ? (
                        <div className="text-[11px] text-sky-300">
                          Checking roof photo for scale &amp; typology fit...
                        </div>
                      ) : confidenceAssessment.tier === 'high' ? (
                        <div className="text-[11px] text-slate-300">
                          Auto-seeded: {activeTypologyLabel} · {pitchDeg}°
                          {splitWing ? ' · Split wings' : ''}
                        </div>
                      ) : confidenceAssessment.tier === 'medium' && !seedReady ? (
                        <div className="text-[11px] text-slate-300">
                          Primary #1 selected — pick typology &amp; tap Build roof
                        </div>
                      ) : confidenceAssessment.tier === 'low' && !seedReady ? (
                        <div className="text-[11px] text-slate-300">
                          Ambiguous site — confirm primary building &amp; typology before seeding
                        </div>
                      ) : null}
                    </div>
                    <span className="font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded bg-slate-950/70 text-slate-300 shrink-0">
                      {confidenceAssessment.score}/100
                    </span>
                  </div>

                  {/* Secondary fast links when auto-seeded */}
                  {seedReady && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-sky-300">
                      <button
                        type="button"
                        onClick={() => setShowTypologyEditor((v) => !v)}
                        className="hover:text-sky-200 underline cursor-pointer"
                      >
                        Change typology
                      </button>
                      <span className="text-slate-600">·</span>
                      <button
                        type="button"
                        onClick={() => setShowNearbyOutlines(true)}
                        className="hover:text-sky-200 underline cursor-pointer"
                      >
                        Change primary
                      </button>
                      <span className="text-slate-600">·</span>
                      <button
                        type="button"
                        onClick={() => setShowAdvancedOverrides(true)}
                        className="hover:text-sky-200 underline cursor-pointer"
                      >
                        Refine
                      </button>
                    </div>
                  )}

                  {/* Medium/Low short review action strip */}
                  {!seedReady && (
                    <div className="space-y-2 pt-1 border-t border-slate-800/70">
                      {confidenceAssessment.tier === 'low' && classifiedCandidates.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[11px] font-medium text-slate-300">
                            1. Confirm Primary Outline
                          </div>
                          <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
                            {classifiedCandidates.map((cand) => {
                              const isPicked = cand.id === primaryCandidate?.id;
                              return (
                                <button
                                  key={`low-pick-${cand.id}`}
                                  type="button"
                                  onClick={() => setCandidateAsPrimary(cand.id)}
                                  className={`w-full px-2 py-1.5 rounded border text-left flex items-center justify-between gap-2 text-[11px] cursor-pointer ${
                                    isPicked
                                      ? 'border-sky-500/60 bg-sky-600/20 text-white font-semibold'
                                      : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:text-white'
                                  }`}
                                >
                                  <span className="truncate">
                                    #{cand.rank} · {cand.label}
                                  </span>
                                  <span className="font-mono tabular-nums shrink-0 text-slate-300">
                                    {cand.areaM2.toFixed(0)} m² · {cand.distanceFromPinM}m
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {suggestedTypologies.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[11px] font-medium text-slate-300">
                            {confidenceAssessment.tier === 'low' ? '2. ' : ''}Suggested pattern
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {suggestedTypologies.map((opt) => {
                              const isPicked =
                                typology === opt.template.seedTypology &&
                                Math.abs(pitchDeg - opt.template.defaultPitchDeg) < 0.25;
                              return (
                                <button
                                  key={`med-sug-${opt.template.id}`}
                                  type="button"
                                  onClick={() => {
                                    const fpClass = confidenceAssessment?.footprintClass ?? 'rect';
                                    hasExplicitStyleOverrideRef.current = true;
                                    setTypology(opt.template.seedTypology);
                                    setPitchDeg(opt.template.defaultPitchDeg);
                                    setSplitWing(
                                      shouldRecommendSplitWing(fpClass, opt.template.seedTypology)
                                    );
                                  }}
                                  className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                                    isPicked
                                      ? 'bg-sky-600/25 border-sky-500/60 text-sky-200 font-semibold'
                                      : 'bg-slate-950/80 border-slate-700 text-slate-300 hover:text-white'
                                  }`}
                                >
                                  {opt.template.name} ({opt.template.defaultPitchDeg}°)
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => handleConfirmReviewBuild()}
                        disabled={!primaryCandidate}
                        className="w-full py-1.5 px-3 rounded-md bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>
                          Build {activeTypologyLabel} ({pitchDeg}°)
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Live Footprint vs Pitched KPI Strip */}
              <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Footprint
                  </div>
                  <div className="text-sm font-semibold font-mono tabular-nums text-white mt-0.5">
                    {seedPreview.footprintAreaM2.toFixed(1)} m²
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Pitched ({pitchDeg}°)
                  </div>
                  <div className="text-sm font-semibold font-mono tabular-nums text-sky-300 mt-0.5">
                    {seedReady || canUseTrace
                      ? `${seedPreview.pitchedSurfaceAreaM2.toFixed(1)} m²`
                      : 'Pending build'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Seed Mesh
                  </div>
                  <div className="text-sm font-semibold font-mono tabular-nums text-slate-200 mt-0.5">
                    {seedReady || canUseTrace
                      ? `${seedPreview.planeCount} planes`
                      : 'Outline only'}
                  </div>
                </div>
              </div>

              {/* Plans-Later Area Comparison */}
              {areaComparison && (
                <div
                  className={`rounded-lg border p-3 text-xs space-y-1 ${
                    areaComparison.severity === 'major_mismatch'
                      ? 'border-rose-500/40 bg-rose-950/30 text-rose-200'
                      : 'border-sky-500/35 bg-sky-950/30 text-sky-200'
                  }`}
                >
                  <div className="font-semibold">
                    Existing Model vs Aerial Check ({areaComparison.deltaPct}% delta)
                  </div>
                  <p className="text-[11px] opacity-90">{areaComparison.summary}</p>
                </div>
              )}

              {/* Primary Building Confirmation */}
              <section className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Confirmed Building Footprint
                    </h3>
                    {rawOutlines.length > 0 && (
                      <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {activeSearchRadiusM} m search · {selectedCandidates.length} selected
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {selectedCandidates.length > 1 && (
                      <button
                        type="button"
                        onClick={handleUsePrimaryOnly}
                        className="text-[11px] font-medium text-sky-400 hover:text-sky-300 cursor-pointer whitespace-nowrap"
                      >
                        Use primary only
                      </button>
                    )}
                    {activeSearchRadiusM < 140 && (
                      <button
                        type="button"
                        onClick={() =>
                          void fetchOutlinesAt(pin.lat, pin.lng, activeSearchRadiusM < 95 ? 95 : 140)
                        }
                        className="text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer whitespace-nowrap"
                      >
                        Expand ({activeSearchRadiusM < 95 ? '95m' : '140m'})
                      </button>
                    )}
                  </div>
                </div>

                {canUseTrace ? (
                  <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/25 p-3 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-semibold text-emerald-200">Custom Aerial Trace Active</div>
                      <div className="text-[11px] text-slate-300 font-mono tabular-nums">
                        {customTraceLatLng?.length} corners · {customTraceAreaM2.toFixed(1)} m²
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCustomTraceLatLng(null)}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs cursor-pointer whitespace-nowrap"
                    >
                      Use LINZ Primary
                    </button>
                  </div>
                ) : isLoadingOutlines ? (
                  <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
                    Finding primary LINZ Layer 101290 building at pin...
                  </div>
                ) : !primaryCandidate ? (
                  <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400 space-y-2">
                    <p>
                      {!outlinesAvailable && outlinesReason === 'missing_linz_data_key'
                        ? 'LINZ Data API key is not configured yet. Use Trace Override to digitise a footprint directly.'
                        : `No LINZ building outline matched within ${activeSearchRadiusM} m. Drag the pin onto the roof, expand search, or trace manually.`}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowAdvancedOverrides(true);
                          setToolMode('trace');
                          setTraceDraft([]);
                        }}
                        className="px-2.5 py-1.5 rounded-md bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Trace Roof Footprint
                      </button>
                      {activeSearchRadiusM < 140 && (
                        <button
                          type="button"
                          onClick={() => void fetchOutlinesAt(pin.lat, pin.lng, 140)}
                          className="px-2.5 py-1.5 rounded-md bg-slate-800 border border-slate-700 text-slate-200 text-xs cursor-pointer whitespace-nowrap"
                        >
                          Search 140 m Radius
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {/* Primary Building Card */}
                    <div className="rounded-lg border border-sky-500/55 bg-slate-800/75 p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono text-[11px] text-sky-300 font-semibold">
                            #{primaryCandidate.rank}
                          </span>
                          <span className="font-semibold text-white truncate">
                            {primaryCandidate.label}
                          </span>
                          <span className="text-[11px] font-semibold text-sky-300 shrink-0">
                            · Primary
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-300 shrink-0">
                          {primaryCandidate.areaM2.toFixed(1)} m²
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                        {primaryCandidate.perimeterM.toFixed(1)} m perimeter ·{' '}
                        {primaryCandidate.distanceFromPinM} m from pin
                      </div>
                      {(primaryCandidate.captureTo || primaryCandidate.captureFrom) && (
                        <div className="text-[11px] text-slate-500">
                          LINZ captured {primaryCandidate.captureTo || primaryCandidate.captureFrom}
                        </div>
                      )}
                    </div>

                    {/* Attached Secondary Outlines (shown when attached even if nearby list is hidden) */}
                    {attachedSecondaryCandidates.map((cand) => (
                      <div
                        key={`attached-${cand.id}`}
                        className="rounded-lg border border-emerald-500/45 bg-emerald-950/20 p-2.5 text-xs flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-emerald-200 truncate">
                            #{cand.rank} {cand.label} · Attached
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                            {cand.areaM2.toFixed(1)} m² · {cand.distanceFromPinM} m from pin
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleCandidateIncluded(cand.id)}
                          className="text-[11px] text-slate-300 hover:text-white cursor-pointer shrink-0"
                        >
                          Remove
                        </button>
                      </div>
                    ))}

                    {/* Nearby Outlines Toggle (OFF by default) */}
                    {secondaryCandidates.length > 0 && (
                      <div className="pt-0.5 space-y-1.5">
                        <button
                          type="button"
                          onClick={() => setShowNearbyOutlines((v) => !v)}
                          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-950/60 hover:border-slate-700 text-xs text-slate-300 cursor-pointer"
                        >
                          <span className="flex items-center gap-1.5">
                            <Eye className="w-3.5 h-3.5 text-slate-400" />
                            <span>
                              {showNearbyOutlines
                                ? 'Hide nearby outlines'
                                : `Show nearby outlines (${secondaryCandidates.length})`}
                            </span>
                          </span>
                          {showNearbyOutlines ? (
                            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                          )}
                        </button>

                        {showNearbyOutlines && (
                          <div className="space-y-1.5 pl-1">
                            {secondaryCandidates.map((cand) => {
                              const isIncluded = includedIds.has(cand.id);
                              return (
                                <div
                                  key={cand.id}
                                  className={`rounded-lg border p-2 text-xs transition-colors ${
                                    isIncluded
                                      ? 'border-emerald-500/45 bg-slate-800/60'
                                      : 'border-slate-800 bg-slate-950/50'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <label className="flex items-start gap-2 cursor-pointer flex-1 min-w-0">
                                      <input
                                        type="checkbox"
                                        checked={isIncluded}
                                        onChange={() => toggleCandidateIncluded(cand.id)}
                                        className="mt-0.5 rounded border-slate-600 text-emerald-500 focus:ring-emerald-500"
                                      />
                                      <div className="min-w-0">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                          <span className="font-mono text-[11px] text-slate-400">
                                            #{cand.rank}
                                          </span>
                                          <span className="font-medium text-slate-200 truncate">
                                            {cand.label}
                                          </span>
                                        </div>
                                        <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                                          {cand.areaM2.toFixed(1)} m² · {cand.distanceFromPinM} m
                                        </div>
                                      </div>
                                    </label>
                                    <button
                                      type="button"
                                      onClick={() => setCandidateAsPrimary(cand.id)}
                                      className="text-[11px] font-medium text-sky-400 hover:text-sky-300 shrink-0 cursor-pointer whitespace-nowrap"
                                    >
                                      Make primary
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Soft Regional Priors Context */}
              {resolvedPrior && (
                <div className="rounded-lg border border-slate-800 bg-slate-950/75 px-3 py-2 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sky-300">
                      Priors: {resolvedPrior.region.name}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {resolvedPrior.matchMethod.replace('_', ' ')}
                    </span>
                  </div>
                  {resolvedPrior.profile.humanNotes && (
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      {resolvedPrior.profile.humanNotes}
                    </p>
                  )}
                </div>
              )}

              {/* Roof Pitch & Typology (expanded on Medium/Low or when user clicks Change typology) */}
              {(showTypologyEditor || canUseTrace || !confidenceAssessment || confidenceAssessment.tier !== 'high') && (
                <section className="space-y-2.5 pt-3 border-t border-slate-800">
                  {suggestedTypologies.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-slate-400">
                        Suggested patterns
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {suggestedTypologies.map((opt) => {
                          const isPicked =
                            typology === opt.template.seedTypology &&
                            Math.abs(pitchDeg - opt.template.defaultPitchDeg) < 0.25;
                          return (
                            <button
                              key={opt.template.id}
                              type="button"
                              onClick={() =>
                                applyUserTypologySelection(
                                  opt.template.seedTypology,
                                  opt.template.defaultPitchDeg,
                                  `Selected pattern ${opt.template.name} (${opt.template.defaultPitchDeg}°)`
                                )
                              }
                              title={opt.reason}
                              className={`px-2 py-1 rounded border text-[11px] cursor-pointer transition-colors ${
                                isPicked
                                  ? 'bg-sky-600/20 border-sky-500/50 text-sky-200 font-semibold'
                                  : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
                              }`}
                            >
                              {opt.template.name} ({opt.template.defaultPitchDeg}°)
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-slate-300">
                        Roof Style
                      </label>
                      <select
                        value={typology}
                        onChange={(e) =>
                          applyUserTypologySelection(e.target.value as AerialTypologyTemplate)
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                      >
                        {TYPOLOGY_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-slate-300">
                        Assumed Pitch (°)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={60}
                        step={0.5}
                        value={pitchDeg}
                        onChange={(e) => {
                          const nextPitch = Math.max(
                            1,
                            Math.min(60, Number(e.target.value) || DEFAULT_ASSUMED_PITCH_DEG)
                          );
                          hasExplicitStyleOverrideRef.current = true;
                          if (wasAutoSeeded) setOverriddenAfterAutoSeed(true);
                          setPitchDeg(nextPitch);
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono tabular-nums text-white"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {[4, 15, 22.5, 25, 30].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          hasExplicitStyleOverrideRef.current = true;
                          if (wasAutoSeeded) setOverriddenAfterAutoSeed(true);
                          setPitchDeg(preset);
                        }}
                        className={`px-2 py-0.5 rounded border text-[11px] font-mono tabular-nums cursor-pointer ${
                          Math.abs(pitchDeg - preset) < 0.1
                            ? 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        {preset}°
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setProfileFamily(mapProjectProfileToFamily(project?.profile));
                        setWindZone(mapProjectWindZone(project?.windZone));
                        applyUserTypologySelection('hipped', 15, 'Applied Re-Roof 15° Hip');
                      }}
                      className="ml-auto text-[11px] text-sky-400 hover:text-sky-300 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Re-Roof 15°</span>
                    </button>
                  </div>

                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    LINZ outlines establish horizontal metre extents; verify pitch and site alterations before locking final quote.
                  </p>
                </section>
              )}

              {/* Collapsible Override & Advanced Geometry Drawer */}
              <section className="pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAdvancedOverrides((v) => !v)}
                  className="w-full flex items-center justify-between text-xs font-medium text-slate-300 hover:text-white py-1 cursor-pointer"
                >
                  <span>Override &amp; Advanced Geometry</span>
                  {showAdvancedOverrides ? (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  )}
                </button>

                {(showAdvancedOverrides || hasRefinements || toolMode !== 'select') && (
                  <div className="mt-2.5 space-y-3">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setToolMode('trace');
                          setTraceDraft([]);
                        }}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer border ${
                          toolMode === 'trace'
                            ? 'bg-emerald-600/20 border-emerald-500/60 text-emerald-300'
                            : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
                        }`}
                      >
                        <Pencil className="w-3 h-3" />
                        <span>Trace Override</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setToolMode('ridge');
                          setRidgeDraftStart(null);
                        }}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer border ${
                          toolMode === 'ridge'
                            ? 'bg-violet-600/20 border-violet-500/60 text-violet-300'
                            : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
                        }`}
                      >
                        <Crosshair className="w-3 h-3" />
                        <span>Ridge Hint</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setToolMode('void');
                          setVoidDraft([]);
                        }}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer border ${
                          toolMode === 'void'
                            ? 'bg-rose-600/20 border-rose-500/60 text-rose-300'
                            : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
                        }`}
                      >
                        <SquareDashed className="w-3 h-3" />
                        <span>Add Void</span>
                      </button>
                    </div>

                    {/* Fast Refine Controls */}
                    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Fast Refine
                        </span>
                        {hasRefinements && (
                          <button
                            type="button"
                            onClick={handleResetToTypologySeed}
                            className="text-[11px] text-sky-400 hover:text-sky-300 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Reset to seed</span>
                          </button>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-300">Nudge Ridge</span>
                        <div className="flex items-center gap-1 font-mono tabular-nums">
                          <button
                            type="button"
                            onClick={() => {
                              if (wasAutoSeeded) setOverriddenAfterAutoSeed(true);
                              setRidgeOffsetM((v) => +(Math.max(-3.5, v - 0.25)).toFixed(2));
                            }}
                            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] cursor-pointer"
                          >
                            -0.25m
                          </button>
                          <span className="w-14 text-center text-[11px] text-slate-200">
                            {ridgeOffsetM >= 0 ? '+' : ''}
                            {ridgeOffsetM.toFixed(2)}m
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              if (wasAutoSeeded) setOverriddenAfterAutoSeed(true);
                              setRidgeOffsetM((v) => +(Math.min(3.5, v + 0.25)).toFixed(2));
                            }}
                            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] cursor-pointer"
                          >
                            +0.25m
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          disabled={!seedPreview.hasReflexCorners && !splitWing}
                          onClick={() => {
                            if (wasAutoSeeded) setOverriddenAfterAutoSeed(true);
                            setSplitWing((v) => !v);
                          }}
                          className={`px-2.5 py-1 rounded border text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                            splitWing
                              ? 'bg-sky-600/20 border-sky-500/50 text-sky-200'
                              : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                          }`}
                        >
                          <Scissors className="w-3 h-3" />
                          <span>{splitWing ? 'Merge L/T Wing' : 'Split Wing'}</span>
                        </button>

                        {(seedPreview.hasDetectedVoids || ignoreVoids) && (
                          <button
                            type="button"
                            onClick={() => {
                              if (wasAutoSeeded) setOverriddenAfterAutoSeed(true);
                              setIgnoreVoids((v) => !v);
                            }}
                            className={`px-2.5 py-1 rounded border text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                              ignoreVoids
                                ? 'bg-amber-600/20 border-amber-500/50 text-amber-200'
                                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                            }`}
                          >
                            <EyeOff className="w-3 h-3" />
                            <span>{ignoreVoids ? 'Include Voids' : 'Ignore Voids'}</span>
                          </button>
                        )}

                        {customVoidsLatLng.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              if (wasAutoSeeded) setOverriddenAfterAutoSeed(true);
                              setCustomVoidsLatLng([]);
                            }}
                            className="px-2 py-1 rounded border border-slate-700 bg-slate-900 text-[11px] text-rose-300 hover:text-rose-200 cursor-pointer whitespace-nowrap"
                          >
                            Clear Voids ({customVoidsLatLng.length})
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-slate-400">Wind</label>
                        <select
                          value={windZone}
                          onChange={(e) => setWindZone(e.target.value as TriageWindZone)}
                          className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                        >
                          <option value="L">L</option>
                          <option value="M">M</option>
                          <option value="H">H</option>
                          <option value="VH">VH</option>
                          <option value="EH">EH</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-slate-400">Profile</label>
                        <select
                          value={profileFamily}
                          onChange={(e) =>
                            setProfileFamily(
                              e.target.value as 'corrugate' | 'trapezoidal' | 'standing_seam'
                            )
                          }
                          className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                        >
                          <option value="corrugate">Corrugate</option>
                          <option value="trapezoidal">5-Rib</option>
                          <option value="standing_seam">Tray</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-slate-400">Ridge Vent</label>
                        <select
                          value={ventedRidge}
                          onChange={(e) => setVentedRidge(e.target.value as TriageVentedRidge)}
                          className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                        >
                          <option value="none">Standard</option>
                          <option value="RV10P">RV10P</option>
                        </select>
                      </div>
                    </div>
                  </div>
                )}

                {project?.driveFolderId && getGoogleDriveAccessToken() && (
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-2">
                    <input
                      type="checkbox"
                      checked={saveToDrive}
                      onChange={(e) => setSaveToDrive(e.target.checked)}
                      className="rounded border-slate-600 text-sky-500 focus:ring-sky-500"
                    />
                    <Upload className="w-3.5 h-3.5 text-slate-400" />
                    <span>Archive PNG &amp; GeoJSON snapshot to Job Drive folder</span>
                  </label>
                )}
              </section>

              {actionError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 p-2.5 text-xs text-rose-200">
                  {actionError}
                </div>
              )}
            </div>

            {/* Footer Import CTAs */}
            <footer className="p-4 border-t border-slate-800 bg-slate-950/80 flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                disabled={!canSeed}
                onClick={() => void handleSeedModel(false)}
                className="flex-[1.3] px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>{primaryCtaLabel}</span>
              </button>
              <button
                type="button"
                disabled={!canSeed}
                onClick={() => void handleSeedModel(true)}
                className="flex-1 px-3 py-2 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 disabled:opacity-45 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{isSeeding ? 'Importing...' : 'Import + Takeoff'}</span>
              </button>
            </footer>
          </aside>
        </div>
      </div>
    </div>
  );
};
