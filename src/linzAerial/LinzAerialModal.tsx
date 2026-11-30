import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  Compass,
  Crosshair,
  Layers,
  MapPin,
  Minus,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import type { Project } from '../types/crm';
import type { EnvelopeIntent, TriageVentedRidge, TriageWindZone } from '../planTriage/types';
import { importEnvelopeIntent, type ImportedEnvelopeModel } from '../planTriage/importToApexMap';
import { getGoogleDriveAccessToken } from '../lib/googleAuth';
import { uploadJobFile } from '../lib/googleDrive';
import {
  buildAerialEnvelopeIntent,
  classifyOutlineCandidates,
  compareAerialVsPlanArea,
  computeLatLngCentroid,
  computeLatLngRingsAreaM2,
  latLngToTileXY,
  latLngToWorldPx,
  metersPerPixelAtLat,
  worldPxToLatLng
} from './linzGeometry';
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
  onConfirmImport: (
    imported: ImportedEnvelopeModel,
    intent: EnvelopeIntent,
    options?: {
      runTakeoff?: boolean;
      typology?: AerialTypologyTemplate;
      driveSnapshotFileId?: string;
      driveSnapshotLink?: string;
      driveGeoJsonFileId?: string;
      driveWarning?: string;
    }
  ) => void;
}

type ToolMode = 'select' | 'pin' | 'trace' | 'ridge';

const DEFAULT_NZ_CENTER: LatLng = { lat: -36.8585, lng: 174.7633 }; // Auckland central default when address missing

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

