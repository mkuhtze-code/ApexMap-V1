import {
  computeLatLngCentroid,
  computeLatLngRingsAreaM2,
  isValidNzWgs84Coord,
  normalizeCoordinatePairToWgs84,
  parseLinzRingsToWgs84
} from '../linzAerial/linzGeometry';
import type { LatLng, LinzGeocodeResult, LinzOutlineFeature } from '../linzAerial/types';

export const LINZ_ATTRIBUTION = 'LINZ Data Service & LINZ Basemaps · CC BY 4.0';

export function getLinzKeys(): { basemapsKey: string; dataKey: string } {
  return {
    basemapsKey: (process.env.LINZ_BASEMAPS_API_KEY || '').trim(),
    dataKey: (process.env.LINZ_DATA_API_KEY || '').trim()
  };
}

export function isValidNzCoord(lat: number, lng: number): boolean {
  return isValidNzWgs84Coord(lat, lng);
}

export function normalizeNzPair(pair: unknown, crsHint?: string | null): LatLng | null {
  return normalizeCoordinatePairToWgs84(pair, crsHint).coord;
}

export function parseGeoJsonRings(
  coords: unknown,
  crsHint?: string | null
): { rings: LatLng[][]; convertedFromNztmCount: number; rejectedCount: number } {
  return parseLinzRingsToWgs84(coords, crsHint);
}

export function extractLinzProvidedAreaM2(props: Record<string, unknown>): number | null {
  const raw =
    props.shape_area ?? props.Shape_Area ?? props.area_sqm ?? props.area ?? props.footprint_area;
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? +num.toFixed(2) : null;
}

