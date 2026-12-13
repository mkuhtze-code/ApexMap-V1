# LINZ Outline ↔ Aerial Alignment & Canonical CRS Pipeline

## Investigation Summary

### 1. Fetch Path (`/server.ts`)
- Live intake (`GET /api/linz/outlines`) and Admin Learning bootcamp ingest (`runLinzRegionIngestJob`) query LINZ Data Service WFS Layer `101290` with:
  - `service=WFS&version=2.0.0&request=GetFeature&typeNames=layer-101290&outputFormat=application/json&srsName=CRS:84`
  - `bbox=${minLng},${minLat},${maxLng},${maxLat},CRS:84`
- Aerial tile proxy (`GET /api/linz/tiles/:z/:x/:y`) fetches LINZ Basemaps WebMercator (`EPSG:3857` / `WebMercatorQuad`) `.webp` tiles.

### 2. Record CRS & Raw Vertex Inspection
- With `srsName=CRS:84`, LINZ Data Service returns GeoJSON in `[lng, lat]` WGS84 order (~`166..179`, `-47..-34`).
- If an upstream response or cached artifact omits `CRS:84` or falls back to Layer `101290`'s native projection **NZTM2000 (`EPSG:2193`)**, raw vertices arrive in metres (`~1,080,000..2,100,000` Easting, `~4,700,000..6,250,000` Northing).
- Previously, `server.ts` dropped NZTM pairs silently (`null`) without logging or converting from `EPSG:2193`, and upper longitude validation stopped at `179` (excluding eastern NZ / Gisborne / East Cape `178.5..179.99`).

### 3. Parse Path
- All GeoJSON polygon rings (`Polygon` / `MultiPolygon`) must pass through `parseLinzRingsToWgs84(coords, crsHint)` in `src/linzAerial/linzGeometry.ts`:
  - Recognizes GeoJSON `[lng, lat]` and `[lat, lng]` WGS84 coordinates in NZ bounds (`lat` in `[-48.5, -33]`, `lng` in `[165, 179.99]`).
  - Converts **EPSG:2193 (NZTM2000 on GRS80)** `[easting, northing]` -> WGS84 `{ lat, lng }` **at most once** when coordinates match NZTM2000 bounds or `crsHint` indicates `2193`, emitting a one-time diagnostic warning.
  - Rejects and logs any out-of-range or ambiguous magnitude (`|coord| > 1000` outside NZTM2000).
- Outline cache persistence (`src/lib/aerialLearningRepository.ts`) stores ring coordinates to 7 decimal places (`~1.1 cm` at zoom 20) instead of 6 (`~11 cm`).

### 4. Display Path (`LinzAerialModal.tsx` & `GoldSiteSvgPreview` in `AdminLearningPage.tsx`) — Root Cause Fixed
- **Root Cause Found**: `GoldSiteSvgPreview` computed `topLeftX = centerWorld.x - 460 / 2` and placed `256×256` WebMercator aerial `<img>` tiles in CSS pixels relative to `(0, 0)` of the container, while rendering `<svg viewBox="0 0 460 280" className="w-full h-full">` inside a fluid-width grid column (`~680px` desktop, `~320px` mobile). Because SVG `viewBox` centered and scaled horizontally (`preserveAspectRatio="xMidYMid meet"`) while the `<img>` tiles remained unscaled and left-anchored, every outline polygon shifted `(containerWidth - 460) / 2` px (~100 px / ~25 m off the building onto adjacent roads or neighbours) on desktop and shrank on narrow viewports.
- **Fix**: Both `LinzAerialModal` and `GoldSiteSvgPreview` now measure the real container size with `ResizeObserver`, call the single shared `computeWebMercatorViewport({ center, zoom, width, height })` helper in `src/linzAerial/linzGeometry.ts`, render tiles with `width: 256, height: 256, max-w-none`, and size `<svg width={vp.width} height={vp.height} viewBox={`0 0 ${vp.width} ${vp.height}`}>` with zero `viewBox` aspect distortion.
- **Runtime Coordinate Guard**: `latLngToWorldPx`, `sanitizeWgs84RingsForRender`, `computeLatLngRingsAreaM2`, and `convertLatLngRingsToNormalizedMetres` all invoke `assertValidWgs84Coord` / `assertValidWgs84Rings`. Passing raw NZTM coordinates (`|lat| > 90` or `> 1000`) immediately logs an error and throws rather than silently clamping to ±85° Mercator.

### 5. Canonical Geometry Pipeline
```
LINZ WFS Layer 101290 (CRS:84 forced; EPSG:2193 converted once if ever returned)
   └─▶ parseLinzRingsToWgs84 -> validated LatLng[][] (WGS84, 7-decimal precision)
          ├─▶ Display: computeWebMercatorViewport({ center, zoom, width, height })
          │              ├─▶ LINZ EPSG:3857 tiles (WebMercatorQuad)
          │              └─▶ 1:1 pixel SVG overlay (sanitizeWgs84RingsForRender)
          └─▶ Measure & Import: convertLatLngRingsToNormalizedMetres(ringsLatLng)
                         └─▶ ExactRoofing metre-space RoofLevel + Planes
```
