import {
  computeWebMercatorViewport,
  metersPerDegreeAtLat,
  sanitizeWgs84RingsForRender,
  type WebMercatorViewport
} from './linzGeometry';
import type { AerialSeedPreview, AerialTypologyTemplate, LatLng } from './types';
import {
  VISUAL_VERIFY_THRESHOLDS,
  blendVisualIntoConfidence,
  mapVisualFamilyToLibraryTypology,
  sanitizeAerialVisualVerifyResult,
  typologyToVisualFamily,
  type AerialVisualVerificationState,
  type AerialVisualVerifyResult,
  type VisualPreferredFamily
} from './visualVerifyShared';
import type {
  AerialConfidenceAssessment,
  FootprintClass,
  TypologyRegionLink,
  TypologyTemplate
} from './learningTypes';

export {
  VISUAL_VERIFY_THRESHOLDS,
  blendVisualIntoConfidence,
  mapVisualFamilyToLibraryTypology,
  sanitizeAerialVisualVerifyResult,
  typologyToVisualFamily,
  type AerialVisualVerificationState,
  type AerialVisualVerifyResult,
  type VisualPreferredFamily
};

export interface OutlineChipSpec {
  viewport: WebMercatorViewport;
  bbox: {
    minLat: number;
    maxLat: number;
    minLng: number;
    maxLng: number;
  };
}

export interface VisualVerifyRequestPayload {
  chipImageDataUrl: string;
  proposedTypology: AerialTypologyTemplate;
  footprintClass: FootprintClass;
  areaM2: number;
  deterministicScore: number;
  deterministicTier: 'high' | 'medium' | 'low';
}

export interface VisualVerifyClientResponse {
  available: boolean;
  reason?: string;
  result: AerialVisualVerifyResult | null;
  cached?: boolean;
}

export type VisualVerifyTransport = (
  payload: VisualVerifyRequestPayload,
  signal?: AbortSignal
) => Promise<VisualVerifyClientResponse>;

const visualVerifyCache = new Map<string, AerialVisualVerifyResult>();

export function buildVisualVerifyCacheKey(params: {
  outlineId: string;
  typology: AerialTypologyTemplate;
  bbox: { minLat: number; maxLat: number; minLng: number; maxLng: number };
  zoom: number;
}): string {
  const { outlineId, typology, bbox, zoom } = params;
  return [
    outlineId,
    typology,
    bbox.minLat.toFixed(5),
    bbox.minLng.toFixed(5),
    bbox.maxLat.toFixed(5),
    bbox.maxLng.toFixed(5),
    zoom
  ].join('|');
}

export function clearVisualVerifyCache(): void {
  visualVerifyCache.clear();
}

/**
 * Computes a tight square WebMercator chip viewport centered on the candidate outline
 * with metric padding so both eaves and nearby context are crisp in zoom 19-20.
 */
export function computeOutlineChipViewport(
  ringsLatLng: LatLng[][],
  options?: { sizePx?: number; paddingRatio?: number }
): OutlineChipSpec | null {
  const safeRings = sanitizeWgs84RingsForRender(ringsLatLng, 'visualVerify.chip');
  const outer = safeRings[0];
  if (!outer || outer.length < 3) return null;

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const pt of outer) {
    if (pt.lat < minLat) minLat = pt.lat;
    if (pt.lat > maxLat) maxLat = pt.lat;
    if (pt.lng < minLng) minLng = pt.lng;
    if (pt.lng > maxLng) maxLng = pt.lng;
  }

  const center: LatLng = {
    lat: (minLat + maxLat) / 2,
    lng: (minLng + maxLng) / 2
  };
  const { mPerDegLat, mPerDegLng } = metersPerDegreeAtLat(center.lat);
  const spanM = Math.max(
    6,
    (maxLat - minLat) * mPerDegLat,
    (maxLng - minLng) * mPerDegLng
  );
  const paddingM = Math.max(
    VISUAL_VERIFY_THRESHOLDS.MIN_PADDING_M,
    Math.min(
      VISUAL_VERIFY_THRESHOLDS.MAX_PADDING_M,
      spanM * (options?.paddingRatio ?? VISUAL_VERIFY_THRESHOLDS.PADDING_RATIO)
    )
  );
  const targetWidthM = spanM + paddingM * 2;
  const sizePx = Math.max(256, Math.min(512, options?.sizePx ?? VISUAL_VERIFY_THRESHOLDS.CHIP_SIZE_PX));

  // Prefer sharpest zoom 20 when outline + padding fits inside chip, else step down to 19 or 18
  let chosenZoom = 20;
  for (const z of [20, 19, 18]) {
    const vpTest = computeWebMercatorViewport({
      center,
      zoom: z,
      width: sizePx,
      height: sizePx
    });
    if (vpTest.mPerPx * sizePx >= targetWidthM || z === 18) {
      chosenZoom = z;
      break;
    }
  }

  return {
    viewport: computeWebMercatorViewport({
      center,
      zoom: chosenZoom,
      width: sizePx,
      height: sizePx
    }),
    bbox: { minLat, maxLat, minLng, maxLng }
  };
}