export async function geocodeNzAddressServer(
  rawQuery: string
): Promise<{ results: LinzGeocodeResult[]; available: boolean; attribution: string }> {
  const sanitizedQuery = rawQuery.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  const results: LinzGeocodeResult[] = [];
  const { dataKey } = getLinzKeys();

  if (dataKey) {
    try {
      const cqlEscaped = sanitizedQuery.replace(/['\\%_]/g, '').trim();
      if (cqlEscaped.length >= 2) {
        const cqlFilter = `full_address ILIKE '%${cqlEscaped}%'`;
        const wfsUrl =
          `https://data.linz.govt.nz/services;key=${encodeURIComponent(dataKey)}/wfs/layer-105689` +
          `?service=WFS&version=2.0.0&request=GetFeature&typeNames=layer-105689` +
          `&outputFormat=application/json&srsName=CRS:84&count=6&cql_filter=${encodeURIComponent(cqlFilter)}`;
        const wfsRes = await fetch(wfsUrl, { signal: AbortSignal.timeout(6500) });
        if (wfsRes.ok) {
          const geo = (await wfsRes.json()) as {
            features?: Array<{
              geometry?: { type?: string; coordinates?: unknown };
              properties?: Record<string, unknown>;
            }>;
          };
          for (const feat of geo.features || []) {
            const pt =
              feat.geometry?.type === 'Point'
                ? normalizeNzPair(feat.geometry.coordinates)
                : null;
            if (!pt) continue;
            const props = feat.properties || {};
            const label = String(props.full_address || props.address_ascii || sanitizedQuery);
            results.push({
              label,
              lat: pt.lat,
              lng: pt.lng,
              source: 'linz_address',
              suburb: props.suburb_locality ? String(props.suburb_locality) : null,
              city: props.town_city ? String(props.town_city) : null
            });
          }
        }
      }
    } catch (err) {
      console.warn('LINZ address WFS lookup failed, falling back to Nominatim NZ:', err);
    }
  }

  if (results.length === 0) {
    try {
      const nomUrl =
        `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=nz&limit=6&addressdetails=1` +
        `&q=${encodeURIComponent(sanitizedQuery)}`;
      const nomRes = await fetch(nomUrl, {
        headers: {
          'User-Agent': 'ApexMap-Archtech-NZ/1.0',
          Accept: 'application/json'
        },
        signal: AbortSignal.timeout(6500)
      });
      if (nomRes.ok) {
        const items = (await nomRes.json()) as Array<{
          display_name?: string;
          lat?: string;
          lon?: string;
          address?: Record<string, string>;
        }>;
        for (const item of items) {
          const lat = Number(item.lat);
          const lng = Number(item.lon);
          if (!isValidNzCoord(lat, lng)) continue;
          results.push({
            label: item.display_name || sanitizedQuery,
            lat,
            lng,
            source: 'nominatim_nz',
            suburb: item.address?.suburb || item.address?.neighbourhood || null,
            city: item.address?.city || item.address?.town || item.address?.village || null
          });
        }
      }
    } catch (err) {
      console.warn('Nominatim NZ geocode failed:', err);
    }
  }

  return {
    results,
    available: results.length > 0,
    attribution: LINZ_ATTRIBUTION
  };
}

export async function fetchLinzOutlinesServer(params: {
  lat: number;
  lng: number;
  radiusM?: number;
}): Promise<{
  available: boolean;
  reason?: string;
  httpStatus?: number;
  layerId: number;
  attribution: string;
  outlines: LinzOutlineFeature[];
}> {
  const radiusM = Number.isFinite(params.radiusM)
    ? Math.min(300, Math.max(20, Number(params.radiusM)))
    : 95;

  const { dataKey } = getLinzKeys();
  if (!dataKey) {
    return {
      available: false,
      reason: 'missing_linz_data_key',
      layerId: 101290,
      attribution: 'LINZ Data Service · Layer 101290 (CC BY 4.0)',
      outlines: []
    };
  }

  const latRad = (params.lat * Math.PI) / 180;
  const dLat = radiusM / 111132.92;
  const dLng = radiusM / (111412.84 * Math.cos(latRad));
  const minLat = (params.lat - dLat).toFixed(7);
  const maxLat = (params.lat + dLat).toFixed(7);
  const minLng = (params.lng - dLng).toFixed(7);
  const maxLng = (params.lng + dLng).toFixed(7);

  try {
    const wfsUrl =
      `https://data.linz.govt.nz/services;key=${encodeURIComponent(dataKey)}/wfs/layer-101290` +
      `?service=WFS&version=2.0.0&request=GetFeature&typeNames=layer-101290` +
      `&outputFormat=application/json&srsName=CRS:84` +
      `&bbox=${minLng},${minLat},${maxLng},${maxLat},CRS:84&count=35`;

    const wfsRes = await fetch(wfsUrl, { signal: AbortSignal.timeout(8000) });
    if (!wfsRes.ok) {
      return {
        available: false,
        reason: `linz_wfs_${wfsRes.status}`,
        httpStatus: 502,
        layerId: 101290,
        attribution: 'LINZ Data Service · Layer 101290 (CC BY 4.0)',
        outlines: []
      };
    }

    const geo = (await wfsRes.json()) as {
      crs?: { properties?: { name?: string } };
      features?: Array<{
        id?: string | number;
        geometry?: { type?: string; coordinates?: unknown };
        properties?: Record<string, unknown>;
      }>;
    };

    const crsName = geo.crs?.properties?.name || 'CRS:84';
    let convertedNztmTotal = 0;
    let rejectedCoordTotal = 0;
    const outlines: LinzOutlineFeature[] = [];

    for (const feat of geo.features || []) {
      const props = feat.properties || {};
      const baseId = String(props.building_id || feat.id || outlines.length + 1);
      const geomType = feat.geometry?.type;
      const polygons: LatLng[][][] = [];
      const linzProvidedAreaM2 = extractLinzProvidedAreaM2(props);

      if (geomType === 'Polygon') {
        const parsed = parseGeoJsonRings(feat.geometry?.coordinates, crsName);
        convertedNztmTotal += parsed.convertedFromNztmCount;
        rejectedCoordTotal += parsed.rejectedCount;
        if (parsed.rings.length > 0) polygons.push(parsed.rings);
      } else if (geomType === 'MultiPolygon' && Array.isArray(feat.geometry?.coordinates)) {
        for (const polyCoords of feat.geometry.coordinates) {
          const parsed = parseGeoJsonRings(polyCoords, crsName);
          convertedNztmTotal += parsed.convertedFromNztmCount;
          rejectedCoordTotal += parsed.rejectedCount;
          if (parsed.rings.length > 0) polygons.push(parsed.rings);
        }
      }

      polygons.forEach((ringsLatLng, polyIdx) => {
        const centroid = computeLatLngCentroid(ringsLatLng[0]);
        const areaM2 = computeLatLngRingsAreaM2(ringsLatLng);
        if (areaM2 < 4) return;
        outlines.push({
          id: polygons.length > 1 ? `${baseId}-${polyIdx + 1}` : baseId,
          name: props.name ? String(props.name) : null,
          use: props.use ? String(props.use) : null,
          suburb: props.suburb_locality ? String(props.suburb_locality) : null,
          territorialAuthority: props.territorial_authority
            ? String(props.territorial_authority)
            : null,
          captureFrom: props.capture_source_from ? String(props.capture_source_from) : null,
          captureTo: props.capture_source_to ? String(props.capture_source_to) : null,
          lastModified: props.last_modified ? String(props.last_modified) : null,
          ringsLatLng,
          centroid,
          areaM2,
          linzProvidedAreaM2,
          sourceCrs: convertedNztmTotal > 0 ? `${crsName}->CRS:84` : crsName
        });
      });
    }

    if (convertedNztmTotal > 0 || rejectedCoordTotal > 0) {
      console.warn(
        `[LINZ 101290 /outlines] CRS=${crsName}, convertedFromNztm=${convertedNztmTotal}, rejectedCoords=${rejectedCoordTotal}`
      );
    }

    return {
      available: true,
      layerId: 101290,
      attribution: 'LINZ Data Service · Layer 101290 (CC BY 4.0)',
      outlines
    };
  } catch (err) {
    console.error('LINZ Layer 101290 WFS error:', err);
    return {
      available: false,
      reason: 'linz_wfs_error',
      httpStatus: 502,
      layerId: 101290,
      attribution: 'LINZ Data Service · Layer 101290 (CC BY 4.0)',
      outlines: []
    };
  }
}