export const LinzAerialModal: React.FC<Props> = ({
  isOpen,
  onClose,
  project,
  onConfirmImport
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 760, height: 520 });

  // Server capability state
  const [linzStatus, setLinzStatus] = useState<LinzStatusResponse | null>(null);

  // Location & camera state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [geocodeResults, setGeocodeResults] = useState<LinzGeocodeResult[]>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [geocodeError, setGeocodeError] = useState<string | null>(null);

  const [center, setCenter] = useState<LatLng>(DEFAULT_NZ_CENTER);
  const [pin, setPin] = useState<LatLng>(DEFAULT_NZ_CENTER);
  const [zoom, setZoom] = useState<number>(19);
  const [resolvedAddress, setResolvedAddress] = useState<string>('');

  // Outlines state
  const [rawOutlines, setRawOutlines] = useState<LinzOutlineFeature[]>([]);
  const [outlinesAvailable, setOutlinesAvailable] = useState<boolean>(true);
  const [outlinesReason, setOutlinesReason] = useState<string | null>(null);
  const [isLoadingOutlines, setIsLoadingOutlines] = useState<boolean>(false);

  // Composition state
  const [primaryId, setPrimaryId] = useState<string | null>(null);
  const [includedIds, setIncludedIds] = useState<Set<string>>(new Set());

  // Trace & ridge hint override state
  const [toolMode, setToolMode] = useState<ToolMode>('select');
  const [traceDraft, setTraceDraft] = useState<LatLng[]>([]);
  const [customTraceLatLng, setCustomTraceLatLng] = useState<LatLng[] | null>(null);
  const [ridgeDraftStart, setRidgeDraftStart] = useState<LatLng | null>(null);
  const [ridgeHintLatLng, setRidgeHintLatLng] = useState<AerialRidgeHintLatLng | null>(null);

  // Spec & typology state
  const [pitchDeg, setPitchDeg] = useState<number>(22.5);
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

  // Panning ref
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    startWorldX: number;
    startWorldY: number;
  } | null>(null);

  // Load LINZ server status + initialize from project
  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    fetch('/api/linz/status')
      .then((r) => r.json())
      .then((data: LinzStatusResponse) => {
        if (!cancelled) setLinzStatus(data);
      })
      .catch(() => {
        if (!cancelled) {
          setLinzStatus({
            hasBasemapsKey: false,
            hasDataKey: false,
            dataLayer: 101290,
            attribution: 'LINZ Data Service & LINZ Basemaps · CC BY 4.0'
          });
        }
      });

    const initialAddress = (project?.siteAddress || '').trim();
    setSearchQuery(initialAddress);
    setResolvedAddress(initialAddress);
    setWindZone(mapProjectWindZone(project?.windZone));
    setProfileFamily(mapProjectProfileToFamily(project?.profile));
    setActionError(null);
    setGeocodeError(null);
    setTraceDraft([]);
    setCustomTraceLatLng(null);
    setRidgeDraftStart(null);
    setRidgeHintLatLng(null);

    // If project already has stored aerial provenance, jump straight back to that coordinate!
    const existingProvenance = project?.roofPlanModel?.aerialMeasure?.aerialProvenance;
    if (existingProvenance?.centerLatLng) {
      setCenter(existingProvenance.centerLatLng);
      setPin(existingProvenance.centerLatLng);
      setZoom(19);
    } else if (initialAddress) {
      void runGeocodeLookup(initialAddress, true);
    } else {
      void fetchOutlinesAt(DEFAULT_NZ_CENTER.lat, DEFAULT_NZ_CENTER.lng);
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, project?.id]);

  // Measure viewport cleanly for exact WebMercator projection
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

  const fetchOutlinesAt = useCallback(async (lat: number, lng: number) => {
    setIsLoadingOutlines(true);
    setOutlinesReason(null);
    try {
      const res = await fetch(
        `/api/linz/outlines?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}&radiusM=95`
      );
      const data = (await res.json()) as {
        available: boolean;
        reason?: string;
        outlines?: LinzOutlineFeature[];
      };
      setOutlinesAvailable(Boolean(data.available));
      setOutlinesReason(data.reason || null);
      const outlines = data.outlines || [];
      setRawOutlines(outlines);

      if (outlines.length > 0) {
        const classified = classifyOutlineCandidates(outlines, { lat, lng });
        const main = classified.find((c) => c.role === 'primary_main') || classified[0];
        if (main) {
          setPrimaryId(main.id);
          setIncludedIds(new Set([main.id]));
        }
      } else {
        setPrimaryId(null);
        setIncludedIds(new Set());
      }
    } catch {
      setOutlinesAvailable(false);
      setOutlinesReason('network_error');
      setRawOutlines([]);
    } finally {
      setIsLoadingOutlines(false);
    }
  }, []);

  const runGeocodeLookup = async (queryText: string, autoPickFirst = false) => {
    const q = queryText.trim();
    if (q.length < 2) {
      setGeocodeError('Enter a NZ street address or suburb to search.');
      return;
    }
    setIsSearching(true);
    setGeocodeError(null);
    try {
      const res = await fetch(`/api/linz/geocode?q=${encodeURIComponent(q)}`);
      const data = (await res.json()) as { results?: LinzGeocodeResult[] };
      const results = data.results || [];
      setGeocodeResults(results);
      if (results.length === 0) {
        setGeocodeError('No matching NZ address found. Pan or drop a pin manually on the map.');
      } else if (autoPickFirst) {
        selectGeocodeMatch(results[0]);
      }
    } catch {
      setGeocodeError('Address lookup unavailable — drop a pin on the map instead.');
    } finally {
      setIsSearching(false);
    }
  };

  const selectGeocodeMatch = (match: LinzGeocodeResult) => {
    const nextCoord = { lat: match.lat, lng: match.lng };
    setCenter(nextCoord);
    setPin(nextCoord);
    setZoom(19);
    setResolvedAddress(match.label);
    setGeocodeResults([]);
    setTileErrors(new Set());
    void fetchOutlinesAt(nextCoord.lat, nextCoord.lng);
  };

  const classifiedCandidates = useMemo<ClassifiedOutlineCandidate[]>(
    () => classifyOutlineCandidates(rawOutlines, pin),
    [rawOutlines, pin]
  );

  const selectedCandidates = useMemo(
    () => classifiedCandidates.filter((c) => includedIds.has(c.id)),
    [classifiedCandidates, includedIds]
  );

  const customTraceAreaM2 = useMemo(() => {
    if (!customTraceLatLng || customTraceLatLng.length < 3) return 0;
    return computeLatLngRingsAreaM2([customTraceLatLng]);
  }, [customTraceLatLng]);

  const totalSelectedFootprintM2 = useMemo(() => {
    if (customTraceLatLng && customTraceLatLng.length >= 3) {
      return customTraceAreaM2;
    }
    return +selectedCandidates.reduce((sum, c) => sum + c.areaM2, 0).toFixed(1);
  }, [customTraceAreaM2, customTraceLatLng, selectedCandidates]);

  // Existing plan / model area comparison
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

  // Tile grid math for active viewport
  const centerWorld = useMemo(
    () => latLngToWorldPx(center.lat, center.lng, zoom),
    [center.lat, center.lng, zoom]
  );

  const topLeftWorld = useMemo(
    () => ({
      x: centerWorld.x - viewportSize.width / 2,
      y: centerWorld.y - viewportSize.height / 2
    }),
    [centerWorld.x, centerWorld.y, viewportSize.width, viewportSize.height]
  );

  const visibleTiles = useMemo(() => {
    const tileSize = 256;
    const maxIndex = 1 << zoom;
    const minTileX = Math.floor(topLeftWorld.x / tileSize);
    const maxTileX = Math.floor((topLeftWorld.x + viewportSize.width) / tileSize);
    const minTileY = Math.floor(topLeftWorld.y / tileSize);
    const maxTileY = Math.floor((topLeftWorld.y + viewportSize.height) / tileSize);

    const tiles: Array<{ key: string; x: number; y: number; left: number; top: number }> = [];
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      for (let ty = minTileY; ty <= maxTileY; ty++) {
        if (tx < 0 || ty < 0 || tx >= maxIndex || ty >= maxIndex) continue;
        tiles.push({
          key: `${zoom}-${tx}-${ty}`,
          x: tx,
          y: ty,
          left: tx * tileSize - topLeftWorld.x,
          top: ty * tileSize - topLeftWorld.y
        });
      }
    }
    return tiles;
  }, [topLeftWorld.x, topLeftWorld.y, viewportSize.height, viewportSize.width, zoom]);

  const latLngToViewportPx = useCallback(
    (coord: LatLng) => {
      const world = latLngToWorldPx(coord.lat, coord.lng, zoom);
      return {
        x: world.x - topLeftWorld.x,
        y: world.y - topLeftWorld.y
      };
    },
    [topLeftWorld.x, topLeftWorld.y, zoom]
  );

  const viewportPxToLatLng = useCallback(
    (vx: number, vy: number) =>
      worldPxToLatLng(topLeftWorld.x + vx, topLeftWorld.y + vy, zoom),
    [topLeftWorld.x, topLeftWorld.y, zoom]
  );

  const mPerPx = useMemo(
    () => metersPerPixelAtLat(center.lat, zoom),
    [center.lat, zoom]
  );
  const scaleBarMeters = zoom >= 20 ? 5 : zoom >= 18 ? 10 : zoom >= 16 ? 25 : 50;
  const scaleBarPx = Math.max(36, Math.round(scaleBarMeters / Math.max(0.01, mPerPx)));

  // Mouse handlers on viewport
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    dragStateRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      startWorldX: centerWorld.x,
      startWorldY: centerWorld.y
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
    if (!drag || drag.moved) return;
    if (!viewportRef.current) return;

    const rect = viewportRef.current.getBoundingClientRect();
    const vx = e.clientX - rect.left;
    const vy = e.clientY - rect.top;
    const clickedCoord = viewportPxToLatLng(vx, vy);

    if (toolMode === 'pin') {
      setPin(clickedCoord);
      setToolMode('select');
      void fetchOutlinesAt(clickedCoord.lat, clickedCoord.lng);
      return;
    }

    if (toolMode === 'trace') {
      setTraceDraft((prev) => [...prev, clickedCoord]);
      return;
    }

    if (toolMode === 'ridge') {
      if (!ridgeDraftStart) {
        setRidgeDraftStart(clickedCoord);
      } else {
        setRidgeHintLatLng({ from: ridgeDraftStart, to: clickedCoord });
        setRidgeDraftStart(null);
        setToolMode('select');
      }
    }
  };

  const finishCustomTrace = () => {
    if (traceDraft.length < 3) return;
    setCustomTraceLatLng(traceDraft);
    setTraceDraft([]);
    setToolMode('select');
    const c = computeLatLngCentroid(traceDraft);
    setPin(c);
  };

  const toggleCandidateIncluded = (id: string) => {
    setCustomTraceLatLng(null);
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
  };

  const setCandidateAsPrimary = (id: string) => {
    setCustomTraceLatLng(null);
    setPrimaryId(id);
    setIncludedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  // Capture annotated aerial + polygon PNG snapshot onto same-origin offscreen canvas for Drive upload
  const renderSnapshotPngBlob = async (): Promise<Blob | null> => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(640, Math.round(viewportSize.width));
    canvas.height = Math.max(420, Math.round(viewportSize.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw visible aerial tiles if basemap key is enabled
    if (linzStatus?.hasBasemapsKey) {
      await Promise.all(
        visibleTiles.map(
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

    // Draw selected polygons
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
      drawLatLngRing(customTraceLatLng, '#38bdf8', 'rgba(56, 189, 248, 0.25)');
    } else {
      selectedCandidates.forEach((cand) => {
        const isPrimary = cand.id === primaryId;
        drawLatLngRing(
          cand.ringsLatLng[0],
          isPrimary ? '#38bdf8' : '#34d399',
          isPrimary ? 'rgba(56, 189, 248, 0.25)' : 'rgba(52, 211, 153, 0.22)'
        );
      });
    }

    if (ridgeHintLatLng) {
      const a = latLngToViewportPx(ridgeHintLatLng.from);
      const b = latLngToViewportPx(ridgeHintLatLng.to);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#fbbf24';
      ctx.stroke();
    }

    // Attribution & metadata footer stamp
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(12, canvas.height - 40, canvas.width - 24, 28);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(
      `${resolvedAddress || `${center.lat.toFixed(5)}, ${center.lng.toFixed(5)}`} | Footprint ${totalSelectedFootprintM2.toFixed(1)} m2 | Pitch ${pitchDeg} deg (assumed) | LINZ CC BY 4.0`,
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
        'Select at least one LINZ building outline or trace a roof outline on the map.'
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
        imageryAttribution:
          linzStatus?.attribution || 'LINZ Data Service & LINZ Basemaps · CC BY 4.0'
      });

      const imported = importEnvelopeIntent(intent);

      // Optional Drive archival snapshot (PNG + GeoJSON)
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

      onConfirmImport(imported, intent, {
        runTakeoff,
        typology,
        driveSnapshotFileId,
        driveSnapshotLink,
        driveGeoJsonFileId,
        driveWarning
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to seed aerial model.');
    } finally {
      setIsSeeding(false);
    }
  };

  if (!isOpen) return null;

  const canUseTrace = Boolean(customTraceLatLng && customTraceLatLng.length >= 3);
  const canSeed = (canUseTrace || selectedCandidates.length > 0) && !isSeeding;

  return (
    <div
      className="fixed inset-0 z-[110] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="LINZ Aerial Intelligence Studio"
    >
      <div className="w-full max-w-6xl max-h-[94dvh] bg-slate-900 border border-slate-700/90 rounded-xl shadow-2xl flex flex-col overflow-hidden text-slate-100">
        {/* Top Bar: Job Context & Search */}
        <header className="px-4 py-3 border-b border-slate-800 bg-slate-950/70 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center justify-between gap-3 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
                <Compass className="w-4 h-4 text-sky-400" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-white truncate">
                    LINZ Aerial Intelligence
                  </h2>
                  <span className="text-[11px] font-mono text-sky-300 border border-sky-500/30 bg-sky-950/50 px-1.5 py-0.5 rounded">
                    Layer 101290
                  </span>
                </div>
                <p className="text-xs text-slate-400 truncate">
                  {project
                    ? `${project.clientName} — ${project.siteAddress || project.title}`
                    : 'No job linked · Measure from NZ aerial & building outlines'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="Close LINZ Aerial Studio"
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
                placeholder="Search NZ street address (e.g. 24 Great North Rd, Auckland)..."
                className="w-full pl-8 pr-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
              />
            </div>
            <button
              type="submit"
              disabled={isSearching}
              className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer shrink-0"
            >
              {isSearching ? 'Searching...' : 'Locate'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="Close LINZ Aerial Studio"
            >
              <X className="w-4 h-4" />
            </button>
          </form>
        </header>

        {/* Geocode Candidates / Notice Strip */}
        {(geocodeResults.length > 0 || geocodeError) && (
          <div className="px-4 py-2 bg-slate-950/90 border-b border-slate-800 flex flex-wrap items-center gap-2 text-xs">
            {geocodeError && <span className="text-amber-300">{geocodeError}</span>}
            {geocodeResults.map((match, idx) => (
              <button
                key={`${match.lat}-${match.lng}-${idx}`}
                type="button"
                onClick={() => selectGeocodeMatch(match)}
                className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-left truncate max-w-sm cursor-pointer"
              >
                {match.label}
              </button>
            ))}
          </div>
        )}

        {/* Main Workspace Split */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
          {/* Left: Aerial Imagery + Vector Outlines Viewport */}
          <div className="lg:col-span-8 flex flex-col min-h-[380px] lg:min-h-0 border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-950">
            {/* Map Tool Strip */}
            <div className="px-3 py-2 border-b border-slate-800 bg-slate-900/70 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setToolMode('select');
                    setRidgeDraftStart(null);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer border ${
                    toolMode === 'select'
                      ? 'bg-sky-600/20 border-sky-500/60 text-sky-300'
                      : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Select Outlines</span>
                </button>
                <button
                  type="button"
                  onClick={() => setToolMode('pin')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer border ${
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
                  onClick={() => {
                    setToolMode('trace');
                    setTraceDraft([]);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer border ${
                    toolMode === 'trace'
                      ? 'bg-emerald-600/20 border-emerald-500/60 text-emerald-300'
                      : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white'
                  }`}
                >
                  <Pencil className="w-3.5 h-3.5" />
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
                      : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white'
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  <span>Ridge Hint</span>
                </button>

                {toolMode === 'trace' && traceDraft.length >= 3 && (
                  <button
                    type="button"
                    onClick={finishCustomTrace}
                    className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Finish Trace ({traceDraft.length} pts)</span>
                  </button>
                )}

                {ridgeHintLatLng && (
                  <button
                    type="button"
                    onClick={() => setRidgeHintLatLng(null)}
                    className="px-2 py-1 rounded-md bg-slate-800 border border-slate-700 text-slate-300 hover:text-white text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear Ridge</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void fetchOutlinesAt(pin.lat, pin.lng)}
                  className="p-1.5 rounded-md bg-slate-800 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                  title="Reload LINZ Building Outlines at Pin"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingOutlines ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(15, z - 1))}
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
                  onClick={() => setZoom((z) => Math.min(21, z + 1))}
                  className="p-1.5 rounded-md bg-slate-800 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                  aria-label="Zoom in"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Interactive Aerial Canvas */}
            <div
              ref={viewportRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onWheel={(e) => {
                e.preventDefault();
                if (e.deltaY < 0) setZoom((z) => Math.min(21, z + 1));
                else setZoom((z) => Math.max(15, z - 1));
              }}
              className={`relative flex-1 overflow-hidden select-none bg-[#0b1220] ${
                toolMode === 'select' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
              }`}
            >
              {/* Calibrated Metric Grid Underlay (always present underneath tiles or in key-less mode) */}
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

              {/* Live LINZ Basemaps Aerial Tiles (proxied server-side) */}
              {linzStatus?.hasBasemapsKey &&
                visibleTiles.map((tile) =>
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

              {/* SVG Vector Overlay: LINZ Outlines, Custom Trace, Ridge Hint & Pin */}
              <svg
                width={viewportSize.width}
                height={viewportSize.height}
                className="absolute inset-0 pointer-events-none"
              >
                {classifiedCandidates.map((cand) => {
                  const isIncluded = includedIds.has(cand.id) && !canUseTrace;
                  const isPrimary = cand.id === primaryId && !canUseTrace;
                  const strokeColor = isPrimary
                    ? '#38bdf8'
                    : isIncluded
                    ? '#34d399'
                    : '#cbd5e1';
                  const fillColor = isPrimary
                    ? 'rgba(56, 189, 248, 0.28)'
                    : isIncluded
                    ? 'rgba(52, 211, 153, 0.22)'
                    : 'rgba(15, 23, 42, 0.25)';

                  const ringPath = cand.ringsLatLng
                    .map((ring) => {
                      const pts = ring.map(latLngToViewportPx);
                      return (
                        pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') +
                        ' Z'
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
                        strokeWidth={isPrimary ? 2.8 : isIncluded ? 2.2 : 1.5}
                        strokeDasharray={isIncluded ? undefined : '4 3'}
                        className="cursor-pointer transition-opacity"
                        onClick={(ev) => {
                          if (toolMode !== 'select') return;
                          ev.stopPropagation();
                          toggleCandidateIncluded(cand.id);
                        }}
                      />
                      <g transform={`translate(${labelPt.x}, ${labelPt.y})`}>
                        <rect
                          x={-34}
                          y={-11}
                          width={68}
                          height={22}
                          rx={4}
                          fill="rgba(15, 23, 42, 0.85)"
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
                          {cand.areaM2.toFixed(0)} m²
                        </text>
                      </g>
                    </g>
                  );
                })}

                {/* Completed Manual Trace Override */}
                {customTraceLatLng && customTraceLatLng.length >= 3 && (
                  <polygon
                    points={customTraceLatLng
                      .map((p) => {
                        const px = latLngToViewportPx(p);
                        return `${px.x.toFixed(1)},${px.y.toFixed(1)}`;
                      })
                      .join(' ')}
                    fill="rgba(56, 189, 248, 0.28)"
                    stroke="#38bdf8"
                    strokeWidth={2.8}
                  />
                )}

                {/* In-progress Trace Draft */}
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

                {/* Ridge Hint Line */}
                {ridgeHintLatLng && (
                  <g>
                    {(() => {
                      const a = latLngToViewportPx(ridgeHintLatLng.from);
                      const b = latLngToViewportPx(ridgeHintLatLng.to);
                      return (
                        <line
                          x1={a.x}
                          y1={a.y}
                          x2={b.x}
                          y2={b.y}
                          stroke="#fbbf24"
                          strokeWidth={3}
                        />
                      );
                    })()}
                  </g>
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

                {/* Target Address Pin */}
                {(() => {
                  const pinPx = latLngToViewportPx(pin);
                  return (
                    <g transform={`translate(${pinPx.x}, ${pinPx.y})`}>
                      <circle r={12} fill="rgba(245, 158, 11, 0.18)" />
                      <circle r={5} fill="#f59e0b" stroke="#ffffff" strokeWidth={2} />
                    </g>
                  );
                })()}
              </svg>

              {/* Top-left Status Banner when LINZ keys are missing on server */}
              {linzStatus && (!linzStatus.hasBasemapsKey || !linzStatus.hasDataKey) && (
                <div className="absolute top-3 left-3 right-3 sm:right-auto sm:max-w-md bg-slate-900/92 border border-amber-500/40 rounded-lg px-3 py-2 text-xs text-slate-200 shadow-lg">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-semibold text-amber-200">
                        {!linzStatus.hasBasemapsKey && !linzStatus.hasDataKey
                          ? 'LINZ API keys not configured on server'
                          : !linzStatus.hasBasemapsKey
                          ? 'LINZ Basemaps key missing — metric vector grid active'
                          : 'LINZ Data key missing — manual trace active'}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Set <code className="font-mono text-slate-300">LINZ_BASEMAPS_API_KEY</code> and{' '}
                        <code className="font-mono text-slate-300">LINZ_DATA_API_KEY</code> in server
                        env for live NZ aerial tiles &amp; Layer 101290 footprints. You can still trace
                        a metre-calibrated footprint right now using Trace Override.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Tool Helper Instruction Pill */}
              {toolMode !== 'select' && (
                <div className="absolute top-3 right-3 bg-slate-900/95 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-200 shadow-md">
                  {toolMode === 'pin' && 'Click anywhere on the map to move the property pin'}
                  {toolMode === 'trace' &&
                    'Click roof corners around the perimeter, then click Finish Trace'}
                  {toolMode === 'ridge' &&
                    (ridgeDraftStart
                      ? 'Click ridge end point'
                      : 'Click ridge start point across the roof')}
                </div>
              )}

              {/* Bottom Scale Bar + Coordinates + LINZ CC BY 4.0 Attribution */}
              <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-end justify-between gap-2 pointer-events-none">
                <div className="bg-slate-950/85 border border-slate-700/80 rounded-md px-2.5 py-1.5 flex items-center gap-3 text-[11px] font-mono tabular-nums text-slate-200">
                  <div className="flex flex-col gap-0.5">
                    <span>{scaleBarMeters} m</span>
                    <div
                      style={{ width: scaleBarPx }}
                      className="h-1 border-b-2 border-l-2 border-r-2 border-sky-400"
                    />
                  </div>
                  <span className="text-slate-400">
                    {pin.lat.toFixed(5)}, {pin.lng.toFixed(5)}
                  </span>
                </div>

                <div className="bg-slate-950/85 border border-slate-700/80 rounded-md px-2.5 py-1 text-[11px] text-slate-300">
                  {linzStatus?.attribution || 'LINZ Data Service & LINZ Basemaps · CC BY 4.0'}
                </div>
              </div>
            </div>
          </div>

          {/* Right: Multi-Structure Composition, Spec Assumptions & Seed Controls */}
          <aside className="lg:col-span-4 flex flex-col min-h-0 bg-slate-900 overflow-y-auto">
            <div className="p-4 space-y-5 flex-1">
              {/* Honest Confidence / Pitch Assumed Notice */}
              <div className="rounded-lg border border-amber-500/35 bg-amber-950/30 p-3 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs">
                  <p className="font-semibold text-amber-200">
                    Pitch assumed — confirm on site or from plans
                  </p>
                  <p className="text-slate-300 leading-relaxed">
                    Aerial footprints capture 2D horizontal roof extents. Verify roof pitch,
                    overhangs, gutters, and recent alterations before locking commercial quotes.
                  </p>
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

              {/* Section 1: Structure Composition */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Building Outlines
                  </h3>
                  <span className="text-xs font-mono tabular-nums text-sky-300 font-semibold">
                    {totalSelectedFootprintM2.toFixed(1)} m² footprint
                  </span>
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
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs cursor-pointer"
                    >
                      Use LINZ Outlines
                    </button>
                  </div>
                ) : isLoadingOutlines ? (
                  <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
                    Querying LINZ Layer 101290 outlines around pin...
                  </div>
                ) : classifiedCandidates.length === 0 ? (
                  <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400 space-y-2">
                    <p>
                      {!outlinesAvailable && outlinesReason === 'missing_linz_data_key'
                        ? 'LINZ Data API key is not configured yet. Use Trace Override to digitise a footprint directly.'
                        : 'No LINZ building outlines found within 95 m of this pin. Move the pin or use Trace Override.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setToolMode('trace');
                        setTraceDraft([]);
                      }}
                      className="px-2.5 py-1.5 rounded-md bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 text-xs font-semibold cursor-pointer"
                    >
                      Trace Roof Footprint
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {classifiedCandidates.map((cand) => {
                      const isIncluded = includedIds.has(cand.id);
                      const isPrimary = cand.id === primaryId;
                      return (
                        <div
                          key={cand.id}
                          className={`rounded-lg border p-2.5 text-xs transition-colors ${
                            isIncluded
                              ? 'border-sky-500/50 bg-slate-800/70'
                              : 'border-slate-800 bg-slate-950/50 opacity-80'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <label className="flex items-start gap-2 cursor-pointer flex-1 min-w-0">
                              <input
                                type="checkbox"
                                checked={isIncluded}
                                onChange={() => toggleCandidateIncluded(cand.id)}
                                className="mt-0.5 rounded border-slate-600 text-sky-500 focus:ring-sky-500"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-semibold text-white">{cand.label}</span>
                                  {isPrimary && (
                                    <span className="text-[10px] font-mono uppercase text-sky-300 border border-sky-500/40 px-1 rounded">
                                      Primary
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                                  {cand.areaM2.toFixed(1)} m² · {cand.perimeterM.toFixed(1)} m perim ·{' '}
                                  {cand.distanceFromPinM} m
                                </div>
                                {(cand.captureTo || cand.captureFrom) && (
                                  <div className="text-[11px] text-slate-500 mt-0.5">
                                    Captured: {cand.captureTo || cand.captureFrom}
                                  </div>
                                )}
                              </div>
                            </label>
                            {!isPrimary && (
                              <button
                                type="button"
                                onClick={() => setCandidateAsPrimary(cand.id)}
                                className="text-[11px] font-medium text-sky-400 hover:text-sky-300 shrink-0 cursor-pointer"
                              >
                                Make primary
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Section 2: Pitch & Typology Template */}
              <section className="space-y-3 pt-2 border-t border-slate-800">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Roof Assumptions &amp; Spec
                </h3>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300">
                    Roof Typology Template
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'hipped', label: 'Hip Roof' },
                        { id: 'gable', label: 'Gable Roof' },
                        { id: 'mono', label: 'Mono-Pitch' },
                        { id: 'envelope_only', label: 'Envelope Only' }
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTypology(opt.id)}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium text-left cursor-pointer ${
                          typology === opt.id
                            ? 'bg-sky-600/20 border-sky-500/60 text-sky-200'
                            : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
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
                      onChange={(e) => setPitchDeg(Math.max(1, Math.min(60, Number(e.target.value) || 22.5)))}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono tabular-nums text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-300">Wind Zone</label>
                    <select
                      value={windZone}
                      onChange={(e) => setWindZone(e.target.value as TriageWindZone)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                    >
                      <option value="L">Low (L)</option>
                      <option value="M">Medium (M)</option>
                      <option value="H">High (H)</option>
                      <option value="VH">Very High (VH)</option>
                      <option value="EH">Extra High (EH)</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[4, 15, 22.5, 30].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setPitchDeg(preset)}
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
                      setTypology('hipped');
                      setPitchDeg(15);
                    }}
                    className="ml-auto text-[11px] text-sky-400 hover:text-sky-300 flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Re-Roof 15° Defaults</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-300">
                      Profile Family
                    </label>
                    <select
                      value={profileFamily}
                      onChange={(e) =>
                        setProfileFamily(
                          e.target.value as 'corrugate' | 'trapezoidal' | 'standing_seam'
                        )
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                    >
                      <option value="corrugate">Corrugate</option>
                      <option value="trapezoidal">Trapezoidal 5-Rib</option>
                      <option value="standing_seam">Standing Seam / Tray</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-300">
                      Ridge Ventilation
                    </label>
                    <select
                      value={ventedRidge}
                      onChange={(e) => setVentedRidge(e.target.value as TriageVentedRidge)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                    >
                      <option value="none">Standard Ridge</option>
                      <option value="RV10P">RV10P Vented</option>
                    </select>
                  </div>
                </div>

                {project?.driveFolderId && getGoogleDriveAccessToken() && (
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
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

            {/* Footer Seed Actions */}
            <footer className="p-4 border-t border-slate-800 bg-slate-950/80 flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                disabled={!canSeed}
                onClick={() => void handleSeedModel(false)}
                className="flex-1 px-3 py-2 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 disabled:opacity-45 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Seed Envelope</span>
              </button>
              <button
                type="button"
                disabled={!canSeed}
                onClick={() => void handleSeedModel(true)}
                className="flex-1 px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{isSeeding ? 'Seeding...' : 'Seed & Run Takeoff'}</span>
              </button>
            </footer>
          </aside>
        </div>
      </div>
    </div>
  );
};