/**
 * Renders the tight aerial chip from the LINZ WebMercator tile stack and burns in a crisp
 * unfilled cyan outline stroke plus optional thin seed skeleton lines for Gemini scale+type check.
 */
export async function renderAerialChipDataUrl(params: {
  ringsLatLng: LatLng[][];
  chipSpec: OutlineChipSpec;
  seedPreview?: Pick<AerialSeedPreview, 'segments'> | null;
  hasBasemapsKey: boolean;
  tileUrlPrefix?: string;
}): Promise<{ dataUrl: string | null; skippedReason: string | null }> {
  const {
    ringsLatLng,
    chipSpec,
    seedPreview,
    hasBasemapsKey,
    tileUrlPrefix = '/api/linz/tiles'
  } = params;

  if (!hasBasemapsKey) {
    return { dataUrl: null, skippedReason: 'missing_basemaps_key' };
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return { dataUrl: null, skippedReason: 'no_canvas_env' };
  }

  const { viewport } = chipSpec;
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: null, skippedReason: 'no_canvas_ctx' };
  }

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  let loadedTiles = 0;
  await Promise.all(
    viewport.tiles.map(
      (t) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            ctx.drawImage(img, t.left, t.top, 256, 256);
            loadedTiles += 1;
            resolve();
          };
          img.onerror = () => resolve();
          img.src = `${tileUrlPrefix}/${viewport.zoom}/${t.x}/${t.y}`;
        })
    )
  );

  if (loadedTiles === 0) {
    return { dataUrl: null, skippedReason: 'tile_render_failed' };
  }

  // Draw crisp unfilled cyan polygon so roof ridge/hip/gable texture inside remains visible
  const safeRings = sanitizeWgs84RingsForRender(ringsLatLng, 'visualVerify.render');
  for (const ring of safeRings) {
    if (ring.length < 3) continue;
    ctx.beginPath();
    ring.forEach((pt, idx) => {
      const px = viewport.latLngToViewportPx(pt);
      if (idx === 0) ctx.moveTo(px.x, px.y);
      else ctx.lineTo(px.x, px.y);
    });
    ctx.closePath();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.92)';
    ctx.stroke();
  }

  // Optional subtle dashed skeleton strokes
  if (seedPreview && seedPreview.segments.length > 0) {
    ctx.save();
    ctx.setLineDash([5, 4]);
    for (const seg of seedPreview.segments) {
      const a = viewport.latLngToViewportPx(seg.from);
      const b = viewport.latLngToViewportPx(seg.to);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineWidth = 1.6;
      ctx.strokeStyle =
        seg.type === 'ridge'
          ? 'rgba(251, 191, 36, 0.85)'
          : seg.type === 'valley'
          ? 'rgba(167, 139, 250, 0.85)'
          : 'rgba(56, 189, 248, 0.75)';
      ctx.stroke();
    }
    ctx.restore();
  }

  try {
    return {
      dataUrl: canvas.toDataURL('image/jpeg', 0.86),
      skippedReason: null
    };
  } catch {
    return { dataUrl: null, skippedReason: 'canvas_export_failed' };
  }
}

