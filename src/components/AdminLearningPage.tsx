import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Database,
  MapPin,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sliders,
  Square,
  Target,
  Trash2
} from 'lucide-react';
import type { Project } from '../types/crm';
import type { ProjectEventRow } from '../types/database';
import { useAuth } from '../contexts/AuthContext';
import { canManageLearning, ROLE_LABELS } from '../lib/authority';
import { fetchAerialLearningEvents } from '../lib/projectsRepository';
import {
  applyIngestedOutlinesToWorkspace,
  loadAerialLearningWorkspace,
  makeLearningId,
  saveGoldLabels,
  saveOutlineCacheByRegion,
  saveProfiles,
  saveRegions,
  saveTypologyLibrary,
  saveTypologyRegionLinks,
  type AerialLearningWorkspaceState
} from '../lib/aerialLearningRepository';
import {
  buildRegionOutlineCacheRecords,
  computeAerialHypothesisAudit,
  computeAerialLearningMetrics,
  computeSuburbProfileFromOutlines,
  sampleGoldLabelSitesFromCache,
  validateRankerAgainstGoldLabels
} from '../linzAerial/learningEngine';
import {
  computeLatLngRingsAreaM2,
  computeWebMercatorViewport,
  latLngToTileXY,
  sanitizeWgs84RingsForRender
} from '../linzAerial/linzGeometry';
import type {
  AerialGoldLabel,
  FootprintClass,
  LinzIngestJobProgress,
  RankerValidationReport,
  RegionBbox,
  SuburbProfile,
  TrainingRegion,
  TrainingRegionStatus,
  TrainingRegionType,
  TypologyTemplate
} from '../linzAerial/learningTypes';
import type { AerialTypologyTemplate, LatLng, LinzOutlineFeature } from '../linzAerial/types';

type LearningTab =
  | 'overview'
  | 'regions'
  | 'profiles'
  | 'typologies'
  | 'gold_labels'
  | 'sessions';

interface AdminLearningPageProps {
  projects: Project[];
  onReturnToJobs?: () => void;
  onOpenAdminUsers?: () => void;
}

const TYPOLOGY_STYLE_OPTIONS: Array<{ value: AerialTypologyTemplate; label: string }> = [
  { value: 'hipped', label: 'Full Hip' },
  { value: 'gable', label: 'Simple Gable' },
  { value: 'l_shape_hip', label: 'L-Shape Hip' },
  { value: 'l_shape_gable', label: 'L-Shape Gable' },
  { value: 't_shape', label: 'T-Shape Villa' },
  { value: 'mono', label: 'Mono-Pitch' },
  { value: 'envelope_only', label: 'Envelope Only' }
];

const FOOTPRINT_CLASSES: FootprintClass[] = ['rect', 'L', 'T', 'complex'];

interface GoldReviewDraft {
  tempId: string;
  regionId: string;
  siteCentroid: LatLng;
  pinPoint: LatLng;
  candidateOutlines: LinzOutlineFeature[];
  confirmedPrimaryOutlineId: string;
  footprintClass: FootprintClass;
  confirmedTypology: AerialTypologyTemplate;
  notes: string;
}

const GoldSiteSvgPreview: React.FC<{
  pinPoint: LatLng;
  siteCentroid: LatLng;
  candidates: LinzOutlineFeature[];
  selectedPrimaryId: string;
  onSelectPrimary: (id: string) => void;
}> = ({ pinPoint, siteCentroid, candidates, selectedPrimaryId, onSelectPrimary }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [boxWidth, setBoxWidth] = useState<number>(600);
  const height = 320;
  const [zoom, setZoom] = useState<19 | 20>(19);
  const [showDebug, setShowDebug] = useState<boolean>(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width >= 120) {
        setBoxWidth(Math.round(rect.width));
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const viewport = useMemo(
    () =>
      computeWebMercatorViewport({
        center: siteCentroid,
        zoom,
        width: boxWidth,
        height
      }),
    [boxWidth, siteCentroid, zoom]
  );

  const pinPx = viewport.latLngToViewportPx(pinPoint);
  const centerTile = latLngToTileXY(siteCentroid.lat, siteCentroid.lng, zoom);
  const selectedPrimary = candidates.find((c) => c.id === selectedPrimaryId) || candidates[0] || null;
  const primarySafeRings = useMemo(
    () => (selectedPrimary ? sanitizeWgs84RingsForRender(selectedPrimary.ringsLatLng, 'GoldQA') : []),
    [selectedPrimary]
  );
  const primaryVertex0 = primarySafeRings[0]?.[0] || null;
  const primaryVertex0Px = primaryVertex0 ? viewport.latLngToViewportPx(primaryVertex0) : null;
  const primaryCentroidPx = selectedPrimary
    ? viewport.latLngToViewportPx(selectedPrimary.centroid)
    : null;
  const computedPrimaryAreaM2 = useMemo(() => {
    if (primarySafeRings.length === 0) return selectedPrimary?.areaM2 ?? 0;
    return computeLatLngRingsAreaM2(primarySafeRings);
  }, [primarySafeRings, selectedPrimary?.areaM2]);

  return (
    <div
      ref={containerRef}
      className="relative w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-900 select-none"
      style={{ height }}
      data-center-tile={`${centerTile.x},${centerTile.y}`}
    >
      {/* LINZ Aerial Underlay Tiles (exact 1:1 CSS px match with SVG below) */}
      {viewport.tiles.map((t) => (
        <img
          key={t.key}
          src={`/api/linz/tiles/${zoom}/${t.x}/${t.y}`}
          alt=""
          loading="lazy"
          draggable={false}
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }}
          style={{ left: t.left, top: t.top, width: 256, height: 256 }}
          className="absolute pointer-events-none opacity-90 max-w-none select-none"
        />
      ))}

      <svg
        width={viewport.width}
        height={viewport.height}
        viewBox={`0 0 ${viewport.width} ${viewport.height}`}
        className="absolute inset-0"
        role="img"
        aria-label="LINZ candidate polygons for gold label confirmation"
      >
        {/* Subtle metric grid */}
        <defs>
          <pattern id="gold-grid" width="32" height="32" patternUnits="userSpaceOnUse">
            <path
              d="M 32 0 L 0 0 0 32"
              fill="none"
              stroke="rgba(148, 163, 184, 0.14)"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect width={viewport.width} height={viewport.height} fill="url(#gold-grid)" />

        {candidates.map((cand) => {
          const isSelected = cand.id === selectedPrimaryId;
          const safeRings = sanitizeWgs84RingsForRender(cand.ringsLatLng, `GoldPreview:${cand.id}`);
          if (safeRings.length === 0) return null;
          const ringPath = safeRings
            .map((ring) => {
              const pts = ring.map(viewport.latLngToViewportPx);
              return (
                pts
                  .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
                  .join(' ') + ' Z'
              );
            })
            .join(' ');
          const cPx = viewport.latLngToViewportPx(cand.centroid);
          return (
            <g
              key={cand.id}
              onClick={() => onSelectPrimary(cand.id)}
              className="cursor-pointer"
            >
              <path
                d={ringPath}
                fill={isSelected ? 'rgba(14, 165, 233, 0.30)' : 'rgba(148, 163, 184, 0.18)'}
                fillRule="evenodd"
                stroke={isSelected ? '#38bdf8' : '#cbd5e1'}
                strokeWidth={isSelected ? 2.5 : 1.4}
              />
              <text
                x={cPx.x}
                y={cPx.y}
                textAnchor="middle"
                dominantBaseline="central"
                fill={isSelected ? '#f8fafc' : '#cbd5e1'}
                fontSize="10"
                fontFamily="ui-monospace, monospace"
                className="pointer-events-none"
              >
                {Math.round(cand.areaM2)}m²
              </text>
            </g>
          );
        })}

        {/* Alignment QA Debug Markers */}
        {showDebug && (
          <g className="pointer-events-none">
            {/* Pin crosshair */}
            <line
              x1={pinPx.x - 10}
              y1={pinPx.y}
              x2={pinPx.x + 10}
              y2={pinPx.y}
              stroke="#f59e0b"
              strokeWidth={1.5}
            />
            <line
              x1={pinPx.x}
              y1={pinPx.y - 10}
              x2={pinPx.x}
              y2={pinPx.y + 10}
              stroke="#f59e0b"
              strokeWidth={1.5}
            />
            {/* Primary centroid crosshair */}
            {primaryCentroidPx && (
              <>
                <line
                  x1={primaryCentroidPx.x - 8}
                  y1={primaryCentroidPx.y}
                  x2={primaryCentroidPx.x + 8}
                  y2={primaryCentroidPx.y}
                  stroke="#38bdf8"
                  strokeWidth={1.5}
                />
                <line
                  x1={primaryCentroidPx.x}
                  y1={primaryCentroidPx.y - 8}
                  x2={primaryCentroidPx.x}
                  y2={primaryCentroidPx.y + 8}
                  stroke="#38bdf8"
                  strokeWidth={1.5}
                />
              </>
            )}
            {/* Vertex #0 dot on primary ring */}
            {primaryVertex0Px && (
              <g>
                <circle
                  cx={primaryVertex0Px.x}
                  cy={primaryVertex0Px.y}
                  r={4.5}
                  fill="#a855f7"
                  stroke="#ffffff"
                  strokeWidth={1.5}
                />
                <text
                  x={primaryVertex0Px.x + 7}
                  y={primaryVertex0Px.y - 5}
                  fill="#e9d5ff"
                  fontSize="9"
                  fontFamily="ui-monospace, monospace"
                >
                  V0
                </text>
              </g>
            )}
          </g>
        )}

        {/* Geocoded / Jittered Pin */}
        <circle cx={pinPx.x} cy={pinPx.y} r={9} fill="rgba(245, 158, 11, 0.25)" />
        <circle cx={pinPx.x} cy={pinPx.y} r={4} fill="#f59e0b" stroke="#ffffff" strokeWidth={1.5} />
      </svg>

      {/* Top-Right Zoom & Alignment QA Controls */}
      <div className="absolute top-2 right-2 flex items-center gap-1.5 z-10">
        <div className="flex rounded overflow-hidden border border-slate-700 bg-slate-950/90 text-[10px] font-mono">
          <button
            type="button"
            onClick={() => setZoom(19)}
            className={`px-2 py-0.5 cursor-pointer ${
              zoom === 19 ? 'bg-sky-600 text-white font-semibold' : 'text-slate-300 hover:text-white'
            }`}
          >
            Z19
          </button>
          <button
            type="button"
            onClick={() => setZoom(20)}
            className={`px-2 py-0.5 cursor-pointer ${
              zoom === 20 ? 'bg-sky-600 text-white font-semibold' : 'text-slate-300 hover:text-white'
            }`}
          >
            Z20
          </button>
        </div>
        <button
          type="button"
          onClick={() => setShowDebug((v) => !v)}
          className={`px-2 py-0.5 rounded border text-[10px] font-mono cursor-pointer ${
            showDebug
              ? 'bg-violet-600/90 border-violet-400 text-white font-semibold'
              : 'bg-slate-950/90 border-slate-700 text-slate-300 hover:text-white'
          }`}
        >
          Debug
        </button>
      </div>

      {/* Alignment QA Debug Telemetry Readout */}
      {showDebug && (
        <div className="absolute top-2 left-2 rounded bg-slate-950/92 border border-slate-700 px-2.5 py-1.5 text-[10px] font-mono tabular-nums text-slate-200 space-y-0.5 pointer-events-none z-10">
          <div>
            Pin: {pinPoint.lat.toFixed(6)}, {pinPoint.lng.toFixed(6)}
          </div>
          {selectedPrimary && (
            <div>
              Centroid: {selectedPrimary.centroid.lat.toFixed(6)},{' '}
              {selectedPrimary.centroid.lng.toFixed(6)}
            </div>
          )}
          {primaryVertex0 && (
            <div>
              V0: {primaryVertex0.lat.toFixed(6)}, {primaryVertex0.lng.toFixed(6)}
            </div>
          )}
          <div>
            Area: {computedPrimaryAreaM2.toFixed(1)} m²
            {selectedPrimary?.linzProvidedAreaM2
              ? ` · LINZ: ${selectedPrimary.linzProvidedAreaM2.toFixed(1)} m²`
              : ''}
          </div>
          <div className="text-slate-400">
            Z{zoom} · {viewport.width}×{viewport.height}px · {viewport.mPerPx.toFixed(3)} m/px
          </div>
        </div>
      )}

      <div className="absolute bottom-2 left-2 rounded bg-slate-950/80 px-2 py-0.5 text-[10px] font-mono text-slate-300 pointer-events-none">
        Click a footprint polygon to set ground-truth Primary · Amber dot = pin
      </div>
    </div>
  );
};

export const AdminLearningPage: React.FC<AdminLearningPageProps> = ({
  projects,
  onReturnToJobs,
  onOpenAdminUsers
}) => {
  const { activeRole, profile } = useAuth();
  const isAllowed = canManageLearning(activeRole);
  const actorName = profile?.full_name || 'Admin';

  const [activeSubTab, setActiveSubTab] = useState<LearningTab>('overview');
  const [workspace, setWorkspace] = useState<AerialLearningWorkspaceState>(() =>
    loadAerialLearningWorkspace()
  );
  const [events, setEvents] = useState<ProjectEventRow[]>([]);
  const [loadingEvents, setLoadingEvents] = useState<boolean>(true);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Region editor state
  const [editingRegionId, setEditingRegionId] = useState<string | null>(null);
  const [regionName, setRegionName] = useState('');
  const [regionType, setRegionType] = useState<TrainingRegionType>('suburb');
  const [regionPostalCodes, setRegionPostalCodes] = useState('');
  const [regionAliases, setRegionAliases] = useState('');
  const [regionStatus, setRegionStatus] = useState<TrainingRegionStatus>('draft');
  const [regionPriorsActive, setRegionPriorsActive] = useState(false);
  const [regionCuratorNote, setRegionCuratorNote] = useState('');
  const [bboxMinLat, setBboxMinLat] = useState('');
  const [bboxMaxLat, setBboxMaxLat] = useState('');
  const [bboxMinLng, setBboxMinLng] = useState('');
  const [bboxMaxLng, setBboxMaxLng] = useState('');
  const [boundsLookupBusy, setBoundsLookupBusy] = useState(false);

  // Bootcamp ingest job tracking
  const [activeIngestJob, setActiveIngestJob] = useState<LinzIngestJobProgress | null>(null);
  const ingestPollRef = useRef<number | null>(null);

  // Profiles tab selection
  const [selectedProfileRegionId, setSelectedProfileRegionId] = useState<string>(
    () => workspace.regions[0]?.id || ''
  );
  const [bandMinInput, setBandMinInput] = useState('');
  const [bandMaxInput, setBandMaxInput] = useState('');
  const [attachTypologyId, setAttachTypologyId] = useState('');

  // Typology library form/filter state
  const [typologySearch, setTypologySearch] = useState('');
  const [showInactiveTypologies, setShowInactiveTypologies] = useState(true);
  const [editingTypologyId, setEditingTypologyId] = useState<string | null>(null);
  const [typName, setTypName] = useState('');
  const [typFootprintClass, setTypFootprintClass] = useState<FootprintClass>('rect');
  const [typDefaultPitch, setTypDefaultPitch] = useState('22.5');
  const [typSeedStyle, setTypSeedStyle] = useState<AerialTypologyTemplate>('hipped');
  const [typEra, setTypEra] = useState('');
  const [typTags, setTypTags] = useState('');
  const [typNotes, setTypNotes] = useState('');

  // Gold Labels tab state
  const [selectedGoldRegionId, setSelectedGoldRegionId] = useState<string>(
    () => workspace.regions[0]?.id || ''
  );
  const [sampleQueue, setSampleQueue] = useState<GoldReviewDraft[]>([]);
  const [activeSampleIdx, setActiveSampleIdx] = useState(0);
  const [validationReport, setValidationReport] = useState<RankerValidationReport | null>(null);

  // Sessions filter state
  const [sessionRegionFilter, setSessionRegionFilter] = useState<string>('all');
  const [sessionTypeFilter, setSessionTypeFilter] = useState<string>('all');

  const refreshEvents = useCallback(async () => {
    setLoadingEvents(true);
    const list = await fetchAerialLearningEvents(400);
    setEvents(list);
    setLoadingEvents(false);
  }, []);

  useEffect(() => {
    if (!isAllowed) return;
    void refreshEvents();
  }, [isAllowed, refreshEvents]);

  useEffect(() => {
    return () => {
      if (ingestPollRef.current) {
        window.clearInterval(ingestPollRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!selectedProfileRegionId && workspace.regions.length > 0) {
      setSelectedProfileRegionId(workspace.regions[0].id);
    }
    if (!selectedGoldRegionId && workspace.regions.length > 0) {
      setSelectedGoldRegionId(workspace.regions[0].id);
    }
  }, [workspace.regions, selectedProfileRegionId, selectedGoldRegionId]);

  const activeProfile = useMemo(
    () => workspace.profiles.find((p) => p.regionId === selectedProfileRegionId) || null,
    [workspace.profiles, selectedProfileRegionId]
  );

  useEffect(() => {
    if (activeProfile?.lockedMainAreaBand) {
      setBandMinInput(String(activeProfile.lockedMainAreaBand.minM2));
      setBandMaxInput(String(activeProfile.lockedMainAreaBand.maxM2));
    } else if (activeProfile) {
      setBandMinInput(String(Math.round(activeProfile.mainRoofArea.p25 || 80)));
      setBandMaxInput(String(Math.round(activeProfile.mainRoofArea.p75 || 280)));
    } else {
      setBandMinInput('');
      setBandMaxInput('');
    }
  }, [activeProfile]);

  const globalMetrics = useMemo(() => computeAerialLearningMetrics(events), [events]);

  const regionMetricsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeAerialLearningMetrics>>();
    for (const region of workspace.regions) {
      map.set(region.id, computeAerialLearningMetrics(events, region));
    }
    return map;
  }, [events, workspace.regions]);

  const hypothesisAudit = useMemo(
    () =>
      computeAerialHypothesisAudit({
        events,
        outlineCacheByRegion: workspace.outlineCacheByRegion
      }),
    [events, workspace.outlineCacheByRegion]
  );

  const projectNameMap = useMemo(() => {
    const map = new Map<string, Project>();
    projects.forEach((p) => map.set(p.id, p));
    return map;
  }, [projects]);

  if (!isAllowed) {
    return (
      <div className="max-w-xl mx-auto mt-12 bg-white border border-slate-200 rounded-xl p-6 text-center space-y-3">
        <div className="w-10 h-10 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-5 h-5 text-rose-600" />
        </div>
        <h1 className="text-lg font-bold text-slate-900">Admin Access Required</h1>
        <p className="text-xs text-slate-600 leading-relaxed">
          Your active role ({ROLE_LABELS[activeRole]}) does not have permission to access Aerial
          Learning region priors, ingest jobs, or gold labeling tools.
        </p>
        {onReturnToJobs && (
          <button
            type="button"
            onClick={onReturnToJobs}
            className="mt-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
          >
            Return to Jobs
          </button>
        )}
      </div>
    );
  }

  // --- Region handlers ---
  const resetRegionForm = () => {
    setEditingRegionId(null);
    setRegionName('');
    setRegionType('suburb');
    setRegionPostalCodes('');
    setRegionAliases('');
    setRegionStatus('draft');
    setRegionPriorsActive(false);
    setRegionCuratorNote('');
    setBboxMinLat('');
    setBboxMaxLat('');
    setBboxMinLng('');
    setBboxMaxLng('');
  };

  const loadRegionIntoForm = (region: TrainingRegion) => {
    setEditingRegionId(region.id);
    setRegionName(region.name);
    setRegionType(region.type);
    setRegionPostalCodes(region.postalCodes.join(', '));
    setRegionAliases(region.suburbAliases.join(', '));
    setRegionStatus(region.status);
    setRegionPriorsActive(region.priorsActive);
    setRegionCuratorNote(region.curatorNote);
    setBboxMinLat(region.bbox ? String(region.bbox.minLat) : '');
    setBboxMaxLat(region.bbox ? String(region.bbox.maxLat) : '');
    setBboxMinLng(region.bbox ? String(region.bbox.minLng) : '');
    setBboxMaxLng(region.bbox ? String(region.bbox.maxLng) : '');
  };

  const handleAutoFillBounds = async () => {
    const query =
      regionType === 'postal_code'
        ? regionPostalCodes.split(',')[0]?.trim() || regionName.trim()
        : regionName.trim();
    if (!query || query.length < 2) {
      setNotice({ kind: 'err', text: 'Enter a NZ suburb name or postal code first.' });
      return;
    }
    setBoundsLookupBusy(true);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/linz/region-bounds?q=${encodeURIComponent(query)}&type=${encodeURIComponent(regionType)}`
      );
      const data = (await res.json()) as {
        available?: boolean;
        bbox?: { south: number; north: number; west: number; east: number };
        postcode?: string | null;
        displayName?: string;
      };
      if (!res.ok || !data.available || !data.bbox) {
        setNotice({
          kind: 'err',
          text: `No NZ bounding box match found for "${query}". Enter coordinates manually.`
        });
      } else {
        setBboxMinLat(String(data.bbox.south));
        setBboxMaxLat(String(data.bbox.north));
        setBboxMinLng(String(data.bbox.west));
        setBboxMaxLng(String(data.bbox.east));
        if (data.postcode && !regionPostalCodes.includes(data.postcode)) {
          setRegionPostalCodes((prev) =>
            prev.trim() ? `${prev.trim()}, ${data.postcode}` : data.postcode!
          );
        }
        setNotice({
          kind: 'ok',
          text: `NZ bounding box filled from ${data.displayName || query}.`
        });
      }
    } catch {
      setNotice({ kind: 'err', text: 'Unable to resolve NZ region bounds right now.' });
    } finally {
      setBoundsLookupBusy(false);
    }
  };

  const handleSaveRegion = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = regionName.trim();
    if (!cleanName) {
      setNotice({ kind: 'err', text: 'Region name is required.' });
      return;
    }

    const parsedBbox: RegionBbox | null =
      bboxMinLat.trim() && bboxMaxLat.trim() && bboxMinLng.trim() && bboxMaxLng.trim()
        ? {
            minLat: Number(bboxMinLat),
            maxLat: Number(bboxMaxLat),
            minLng: Number(bboxMinLng),
            maxLng: Number(bboxMaxLng)
          }
        : null;

    if (
      parsedBbox &&
      (!Number.isFinite(parsedBbox.minLat) ||
        !Number.isFinite(parsedBbox.maxLat) ||
        !Number.isFinite(parsedBbox.minLng) ||
        !Number.isFinite(parsedBbox.maxLng) ||
        parsedBbox.maxLat <= parsedBbox.minLat ||
        parsedBbox.maxLng <= parsedBbox.minLng)
    ) {
      setNotice({ kind: 'err', text: 'Bounding box coordinates must form a valid rectangle.' });
      return;
    }

    const postalCodes = regionPostalCodes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const suburbAliases = regionAliases
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const now = new Date().toISOString();
    const targetId = editingRegionId || makeLearningId('reg');
    const existing = workspace.regions.find((r) => r.id === targetId);

    const nextRegion: TrainingRegion = {
      id: targetId,
      name: cleanName,
      type: regionType,
      bbox: parsedBbox,
      postalCodes,
      suburbAliases,
      status: regionStatus,
      priorsActive: regionStatus === 'archived' ? false : regionPriorsActive,
      lastIngestAt: existing?.lastIngestAt ?? null,
      outlineCount: existing?.outlineCount ?? 0,
      profileVersion: existing?.profileVersion ?? 0,
      curatorNote: regionCuratorNote.trim(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };

    const nextRegions = saveRegions(
      existing
        ? workspace.regions.map((r) => (r.id === targetId ? nextRegion : r))
        : [nextRegion, ...workspace.regions]
    );
    setWorkspace((prev) => ({ ...prev, regions: nextRegions }));
    setSelectedProfileRegionId(targetId);
    setSelectedGoldRegionId(targetId);
    resetRegionForm();
    setNotice({
      kind: 'ok',
      text: `${existing ? 'Updated' : 'Created'} training region "${cleanName}".`
    });
  };

  const handleToggleRegionPriors = (region: TrainingRegion) => {
    const nextActive = !region.priorsActive;
    const nextRegions = saveRegions(
      workspace.regions.map((r) =>
        r.id === region.id
          ? {
              ...r,
              priorsActive: nextActive,
              status: nextActive && r.status === 'archived' ? 'ready' : r.status,
              updatedAt: new Date().toISOString()
            }
          : r
      )
    );
    setWorkspace((prev) => ({ ...prev, regions: nextRegions }));
    setNotice({
      kind: 'ok',
      text: `${region.name} priors ${nextActive ? 'activated' : 'paused'} for live aerial intake.`
    });
  };

  const handleRunBootcampIngest = async (region: TrainingRegion) => {
    if (!region.bbox) {
      setNotice({
        kind: 'err',
        text: `Region "${region.name}" needs a bounding box before running LINZ bootcamp ingest.`
      });
      return;
    }

    if (ingestPollRef.current) {
      window.clearInterval(ingestPollRef.current);
      ingestPollRef.current = null;
    }

    setNotice(null);
    try {
      const res = await fetch('/api/linz/ingest/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          regionId: region.id,
          regionName: region.name,
          bbox: {
            west: region.bbox.minLng,
            south: region.bbox.minLat,
            east: region.bbox.maxLng,
            north: region.bbox.maxLat
          }
        })
      });
      const data = (await res.json()) as {
        jobId?: string;
        error?: string;
        status?: LinzIngestJobProgress['status'];
        startedAt?: string;
      };
      if (!res.ok || !data.jobId) {
        setNotice({
          kind: 'err',
          text: data.error || 'Could not start LINZ bootcamp ingest.'
        });
        return;
      }

      const jobId = data.jobId;
      setActiveIngestJob({
        jobId,
        regionId: region.id,
        status: data.status || 'queued',
        totalCells: 1,
        cellsCompleted: 0,
        progressPct: 0,
        outlinesFetched: 0,
        startedAt: data.startedAt || new Date().toISOString()
      });

      ingestPollRef.current = window.setInterval(async () => {
        try {
          const pollRes = await fetch(`/api/linz/ingest/${encodeURIComponent(jobId)}`);
          const poll = (await pollRes.json()) as {
            jobId: string;
            regionId: string;
            status: LinzIngestJobProgress['status'];
            totalCells: number;
            completedCells: number;
            outlinesFetched: number;
            error?: string | null;
            startedAt: string;
            finishedAt?: string | null;
            outlines?: LinzOutlineFeature[];
          };

          const total = Math.max(1, poll.totalCells || 1);
          const progressPct = Math.round(((poll.completedCells || 0) / total) * 100);

          setActiveIngestJob({
            jobId: poll.jobId,
            regionId: poll.regionId,
            status: poll.status,
            totalCells: poll.totalCells || 0,
            cellsCompleted: poll.completedCells || 0,
            progressPct,
            outlinesFetched: poll.outlinesFetched || 0,
            error: poll.error || undefined,
            startedAt: poll.startedAt,
            finishedAt: poll.finishedAt || undefined
          });

          if (poll.status === 'completed' || poll.status === 'cancelled' || poll.status === 'failed') {
            if (ingestPollRef.current) {
              window.clearInterval(ingestPollRef.current);
              ingestPollRef.current = null;
            }

            if (poll.status === 'completed' || (poll.status === 'cancelled' && (poll.outlines?.length || 0) > 0)) {
              const outlines = poll.outlines || [];
              setWorkspace((prev) =>
                applyIngestedOutlinesToWorkspace({
                  state: prev,
                  regionId: region.id,
                  outlines
                })
              );
              setSelectedProfileRegionId(region.id);
              setSelectedGoldRegionId(region.id);
              setNotice({
                kind: 'ok',
                text: `Bootcamp ingest ${poll.status} for ${region.name}: ${outlines.length} LINZ outlines cached & profile updated.`
              });
            } else if (poll.status === 'failed') {
              setNotice({
                kind: 'err',
                text: poll.error || `Bootcamp ingest failed for ${region.name}.`
              });
            }
          }
        } catch {
          // keep polling briefly until resolved or cancelled
        }
      }, 650);
    } catch {
      setNotice({ kind: 'err', text: 'Failed to contact LINZ ingest service.' });
    }
  };

  const handleCancelIngest = async () => {
    if (!activeIngestJob) return;
    await fetch(`/api/linz/ingest/${encodeURIComponent(activeIngestJob.jobId)}/cancel`, {
      method: 'POST'
    }).catch(() => undefined);
  };

  const handleRecomputeProfile = (regionId: string) => {
    const cache = workspace.outlineCacheByRegion[regionId] || [];
    const outlines = cache.map((r) => r.feature);
    const updatedRecords = buildRegionOutlineCacheRecords(regionId, outlines);
    const nextCache = saveOutlineCacheByRegion({
      ...workspace.outlineCacheByRegion,
      [regionId]: updatedRecords
    });
    const existingProfile = workspace.profiles.find((p) => p.regionId === regionId) || null;
    const recomputed = computeSuburbProfileFromOutlines({
      regionId,
      outlines,
      previousProfile: existingProfile
    });
    const nextProfiles = saveProfiles([
      recomputed,
      ...workspace.profiles.filter((p) => p.regionId !== regionId)
    ]);
    const nextRegions = saveRegions(
      workspace.regions.map((r) =>
        r.id === regionId
          ? {
              ...r,
              profileVersion: recomputed.profileVersion,
              outlineCount: updatedRecords.length,
              updatedAt: new Date().toISOString()
            }
          : r
      )
    );
    setWorkspace((prev) => ({
      ...prev,
      outlineCacheByRegion: nextCache,
      profiles: nextProfiles,
      regions: nextRegions
    }));
    setNotice({
      kind: 'ok',
      text: `Recomputed profile v${recomputed.profileVersion} & re-classified ${updatedRecords.length} cached outlines.`
    });
  };

  const handleReclassifyAllCaches = () => {
    const regionIds = Object.keys(workspace.outlineCacheByRegion);
    if (regionIds.length === 0) return;
    const now = new Date().toISOString();
    const updatedCacheMap = { ...workspace.outlineCacheByRegion };
    let nextProfiles = [...workspace.profiles];
    let totalReclassified = 0;
    const versionByRegion = new Map<string, { version: number; count: number }>();

    for (const regionId of regionIds) {
      const cache = updatedCacheMap[regionId] || [];
      if (cache.length === 0) continue;
      const outlines = cache.map((r) => r.feature);
      const updatedRecords = buildRegionOutlineCacheRecords(regionId, outlines, now);
      updatedCacheMap[regionId] = updatedRecords;
      totalReclassified += updatedRecords.length;

      const existingProfile = nextProfiles.find((p) => p.regionId === regionId) || null;
      const recomputed = computeSuburbProfileFromOutlines({
        regionId,
        outlines,
        previousProfile: existingProfile
      });
      nextProfiles = [recomputed, ...nextProfiles.filter((p) => p.regionId !== regionId)];
      versionByRegion.set(regionId, {
        version: recomputed.profileVersion,
        count: updatedRecords.length
      });
    }

    const savedCache = saveOutlineCacheByRegion(updatedCacheMap);
    const savedProfiles = saveProfiles(nextProfiles);
    const savedRegions = saveRegions(
      workspace.regions.map((r) => {
        const info = versionByRegion.get(r.id);
        return info
          ? { ...r, profileVersion: info.version, outlineCount: info.count, updatedAt: now }
          : r;
      })
    );
    setWorkspace((prev) => ({
      ...prev,
      outlineCacheByRegion: savedCache,
      profiles: savedProfiles,
      regions: savedRegions
    }));
    setNotice({
      kind: 'ok',
      text: `Re-classified ${totalReclassified} cached outlines across ${versionByRegion.size} region(s).`
    });
  };

  // --- Profile update handlers ---
  const updateProfileRecord = (regionId: string, updater: (p: SuburbProfile) => SuburbProfile) => {
    const existing = workspace.profiles.find((p) => p.regionId === regionId);
    if (!existing) return;
    const updated = updater(existing);
    const nextProfiles = saveProfiles(
      workspace.profiles.map((p) => (p.regionId === regionId ? updated : p))
    );
    setWorkspace((prev) => ({ ...prev, profiles: nextProfiles }));
  };

  const handleLockAreaBand = () => {
    if (!activeProfile) return;
    const minM2 = Number(bandMinInput);
    const maxM2 = Number(bandMaxInput);
    if (!Number.isFinite(minM2) || !Number.isFinite(maxM2) || maxM2 <= minM2 || minM2 < 20) {
      setNotice({ kind: 'err', text: 'Enter a valid min/max area band in m² (max > min).' });
      return;
    }
    updateProfileRecord(activeProfile.regionId, (p) => ({
      ...p,
      lockedMainAreaBand: { minM2, maxM2 }
    }));
    setNotice({
      kind: 'ok',
      text: `Locked main roof area band to ${minM2}–${maxM2} m² for ranking.`
    });
  };

  const handleUnlockAreaBand = () => {
    if (!activeProfile) return;
    updateProfileRecord(activeProfile.regionId, (p) => ({
      ...p,
      lockedMainAreaBand: null
    }));
    setNotice({ kind: 'ok', text: 'Unlocked main roof area band back to percentile-derived defaults.' });
  };

  const regionLinksForSelected = useMemo(
    () =>
      workspace.regionLinks
        .filter((l) => l.regionId === selectedProfileRegionId)
        .sort((a, b) => a.preferenceOrder - b.preferenceOrder),
    [workspace.regionLinks, selectedProfileRegionId]
  );

  const handleAttachTypologyToRegion = (regionId: string, typologyId: string) => {
    if (!regionId || !typologyId) return;
    const already = workspace.regionLinks.some(
      (l) => l.regionId === regionId && l.typologyId === typologyId
    );
    if (already) return;
    const currentOrderMax = workspace.regionLinks
      .filter((l) => l.regionId === regionId)
      .reduce((max, l) => Math.max(max, l.preferenceOrder), 0);
    const nextLinks = saveTypologyRegionLinks([
      ...workspace.regionLinks,
      {
        id: makeLearningId('tlink'),
        regionId,
        typologyId,
        preferenceOrder: currentOrderMax + 1
      }
    ]);
    setWorkspace((prev) => ({ ...prev, regionLinks: nextLinks }));
  };

  const handleMoveRegionLink = (regionId: string, linkId: string, dir: -1 | 1) => {
    const scoped = workspace.regionLinks
      .filter((l) => l.regionId === regionId)
      .sort((a, b) => a.preferenceOrder - b.preferenceOrder);
    const idx = scoped.findIndex((l) => l.id === linkId);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= scoped.length) return;
    const reordered = [...scoped];
    const [item] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, item);
    const normalized = reordered.map((l, i) => ({ ...l, preferenceOrder: i + 1 }));
    const nextLinks = saveTypologyRegionLinks([
      ...workspace.regionLinks.filter((l) => l.regionId !== regionId),
      ...normalized
    ]);
    setWorkspace((prev) => ({ ...prev, regionLinks: nextLinks }));
  };

  const handleRemoveRegionLink = (linkId: string) => {
    const nextLinks = saveTypologyRegionLinks(
      workspace.regionLinks.filter((l) => l.id !== linkId)
    );
    setWorkspace((prev) => ({ ...prev, regionLinks: nextLinks }));
  };

  // --- Typology Library CRUD ---
  const resetTypologyForm = () => {
    setEditingTypologyId(null);
    setTypName('');
    setTypFootprintClass('rect');
    setTypDefaultPitch('22.5');
    setTypSeedStyle('hipped');
    setTypEra('');
    setTypTags('');
    setTypNotes('');
  };

  const handleSaveTypology = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = typName.trim();
    if (!cleanName) {
      setNotice({ kind: 'err', text: 'Typology template name is required.' });
      return;
    }
    const pitchNum = Math.max(1, Math.min(60, Number(typDefaultPitch) || 22.5));
    const now = new Date().toISOString();
    const targetId = editingTypologyId || makeLearningId('typ');
    const existing = workspace.typologies.find((t) => t.id === targetId);
    const template: TypologyTemplate = {
      id: targetId,
      name: cleanName,
      footprintClass: typFootprintClass,
      defaultPitchDeg: pitchNum,
      seedTypology: typSeedStyle,
      regionTags: typTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      era: typEra.trim(),
      notes: typNotes.trim(),
      isActive: existing ? existing.isActive : true,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };
    const nextTypologies = saveTypologyLibrary(
      existing
        ? workspace.typologies.map((t) => (t.id === targetId ? template : t))
        : [template, ...workspace.typologies]
    );
    setWorkspace((prev) => ({ ...prev, typologies: nextTypologies }));
    resetTypologyForm();
    setNotice({ kind: 'ok', text: `${existing ? 'Updated' : 'Added'} typology template "${cleanName}".` });
  };

  const handleDuplicateTypology = (t: TypologyTemplate) => {
    const now = new Date().toISOString();
    const copy: TypologyTemplate = {
      ...t,
      id: makeLearningId('typ'),
      name: `${t.name} (Copy)`,
      createdAt: now,
      updatedAt: now
    };
    const nextTypologies = saveTypologyLibrary([copy, ...workspace.typologies]);
    setWorkspace((prev) => ({ ...prev, typologies: nextTypologies }));
  };

  const handleToggleTypologyActive = (id: string) => {
    const nextTypologies = saveTypologyLibrary(
      workspace.typologies.map((t) =>
        t.id === id ? { ...t, isActive: !t.isActive, updatedAt: new Date().toISOString() } : t
      )
    );
    setWorkspace((prev) => ({ ...prev, typologies: nextTypologies }));
  };

  // --- Gold Labels handlers ---
  const handleSampleGoldSites = (count: number) => {
    if (!selectedGoldRegionId) return;
    const cache = workspace.outlineCacheByRegion[selectedGoldRegionId] || [];
    if (cache.length === 0) {
      setNotice({
        kind: 'err',
        text: 'No cached LINZ outlines in this region yet. Run bootcamp ingest on the Regions tab first.'
      });
      return;
    }
    const existingIds = new Set(
      workspace.goldLabels
        .filter((g) => g.regionId === selectedGoldRegionId)
        .map((g) => g.confirmedPrimaryOutlineId)
    );
    const sampled = sampleGoldLabelSitesFromCache({
      regionId: selectedGoldRegionId,
      cacheRecords: cache,
      count,
      existingOutlineIds: existingIds
    });
    if (sampled.length === 0) {
      setNotice({
        kind: 'err',
        text: 'No unsampled residential footprints remaining in cache for this region.'
      });
      return;
    }
    const drafts: GoldReviewDraft[] = sampled.map((s, idx) => ({
      tempId: `draft-${Date.now()}-${idx}`,
      regionId: selectedGoldRegionId,
      siteCentroid: s.siteCentroid,
      pinPoint: s.pinPoint,
      candidateOutlines: s.candidateOutlines,
      confirmedPrimaryOutlineId: s.suggestedPrimaryId,
      footprintClass: s.suggestedFootprintClass,
      confirmedTypology:
        s.suggestedFootprintClass === 'L'
          ? 'l_shape_hip'
          : s.suggestedFootprintClass === 'T'
          ? 't_shape'
          : 'hipped',
      notes: ''
    }));
    setSampleQueue(drafts);
    setActiveSampleIdx(0);
    setValidationReport(null);
    setNotice({
      kind: 'ok',
      text: `Sampled ${drafts.length} site(s) from ${cache.length} cached outlines for review.`
    });
  };

  const activeDraft = sampleQueue[activeSampleIdx] || null;

  const handleSaveActiveGoldLabel = () => {
    if (!activeDraft) return;
    const label: AerialGoldLabel = {
      id: makeLearningId('gold'),
      regionId: activeDraft.regionId,
      siteCentroid: activeDraft.siteCentroid,
      pinPoint: activeDraft.pinPoint,
      candidateOutlines: activeDraft.candidateOutlines,
      confirmedPrimaryOutlineId: activeDraft.confirmedPrimaryOutlineId,
      footprintClass: activeDraft.footprintClass,
      confirmedTypology: activeDraft.confirmedTypology,
      notes: activeDraft.notes.trim(),
      labeledBy: actorName,
      labeledAt: new Date().toISOString()
    };
    const nextGold = saveGoldLabels([label, ...workspace.goldLabels]);
    setWorkspace((prev) => ({ ...prev, goldLabels: nextGold }));
    const remaining = sampleQueue.filter((_, idx) => idx !== activeSampleIdx);
    setSampleQueue(remaining);
    setActiveSampleIdx((idx) => Math.max(0, Math.min(idx, remaining.length - 1)));
    setNotice({
      kind: 'ok',
      text: `Saved gold label (${label.footprintClass} · ${label.confirmedTypology}).`
    });
  };

  const handleValidateRanker = () => {
    if (!selectedGoldRegionId) return;
    const prof = workspace.profiles.find((p) => p.regionId === selectedGoldRegionId) || null;
    const report = validateRankerAgainstGoldLabels({
      regionId: selectedGoldRegionId,
      goldLabels: workspace.goldLabels,
      profile: prof
    });
    setValidationReport(report);
  };

  const filteredTypologies = useMemo(() => {
    const q = typologySearch.trim().toLowerCase();
    return workspace.typologies.filter((t) => {
      if (!showInactiveTypologies && !t.isActive) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.footprintClass.toLowerCase().includes(q) ||
        t.era.toLowerCase().includes(q) ||
        t.regionTags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [workspace.typologies, typologySearch, showInactiveTypologies]);

  const filteredSessionEvents = useMemo(() => {
    return events.filter((ev) => {
      if (sessionRegionFilter !== 'all') {
        const rid = String(ev.details?.region_id || '');
        if (sessionRegionFilter === 'unscoped' && rid) return false;
        if (sessionRegionFilter !== 'unscoped' && rid !== sessionRegionFilter) return false;
      }
      if (sessionTypeFilter !== 'all' && ev.type !== sessionTypeFilter) return false;
      return true;
    });
  }, [events, sessionRegionFilter, sessionTypeFilter]);

  const goldLabelsForSelectedRegion = useMemo(
    () => workspace.goldLabels.filter((g) => g.regionId === selectedGoldRegionId),
    [workspace.goldLabels, selectedGoldRegionId]
  );

  const subTabs: Array<{ id: LearningTab; label: string; count?: number }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'regions', label: 'Regions', count: workspace.regions.length },
    { id: 'profiles', label: 'Profiles', count: workspace.profiles.length },
    { id: 'typologies', label: 'Typology library', count: workspace.typologies.length },
    { id: 'gold_labels', label: 'Gold labels', count: workspace.goldLabels.length },
    { id: 'sessions', label: 'Sessions', count: events.length }
  ];

  return (
    <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-5">
      {/* Page Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>Admin Back-Office</span>
            <span>·</span>
            <span>LINZ Layer 101290 Intelligence</span>
          </div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Aerial Learning</h1>
          <p className="text-xs text-slate-600 max-w-2xl">
            Manage geographic training regions, run LINZ bootcamp ingests, review statistical area
            priors, maintain reusable roof typology templates, and audit live intake metrics.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onOpenAdminUsers && (
            <button
              type="button"
              onClick={onOpenAdminUsers}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap"
            >
              Users &amp; Roles
            </button>
          )}
          <button
            type="button"
            onClick={() => void refreshEvents()}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingEvents ? 'animate-spin' : ''}`} />
            <span>Refresh metrics</span>
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="border-b border-slate-200 bg-white rounded-t-xl px-3 flex items-center gap-1 overflow-x-auto">
        {subTabs.map((tab) => {
          const isActive = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              className={`px-3 py-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                isActive
                  ? 'border-sky-600 text-sky-700'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span className="font-mono tabular-nums text-[11px] text-slate-400">
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {notice && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
            notice.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-semibold underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Active Background Ingest Banner */}
      {activeIngestJob && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="font-semibold text-slate-900 flex items-center gap-2">
              <Database className="w-4 h-4 text-sky-600" />
              <span>
                LINZ Bootcamp Ingest ·{' '}
                {workspace.regions.find((r) => r.id === activeIngestJob.regionId)?.name ||
                  activeIngestJob.regionId}
              </span>
              <span className="font-mono tabular-nums text-slate-500">
                ({activeIngestJob.status})
              </span>
            </div>
            <div className="flex items-center gap-3 font-mono tabular-nums text-slate-600">
              <span>
                Cells {activeIngestJob.cellsCompleted}/{activeIngestJob.totalCells}
              </span>
              <span>{activeIngestJob.outlinesFetched} outlines</span>
              {(activeIngestJob.status === 'queued' || activeIngestJob.status === 'running') && (
                <button
                  type="button"
                  onClick={() => void handleCancelIngest()}
                  className="px-2 py-1 rounded border border-rose-200 text-rose-700 hover:bg-rose-50 font-sans font-medium cursor-pointer flex items-center gap-1"
                >
                  <Square className="w-3 h-3" />
                  <span>Cancel</span>
                </button>
              )}
            </div>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                activeIngestJob.status === 'failed'
                  ? 'bg-rose-500'
                  : activeIngestJob.status === 'completed'
                  ? 'bg-emerald-600'
                  : 'bg-sky-600'
              }`}
              style={{ width: `${Math.max(4, activeIngestJob.progressPct)}%` }}
            />
          </div>
          {activeIngestJob.error && (
            <p className="text-xs text-rose-700">{activeIngestJob.error}</p>
          )}
        </div>
      )}

      {/* 1. OVERVIEW TAB */}
      {activeSubTab === 'overview' && (
        <div className="space-y-5">
          {/* Global KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Aerial Sessions (30d)
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {globalMetrics.sessionVolume30d}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-1">
                {globalMetrics.totalSessions} total logged
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Primary Hit Rate (Rank #1)
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-sky-700 mt-1">
                {globalMetrics.primaryHitRatePct !== null
                  ? `${globalMetrics.primaryHitRatePct}%`
                  : '—'}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-1">
                {globalMetrics.primaryEvaluatedCount} ranked sessions
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Zero-Override Rate
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                {globalMetrics.zeroOverrideRatePct !== null
                  ? `${globalMetrics.zeroOverrideRatePct}%`
                  : '—'}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                No trace, split, or switch
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Import Completion
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {globalMetrics.importCompletionRatePct !== null
                  ? `${globalMetrics.importCompletionRatePct}%`
                  : '—'}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-1">
                {globalMetrics.importedSessionsCount} of {globalMetrics.locatedSessionsCount}{' '}
                located
              </div>
            </div>
          </div>

          {/* Confidence Auto-Seed KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Auto-Seed Rate (High Conf.)
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                {globalMetrics.autoSeedRatePct !== null
                  ? `${globalMetrics.autoSeedRatePct}%`
                  : '—'}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-1">
                {globalMetrics.autoSeededCount} auto-seeded sessions
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Auto-Seed Override Rate
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-1">
                {globalMetrics.autoSeedOverriddenRatePct !== null
                  ? `${globalMetrics.autoSeedOverriddenRatePct}%`
                  : '—'}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Auto-seeded then still overridden
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Median Locate → Import
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-sky-700 mt-1">
                {globalMetrics.medianLocateToImportSec !== null
                  ? `${globalMetrics.medianLocateToImportSec}s`
                  : '—'}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Time from pin locate to ExactRoofing import
              </div>
            </div>
          </div>

          {/* Hypothesis Quality Audit */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Hypothesis Quality Audit
                </h2>
                <p className="text-xs text-slate-500">
                  Calibrated class mix, auto-typology selection, confidence distribution, and
                  High-confidence typology override rate
                </p>
              </div>
              {hypothesisAudit.cacheTotalOutlines > 0 && (
                <button
                  type="button"
                  onClick={handleReclassifyAllCaches}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Re-classify Caches & Profiles</span>
                </button>
              )}
            </div>

            <div className="p-5 space-y-4">
              {/* Top calibration KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    High + Typology Changed
                  </div>
                  <div
                    className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${
                      hypothesisAudit.highTypologyChangedRatePct !== null &&
                      hypothesisAudit.highTypologyChangedRatePct > 15
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {hypothesisAudit.highTypologyChangedRatePct !== null
                      ? `${hypothesisAudit.highTypologyChangedRatePct}%`
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                    {hypothesisAudit.highTypologyChangedCount} of{' '}
                    {hypothesisAudit.highConfidenceSessionsCount} High sessions
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Primary Override Rate
                  </div>
                  <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    {hypothesisAudit.primaryOverrideRatePct !== null
                      ? `${hypothesisAudit.primaryOverrideRatePct}%`
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                    {hypothesisAudit.primaryOverriddenCount} of{' '}
                    {hypothesisAudit.primaryEvaluatedCount} primary picks changed
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Cached Main-Roof Share
                  </div>
                  <div className="text-xl font-bold font-mono tabular-nums text-sky-700 mt-0.5">
                    {hypothesisAudit.cachePrimarySizedPct !== null
                      ? `${hypothesisAudit.cachePrimarySizedPct}%`
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                    {hypothesisAudit.cacheMainOutlines} main (55–560 m²) of{' '}
                    {hypothesisAudit.cacheTotalOutlines} cached
                  </div>
                </div>
              </div>

              {/* Visual Verification KPIs (Scale + Roof Type) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-lg border border-slate-200 bg-white px-4 py-2.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Visual High Veto Rate
                  </div>
                  <div
                    className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${
                      hypothesisAudit.visualVetoedHighRatePct !== null &&
                      hypothesisAudit.visualVetoedHighRatePct > 20
                        ? 'text-amber-700'
                        : 'text-slate-900'
                    }`}
                  >
                    {hypothesisAudit.visualVetoedHighRatePct !== null
                      ? `${hypothesisAudit.visualVetoedHighRatePct}%`
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                    {hypothesisAudit.visualVetoedHighCount} vetoed of{' '}
                    {hypothesisAudit.visualEvaluatedCount} photo-checked
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white px-4 py-2.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Visual Typology Switch Rate
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-indigo-700 mt-0.5">
                    {hypothesisAudit.visualTypologySwitchedRatePct !== null
                      ? `${hypothesisAudit.visualTypologySwitchedRatePct}%`
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                    {hypothesisAudit.visualTypologySwitchedCount} auto-switched of{' '}
                    {hypothesisAudit.visualEvaluatedCount} checked
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white px-4 py-2.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Visual Checks · Skipped
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    {hypothesisAudit.visualEvaluatedCount}
                    <span className="text-xs font-normal text-slate-400">
                      {' '}
                      · {hypothesisAudit.visualSkippedCount} skipped
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                    Scale + type gate before auto-seed
                  </div>
                </div>
              </div>

              {/* Distribution Breakdowns */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                {/* 1. Footprint Class Mix */}
                <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                      Footprint Class Mix
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      {hypothesisAudit.liveSessionCount > 0 ? 'Live · Cache' : 'Cache'}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {hypothesisAudit.cacheClassMix.map((bucket) => {
                      const liveBucket = hypothesisAudit.liveClassMix.find(
                        (l) => l.key === bucket.key
                      );
                      return (
                        <div key={bucket.key} className="space-y-0.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-medium text-slate-700">{bucket.label}</span>
                            <span className="font-mono tabular-nums text-slate-600">
                              {hypothesisAudit.liveSessionCount > 0 && liveBucket
                                ? `${liveBucket.pct}%`
                                : `${bucket.pct}%`}
                              {hypothesisAudit.cacheTotalOutlines > 0 &&
                              hypothesisAudit.liveSessionCount > 0
                                ? ` · cache ${bucket.pct}%`
                                : ''}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full bg-sky-500"
                              style={{
                                width: `${Math.min(
                                  100,
                                  hypothesisAudit.liveSessionCount > 0 && liveBucket
                                    ? liveBucket.pct
                                    : bucket.pct
                                )}%`
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Auto Typology Mix */}
                <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                      Auto Typology Mix
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      {hypothesisAudit.liveSessionCount} sess
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {hypothesisAudit.autoTypologyMix
                      .filter((b) => b.count > 0 || b.key !== 'envelope_only')
                      .slice(0, 6)
                      .map((bucket) => (
                        <div key={bucket.key} className="space-y-0.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-medium text-slate-700">{bucket.label}</span>
                            <span className="font-mono tabular-nums text-slate-600">
                              {bucket.pct}% ({bucket.count})
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full bg-emerald-500"
                              style={{ width: `${Math.min(100, bucket.pct)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                  </div>
                </div>

                {/* 3. Confidence Tier Mix */}
                <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                      Confidence Tier Mix
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">Calibrated</span>
                  </div>
                  <div className="space-y-1.5">
                    {hypothesisAudit.confidenceTierMix.map((bucket) => (
                      <div key={bucket.key} className="space-y-0.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-medium text-slate-700">{bucket.label}</span>
                          <span className="font-mono tabular-nums text-slate-600">
                            {bucket.pct}% ({bucket.count})
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full ${
                              bucket.key === 'high'
                                ? 'bg-emerald-500'
                                : bucket.key === 'medium'
                                ? 'bg-amber-500'
                                : 'bg-rose-500'
                            }`}
                            style={{ width: `${Math.min(100, bucket.pct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 4. Primary Role Mix */}
                <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                      Primary Role Mix
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">#1 Ranked</span>
                  </div>
                  <div className="space-y-1.5">
                    {hypothesisAudit.primaryRoleMix.map((bucket) => (
                      <div key={bucket.key} className="space-y-0.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-medium text-slate-700">{bucket.label}</span>
                          <span className="font-mono tabular-nums text-slate-600">
                            {bucket.pct}% ({bucket.count})
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full ${
                              bucket.key === 'main' ? 'bg-indigo-500' : 'bg-amber-500'
                            }`}
                            style={{ width: `${Math.min(100, bucket.pct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Training Regions Summary Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Training Regions</h2>
                <p className="text-xs text-slate-500">
                  Active geographic priors and per-region ranker hit performance
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveSubTab('regions')}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Manage Regions</span>
              </button>
            </div>

            {workspace.regions.length === 0 ? (
              <div className="p-8 text-center space-y-2 text-xs text-slate-500">
                <p className="font-semibold text-slate-800">No training regions defined yet</p>
                <p>
                  Define any NZ suburb, postal code, or custom bounding box on the Regions tab to
                  ingest LINZ Layer 101290 outlines and compute local priors.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Region</th>
                      <th className="px-4 py-2.5 font-semibold">Status</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Outlines</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Sessions (30d)</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Hit Rate</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Zero-Override</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Runtime Priors</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {workspace.regions.map((region) => {
                      const rm = regionMetricsMap.get(region.id);
                      return (
                        <tr key={region.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedProfileRegionId(region.id);
                                setActiveSubTab('profiles');
                              }}
                              className="font-semibold text-slate-900 hover:text-sky-700 cursor-pointer text-left"
                            >
                              {region.name}
                            </button>
                            <div className="text-[11px] text-slate-500">
                              {region.type.replace('_', ' ')}
                              {region.postalCodes.length > 0 &&
                                ` · ${region.postalCodes.join(', ')}`}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-slate-700 capitalize">
                            {region.status} · v{region.profileVersion}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                            {region.outlineCount}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                            {rm?.sessionVolume30d ?? 0}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                            {rm?.primaryHitRatePct !== null && rm?.primaryHitRatePct !== undefined
                              ? `${rm.primaryHitRatePct}%`
                              : '—'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                            {rm?.zeroOverrideRatePct !== null &&
                            rm?.zeroOverrideRatePct !== undefined
                              ? `${rm.zeroOverrideRatePct}%`
                              : '—'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleToggleRegionPriors(region)}
                              className={`text-xs font-semibold cursor-pointer ${
                                region.priorsActive
                                  ? 'text-emerald-700 hover:text-emerald-900'
                                  : 'text-slate-500 hover:text-slate-900'
                              }`}
                            >
                              {region.priorsActive ? 'Active · Pause' : 'Paused · Activate'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Recent Aerial Sessions */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Recent Aerial Activity</h2>
              <button
                type="button"
                onClick={() => setActiveSubTab('sessions')}
                className="text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
              >
                View all sessions
              </button>
            </div>
            {events.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 text-center">
                No aerial intake events recorded yet. Open Aerial Measure on a job to log live
                sessions.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {events.slice(0, 8).map((ev) => {
                  const proj = projectNameMap.get(ev.project_id);
                  return (
                    <div
                      key={ev.id}
                      className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-900">{ev.title}</span>
                        <span className="text-slate-500 ml-2">
                          {proj ? `${proj.projectNumber} · ${proj.siteAddress}` : ev.project_id}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-[11px] text-slate-500 font-mono tabular-nums shrink-0">
                        <span>{ev.type}</span>
                        {Boolean(ev.details?.region_name) && (
                          <span className="font-sans text-sky-700">
                            {String(ev.details.region_name)}
                          </span>
                        )}
                        <span>{new Date(ev.created_at).toLocaleString('en-NZ')}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. REGIONS TAB */}
      {activeSubTab === 'regions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Form */}
          <form
            onSubmit={handleSaveRegion}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3.5 h-fit"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                {editingRegionId ? 'Edit Training Region' : 'New Training Region'}
              </h2>
              {editingRegionId && (
                <button
                  type="button"
                  onClick={resetRegionForm}
                  className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Cancel edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Region Name</label>
                <input
                  type="text"
                  value={regionName}
                  onChange={(e) => setRegionName(e.target.value)}
                  placeholder="e.g. Glenfield, North Shore"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-900"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Type</label>
                <select
                  value={regionType}
                  onChange={(e) => setRegionType(e.target.value as TrainingRegionType)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white"
                >
                  <option value="suburb">Suburb</option>
                  <option value="postal_code">Postal Code</option>
                  <option value="custom">Custom BBox</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  Postal Codes (CSV)
                </label>
                <input
                  type="text"
                  value={regionPostalCodes}
                  onChange={(e) => setRegionPostalCodes(e.target.value)}
                  placeholder="e.g. 0629, 0627"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-mono text-slate-900"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  Address Aliases (CSV)
                </label>
                <input
                  type="text"
                  value={regionAliases}
                  onChange={(e) => setRegionAliases(e.target.value)}
                  placeholder="e.g. Wairau, Bayview"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-900"
                />
              </div>
            </div>

            {/* Bounding Box + Free NZ Lookup */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">
                  NZ Bounding Box (WGS84)
                </label>
                <button
                  type="button"
                  disabled={boundsLookupBusy}
                  onClick={() => void handleAutoFillBounds()}
                  className="text-xs font-semibold text-sky-700 hover:text-sky-900 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>{boundsLookupBusy ? 'Looking up...' : 'Auto-fill NZ Bounds'}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={bboxMinLat}
                  onChange={(e) => setBboxMinLat(e.target.value)}
                  placeholder="Min Lat (South)"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono tabular-nums"
                />
                <input
                  type="text"
                  value={bboxMaxLat}
                  onChange={(e) => setBboxMaxLat(e.target.value)}
                  placeholder="Max Lat (North)"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono tabular-nums"
                />
                <input
                  type="text"
                  value={bboxMinLng}
                  onChange={(e) => setBboxMinLng(e.target.value)}
                  placeholder="Min Lng (West)"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono tabular-nums"
                />
                <input
                  type="text"
                  value={bboxMaxLng}
                  onChange={(e) => setBboxMaxLng(e.target.value)}
                  placeholder="Max Lng (East)"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Status</label>
                <select
                  value={regionStatus}
                  onChange={(e) => setRegionStatus(e.target.value as TrainingRegionStatus)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white"
                >
                  <option value="draft">Draft</option>
                  <option value="ready">Ready</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
              <label className="flex items-center gap-2 pt-5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={regionPriorsActive}
                  onChange={(e) => setRegionPriorsActive(e.target.checked)}
                  className="rounded border-slate-300 text-sky-600"
                />
                <span>Use priors in live intake</span>
              </label>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">
                Curator Note (internal)
              </label>
              <textarea
                rows={2}
                value={regionCuratorNote}
                onChange={(e) => setRegionCuratorNote(e.target.value)}
                placeholder="Notes on subdivision stock, steep infill sites, or shared driveways..."
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-900"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              {editingRegionId ? 'Save Region Changes' : 'Create Training Region'}
            </button>
          </form>

          {/* Regions List + Actions */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">Configured Regions</h2>
              <p className="text-xs text-slate-500">
                Run rate-limited LINZ Layer 101290 bootcamp ingest to populate area statistics
              </p>
            </div>
            {workspace.regions.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Create a training region on the left and click Run Bootcamp Ingest to cache LINZ
                Layer 101290 outlines.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {workspace.regions.map((region) => {
                  const cacheCount = (workspace.outlineCacheByRegion[region.id] || []).length;
                  const isRunningHere =
                    activeIngestJob?.regionId === region.id &&
                    (activeIngestJob.status === 'queued' || activeIngestJob.status === 'running');
                  return (
                    <div key={region.id} className="p-4 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                            <span>{region.name}</span>
                            <span className="text-xs font-normal text-slate-500">
                              · {region.type.replace('_', ' ')} · {region.status}
                            </span>
                            {region.priorsActive && (
                              <span className="text-xs font-semibold text-emerald-700">
                                · Priors active
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                            Outlines: {cacheCount || region.outlineCount} · Profile v
                            {region.profileVersion}
                            {region.postalCodes.length > 0 &&
                              ` · Postcodes: ${region.postalCodes.join(', ')}`}
                            {region.lastIngestAt &&
                              ` · Ingested ${new Date(region.lastIngestAt).toLocaleDateString('en-NZ')}`}
                          </div>
                          {region.bbox && (
                            <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                              BBox [{region.bbox.minLat.toFixed(4)}, {region.bbox.minLng.toFixed(4)}]
                              {' → '}
                              [{region.bbox.maxLat.toFixed(4)}, {region.bbox.maxLng.toFixed(4)}]
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={isRunningHere}
                          onClick={() => void handleRunBootcampIngest(region)}
                          className="px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Play className="w-3 h-3" />
                          <span>{isRunningHere ? 'Ingesting...' : 'Run Bootcamp Ingest'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRecomputeProfile(region.id)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                        >
                          Recompute Profile
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedProfileRegionId(region.id);
                            setActiveSubTab('profiles');
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                        >
                          Inspect Profile
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleRegionPriors(region)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                        >
                          {region.priorsActive ? 'Pause Priors' : 'Activate Priors'}
                        </button>
                        <button
                          type="button"
                          onClick={() => loadRegionIntoForm(region)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. PROFILES TAB */}
      {activeSubTab === 'profiles' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <label className="text-xs font-semibold text-slate-700">Region Profile</label>
              <select
                value={selectedProfileRegionId}
                onChange={(e) => setSelectedProfileRegionId(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white"
              >
                {workspace.regions.length === 0 && <option value="">No regions available</option>}
                {workspace.regions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} (v{r.profileVersion})
                  </option>
                ))}
              </select>
            </div>
            {selectedProfileRegionId && (
              <button
                type="button"
                onClick={() => handleRecomputeProfile(selectedProfileRegionId)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Recompute from Cache
              </button>
            )}
          </div>

          {!activeProfile ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              No profile computed for this region yet. Run Bootcamp Ingest on the Regions tab to
              derive statistical priors from LINZ Layer 101290.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Statistical Breakdown */}
              <div className="lg:col-span-7 space-y-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-slate-900">
                      Derived LINZ Area Statistics (v{activeProfile.profileVersion})
                    </h2>
                    <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                      Computed {new Date(activeProfile.computedAt).toLocaleString('en-NZ')}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        Main Area p25/p50/p75
                      </div>
                      <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-1">
                        {Math.round(activeProfile.mainRoofArea.p25)} /{' '}
                        {Math.round(activeProfile.mainRoofArea.p50)} /{' '}
                        {Math.round(activeProfile.mainRoofArea.p75)} m²
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        n={activeProfile.mainRoofArea.count}
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        Garage / Main Ratio
                      </div>
                      <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-1">
                        {(activeProfile.secondaryGarageRatio.avgRatio * 100).toFixed(0)}%
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        p50 {(activeProfile.secondaryGarageRatio.p50 * 100).toFixed(0)}%
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        Separation p50
                      </div>
                      <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-1">
                        {activeProfile.typicalSeparationM.p50.toFixed(1)} m
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        p25 {activeProfile.typicalSeparationM.p25.toFixed(1)} m
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        Density (50m radius)
                      </div>
                      <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-1">
                        {activeProfile.candidateDensity.mean50m.toFixed(1)} avg
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        max {activeProfile.candidateDensity.max50m}
                      </div>
                    </div>
                  </div>

                  {/* Footprint Shape Mix */}
                  <div className="space-y-2 pt-2 border-t border-slate-100">
                    <div className="text-xs font-semibold text-slate-700">
                      Footprint Class Distribution ({activeProfile.footprintClassMix.total} main
                      buildings)
                    </div>
                    <div className="space-y-2">
                      {FOOTPRINT_CLASSES.map((cls) => {
                        const count = activeProfile.footprintClassMix[cls];
                        const total = Math.max(1, activeProfile.footprintClassMix.total);
                        const pct = Math.round((count / total) * 100);
                        return (
                          <div key={cls} className="flex items-center gap-3 text-xs">
                            <span className="w-16 font-mono text-slate-700">{cls}</span>
                            <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className="h-full bg-sky-600"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="w-20 text-right font-mono tabular-nums text-slate-600">
                              {count} ({pct}%)
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Human Notes & Overrides */}
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-slate-500" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Estimator Priors &amp; Band Controls
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 text-xs text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={activeProfile.overrideUseInRanking}
                        onChange={(e) =>
                          updateProfileRecord(activeProfile.regionId, (p) => ({
                            ...p,
                            overrideUseInRanking: e.target.checked
                          }))
                        }
                        className="rounded border-slate-300 text-sky-600"
                      />
                      <span>Use area profile bias in outline ranking</span>
                    </label>
                    <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 text-xs text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={activeProfile.overrideUseInTypologySuggest}
                        onChange={(e) =>
                          updateProfileRecord(activeProfile.regionId, (p) => ({
                            ...p,
                            overrideUseInTypologySuggest: e.target.checked
                          }))
                        }
                        className="rounded border-slate-300 text-sky-600"
                      />
                      <span>Use regional typology defaults in suggestions</span>
                    </label>
                  </div>

                  {/* Lock Main Area Band */}
                  <div className="rounded-lg border border-slate-200 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">
                        Main Roof Area Band Override (m²)
                      </span>
                      {activeProfile.lockedMainAreaBand && (
                        <span className="font-mono tabular-nums text-sky-700 font-semibold">
                          Locked {activeProfile.lockedMainAreaBand.minM2}–
                          {activeProfile.lockedMainAreaBand.maxM2} m²
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        value={bandMinInput}
                        onChange={(e) => setBandMinInput(e.target.value)}
                        placeholder="Min m²"
                        className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono tabular-nums"
                      />
                      <span className="text-xs text-slate-400">to</span>
                      <input
                        type="number"
                        value={bandMaxInput}
                        onChange={(e) => setBandMaxInput(e.target.value)}
                        placeholder="Max m²"
                        className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={handleLockAreaBand}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                      >
                        Lock Main Area Band
                      </button>
                      {activeProfile.lockedMainAreaBand && (
                        <button
                          type="button"
                          onClick={handleUnlockAreaBand}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs text-slate-700 cursor-pointer"
                        >
                          Unlock
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Soft Curator Character Note */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      Area Character Notes (surfaced softly in Aerial Intake)
                    </label>
                    <textarea
                      rows={3}
                      value={activeProfile.humanNotes}
                      onChange={(e) =>
                        updateProfileRecord(activeProfile.regionId, (p) => ({
                          ...p,
                          humanNotes: e.target.value
                        }))
                      }
                      placeholder="e.g. Predominantly 1970s brick & tile hip/L-hip houses + detached front garages along narrow driveways."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900"
                    />
                  </div>
                </div>
              </div>

              {/* Preferred Typologies for this Region */}
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4 h-fit">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Preferred Typologies for Region
                  </h3>
                  <p className="text-xs text-slate-500">
                    Ordered defaults suggested first when an estimator opens this region
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={attachTypologyId}
                    onChange={(e) => setAttachTypologyId(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
                  >
                    <option value="">Select typology template to attach...</option>
                    {workspace.typologies
                      .filter(
                        (t) =>
                          t.isActive &&
                          !regionLinksForSelected.some((l) => l.typologyId === t.id)
                      )
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.footprintClass} · {t.defaultPitchDeg}°)
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    disabled={!attachTypologyId}
                    onClick={() => {
                      handleAttachTypologyToRegion(selectedProfileRegionId, attachTypologyId);
                      setAttachTypologyId('');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-45 text-white text-xs font-semibold cursor-pointer"
                  >
                    Attach
                  </button>
                </div>

                {regionLinksForSelected.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded-lg">
                    No preferred templates attached. Global footprint shape matching will be used.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {regionLinksForSelected.map((link, idx) => {
                      const tpl = workspace.typologies.find((t) => t.id === link.typologyId);
                      if (!tpl) return null;
                      return (
                        <div
                          key={link.id}
                          className="p-3 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">
                              #{idx + 1} · {tpl.name}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                              {tpl.footprintClass} · {tpl.defaultPitchDeg}° · {tpl.seedTypology}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() =>
                                handleMoveRegionLink(selectedProfileRegionId, link.id, -1)
                              }
                              className="p-1 rounded border border-slate-200 text-slate-600 disabled:opacity-35 cursor-pointer"
                              title="Move up"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === regionLinksForSelected.length - 1}
                              onClick={() =>
                                handleMoveRegionLink(selectedProfileRegionId, link.id, 1)
                              }
                              className="p-1 rounded border border-slate-200 text-slate-600 disabled:opacity-35 cursor-pointer"
                              title="Move down"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveRegionLink(link.id)}
                              className="p-1 rounded border border-slate-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Remove"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. TYPOLOGY LIBRARY TAB */}
      {activeSubTab === 'typologies' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleSaveTypology}
            className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3 h-fit"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                {editingTypologyId ? 'Edit Typology Template' : 'Add Roof Pattern'}
              </h2>
              {editingTypologyId && (
                <button
                  type="button"
                  onClick={resetTypologyForm}
                  className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Template Name</label>
              <input
                type="text"
                value={typName}
                onChange={(e) => setTypName(e.target.value)}
                placeholder="e.g. 1970s Brick & Tile Hip"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Shape</label>
                <select
                  value={typFootprintClass}
                  onChange={(e) => setTypFootprintClass(e.target.value as FootprintClass)}
                  className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
                >
                  {FOOTPRINT_CLASSES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Pitch (°)</label>
                <input
                  type="number"
                  step={0.5}
                  min={1}
                  max={60}
                  value={typDefaultPitch}
                  onChange={(e) => setTypDefaultPitch(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Seed</label>
                <select
                  value={typSeedStyle}
                  onChange={(e) => setTypSeedStyle(e.target.value as AerialTypologyTemplate)}
                  className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
                >
                  {TYPOLOGY_STYLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Era</label>
                <input
                  type="text"
                  value={typEra}
                  onChange={(e) => setTypEra(e.target.value)}
                  placeholder="e.g. 1970s–1990s"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Tags (CSV)</label>
                <input
                  type="text"
                  value={typTags}
                  onChange={(e) => setTypTags(e.target.value)}
                  placeholder="re-roof, tile"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Notes</label>
              <textarea
                rows={2}
                value={typNotes}
                onChange={(e) => setTypNotes(e.target.value)}
                placeholder="Practical estimating notes for site team..."
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              {editingTypologyId ? 'Save Template' : 'Create Template'}
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={typologySearch}
                  onChange={(e) => setTypologySearch(e.target.value)}
                  placeholder="Search templates, footprint shapes, eras..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showInactiveTypologies}
                  onChange={(e) => setShowInactiveTypologies(e.target.checked)}
                  className="rounded border-slate-300 text-sky-600"
                />
                <span>Show archived/inactive</span>
              </label>
            </div>

            <div className="divide-y divide-slate-100">
              {filteredTypologies.map((tpl) => (
                <div key={tpl.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-sm font-semibold ${
                          tpl.isActive ? 'text-slate-900' : 'text-slate-400 line-through'
                        }`}
                      >
                        {tpl.name}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-sky-700">
                        · {tpl.footprintClass} · {tpl.defaultPitchDeg}° · {tpl.seedTypology}
                      </span>
                      {tpl.era && (
                        <span className="text-[11px] text-slate-500">· {tpl.era}</span>
                      )}
                    </div>
                    {tpl.notes && <p className="text-xs text-slate-600">{tpl.notes}</p>}
                    {tpl.regionTags.length > 0 && (
                      <div className="text-[11px] text-slate-400">
                        {tpl.regionTags.join(' · ')}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTypologyId(tpl.id);
                        setTypName(tpl.name);
                        setTypFootprintClass(tpl.footprintClass);
                        setTypDefaultPitch(String(tpl.defaultPitchDeg));
                        setTypSeedStyle(tpl.seedTypology);
                        setTypEra(tpl.era);
                        setTypTags(tpl.regionTags.join(', '));
                        setTypNotes(tpl.notes);
                      }}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicateTypology(tpl)}
                      className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
                      title="Duplicate template"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleTypologyActive(tpl.id)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                    >
                      {tpl.isActive ? 'Disable' : 'Enable'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 5. GOLD LABELS TAB */}
      {activeSubTab === 'gold_labels' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-xs font-semibold text-slate-700">Region</label>
              <select
                value={selectedGoldRegionId}
                onChange={(e) => {
                  setSelectedGoldRegionId(e.target.value);
                  setValidationReport(null);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
              >
                {workspace.regions.length === 0 && <option value="">No regions defined</option>}
                {workspace.regions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({(workspace.outlineCacheByRegion[r.id] || []).length} cached)
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={!selectedGoldRegionId}
                onClick={() => handleSampleGoldSites(5)}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-xs font-semibold cursor-pointer"
              >
                Sample 5 Sites
              </button>
              <button
                type="button"
                disabled={!selectedGoldRegionId}
                onClick={() => handleSampleGoldSites(10)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-45 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Sample 10 Sites
              </button>
            </div>

            <button
              type="button"
              disabled={goldLabelsForSelectedRegion.length === 0}
              onClick={handleValidateRanker}
              className="px-3.5 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-45 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Target className="w-3.5 h-3.5" />
              <span>Validate Ranker ({goldLabelsForSelectedRegion.length} Gold)</span>
            </button>
          </div>

          {/* Interactive Gold Label Review Queue */}
          {activeDraft && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900">
                    Review Site {activeSampleIdx + 1} of {sampleQueue.length}
                  </span>
                  <span className="font-mono tabular-nums text-slate-500">
                    {activeDraft.pinPoint.lat.toFixed(5)}, {activeDraft.pinPoint.lng.toFixed(5)} ·{' '}
                    {activeDraft.candidateOutlines.length} candidates
                  </span>
                </div>
                <GoldSiteSvgPreview
                  pinPoint={activeDraft.pinPoint}
                  siteCentroid={activeDraft.siteCentroid}
                  candidates={activeDraft.candidateOutlines}
                  selectedPrimaryId={activeDraft.confirmedPrimaryOutlineId}
                  onSelectPrimary={(id) =>
                    setSampleQueue((prev) =>
                      prev.map((d, idx) =>
                        idx === activeSampleIdx ? { ...d, confirmedPrimaryOutlineId: id } : d
                      )
                    )
                  }
                />
              </div>

              <div className="lg:col-span-5 space-y-3 flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-700">
                      Confirmed Primary Outline ID
                    </label>
                    <select
                      value={activeDraft.confirmedPrimaryOutlineId}
                      onChange={(e) =>
                        setSampleQueue((prev) =>
                          prev.map((d, idx) =>
                            idx === activeSampleIdx
                              ? { ...d, confirmedPrimaryOutlineId: e.target.value }
                              : d
                          )
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                    >
                      {activeDraft.candidateOutlines.map((c) => (
                        <option key={c.id} value={c.id}>
                          #{c.id} · {Math.round(c.areaM2)} m²
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-slate-700">
                        Footprint Class
                      </label>
                      <select
                        value={activeDraft.footprintClass}
                        onChange={(e) =>
                          setSampleQueue((prev) =>
                            prev.map((d, idx) =>
                              idx === activeSampleIdx
                                ? { ...d, footprintClass: e.target.value as FootprintClass }
                                : d
                            )
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
                      >
                        {FOOTPRINT_CLASSES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-slate-700">
                        Roof Typology
                      </label>
                      <select
                        value={activeDraft.confirmedTypology}
                        onChange={(e) =>
                          setSampleQueue((prev) =>
                            prev.map((d, idx) =>
                              idx === activeSampleIdx
                                ? {
                                    ...d,
                                    confirmedTypology: e.target.value as AerialTypologyTemplate
                                  }
                                : d
                            )
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
                      >
                        {TYPOLOGY_STYLE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-700">
                      Review Note (optional)
                    </label>
                    <input
                      type="text"
                      value={activeDraft.notes}
                      onChange={(e) =>
                        setSampleQueue((prev) =>
                          prev.map((d, idx) =>
                            idx === activeSampleIdx ? { ...d, notes: e.target.value } : d
                          )
                        )
                      }
                      placeholder="e.g. Rear infill behind main dwelling"
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={handleSaveActiveGoldLabel}
                    className="flex-1 py-2 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Confirm &amp; Save Gold Label</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const remaining = sampleQueue.filter((_, idx) => idx !== activeSampleIdx);
                      setSampleQueue(remaining);
                      setActiveSampleIdx((i) => Math.max(0, Math.min(i, remaining.length - 1)));
                    }}
                    className="px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs text-slate-600 cursor-pointer"
                  >
                    Skip
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Offline Ranker Validation Benchmark Report */}
          {validationReport && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  Offline Ranker Validation Benchmark ({validationReport.totalGoldSites} sites)
                </h3>
                <span
                  className={`text-xs font-mono tabular-nums font-semibold ${
                    validationReport.deltaPct >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  Profile Bias Delta: {validationReport.deltaPct >= 0 ? '+' : ''}
                  {validationReport.deltaPct}%
                </span>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="rounded-lg border border-slate-200 p-3">
                  <div className="text-[11px] text-slate-500 uppercase tracking-wider">
                    Baseline Global Ranker
                  </div>
                  <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    {validationReport.baselineHitRatePct}% ({validationReport.baselineHits}/
                    {validationReport.totalGoldSites})
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 p-3">
                  <div className="text-[11px] text-slate-500 uppercase tracking-wider">
                    With Region Profile Priors
                  </div>
                  <div className="text-xl font-bold font-mono tabular-nums text-sky-700 mt-0.5">
                    {validationReport.biasedHitRatePct}% ({validationReport.biasedHits}/
                    {validationReport.totalGoldSites})
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Saved Gold Labels Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Confirmed Gold Labels ({goldLabelsForSelectedRegion.length})
              </h3>
            </div>
            {goldLabelsForSelectedRegion.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No gold labels recorded for this region yet. Click Sample 5 Sites to start labeling.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Primary Outline</th>
                    <th className="px-4 py-2.5 font-semibold">Class</th>
                    <th className="px-4 py-2.5 font-semibold">Typology</th>
                    <th className="px-4 py-2.5 font-semibold">Notes</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Labeled</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {goldLabelsForSelectedRegion.map((g) => (
                    <tr key={g.id}>
                      <td className="px-4 py-2.5 font-mono text-slate-900">
                        #{g.confirmedPrimaryOutlineId} ({g.candidateOutlines.length} cands)
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-700">{g.footprintClass}</td>
                      <td className="px-4 py-2.5 text-slate-700">{g.confirmedTypology}</td>
                      <td className="px-4 py-2.5 text-slate-500">{g.notes || '—'}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">
                        {g.labeledBy} · {new Date(g.labeledAt).toLocaleDateString('en-NZ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* 6. SESSIONS TAB */}
      {activeSubTab === 'sessions' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Activity className="w-4 h-4 text-slate-500" />
              <span>Aerial Event Audit Log ({filteredSessionEvents.length})</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={sessionRegionFilter}
                onChange={(e) => setSessionRegionFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
              >
                <option value="all">All Regions</option>
                <option value="unscoped">Outside Training Regions</option>
                {workspace.regions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <select
                value={sessionTypeFilter}
                onChange={(e) => setSessionTypeFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
              >
                <option value="all">All Event Types</option>
                <option value="aerial_located">aerial_located</option>
                <option value="aerial_confidence_scored">aerial_confidence_scored</option>
                <option value="aerial_auto_seeded">aerial_auto_seeded</option>
                <option value="aerial_typology_chosen">aerial_typology_chosen</option>
                <option value="aerial_primary_selected">aerial_primary_selected</option>
                <option value="aerial_outline_overridden">aerial_outline_overridden</option>
                <option value="aerial_measure_seeded">aerial_measure_seeded</option>
                <option value="aerial_imported">aerial_imported</option>
              </select>
            </div>
          </div>

          {filteredSessionEvents.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No matching aerial events logged yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Timestamp</th>
                    <th className="px-4 py-2.5 font-semibold">Project</th>
                    <th className="px-4 py-2.5 font-semibold">Event Type</th>
                    <th className="px-4 py-2.5 font-semibold">Region</th>
                    <th className="px-4 py-2.5 font-semibold">Summary</th>
                    <th className="px-4 py-2.5 font-semibold">Actor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSessionEvents.map((ev) => {
                    const proj = projectNameMap.get(ev.project_id);
                    const regionLabel = ev.details?.region_name
                      ? String(ev.details.region_name)
                      : 'Global NZ';
                    return (
                      <tr key={ev.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {new Date(ev.created_at).toLocaleString('en-NZ')}
                        </td>
                        <td className="px-4 py-2.5 text-slate-900">
                          {proj ? `${proj.projectNumber} · ${proj.clientName}` : ev.project_id}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-sky-700 whitespace-nowrap">
                          {ev.type}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap">
                          {regionLabel}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">{ev.title}</td>
                        <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">
                          {ev.actor?.full_name || ev.actor_id}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