export async function requestVisualVerify(
  payload: VisualVerifyRequestPayload,
  options?: {
    endpoint?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    transport?: VisualVerifyTransport;
  }
): Promise<VisualVerifyClientResponse> {
  if (options?.transport) {
    try {
      const rawRes = await options.transport(payload, options.signal);
      if (!rawRes.available || !rawRes.result) {
        return {
          available: false,
          reason: rawRes.reason || 'unavailable',
          result: null
        };
      }
      const clean = sanitizeAerialVisualVerifyResult(rawRes.result, payload.proposedTypology);
      if (!clean) {
        return { available: false, reason: 'bad_json', result: null };
      }
      return { available: true, result: clean };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { available: false, reason: 'aborted', result: null };
      }
      return { available: false, reason: 'network_error', result: null };
    }
  }

  if (typeof fetch !== 'function') {
    return { available: false, reason: 'no_fetch', result: null };
  }
  const endpoint = options?.endpoint ?? '/api/linz/visual-verify';
  if (endpoint.startsWith('/') && typeof window === 'undefined') {
    return { available: false, reason: 'no_window', result: null };
  }

  const controller = new AbortController();
  let timedOut = false;
  const timeoutMs = options?.timeoutMs ?? VISUAL_VERIFY_THRESHOLDS.REQUEST_TIMEOUT_MS;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onAbort = () => controller.abort();
  if (options?.signal) {
    if (options.signal.aborted) {
      clearTimeout(timer);
      return { available: false, reason: 'aborted', result: null };
    }
    options.signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    if (!res.ok) {
      return { available: false, reason: `http_${res.status}`, result: null };
    }
    const data = (await res.json()) as {
      available?: boolean;
      reason?: string;
      result?: unknown;
    };
    if (!data || !data.available || !data.result) {
      return {
        available: false,
        reason: data?.reason || 'unavailable',
        result: null
      };
    }
    const clean = sanitizeAerialVisualVerifyResult(data.result, payload.proposedTypology);
    if (!clean) {
      return { available: false, reason: 'bad_json', result: null };
    }
    return { available: true, result: clean };
  } catch (err) {
    if (timedOut) {
      return { available: false, reason: 'timeout', result: null };
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { available: false, reason: 'aborted', result: null };
    }
    return { available: false, reason: 'network_error', result: null };
  } finally {
    clearTimeout(timer);
    if (options?.signal) {
      options.signal.removeEventListener('abort', onAbort);
    }
  }
}

/**
 * Runs cached visual verification once per hypothesis commit.
 * Supports injecting mock chip builder / transport for unit tests.
 */
export async function verifyAerialHypothesisWithCache(params: {
  outlineId: string;
  ringsLatLng: LatLng[][];
  areaM2: number;
  footprintClass: FootprintClass;
  proposedTypology: AerialTypologyTemplate;
  deterministicScore: number;
  deterministicTier: 'high' | 'medium' | 'low';
  seedPreview?: Pick<AerialSeedPreview, 'segments'> | null;
  hasBasemapsKey: boolean;
  signal?: AbortSignal;
  transport?: VisualVerifyTransport;
  chipOverrideDataUrl?: string | null;
  bypassLowGate?: boolean;
}): Promise<VisualVerifyClientResponse & { zoomUsed: number | null }> {
  const {
    outlineId,
    ringsLatLng,
    areaM2,
    footprintClass,
    proposedTypology,
    deterministicScore,
    deterministicTier,
    seedPreview,
    hasBasemapsKey,
    signal,
    transport,
    chipOverrideDataUrl,
    bypassLowGate = false
  } = params;

  if (deterministicTier === 'low' && !bypassLowGate) {
    return {
      available: false,
      reason: 'low_confidence',
      result: null,
      zoomUsed: null
    };
  }

  const chipSpec = computeOutlineChipViewport(ringsLatLng);
  if (!chipSpec) {
    return {
      available: false,
      reason: 'invalid_outline',
      result: null,
      zoomUsed: null
    };
  }

  const cacheKey = buildVisualVerifyCacheKey({
    outlineId,
    typology: proposedTypology,
    bbox: chipSpec.bbox,
    zoom: chipSpec.viewport.zoom
  });

  const cached = visualVerifyCache.get(cacheKey);
  if (cached) {
    return {
      available: true,
      result: cached,
      cached: true,
      zoomUsed: chipSpec.viewport.zoom
    };
  }

  let chipImageDataUrl: string | null = chipOverrideDataUrl ?? null;
  if (!chipImageDataUrl) {
    const rendered = await renderAerialChipDataUrl({
      ringsLatLng,
      chipSpec,
      seedPreview,
      hasBasemapsKey
    });
    if (!rendered.dataUrl) {
      return {
        available: false,
        reason: rendered.skippedReason || 'chip_unavailable',
        result: null,
        zoomUsed: chipSpec.viewport.zoom
      };
    }
    chipImageDataUrl = rendered.dataUrl;
  }

  const response = await requestVisualVerify(
    {
      chipImageDataUrl,
      proposedTypology,
      footprintClass,
      areaM2,
      deterministicScore,
      deterministicTier
    },
    { signal, transport }
  );

  if (response.available && response.result) {
    visualVerifyCache.set(cacheKey, response.result);
  }

  return {
    ...response,
    cached: false,
    zoomUsed: chipSpec.viewport.zoom
  };
}

export interface RunVisualVerificationPassParams {
  outlineId: string;
  ringsLatLng: LatLng[][];
  areaM2: number;
  deterministicAssessment: AerialConfidenceAssessment;
  initialTypology: AerialTypologyTemplate;
  initialPitchDeg: number;
  initialSplitWing: boolean;
  templates: TypologyTemplate[];
  regionLinks?: TypologyRegionLink[];
  activeRegionId?: string | null;
  hasBasemapsKey: boolean;
  allowTypologySwitch: boolean;
  shouldSplitWing?: (fp: FootprintClass, typ: AerialTypologyTemplate) => boolean;
  seedPreviewProvider?: (
    typology: AerialTypologyTemplate,
    splitWing: boolean
  ) => Pick<AerialSeedPreview, 'segments'> | null;
  signal?: AbortSignal;
  transport?: VisualVerifyTransport;
  chipOverrideDataUrl?: string | null;
}

export interface RunVisualVerificationPassResult {
  assessment: AerialConfidenceAssessment;
  finalTypology: AerialTypologyTemplate;
  finalPitchDeg: number;
  finalSplitWing: boolean;
  visualState: AerialVisualVerificationState;
}

/**
 * Full single-hypothesis visual verification pass:
 * 1. Skips if deterministic tier is already Low
 * 2. Grades chip (scale outlineFit + roof family structureFit)
 * 3. If visual clearly prefers another library family (and allowTypologySwitch), switches typology & rebuilds once
 * 4. Runs at most ONE re-verify against the switched typology (strict loop guard)
 * 5. Blends visual scores & vetoHigh into final confidence (High requires both agreement)
 */
export async function runVisualVerificationPass(
  params: RunVisualVerificationPassParams
): Promise<RunVisualVerificationPassResult> {
  const {
    outlineId,
    ringsLatLng,
    areaM2,
    deterministicAssessment,
    initialTypology,
    initialPitchDeg,
    initialSplitWing,
    templates,
    regionLinks = [],
    activeRegionId = null,
    hasBasemapsKey,
    allowTypologySwitch,
    shouldSplitWing,
    seedPreviewProvider,
    signal,
    transport,
    chipOverrideDataUrl
  } = params;

  if (deterministicAssessment.tier === 'low') {
    return {
      assessment: deterministicAssessment,
      finalTypology: initialTypology,
      finalPitchDeg: initialPitchDeg,
      finalSplitWing: initialSplitWing,
      visualState: {
        status: 'skipped',
        result: null,
        skippedReason: 'low_confidence',
        cached: false,
        reverified: false,
        vetoedHigh: false,
        switchedFromTypology: null,
        switchedToTypology: null,
        proposedTypology: initialTypology
      }
    };
  }

  const initialSeedPreview = seedPreviewProvider
    ? seedPreviewProvider(initialTypology, initialSplitWing)
    : null;

  const firstRes = await verifyAerialHypothesisWithCache({
    outlineId,
    ringsLatLng,
    areaM2,
    footprintClass: deterministicAssessment.footprintClass,
    proposedTypology: initialTypology,
    deterministicScore: deterministicAssessment.score,
    deterministicTier: deterministicAssessment.tier,
    seedPreview: initialSeedPreview,
    hasBasemapsKey,
    signal,
    transport,
    chipOverrideDataUrl
  });

  if (!firstRes.available || !firstRes.result) {
    return {
      assessment: deterministicAssessment,
      finalTypology: initialTypology,
      finalPitchDeg: initialPitchDeg,
      finalSplitWing: initialSplitWing,
      visualState: {
        status: 'skipped',
        result: null,
        skippedReason: firstRes.reason || 'unavailable',
        cached: false,
        reverified: false,
        vetoedHigh: false,
        switchedFromTypology: null,
        switchedToTypology: null,
        proposedTypology: initialTypology
      }
    };
  }

  let finalTypology = initialTypology;
  let finalPitchDeg = initialPitchDeg;
  let finalSplitWing = initialSplitWing;
  let finalVisual = firstRes.result;
  let cached = Boolean(firstRes.cached);
  let reverified = false;
  let switchedFromTypology: AerialTypologyTemplate | null = null;
  let switchedToTypology: AerialTypologyTemplate | null = null;

  // Optional single switch + single re-verify (strictly capped at MAX_REVERIFY_ATTEMPTS = 1)
  if (
    allowTypologySwitch &&
    !firstRes.result.agreesWithProposal &&
    firstRes.result.preferredFamily !== 'unclear' &&
    firstRes.result.overall >= VISUAL_VERIFY_THRESHOLDS.SWITCH_MIN_OVERALL
  ) {
    const mapped = mapVisualFamilyToLibraryTypology({
      preferredFamily: firstRes.result.preferredFamily,
      footprintClass: deterministicAssessment.footprintClass,
      currentTypology: initialTypology,
      templates,
      regionLinks,
      activeRegionId
    });

    if (mapped && mapped.typology !== initialTypology) {
      switchedFromTypology = initialTypology;
      switchedToTypology = mapped.typology;
      finalTypology = mapped.typology;
      finalPitchDeg = mapped.pitchDeg;
      finalSplitWing = shouldSplitWing
        ? shouldSplitWing(deterministicAssessment.footprintClass, mapped.typology)
        : mapped.typology === 'l_shape_hip' ||
          mapped.typology === 'l_shape_gable' ||
          mapped.typology === 't_shape';

      if (VISUAL_VERIFY_THRESHOLDS.MAX_REVERIFY_ATTEMPTS >= 1) {
        const rebuiltPreview = seedPreviewProvider
          ? seedPreviewProvider(finalTypology, finalSplitWing)
          : null;
        const reverifyRes = await verifyAerialHypothesisWithCache({
          outlineId,
          ringsLatLng,
          areaM2,
          footprintClass: deterministicAssessment.footprintClass,
          proposedTypology: finalTypology,
          deterministicScore: deterministicAssessment.score,
          deterministicTier: deterministicAssessment.tier,
          seedPreview: rebuiltPreview,
          hasBasemapsKey,
          signal,
          transport,
          chipOverrideDataUrl
        });
        if (reverifyRes.available && reverifyRes.result) {
          finalVisual = reverifyRes.result;
          reverified = true;
          cached = cached && Boolean(reverifyRes.cached);
        }
      }
    }
  }

  const blendedAssessment = blendVisualIntoConfidence(deterministicAssessment, finalVisual, {
    switchedFromTypology,
    finalTypology
  });
  const vetoedHigh =
    deterministicAssessment.tier === 'high' && blendedAssessment.tier !== 'high';

  return {
    assessment: blendedAssessment,
    finalTypology,
    finalPitchDeg,
    finalSplitWing,
    visualState: {
      status: 'verified',
      result: finalVisual,
      skippedReason: null,
      cached,
      reverified,
      vetoedHigh,
      switchedFromTypology,
      switchedToTypology,
      proposedTypology: finalTypology
    }
  };
}
