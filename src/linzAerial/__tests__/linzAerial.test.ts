import assert from 'node:assert/strict';
import {
  buildAerialEnvelopeIntent,
  classifyOutlineCandidates,
  compareAerialVsPlanArea,
  computeAerialSeedPreview,
  computeLatLngRingsAreaM2,
  computeWebMercatorViewport,
  convertLatLngRingsToNormalizedMetres,
  isProjectGeocodeCacheFresh,
  latLngToTileXY,
  latLngToWorldPx,
  localMetreToLatLng,
  metersPerDegreeAtLat,
  metersPerPixelAtLat,
  nztm2000ToWgs84,
  parseLinzRingsToWgs84,
  resolvePrimaryOutlineSelection,
  sanitizeWgs84RingsForRender,
  shouldRequeryOutlinesOnPinMove,
  simplifyNearColinearMetreRing,
  splitReflexPolygonIntoWings,
  worldPxToLatLng
} from '../linzGeometry';
import type { AerialTypologyTemplate, LatLng, LinzOutlineFeature } from '../types';
import { importEnvelopeIntent } from '../../planTriage/importToApexMap';
import {
  applyRoofStylePreset,
  computeTruthfulRoofAreaM2,
  createRoofPipelineState,
  runTakeoffPlaybook
} from '../../utils/roofPipeline';
import { DEFAULT_ARCHITECTURAL_PROFILES } from '../../utils/sheetMetalGeometry';
import {
  assessAerialIntakeConfidence,
  buildRegionOutlineCacheRecords,
  classifyFootprintShape,
  classifyFootprintShapeDetailed,
  computeAerialHypothesisAudit,
  computeAerialLearningMetrics,
  computeSuburbProfileFromOutlines,
  getSuggestedTypologyDefaultForSeed,
  resolveActiveRegionForJob,
  sampleGoldLabelSitesFromCache,
  shouldRecommendSplitWing,
  suggestTypologiesForSite,
  validateRankerAgainstGoldLabels
} from '../learningEngine';
import type { AerialGoldLabel, SuburbProfile, TrainingRegion, TypologyRegionLink } from '../learningTypes';
import { DEFAULT_TYPOLOGY_LIBRARY } from '../../lib/aerialLearningRepository';
import type { ProjectEventRow } from '../../types/database';
import {
  blendVisualIntoConfidence,
  clearVisualVerifyCache,
  computeOutlineChipViewport,
  mapVisualFamilyToLibraryTypology,
  runVisualVerificationPass,
  sanitizeAerialVisualVerifyResult,
  type AerialVisualVerifyResult
} from '../visualVerify';

console.log('--- Starting LINZ Aerial Intelligence Test Suite ---');

function makeLatLngRect(
  origin: LatLng,
  offsetEastM: number,
  offsetSouthM: number,
  widthM: number,
  depthM: number
): LatLng[] {
  const { mPerDegLat, mPerDegLng } = metersPerDegreeAtLat(origin.lat);
  const toCoord = (x: number, y: number): LatLng => ({
    lat: origin.lat - y / mPerDegLat,
    lng: origin.lng + x / mPerDegLng
  });
  return [
    toCoord(offsetEastM, offsetSouthM),
    toCoord(offsetEastM + widthM, offsetSouthM),
    toCoord(offsetEastM + widthM, offsetSouthM + depthM),
    toCoord(offsetEastM, offsetSouthM + depthM),
    toCoord(offsetEastM, offsetSouthM) // closed GeoJSON ring
  ];
}

function makeLatLngPolyFromMetres(
  origin: LatLng,
  pts: Array<{ x: number; y: number }>
): LatLng[] {
  const { mPerDegLat, mPerDegLng } = metersPerDegreeAtLat(origin.lat);
  const ring = pts.map((p) => ({
    lat: origin.lat - p.y / mPerDegLat,
    lng: origin.lng + p.x / mPerDegLng
  }));
  return [...ring, ring[0]];
}

// 1. WebMercator round-trip & NZ resolution sanity
{
  const auckland: LatLng = { lat: -36.8585, lng: 174.7633 };
  const world = latLngToWorldPx(auckland.lat, auckland.lng, 19);
  const back = worldPxToLatLng(world.x, world.y, 19);
  assert.ok(Math.abs(back.lat - auckland.lat) < 1e-6);
  assert.ok(Math.abs(back.lng - auckland.lng) < 1e-6);

  const tile = latLngToTileXY(auckland.lat, auckland.lng, 19);
  assert.ok(tile.x > 0 && tile.y > 0);
  const mPerPx = metersPerPixelAtLat(auckland.lat, 19);
  assert.ok(mPerPx > 0.2 && mPerPx < 0.3, `Expected ~0.24m/px at Auckland z19, got ${mPerPx}`);
}

// 2. WGS84 -> Local Metres -> LatLng inverse round-trip + courtyard void + colinear cleanup
{
  const origin: LatLng = { lat: -36.885, lng: 174.731 };
  const outer = makeLatLngRect(origin, 0, 0, 16, 10);
  const hole = makeLatLngRect(origin, 6, 3.5, 4, 3);

  const converted = convertLatLngRingsToNormalizedMetres([outer, hole]);
  assert.equal(converted.rings.length, 2, 'Outer ring + courtyard void must both survive');
  assert.equal(converted.rings[0].length, 4, 'Closed GeoJSON duplicate corner must strip to 4');
  assert.ok(
    Math.abs(converted.boundsM.widthM - 16) < 0.05 &&
      Math.abs(converted.boundsM.heightM - 10) < 0.05,
    `Expected 16m x 10m bounds, got ${converted.boundsM.widthM}x${converted.boundsM.heightM}`
  );
  assert.ok(
    Math.abs(converted.areaM2 - 148) < 0.5,
    `Net footprint area (160 - 12 = 148 m2) expected, got ${converted.areaM2}`
  );

  // Inverse round-trip check
  const backTopLeft = localMetreToLatLng(
    converted.rings[0][0],
    converted.originLatLng,
    converted.boundsM
  );
  assert.ok(
    Math.abs(backTopLeft.lat - outer[0].lat) < 1e-6 &&
      Math.abs(backTopLeft.lng - outer[0].lng) < 1e-6,
    'localMetreToLatLng must round-trip accurately back to WGS84'
  );

  const jittered = [
    { x: 0, y: 0 },
    { x: 6, y: 0.02 },
    { x: 12, y: 0 },
    { x: 12, y: 8 },
    { x: 0, y: 8 }
  ];
  const simplified = simplifyNearColinearMetreRing(jittered, 0.08);
  assert.equal(simplified.length, 4, 'Colinear 2cm jitter vertex on edge must simplify cleanly');
}

// 3. Deterministic Residential Outline Intelligence (top-5 cap, demote sheds & commercial slabs)
{
  const pin: LatLng = { lat: -41.2865, lng: 174.7762 };
  const { mPerDegLat, mPerDegLng } = metersPerDegreeAtLat(pin.lat);
  const offsetCoord = (eastM: number, southM: number): LatLng => ({
    lat: pin.lat - southM / mPerDegLat,
    lng: pin.lng + eastM / mPerDegLng
  });

  const closerShed: LinzOutlineFeature = {
    id: 'shed-close',
    ringsLatLng: [makeLatLngRect(pin, 2, 2, 3, 3)], // 9 m2 only 4m from pin
    centroid: offsetCoord(3.5, 3.5),
    areaM2: 9
  };
  const commercialSlab: LinzOutlineFeature = {
    id: 'comm-slab',
    use: 'Commercial',
    ringsLatLng: [makeLatLngRect(pin, -35, -35, 30, 30)], // 900 m2 slab
    centroid: offsetCoord(-20, -20),
    areaM2: 900
  };
  const mainHouse: LinzOutlineFeature = {
    id: 'main-house',
    use: 'Residential',
    captureFrom: '2023-02-10',
    captureTo: '2023-02-15',
    ringsLatLng: [makeLatLngRect(pin, -8, -5, 15, 10)], // 150 m2 house ~18m away
    centroid: offsetCoord(14, 10),
    areaM2: 150
  };
  const garage: LinzOutlineFeature = {
    id: 'garage',
    ringsLatLng: [makeLatLngRect(pin, 12, 2, 6, 6)], // 36 m2 garage
    centroid: offsetCoord(15, 5),
    areaM2: 36
  };
  const extraOutbuildings: LinzOutlineFeature[] = [1, 2, 3, 4].map((n) => ({
    id: `neighbor-${n}`,
    ringsLatLng: [makeLatLngRect(pin, 35 + n * 10, 20, 10, 10)],
    centroid: offsetCoord(40 + n * 10, 25),
    areaM2: 100
  }));

  const ranked = classifyOutlineCandidates(
    [closerShed, commercialSlab, garage, mainHouse, ...extraOutbuildings],
    pin
  );

  assert.equal(ranked.length, 5, 'Outline list must cap to top 5 candidates by default');
  assert.equal(ranked[0].id, 'main-house', 'Main 150m2 house must rank #1 over closer 9m2 shed & 900m2 commercial slab');
  assert.equal(ranked[0].rank, 1);
  assert.equal(ranked[0].role, 'primary_main');
  const garageIdx = ranked.findIndex((c) => c.id === 'garage');
  const shedIdx = ranked.findIndex((c) => c.id === 'shed-close');
  assert.ok(garageIdx >= 0, '36m2 nearby garage must appear in top 5 candidates');
  assert.ok(
    shedIdx === -1 || shedIdx > garageIdx,
    '9m2 garden shed must be demoted below garage or dropped from top-5'
  );
}

// 4. Multi-structure composition -> EnvelopeIntent -> ExactRoofing takeoff
{
  const pin: LatLng = { lat: -41.2865, lng: 174.7762 };
  const mainHouse: LinzOutlineFeature = {
    id: 'linz-1001',
    captureFrom: '2023-02-10',
    captureTo: '2023-02-15',
    ringsLatLng: [makeLatLngRect(pin, -8, -5, 15, 10)],
    centroid: pin,
    areaM2: 150
  };
  const garage: LinzOutlineFeature = {
    id: 'linz-1002',
    captureFrom: '2023-02-10',
    captureTo: '2023-02-15',
    ringsLatLng: [makeLatLngRect(pin, 12, 2, 6, 6)],
    centroid: { lat: pin.lat - 0.00004, lng: pin.lng + 0.00018 },
    areaM2: 36
  };
  const classified = classifyOutlineCandidates([garage, mainHouse], pin);

  const intent = buildAerialEnvelopeIntent({
    selectedCandidates: classified,
    primaryCandidateId: 'linz-1001',
    centerLatLng: pin,
    address: '42 Kelburn Parade, Wellington',
    pitchDeg: 25,
    typology: 'hipped',
    windZone: 'VH',
    profileFamily: 'trapezoidal',
    searchRadiusM: 45,
    imageryAttribution: 'LINZ Data Service & LINZ Basemaps · CC BY 4.0'
  });

  assert.equal(intent.intakeSource, 'linz_aerial');
  assert.equal(intent.blockers.length, 0);
  assert.equal(intent.bodies.length, 2);
  assert.ok(intent.bodies[0].skeleton.length >= 5, 'Hipped main house must populate deterministic skeleton');
  assert.equal(intent.aerialProvenance?.pitchAssumed, true);
  assert.equal(intent.aerialProvenance?.assumedPitchDeg, 25);
  assert.equal(intent.aerialProvenance?.searchRadiusM, 45);
  assert.ok((intent.aerialProvenance?.pitchedSurfaceAreaM2 || 0) > 186);
  assert.ok((intent.aerialProvenance?.baselineBodies || []).length === 2);

  const imported = importEnvelopeIntent(intent);
  assert.equal(imported.intakeSource, 'linz_aerial');
  assert.equal(imported.defaultPitchDeg, 25);
  assert.equal(imported.additionalLevels.length, 1);

  const pipeState = createRoofPipelineState({
    levels: [imported.level, ...imported.additionalLevels],
    planes: [],
    layout: null
  });
  const takeoff = runTakeoffPlaybook(pipeState, {
    sheetSpec: { coverWidth: 0.762, maxLength: 6.3, endLap: 0.15, overhang: 0.05 },
    flashingContext: {
      windZone: imported.windZone,
      roofProfileFamily: imported.roofProfileFamily,
      ventedRidge: imported.ventedRidge
    },
    libraryProfiles: DEFAULT_ARCHITECTURAL_PROFILES,
    defaultPitchDeg: imported.defaultPitchDeg,
    preserveUserDeleted: true
  });
  assert.equal(takeoff.ok, true, 'Aerial-seeded multi-structure roof must run full ExactRoofing takeoff');
  assert.ok(takeoff.state.planes.length >= 6, 'Hipped main + hipped garage must build roof planes');
  const slopedArea = computeTruthfulRoofAreaM2(takeoff.state.planes);
  assert.ok(slopedArea > 186, `25° sloped area (${slopedArea} m2) must exceed 186 m2 footprint`);
}

// 5. L-Shape & T-Shape NZ Typologies + Split Wing + Ridge Nudge + Courtyard Void Ignore
{
  const origin: LatLng = { lat: -36.85, lng: 174.76 };
  // 14x10 outer minus 6x4 cutout -> 116 m2 L-shape
  const lShapeMetres = [
    { x: 0, y: 0 },
    { x: 14, y: 0 },
    { x: 14, y: 6 },
    { x: 8, y: 6 },
    { x: 8, y: 10 },
    { x: 0, y: 10 }
  ];
  const lFeature: LinzOutlineFeature = {
    id: 'l-house',
    ringsLatLng: [makeLatLngPolyFromMetres(origin, lShapeMetres)],
    centroid: origin,
    areaM2: 116
  };
  const [lCand] = classifyOutlineCandidates([lFeature], origin);

  const typologies: AerialTypologyTemplate[] = [
    'hipped',
    'gable',
    'l_shape_hip',
    'l_shape_gable',
    't_shape',
    'mono',
    'envelope_only'
  ];

  for (const typ of typologies) {
    const preview = computeAerialSeedPreview({
      selectedCandidates: [lCand],
      primaryCandidateId: lCand.id,
      pitchDeg: 25,
      typology: typ
    });
    assert.ok(
      Math.abs(preview.footprintAreaM2 - 116) < 1.0,
      `${typ}: expected ~116 m2 footprint, got ${preview.footprintAreaM2}`
    );
    assert.ok(
      preview.pitchedSurfaceAreaM2 > 125,
      `${typ}: pitched area @ 25 deg must exceed footprint`
    );
    if (typ !== 'mono' && typ !== 'envelope_only') {
      assert.ok(
        preview.segments.length >= 2,
        `${typ}: deterministic seed preview must produce skeleton segments`
      );
    }
    if (typ === 'l_shape_hip' || typ === 'l_shape_gable' || typ === 't_shape') {
      assert.ok(
        preview.segments.some((s) => s.type === 'valley'),
        `${typ}: L/T shape must detect internal valley`
      );
    }
  }

  // Split Wing decomposition check
  const convertedL = convertLatLngRingsToNormalizedMetres(lFeature.ringsLatLng);
  const split = splitReflexPolygonIntoWings(convertedL.rings[0]);
  assert.ok(split !== null, 'L-shape reflex polygon must split cleanly into 2 wings');

  const splitIntent = buildAerialEnvelopeIntent({
    selectedCandidates: [lCand],
    primaryCandidateId: lCand.id,
    centerLatLng: origin,
    pitchDeg: 25,
    typology: 'l_shape_gable',
    windZone: 'M',
    profileFamily: 'corrugate',
    refinement: { splitWing: true },
    imageryAttribution: 'LINZ'
  });
  assert.equal(splitIntent.bodies.length, 2, 'splitWing=true must seed 2 separate wing bodies');

  // Ridge Nudge check on Simple Gable rectangle
  const rectFeat: LinzOutlineFeature = {
    id: 'rect-gable',
    ringsLatLng: [makeLatLngRect(origin, 0, 0, 12, 8)],
    centroid: origin,
    areaM2: 96
  };
  const [rectCand] = classifyOutlineCandidates([rectFeat], origin);
  const baseGable = buildAerialEnvelopeIntent({
    selectedCandidates: [rectCand],
    primaryCandidateId: rectCand.id,
    centerLatLng: origin,
    pitchDeg: 25,
    typology: 'gable',
    windZone: 'M',
    profileFamily: 'corrugate',
    imageryAttribution: 'LINZ'
  });
  const nudgedGable = buildAerialEnvelopeIntent({
    selectedCandidates: [rectCand],
    primaryCandidateId: rectCand.id,
    centerLatLng: origin,
    pitchDeg: 25,
    typology: 'gable',
    windZone: 'M',
    profileFamily: 'corrugate',
    refinement: { ridgeOffsetM: 0.75 },
    imageryAttribution: 'LINZ'
  });
  const baseRidgeY = baseGable.bodies[0].skeleton.find((s) => s.type === 'ridge')?.from.y ?? 0;
  const nudgedRidgeY = nudgedGable.bodies[0].skeleton.find((s) => s.type === 'ridge')?.from.y ?? 0;
  assert.ok(
    Math.abs(Math.abs(nudgedRidgeY - baseRidgeY) - 0.75) < 0.05,
    `Expected 0.75m ridge nudge delta, got ${Math.abs(nudgedRidgeY - baseRidgeY)}`
  );

  // Courtyard Void include vs ignore check
  const holeFeature: LinzOutlineFeature = {
    id: 'courtyard-house',
    ringsLatLng: [
      makeLatLngRect(origin, 0, 0, 16, 12),
      makeLatLngRect(origin, 6, 4, 4, 4) // 16 m2 courtyard hole
    ],
    centroid: origin,
    areaM2: 176
  };
  const [holeCand] = classifyOutlineCandidates([holeFeature], origin);
  const withVoid = buildAerialEnvelopeIntent({
    selectedCandidates: [holeCand],
    primaryCandidateId: holeCand.id,
    centerLatLng: origin,
    pitchDeg: 25,
    typology: 'hipped',
    windZone: 'M',
    profileFamily: 'corrugate',
    refinement: { ignoreVoids: false },
    imageryAttribution: 'LINZ'
  });
  const withoutVoid = buildAerialEnvelopeIntent({
    selectedCandidates: [holeCand],
    primaryCandidateId: holeCand.id,
    centerLatLng: origin,
    pitchDeg: 25,
    typology: 'hipped',
    windZone: 'M',
    profileFamily: 'corrugate',
    refinement: { ignoreVoids: true },
    imageryAttribution: 'LINZ'
  });
  assert.equal(withVoid.bodies[0].holes.length, 1);
  assert.equal(withoutVoid.bodies[0].holes.length, 0);
  assert.ok(
    (withoutVoid.aerialProvenance?.footprintAreaM2 || 0) -
      (withVoid.aerialProvenance?.footprintAreaM2 || 0) >
      14,
    'Ignoring 16 m2 courtyard void must restore full solid footprint area'
  );
}

// 6. Manual Trace Override + Ridge Hint -> Gable EnvelopeIntent
{
  const origin: LatLng = { lat: -43.5321, lng: 172.6362 };
  const tracedRect = makeLatLngRect(origin, 0, 0, 14, 8).slice(0, 4);
  const { mPerDegLat, mPerDegLng } = metersPerDegreeAtLat(origin.lat);
  const ridgeFrom: LatLng = {
    lat: origin.lat - 4 / mPerDegLat,
    lng: origin.lng
  };
  const ridgeTo: LatLng = {
    lat: origin.lat - 4 / mPerDegLat,
    lng: origin.lng + 14 / mPerDegLng
  };

  const intent = buildAerialEnvelopeIntent({
    selectedCandidates: [],
    primaryCandidateId: null,
    customTraceLatLng: tracedRect,
    ridgeHintLatLng: { from: ridgeFrom, to: ridgeTo },
    centerLatLng: origin,
    pitchDeg: 15,
    typology: 'gable',
    windZone: 'M',
    profileFamily: 'corrugate',
    imageryAttribution: 'LINZ Data Service & LINZ Basemaps · CC BY 4.0'
  });

  assert.equal(intent.aerialProvenance?.outlineSource, 'manual_trace');
  assert.equal(intent.bodies.length, 1);
  assert.equal(intent.bodies[0].skeleton.length, 1, 'Ridge hint must populate skeleton ridge line');
  assert.equal(
    intent.bodies[0].edges.filter((e) => e.type === 'gable').length,
    2,
    'East-west ridge on 14x8 rectangle must tag 2 gable barges'
  );
  assert.equal(
    intent.bodies[0].edges.filter((e) => e.type === 'eave').length,
    2,
    'East-west ridge on 14x8 rectangle must tag 2 eaves'
  );
}

// 7. Plans-Later area comparison accounts for slope pitch cleanly
{
  const matched = compareAerialVsPlanArea(180, 195, 22.5);
  assert.equal(matched.severity, 'match');

  const mismatch = compareAerialVsPlanArea(180, 265, 25);
  assert.equal(mismatch.severity, 'major_mismatch');
}

// 8. Primary-only selection, pin-move threshold gating, and 30-day project geocode cache check
{
  const origin: LatLng = { lat: -36.8585, lng: 174.7633 };
  const { mPerDegLat, mPerDegLng } = metersPerDegreeAtLat(origin.lat);
  const moveByM = (eastM: number, southM: number): LatLng => ({
    lat: origin.lat - southM / mPerDegLat,
    lng: origin.lng + eastM / mPerDegLng
  });

  // Tiny 4m nudge does not trigger LINZ outline re-query
  assert.equal(shouldRequeryOutlinesOnPinMove(origin, moveByM(3, 2.5), 12), false);
  // Meaningful >= 12m move does trigger LINZ outline re-query
  assert.equal(shouldRequeryOutlinesOnPinMove(origin, moveByM(14, 0), 12), true);
  assert.equal(shouldRequeryOutlinesOnPinMove(null, origin, 12), true);

  // Project geocode cache freshness check (within 30 days & matching address)
  const freshCache = {
    lat: origin.lat,
    lng: origin.lng,
    formattedAddress: '24 Great North Road, Grey Lynn, Auckland 1021, New Zealand',
    sourceAddressQuery: '24 Great North Rd, Auckland',
    cachedAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString()
  };
  assert.equal(isProjectGeocodeCacheFresh(freshCache, '24 Great North Rd, Auckland', 30), true);
  assert.equal(isProjectGeocodeCacheFresh(freshCache, '99 Queen St, Wellington', 30), false);

  const staleCache = {
    ...freshCache,
    cachedAt: new Date(Date.now() - 35 * 24 * 60 * 60 * 1000).toISOString()
  };
  assert.equal(isProjectGeocodeCacheFresh(staleCache, '24 Great North Rd, Auckland', 30), false);

  // Primary-only default resolution separates rank #1 from nearby secondary structures
  const main: LinzOutlineFeature = {
    id: 'main-bldg',
    ringsLatLng: [makeLatLngRect(origin, -6, -4, 14, 10)],
    centroid: origin,
    areaM2: 140
  };
  const garage: LinzOutlineFeature = {
    id: 'garage-bldg',
    ringsLatLng: [makeLatLngRect(origin, 12, 0, 6, 6)],
    centroid: moveByM(15, 3),
    areaM2: 36
  };
  const ranked = classifyOutlineCandidates([garage, main], origin);
  const selection = resolvePrimaryOutlineSelection(ranked);
  assert.equal(selection.primaryId, 'main-bldg');
  assert.deepEqual(selection.includedIds, ['main-bldg']);
  assert.equal(selection.nearbyCandidates.length, 1);
  assert.equal(selection.nearbyCandidates[0].id, 'garage-bldg');
}

// 9. Aerial Learning Engine: shape classification, profile derivation, region resolution, ranking bias, typology suggestion, metrics, gold sampling & ranker validation
{
  const regionOrigin: LatLng = { lat: -36.7795, lng: 174.7255 };
  const { mPerDegLat, mPerDegLng } = metersPerDegreeAtLat(regionOrigin.lat);
  const offsetPt = (eastM: number, southM: number): LatLng => ({
    lat: regionOrigin.lat - southM / mPerDegLat,
    lng: regionOrigin.lng + eastM / mPerDegLng
  });

  // 9a. Footprint shape classification (rect, L, T)
  const rectRing = makeLatLngRect(regionOrigin, 0, 0, 14, 10);
  assert.equal(classifyFootprintShape([rectRing]), 'rect');

  const lRing = makeLatLngPolyFromMetres(regionOrigin, [
    { x: 0, y: 0 },
    { x: 16, y: 0 },
    { x: 16, y: 7 },
    { x: 9, y: 7 },
    { x: 9, y: 14 },
    { x: 0, y: 14 }
  ]);
  assert.equal(classifyFootprintShape([lRing]), 'L');

  const tRing = makeLatLngPolyFromMetres(regionOrigin, [
    { x: 0, y: 0 },
    { x: 18, y: 0 },
    { x: 18, y: 6 },
    { x: 12, y: 6 },
    { x: 12, y: 15 },
    { x: 6, y: 15 },
    { x: 6, y: 6 },
    { x: 0, y: 6 }
  ]);
  assert.equal(classifyFootprintShape([tRing]), 'T');

  // 9b. Suburb profile derivation from cached outlines
  const fRect: LinzOutlineFeature = {
    id: 'reg-main-1',
    ringsLatLng: [rectRing],
    centroid: offsetPt(7, 5),
    areaM2: 140
  };
  const fL: LinzOutlineFeature = {
    id: 'reg-main-2',
    ringsLatLng: [lRing],
    centroid: offsetPt(30, 8),
    areaM2: 175
  };
  const fGarage: LinzOutlineFeature = {
    id: 'reg-gar-1',
    ringsLatLng: [makeLatLngRect(regionOrigin, 16, 1, 6, 6)],
    centroid: offsetPt(19, 4),
    areaM2: 36
  };

  const derivedProfile: SuburbProfile = computeSuburbProfileFromOutlines({
    regionId: 'region-north',
    outlines: [fRect, fL, fGarage]
  });
  assert.equal(derivedProfile.mainRoofArea.count, 2);
  assert.equal(derivedProfile.footprintClassMix.rect, 1);
  assert.equal(derivedProfile.footprintClassMix.L, 1);
  assert.ok(derivedProfile.secondaryGarageRatio.avgRatio > 0.2);

  // 9c. Region resolution priority: bbox > 4-digit postcode > suburb alias
  const activeRegion: TrainingRegion = {
    id: 'region-north',
    name: 'Northcote Test',
    type: 'suburb',
    bbox: {
      minLat: regionOrigin.lat - 0.01,
      maxLat: regionOrigin.lat + 0.01,
      minLng: regionOrigin.lng - 0.01,
      maxLng: regionOrigin.lng + 0.01
    },
    postalCodes: ['0627'],
    suburbAliases: ['Birkenhead North'],
    status: 'ready',
    priorsActive: true,
    lastIngestAt: new Date().toISOString(),
    outlineCount: 3,
    profileVersion: 1,
    curatorNote: 'Mix of brick hips and garages.',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  const pausedRegion: TrainingRegion = {
    ...activeRegion,
    id: 'region-paused',
    name: 'Paused Area',
    priorsActive: false
  };

  const bboxMatch = resolveActiveRegionForJob({
    address: 'Unknown Street',
    point: regionOrigin,
    regions: [pausedRegion, activeRegion],
    profiles: [derivedProfile, { ...derivedProfile, id: 'p2', regionId: 'region-paused' }]
  });
  assert.equal(bboxMatch?.region.id, 'region-north');
  assert.equal(bboxMatch?.matchMethod, 'bbox');

  const postcodeMatch = resolveActiveRegionForJob({
    address: '12 Ocean View Rd, Auckland 0627',
    point: { lat: -41.2865, lng: 174.7762 }, // outside bbox
    regions: [activeRegion],
    profiles: [derivedProfile]
  });
  assert.equal(postcodeMatch?.matchMethod, 'postal_code');

  const aliasMatch = resolveActiveRegionForJob({
    address: '88 Highbury, Birkenhead North',
    point: null,
    regions: [activeRegion],
    profiles: [derivedProfile]
  });
  assert.equal(aliasMatch?.matchMethod, 'suburb_alias');

  // 9d. Profile ranking bias favors locked regional main roof area band over closer tiny outbuilding
  const lockedProfile: SuburbProfile = {
    ...derivedProfile,
    lockedMainAreaBand: { minM2: 140, maxM2: 220 },
    overrideUseInRanking: true
  };
  const closeLargeWarehouse: LinzOutlineFeature = {
    id: 'huge-hall',
    ringsLatLng: [makeLatLngRect(regionOrigin, -12, -10, 26, 20)],
    centroid: regionOrigin,
    areaM2: 520
  };
  const residentialInBand: LinzOutlineFeature = {
    id: 'target-house',
    ringsLatLng: [makeLatLngRect(regionOrigin, 10, 0, 14, 12)],
    centroid: offsetPt(17, 6),
    areaM2: 168
  };
  const biasedRanked = classifyOutlineCandidates([closeLargeWarehouse, residentialInBand], regionOrigin, {
    maxCandidates: 5,
    activeProfile: lockedProfile
  });
  assert.equal(
    biasedRanked[0].id,
    'target-house',
    'Profile area band bias should promote typical residential house over oversized neighbor'
  );

  // 9e. Typology suggestion combines footprint shape match + ordered region links
  const links: TypologyRegionLink[] = [
    {
      id: 'lnk-1',
      regionId: 'region-north',
      typologyId: 'typ-l-gable-wing',
      preferenceOrder: 1
    }
  ];
  const suggestions = suggestTypologiesForSite({
    primaryRingsLatLng: [lRing],
    activeProfile: lockedProfile,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    regionLinks: links,
    limit: 3
  });
  assert.equal(suggestions[0].template.id, 'typ-l-gable-wing');
  assert.equal(suggestions[0].isRegionPreferred, true);

  // 9f. Metrics engine groups 30-min sessions & computes primary hit rate + zero-override rate
  const now = Date.now();
  const sampleEvents: ProjectEventRow[] = [
    {
      id: 'ev1',
      project_id: 'proj-1',
      actor_id: 'u1',
      type: 'aerial_located',
      title: 'Located 1',
      details: { region_id: 'region-north' },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(now - 60000).toISOString()
    },
    {
      id: 'ev2',
      project_id: 'proj-1',
      actor_id: 'u1',
      type: 'aerial_primary_selected',
      title: 'Primary 1',
      details: { region_id: 'region-north' },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(now - 50000).toISOString()
    },
    {
      id: 'ev3',
      project_id: 'proj-1',
      actor_id: 'u1',
      type: 'aerial_imported',
      title: 'Imported 1',
      details: { region_id: 'region-north' },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(now - 40000).toISOString()
    },
    {
      id: 'ev4',
      project_id: 'proj-2',
      actor_id: 'u1',
      type: 'aerial_primary_selected',
      title: 'Primary 2',
      details: { region_id: 'region-north' },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(now - 30000).toISOString()
    },
    {
      id: 'ev5',
      project_id: 'proj-2',
      actor_id: 'u1',
      type: 'aerial_outline_overridden',
      title: 'Switched primary',
      details: { region_id: 'region-north', override_kind: 'make_primary' },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(now - 20000).toISOString()
    }
  ];
  const regMetrics = computeAerialLearningMetrics(sampleEvents, activeRegion);
  assert.equal(regMetrics.totalSessions, 2);
  assert.equal(regMetrics.primaryHitRatePct, 50);
  assert.equal(regMetrics.zeroOverrideRatePct, 50);
  assert.equal(regMetrics.importCompletionRatePct, 50);

  // 9g. Gold sampling & offline ranker validation report
  const cache = buildRegionOutlineCacheRecords('region-north', [fRect, fL, fGarage]);
  const sampled = sampleGoldLabelSitesFromCache({
    regionId: 'region-north',
    cacheRecords: cache,
    count: 2
  });
  assert.equal(sampled.length, 2);

  const goldSite: AerialGoldLabel = {
    id: 'gold-1',
    regionId: 'region-north',
    siteCentroid: residentialInBand.centroid,
    pinPoint: regionOrigin,
    candidateOutlines: [closeLargeWarehouse, residentialInBand],
    confirmedPrimaryOutlineId: 'target-house',
    footprintClass: 'rect',
    confirmedTypology: 'hipped',
    notes: 'Test benchmark',
    labeledBy: 'Admin',
    labeledAt: new Date().toISOString()
  };
  const report = validateRankerAgainstGoldLabels({
    regionId: 'region-north',
    goldLabels: [goldSite],
    profile: lockedProfile
  });
  assert.equal(report.totalGoldSites, 1);
  assert.equal(report.biasedHits, 1);
  assert.ok(report.biasedHitRatePct >= report.baselineHitRatePct);
}

// 10. Canonical CRS & WebMercator alignment regression tests
{
  // 10a. Known NZ suburban WGS84 fixture ring -> exact m² within < 0.2 m² & z19/z20 viewport parity
  const glenfieldCenter: LatLng = { lat: -36.780512, lng: 174.721345 };
  const houseRing = makeLatLngRect(glenfieldCenter, -7.5, -5.0, 15, 10); // exact 150.0 m² footprint
  const areaDirect = computeLatLngRingsAreaM2([houseRing]);
  const { areaM2: areaNorm } = convertLatLngRingsToNormalizedMetres([houseRing]);
  assert.ok(
    Math.abs(areaDirect - 150) < 0.2,
    `Expected computeLatLngRingsAreaM2 ~150 m², got ${areaDirect}`
  );
  assert.ok(
    Math.abs(areaNorm - 150) < 0.2,
    `Expected convertLatLngRingsToNormalizedMetres ~150 m², got ${areaNorm}`
  );

  // Viewport parity across z19 and z20 (non-460px fluid container width e.g. 684x320)
  const vp19 = computeWebMercatorViewport({
    center: glenfieldCenter,
    zoom: 19,
    width: 684,
    height: 320
  });
  const vp20 = computeWebMercatorViewport({
    center: glenfieldCenter,
    zoom: 20,
    width: 684,
    height: 320
  });
  const centerPx19 = vp19.latLngToViewportPx(glenfieldCenter);
  const centerPx20 = vp20.latLngToViewportPx(glenfieldCenter);
  assert.ok(Math.abs(centerPx19.x - 342) < 1e-6 && Math.abs(centerPx19.y - 160) < 1e-6);
  assert.ok(Math.abs(centerPx20.x - 342) < 1e-6 && Math.abs(centerPx20.y - 160) < 1e-6);

  // Exact 2x scale ratio from z19 -> z20 around center
  const v0 = houseRing[0];
  const v0Px19 = vp19.latLngToViewportPx(v0);
  const v0Px20 = vp20.latLngToViewportPx(v0);
  const dx19 = v0Px19.x - centerPx19.x;
  const dy19 = v0Px19.y - centerPx19.y;
  const dx20 = v0Px20.x - centerPx20.x;
  const dy20 = v0Px20.y - centerPx20.y;
  assert.ok(Math.abs(dx20 - dx19 * 2) < 1e-4 && Math.abs(dy20 - dy19 * 2) < 1e-4);

  // World->tile alignment invariant: every tile satisfies left = tile.x*256 - topLeftWorldPx.x
  for (const tile of vp19.tiles) {
    assert.ok(Math.abs(tile.left - (tile.x * 256 - vp19.topLeftWorldPx.x)) < 1e-9);
    assert.ok(Math.abs(tile.top - (tile.y * 256 - vp19.topLeftWorldPx.y)) < 1e-9);
  }
  assert.ok(vp19.tiles.length >= 4);

  // 10b. EPSG:2193 (NZTM2000) -> WGS84 once-only conversion accuracy check
  const nztmOrigin = nztm2000ToWgs84(1600000, 10000000);
  assert.ok(Math.abs(nztmOrigin.lat - 0) < 1e-6, `Expected 0° lat, got ${nztmOrigin.lat}`);
  assert.ok(Math.abs(nztmOrigin.lng - 173) < 1e-6, `Expected 173° lng, got ${nztmOrigin.lng}`);

  const aklWgs84 = nztm2000ToWgs84(1757417, 5920256);
  assert.ok(
    aklWgs84.lat > -36.87 && aklWgs84.lat < -36.83 && aklWgs84.lng > 174.74 && aklWgs84.lng < 174.78,
    `Auckland NZTM2000 conversion out of expected range: ${JSON.stringify(aklWgs84)}`
  );

  // parseLinzRingsToWgs84 converts NZTM rings once and rejects junk coordinates
  const nztmPoly = [
    [
      [1757417, 5920256],
      [1757432, 5920256],
      [1757432, 5920246],
      [1757417, 5920246],
      [1757417, 5920256]
    ]
  ];
  const parsedNztm = parseLinzRingsToWgs84(nztmPoly, 'EPSG:2193');
  assert.equal(parsedNztm.convertedFromNztmCount, 5);
  assert.equal(parsedNztm.rejectedCount, 0);
  assert.equal(parsedNztm.rings.length, 1);
  const parsedArea = computeLatLngRingsAreaM2(parsedNztm.rings);
  assert.ok(Math.abs(parsedArea - 150) < 0.25, `15m x 10m NZTM polygon must measure ~150 m², got ${parsedArea}`);

  // 10c. Hard runtime coordinate guards reject raw NZTM / non-WGS84 values
  const origConsoleError = console.error;
  let errorCalls = 0;
  console.error = () => {
    errorCalls++;
  };
  try {
    assert.throws(
      () => latLngToWorldPx(5920000, 1754000, 19),
      /non-WGS84/i,
      'latLngToWorldPx must throw on raw NZTM coordinates instead of clamping to 85 deg'
    );
    assert.throws(
      () =>
        convertLatLngRingsToNormalizedMetres([
          [
            { lat: 5920000, lng: 1754000 },
            { lat: 5920010, lng: 1754000 },
            { lat: 5920010, lng: 1754010 }
          ]
        ]),
      /non-WGS84/i,
      'convertLatLngRingsToNormalizedMetres must throw on raw NZTM coordinates'
    );
    const sanitized = sanitizeWgs84RingsForRender(
      [
        [
          { lat: 5920000, lng: 1754000 },
          { lat: 5920010, lng: 1754000 },
          { lat: 5920010, lng: 1754010 }
        ]
      ],
      'unit-test'
    );
    assert.equal(sanitized.length, 0, 'sanitizeWgs84RingsForRender must reject NZTM rings');
    assert.ok(errorCalls >= 3, 'Coordinate guard must log errors when rejecting raw NZTM');
  } finally {
    console.error = origConsoleError;
  }
}

// 11. Confidence-gated auto-seed, L/T wing split defaults, & auto-seed/timing metrics
{
  const origin: LatLng = { lat: -36.7795, lng: 174.7235 };
  const toOffset = (eastM: number, southM: number): LatLng => {
    const { mPerDegLat, mPerDegLng } = metersPerDegreeAtLat(origin.lat);
    return { lat: origin.lat - southM / mPerDegLat, lng: origin.lng + eastM / mPerDegLng };
  };

  const region: TrainingRegion = {
    id: 'reg-glenfield',
    name: 'Glenfield',
    type: 'suburb',
    bbox: { minLat: -36.8, minLng: 174.7, maxLat: -36.76, maxLng: 174.75 },
    postalCodes: ['0629'],
    suburbAliases: ['Glenfield'],
    status: 'ready',
    priorsActive: true,
    lastIngestAt: new Date().toISOString(),
    outlineCount: 4,
    profileVersion: 1,
    curatorNote: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  const rectMain: LinzOutlineFeature = {
    id: 'rect-main',
    ringsLatLng: [makeLatLngRect(origin, -8, -5, 16, 10)],
    centroid: origin,
    areaM2: 160
  };
  const smallGarage: LinzOutlineFeature = {
    id: 'tiny-garage',
    ringsLatLng: [makeLatLngRect(origin, 18, -3, 6, 6)],
    centroid: toOffset(21, 0),
    areaM2: 36
  };
  const lRing: LatLng[] = [
    toOffset(-8, -6),
    toOffset(8, -6),
    toOffset(8, 0),
    toOffset(1, 0),
    toOffset(1, 7),
    toOffset(-8, 7)
  ];
  const lMain: LinzOutlineFeature = {
    id: 'l-main',
    ringsLatLng: [lRing],
    centroid: origin,
    areaM2: 145
  };

  const suburbProfile = computeSuburbProfileFromOutlines({
    regionId: 'reg-glenfield',
    outlines: [
      rectMain,
      lMain,
      { ...rectMain, id: 'r2', areaM2: 175 },
      { ...lMain, id: 'l2', areaM2: 155 }
    ]
  });
  suburbProfile.lockedMainAreaBand = { minM2: 120, maxM2: 230 };

  const activePrior = {
    region,
    profile: suburbProfile,
    matchMethod: 'bbox' as const
  };

  // 11a. Clean rectangular house in region band -> HIGH confidence & auto-seed
  const highRectRanked = classifyOutlineCandidates([rectMain, smallGarage], origin, {
    maxCandidates: 5,
    activeProfile: suburbProfile
  });
  const highRectConf = assessAerialIntakeConfidence({
    candidates: highRectRanked,
    primaryCandidate: highRectRanked[0],
    resolvedPrior: activePrior,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    regionLinks: [
      { id: 'l1', regionId: 'reg-glenfield', typologyId: 'typ-15-hip', preferenceOrder: 1 }
    ]
  });
  assert.equal(highRectConf.tier, 'high');
  assert.ok(highRectConf.score >= 72);
  assert.equal(highRectConf.shouldAutoBuildSeed, true);
  assert.equal(highRectConf.recommendedSplitWing, false);
  assert.ok(highRectConf.reasonSummary.startsWith('High ·'));
  assert.ok(highRectConf.reasonSummary.includes('Glenfield prior'));

  // 11b. Clean L-shape house -> HIGH confidence + split-wing default on L/T gable/hip
  assert.equal(shouldRecommendSplitWing('L', 'l_shape_gable'), true);
  assert.equal(shouldRecommendSplitWing('T', 't_shape'), true);
  assert.equal(shouldRecommendSplitWing('rect', 'hipped'), false);

  const highLRanked = classifyOutlineCandidates([lMain, smallGarage], origin, {
    maxCandidates: 5,
    activeProfile: suburbProfile
  });
  const highLConf = assessAerialIntakeConfidence({
    candidates: highLRanked,
    primaryCandidate: highLRanked[0],
    resolvedPrior: activePrior,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    regionLinks: [
      { id: 'l2', regionId: 'reg-glenfield', typologyId: 'typ-l-gable-wing', preferenceOrder: 1 }
    ]
  });
  assert.equal(highLConf.tier, 'high');
  assert.equal(highLConf.footprintClass, 'L');
  assert.equal(highLConf.shouldAutoBuildSeed, true);
  assert.equal(highLConf.recommendedSplitWing, true);

  // 11c. Pin far away (> 35m) -> capped at MEDIUM (auto-select primary, manual Build roof)
  const farPin = toOffset(48, 0);
  const farRanked = classifyOutlineCandidates([rectMain], farPin, {
    maxCandidates: 5,
    activeProfile: suburbProfile
  });
  const medConf = assessAerialIntakeConfidence({
    candidates: farRanked,
    primaryCandidate: farRanked[0],
    resolvedPrior: activePrior,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    regionLinks: []
  });
  assert.equal(medConf.tier, 'medium');
  assert.ok(medConf.score <= 68 && medConf.score >= 44);
  assert.equal(medConf.shouldAutoSelectPrimary, true);
  assert.equal(medConf.shouldAutoBuildSeed, false);

  // 11d. Ambiguous multi-equal neighbours (rankGap < 10) or tiny < 40 m² -> forced LOW
  const twinA: LinzOutlineFeature = {
    id: 'twin-a',
    ringsLatLng: [makeLatLngRect(origin, -16, -5, 11, 10)],
    centroid: toOffset(-10.5, 0),
    areaM2: 110
  };
  const twinB: LinzOutlineFeature = {
    id: 'twin-b',
    ringsLatLng: [makeLatLngRect(origin, 5, -5, 11, 10)],
    centroid: toOffset(10.5, 0),
    areaM2: 110
  };
  const twinRanked = classifyOutlineCandidates([twinA, twinB], origin, {
    maxCandidates: 5,
    activeProfile: suburbProfile
  });
  const lowTwinConf = assessAerialIntakeConfidence({
    candidates: twinRanked,
    primaryCandidate: twinRanked[0],
    resolvedPrior: activePrior,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    regionLinks: []
  });
  assert.equal(lowTwinConf.tier, 'low');
  assert.ok(lowTwinConf.score <= 41);
  assert.equal(lowTwinConf.shouldAutoApplyTypology, false);
  assert.equal(lowTwinConf.shouldAutoBuildSeed, false);

  const tinyRanked = classifyOutlineCandidates([smallGarage], toOffset(21, 0), { maxCandidates: 5 });
  const lowTinyConf = assessAerialIntakeConfidence({
    candidates: tinyRanked,
    primaryCandidate: tinyRanked[0],
    resolvedPrior: null,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    regionLinks: []
  });
  assert.equal(lowTinyConf.tier, 'low');
  assert.equal(lowTinyConf.shouldAutoBuildSeed, false);

  // 11e. Learning metrics compute auto-seed rate, auto-seed override rate, & median locate->import sec
  const baseMs = Date.now();
  const autoSeedEvents: ProjectEventRow[] = [
    // Session 1: auto-seeded and imported clean in 6s
    {
      id: 'a1',
      project_id: 'p-clean',
      actor_id: 'u1',
      type: 'aerial_located',
      title: 'Located',
      details: { region_id: 'reg-glenfield' },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(baseMs - 60000).toISOString()
    },
    {
      id: 'a2',
      project_id: 'p-clean',
      actor_id: 'u1',
      type: 'aerial_confidence_scored',
      title: 'High',
      details: { region_id: 'reg-glenfield', tier: 'high', score: 92 },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(baseMs - 59000).toISOString()
    },
    {
      id: 'a3',
      project_id: 'p-clean',
      actor_id: 'u1',
      type: 'aerial_auto_seeded',
      title: 'Auto-seeded',
      details: { region_id: 'reg-glenfield', tier: 'high' },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(baseMs - 58500).toISOString()
    },
    {
      id: 'a4',
      project_id: 'p-clean',
      actor_id: 'u1',
      type: 'aerial_imported',
      title: 'Imported',
      details: { region_id: 'reg-glenfield', elapsed_locate_to_import_ms: 6000 },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(baseMs - 54000).toISOString()
    },
    // Session 2: auto-seeded, then user overrode typology + imported in 14s
    {
      id: 'b1',
      project_id: 'p-over',
      actor_id: 'u1',
      type: 'aerial_located',
      title: 'Located',
      details: { region_id: 'reg-glenfield' },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(baseMs - 30000).toISOString()
    },
    {
      id: 'b2',
      project_id: 'p-over',
      actor_id: 'u1',
      type: 'aerial_confidence_scored',
      title: 'High',
      details: { region_id: 'reg-glenfield', tier: 'high', score: 80 },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(baseMs - 29500).toISOString()
    },
    {
      id: 'b3',
      project_id: 'p-over',
      actor_id: 'u1',
      type: 'aerial_auto_seeded',
      title: 'Auto-seeded',
      details: { region_id: 'reg-glenfield', tier: 'high' },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(baseMs - 29000).toISOString()
    },
    {
      id: 'b4',
      project_id: 'p-over',
      actor_id: 'u1',
      type: 'aerial_typology_chosen',
      title: 'User picked gable',
      details: { region_id: 'reg-glenfield', chosen_by: 'user' },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(baseMs - 24000).toISOString()
    },
    {
      id: 'b5',
      project_id: 'p-over',
      actor_id: 'u1',
      type: 'aerial_imported',
      title: 'Imported',
      details: {
        region_id: 'reg-glenfield',
        overridden_after_auto_seed: true,
        elapsed_locate_to_import_ms: 14000
      },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(baseMs - 16000).toISOString()
    },
    // Session 3: low confidence (not auto-seeded)
    {
      id: 'c1',
      project_id: 'p-low',
      actor_id: 'u1',
      type: 'aerial_confidence_scored',
      title: 'Low',
      details: { region_id: 'reg-glenfield', tier: 'low', score: 34 },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(baseMs - 5000).toISOString()
    }
  ];

  const confMetrics = computeAerialLearningMetrics(autoSeedEvents, region);
  assert.equal(confMetrics.autoSeededCount, 2);
  assert.equal(confMetrics.autoSeedRatePct, 66.7);
  assert.equal(confMetrics.autoSeedOverriddenRatePct, 50);
  assert.equal(confMetrics.medianLocateToImportSec, 10);
}

// 12. Hypothesis quality: strict shape classification, calibrated confidence caps, typology preferences, & audit summary
{
  const origin: LatLng = { lat: -36.7795, lng: 174.7255 };
  const rotatePts = (pts: Array<{ x: number; y: number }>, deg: number) => {
    const rad = (deg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return pts.map((p) => ({
      x: p.x * c - p.y * s,
      y: p.x * s + p.y * c
    }));
  };
  const makeCandidate = (
    id: string,
    rings: LatLng[][],
    areaM2: number,
    rankScore = 190
  ) => {
    const [ranked] = classifyOutlineCandidates(
      [{ id, ringsLatLng: rings, centroid: origin, areaM2 }],
      origin,
      { maxCandidates: 5 }
    );
    return { ...ranked, rankScore };
  };

  // 12a. Rect invariants: rotated rect, elongated rect (22x6m), noisy jittered edges, shallow 0.6m porch notch
  const rotatedRect = makeLatLngPolyFromMetres(
    origin,
    rotatePts(
      [
        { x: 0, y: 0 },
        { x: 15, y: 0 },
        { x: 15, y: 10 },
        { x: 0, y: 10 }
      ],
      28
    )
  );
  const rotRectDetail = classifyFootprintShapeDetailed([rotatedRect]);
  assert.equal(rotRectDetail.footprintClass, 'rect');
  assert.equal(rotRectDetail.isStrongClass, true);

  const elongatedRect = makeLatLngRect(origin, 0, 0, 22, 6);
  const elongDetail = classifyFootprintShapeDetailed([elongatedRect]);
  assert.equal(elongDetail.footprintClass, 'rect');
  assert.equal(elongDetail.isStrongClass, true);

  const jitteredRect = makeLatLngPolyFromMetres(origin, [
    { x: 0, y: 0 },
    { x: 7, y: 0.14 },
    { x: 14, y: 0 },
    { x: 14.12, y: 5 },
    { x: 14, y: 10 },
    { x: 7, y: 9.88 },
    { x: 0, y: 10 }
  ]);
  assert.equal(classifyFootprintShape([jitteredRect]), 'rect');

  const shallowPorchRect = makeLatLngPolyFromMetres(origin, [
    { x: 0, y: 0 },
    { x: 14, y: 0 },
    { x: 14, y: 10 },
    { x: 4, y: 10 },
    { x: 4, y: 9.4 },
    { x: 0, y: 9.4 }
  ]);
  assert.equal(classifyFootprintShape([shallowPorchRect]), 'rect');

  // 12b. Clean L, rotated L, chamfered L-elbow (non-strong L)
  const rotatedL = makeLatLngPolyFromMetres(
    origin,
    rotatePts(
      [
        { x: 0, y: 0 },
        { x: 16, y: 0 },
        { x: 16, y: 7 },
        { x: 9, y: 7 },
        { x: 9, y: 14 },
        { x: 0, y: 14 }
      ],
      33
    )
  );
  const rotLDetail = classifyFootprintShapeDetailed([rotatedL]);
  assert.equal(rotLDetail.footprintClass, 'L');
  assert.equal(rotLDetail.isStrongClass, true);

  const chamferedL = makeLatLngPolyFromMetres(origin, [
    { x: 0, y: 0 },
    { x: 16, y: 0 },
    { x: 16, y: 7 },
    { x: 10.2, y: 7 },
    { x: 9, y: 8.2 },
    { x: 9, y: 14 },
    { x: 0, y: 14 }
  ]);
  const chamferDetail = classifyFootprintShapeDetailed([chamferedL]);
  assert.equal(chamferDetail.footprintClass, 'L');
  assert.equal(chamferDetail.isStrongClass, false);

  // 12c. Strict T-shape (axis & rotated) vs U-shape, Z-shape, courtyard hole, and irregular quad
  const rotatedT = makeLatLngPolyFromMetres(
    origin,
    rotatePts(
      [
        { x: 0, y: 0 },
        { x: 18, y: 0 },
        { x: 18, y: 6 },
        { x: 12, y: 6 },
        { x: 12, y: 15 },
        { x: 6, y: 15 },
        { x: 6, y: 6 },
        { x: 0, y: 6 }
      ],
      30
    )
  );
  const rotTDetail = classifyFootprintShapeDetailed([rotatedT]);
  assert.equal(rotTDetail.footprintClass, 'T');
  assert.equal(rotTDetail.isStrongClass, true);

  const uShape = makeLatLngPolyFromMetres(origin, [
    { x: 0, y: 0 },
    { x: 18, y: 0 },
    { x: 18, y: 12 },
    { x: 12, y: 12 },
    { x: 12, y: 5 },
    { x: 6, y: 5 },
    { x: 6, y: 12 },
    { x: 0, y: 12 }
  ]);
  assert.equal(classifyFootprintShape([uShape]), 'complex');

  const zShape = makeLatLngPolyFromMetres(origin, [
    { x: 0, y: 0 },
    { x: 12, y: 0 },
    { x: 12, y: 6 },
    { x: 18, y: 6 },
    { x: 18, y: 12 },
    { x: 6, y: 12 },
    { x: 6, y: 6 },
    { x: 0, y: 6 }
  ]);
  assert.equal(classifyFootprintShape([zShape]), 'complex');

  const outerYard = makeLatLngRect(origin, 0, 0, 18, 16);
  const holeYard = makeLatLngRect(origin, 6, 5, 5, 5);
  assert.equal(classifyFootprintShape([outerYard, holeYard]), 'complex');

  const irregularQuad = makeLatLngPolyFromMetres(origin, [
    { x: 0, y: 0 },
    { x: 14, y: 0 },
    { x: 12, y: 11 },
    { x: 2, y: 10 }
  ]);
  const quadDetail = classifyFootprintShapeDetailed([irregularQuad]);
  assert.equal(quadDetail.footprintClass, 'rect');
  assert.equal(quadDetail.isStrongClass, false);

  // Batch mix check: realistic suburban street should be mostly rect, some L, rare T
  const suburbanStreet = [
    rotatedRect,
    elongatedRect,
    jitteredRect,
    shallowPorchRect,
    makeLatLngRect(origin, 0, 0, 14, 9),
    makeLatLngRect(origin, 0, 0, 12, 11),
    makeLatLngRect(origin, 0, 0, 16, 10),
    rotatedL,
    chamferedL,
    rotatedT
  ];
  const counts = suburbanStreet.reduce(
    (acc, ring) => {
      const c = classifyFootprintShape([ring]);
      acc[c] += 1;
      return acc;
    },
    { rect: 0, L: 0, T: 0, complex: 0 }
  );
  assert.ok(counts.rect >= 7, `Expected mostly rect in suburban mix, got ${JSON.stringify(counts)}`);
  assert.equal(counts.T, 1);

  // 12d. Conservative default pitches & typology ordering
  const tVillaTemplate = DEFAULT_TYPOLOGY_LIBRARY.find((t) => t.id === 'typ-t-shape-villa');
  const lGableTemplate = DEFAULT_TYPOLOGY_LIBRARY.find((t) => t.id === 'typ-l-gable-wing');
  assert.equal(tVillaTemplate?.defaultPitchDeg, 25);
  assert.equal(lGableTemplate?.defaultPitchDeg, 22.5);

  const rectProfile = computeSuburbProfileFromOutlines({
    regionId: 'reg-suburb',
    outlines: [
      { id: 'r1', ringsLatLng: [rotatedRect], centroid: origin, areaM2: 150 },
      { id: 'r2', ringsLatLng: [elongatedRect], centroid: origin, areaM2: 132 },
      { id: 'r3', ringsLatLng: [rotatedL], centroid: origin, areaM2: 175 }
    ]
  });
  rectProfile.lockedMainAreaBand = { minM2: 110, maxM2: 240 };

  const rectSuggestions = suggestTypologiesForSite({
    primaryRingsLatLng: [rotatedRect],
    activeProfile: rectProfile,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    regionLinks: [
      { id: 'bad-t-link', regionId: 'reg-suburb', typologyId: 'typ-t-shape-villa', preferenceOrder: 1 }
    ],
    limit: 6
  });
  const rectHipIdx = rectSuggestions.findIndex((s) => s.template.seedTypology === 'hipped');
  const rectGableIdx = rectSuggestions.findIndex((s) => s.template.seedTypology === 'gable');
  const rectMonoIdx = rectSuggestions.findIndex((s) => s.template.seedTypology === 'mono');
  const rectTIdx = rectSuggestions.findIndex((s) => s.template.seedTypology === 't_shape');
  assert.ok(rectHipIdx >= 0 && rectGableIdx >= 0);
  assert.ok(rectHipIdx < rectMonoIdx && rectGableIdx < rectMonoIdx, 'Rect prefers hipped & gable ahead of mono');
  assert.ok(rectMonoIdx < rectTIdx, 'Rect must never let linked T-villa outrank common rect styles');

  const lSuggestions = suggestTypologiesForSite({
    primaryRingsLatLng: [rotatedL],
    activeProfile: rectProfile,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    regionLinks: [],
    limit: 6
  });
  assert.ok(
    lSuggestions[0].template.seedTypology === 'l_shape_hip' ||
      lSuggestions[0].template.seedTypology === 'l_shape_gable'
  );

  const complexSuggestions = suggestTypologiesForSite({
    primaryRingsLatLng: [uShape],
    activeProfile: rectProfile,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    regionLinks: [],
    limit: 6
  });
  assert.ok(
    complexSuggestions[0].template.seedTypology === 'hipped' ||
      complexSuggestions[0].template.seedTypology === 'gable'
  );
  const complexDefault = getSuggestedTypologyDefaultForSeed(complexSuggestions, 'complex');
  assert.deepEqual(complexDefault, { typology: 'envelope_only', pitchDeg: 22.5 });

  // 12e. Calibrated confidence caps: T, complex, chamfered L, irregular quad -> never High
  const subRegion: TrainingRegion = {
    id: 'reg-suburb',
    name: 'Suburbia',
    type: 'suburb',
    bbox: null,
    postalCodes: ['0629'],
    suburbAliases: [],
    status: 'ready',
    priorsActive: true,
    lastIngestAt: null,
    outlineCount: 3,
    profileVersion: 1,
    curatorNote: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  const resolvedPrior = { region: subRegion, profile: rectProfile, matchMethod: 'postal_code' as const };

  const tCandidate = makeCandidate('t-house', [rotatedT], 162);
  const tConf = assessAerialIntakeConfidence({
    candidates: [tCandidate],
    primaryCandidate: tCandidate,
    resolvedPrior,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    regionLinks: []
  });
  assert.equal(tConf.footprintClass, 'T');
  assert.equal(tConf.tier, 'medium');
  assert.ok(tConf.score <= 68);
  assert.equal(tConf.shouldAutoBuildSeed, false);
  assert.ok(tConf.reasonSummary.toLowerCase().includes('t-shape'));

  const uCandidate = makeCandidate('u-house', [uShape], 180);
  const uConf = assessAerialIntakeConfidence({
    candidates: [uCandidate],
    primaryCandidate: uCandidate,
    resolvedPrior,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    regionLinks: []
  });
  assert.equal(uConf.footprintClass, 'complex');
  assert.equal(uConf.tier, 'medium');
  assert.ok(uConf.score <= 68);
  assert.equal(uConf.recommendedTypology, 'envelope_only');
  assert.equal(uConf.recommendedPitchDeg, 22.5);
  assert.equal(uConf.shouldAutoBuildSeed, false);

  const chamferCandidate = makeCandidate('chamfer-l', [chamferedL], 155);
  const chamferConf = assessAerialIntakeConfidence({
    candidates: [chamferCandidate],
    primaryCandidate: chamferCandidate,
    resolvedPrior,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    regionLinks: []
  });
  assert.equal(chamferConf.footprintClass, 'L');
  assert.equal(chamferConf.classConfidenceStrong, false);
  assert.equal(chamferConf.tier, 'medium');
  assert.equal(chamferConf.shouldAutoBuildSeed, false);

  const quadCandidate = makeCandidate('irreg-quad', [irregularQuad], 125);
  const quadConf = assessAerialIntakeConfidence({
    candidates: [quadCandidate],
    primaryCandidate: quadCandidate,
    resolvedPrior,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    regionLinks: []
  });
  assert.equal(quadConf.footprintClass, 'rect');
  assert.equal(quadConf.classConfidenceStrong, false);
  assert.equal(quadConf.tier, 'medium');
  assert.equal(quadConf.shouldAutoBuildSeed, false);

  // Clean rotated rect stays High even if region erroneously linked T-villa
  const rotRectCandidate = makeCandidate('rot-rect', [rotatedRect], 150);
  const rotRectConf = assessAerialIntakeConfidence({
    candidates: [rotRectCandidate],
    primaryCandidate: rotRectCandidate,
    resolvedPrior,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    regionLinks: [
      { id: 'bad-t-link', regionId: 'reg-suburb', typologyId: 'typ-t-shape-villa', preferenceOrder: 1 }
    ]
  });
  assert.equal(rotRectConf.tier, 'high');
  assert.equal(rotRectConf.shouldAutoBuildSeed, true);
  assert.ok(rotRectConf.recommendedTypology === 'hipped' || rotRectConf.recommendedTypology === 'gable');

  // 12f. Audit instrumentation summary across outline cache & aerial_* events
  const nowAudit = Date.now();
  const auditCache = buildRegionOutlineCacheRecords('reg-suburb', [
    { id: 'c1', ringsLatLng: [rotatedRect], centroid: origin, areaM2: 150 },
    { id: 'c2', ringsLatLng: [elongatedRect], centroid: origin, areaM2: 132 },
    { id: 'c3', ringsLatLng: [rotatedL], centroid: origin, areaM2: 175 },
    { id: 'c4', ringsLatLng: [rotatedT], centroid: origin, areaM2: 162 },
    { id: 'c5', ringsLatLng: [makeLatLngRect(origin, 0, 0, 6, 6)], centroid: origin, areaM2: 36 }
  ]);
  const auditEvents: ProjectEventRow[] = [
    // Session 1: High rect -> hipped -> unchanged
    {
      id: 'au1',
      project_id: 'audit-p1',
      actor_id: 'u1',
      type: 'aerial_confidence_scored',
      title: 'High rect',
      details: {
        region_id: 'reg-suburb',
        footprint_class: 'rect',
        confidence_tier: 'high'
      },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(nowAudit - 50000).toISOString()
    },
    {
      id: 'au2',
      project_id: 'audit-p1',
      actor_id: 'u1',
      type: 'aerial_primary_selected',
      title: 'Primary main',
      details: {
        region_id: 'reg-suburb',
        footprint_m2: 150,
        primary_structural_role: 'main',
        footprint_class: 'rect',
        confidence_tier: 'high'
      },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(nowAudit - 49000).toISOString()
    },
    {
      id: 'au3',
      project_id: 'audit-p1',
      actor_id: 'u1',
      type: 'aerial_auto_seeded',
      title: 'Auto hipped',
      details: {
        region_id: 'reg-suburb',
        typology: 'hipped',
        footprint_class: 'rect',
        confidence_tier: 'high'
      },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(nowAudit - 48000).toISOString()
    },
    {
      id: 'au4',
      project_id: 'audit-p1',
      actor_id: 'u1',
      type: 'aerial_imported',
      title: 'Imported hipped',
      details: {
        region_id: 'reg-suburb',
        typology: 'hipped',
        typology_auto: 'hipped',
        typology_changed_from_auto: false
      },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(nowAudit - 45000).toISOString()
    },
    // Session 2: High rect -> auto hipped -> user changed to gable -> primary overridden
    {
      id: 'au5',
      project_id: 'audit-p2',
      actor_id: 'u1',
      type: 'aerial_confidence_scored',
      title: 'High rect 2',
      details: {
        region_id: 'reg-suburb',
        footprint_class: 'rect',
        confidence_tier: 'high'
      },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(nowAudit - 20000).toISOString()
    },
    {
      id: 'au6',
      project_id: 'audit-p2',
      actor_id: 'u1',
      type: 'aerial_primary_selected',
      title: 'Primary secondary',
      details: {
        region_id: 'reg-suburb',
        footprint_m2: 42,
        primary_structural_role: 'secondary',
        footprint_class: 'rect',
        confidence_tier: 'high'
      },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(nowAudit - 19000).toISOString()
    },
    {
      id: 'au7',
      project_id: 'audit-p2',
      actor_id: 'u1',
      type: 'aerial_auto_seeded',
      title: 'Auto hipped',
      details: {
        region_id: 'reg-suburb',
        typology: 'hipped',
        footprint_class: 'rect',
        confidence_tier: 'high'
      },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(nowAudit - 18000).toISOString()
    },
    {
      id: 'au8',
      project_id: 'audit-p2',
      actor_id: 'u1',
      type: 'aerial_typology_chosen',
      title: 'User chose gable',
      details: {
        region_id: 'reg-suburb',
        chosen_by: 'user',
        typology: 'gable',
        typology_auto: 'hipped',
        typology_changed_from_auto: true
      },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(nowAudit - 17000).toISOString()
    },
    {
      id: 'au9',
      project_id: 'audit-p2',
      actor_id: 'u1',
      type: 'aerial_outline_overridden',
      title: 'Switched primary',
      details: { region_id: 'reg-suburb', override_kind: 'make_primary' },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(nowAudit - 16000).toISOString()
    }
  ];

  const audit = computeAerialHypothesisAudit({
    events: auditEvents,
    outlineCacheByRegion: { 'reg-suburb': auditCache },
    regionId: 'reg-suburb'
  });
  assert.equal(audit.cacheTotalOutlines, 5);
  assert.equal(audit.cacheMainOutlines, 4);
  assert.equal(audit.cachePrimarySizedPct, 80);
  assert.equal(audit.cacheClassMix.find((b) => b.key === 'rect')?.pct, 50);
  assert.equal(audit.cacheClassMix.find((b) => b.key === 'L')?.pct, 25);
  assert.equal(audit.cacheClassMix.find((b) => b.key === 'T')?.pct, 25);
  assert.equal(audit.liveSessionCount, 2);
  assert.equal(audit.highConfidenceSessionsCount, 2);
  assert.equal(audit.highTypologyChangedCount, 1);
  assert.equal(audit.highTypologyChangedRatePct, 50);
  assert.equal(audit.primaryEvaluatedCount, 2);
  assert.equal(audit.primaryOverriddenCount, 1);
  assert.equal(audit.primaryOverrideRatePct, 50);
  assert.equal(audit.primaryRoleMix.find((b) => b.key === 'main')?.count, 1);
  assert.equal(audit.primaryRoleMix.find((b) => b.key === 'secondary')?.count, 1);
  assert.equal(audit.autoTypologyMix.find((b) => b.key === 'hipped')?.pct, 100);
}

// 13. Automated visual verification (scale + type): schema sanitization, veto, switch loop guard, cache & audit
await (async () => {
  const origin: LatLng = { lat: -36.7795, lng: 174.7255 };
  const rectRing = makeLatLngRect(origin, -7, -5, 14, 10);
  const mockChip = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';

  // 13a. Viewport picks sharp zoom 19 or 20 fitting 384px chip
  const chipSpec = computeOutlineChipViewport([rectRing]);
  assert.ok(chipSpec !== null);
  assert.ok(chipSpec.viewport.zoom >= 19 && chipSpec.viewport.zoom <= 20);
  assert.equal(chipSpec.viewport.width, 384);

  // 13b. Sanitization bounds [0,1], strips pitch/metre text, enforces vetoHigh thresholds, rejects malformed JSON
  assert.equal(sanitizeAerialVisualVerifyResult(null, 'hipped'), null);
  assert.equal(sanitizeAerialVisualVerifyResult({ outlineFit: 'bad' }, 'hipped'), null);
  const sanitizedMismatch = sanitizeAerialVisualVerifyResult(
    {
      outlineFit: 1.4,
      structureFit: 0.35,
      overall: 0.48,
      preferredFamily: 'hip',
      agreesWithProposal: true, // contradictory flag should be corrected when preferredFamily !== proposedFamily
      vetoHigh: false,
      reason: 'Plain 25 deg 14m hip box, not T-villa'
    },
    't_shape'
  );
  assert.ok(sanitizedMismatch !== null);
  assert.equal(sanitizedMismatch.outlineFit, 1);
  assert.equal(sanitizedMismatch.preferredFamily, 'hipped');
  assert.equal(sanitizedMismatch.agreesWithProposal, false);
  assert.equal(sanitizedMismatch.vetoHigh, true);
  assert.ok(!/25\s*deg|14m/i.test(sanitizedMismatch.reason), 'Must strip pitch/metre claims from reason');

  // 13c. Family mapping honors library + region links, and returns null for unclear
  assert.equal(
    mapVisualFamilyToLibraryTypology({
      preferredFamily: 'unclear',
      footprintClass: 'rect',
      templates: DEFAULT_TYPOLOGY_LIBRARY
    }),
    null
  );
  const mappedGable = mapVisualFamilyToLibraryTypology({
    preferredFamily: 'gable',
    footprintClass: 'rect',
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    regionLinks: [
      { id: 'rl1', regionId: 'reg-v', typologyId: 'typ-simple-gable-suburban', preferenceOrder: 1 }
    ],
    activeRegionId: 'reg-v'
  });
  assert.equal(mappedGable?.typology, 'gable');
  assert.equal(mappedGable?.templateId, 'typ-simple-gable-suburban');

  const mappedL = mapVisualFamilyToLibraryTypology({
    preferredFamily: 'l_shape',
    footprintClass: 'L',
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    regionLinks: [{ id: 'rl2', regionId: 'reg-v', typologyId: 'typ-l-gable-wing', preferenceOrder: 1 }],
    activeRegionId: 'reg-v'
  });
  assert.equal(mappedL?.typology, 'l_shape_gable');
  assert.equal(mappedL?.templateId, 'typ-l-gable-wing');

  // 13d. Confidence blending: veto forces <= medium, agree preserves High, T never becomes High
  const rectRanked = classifyOutlineCandidates(
    [{ id: 'vis-rect', ringsLatLng: [rectRing], centroid: origin, areaM2: 140 }],
    origin,
    { maxCandidates: 5 }
  );
  const suburbProf = computeSuburbProfileFromOutlines({
    regionId: 'reg-vis',
    outlines: [
      { id: 'v1', ringsLatLng: [rectRing], centroid: origin, areaM2: 140 },
      { id: 'v2', ringsLatLng: [rectRing], centroid: origin, areaM2: 155 },
      { id: 'v3', ringsLatLng: [rectRing], centroid: origin, areaM2: 165 }
    ]
  });
  suburbProf.lockedMainAreaBand = { minM2: 110, maxM2: 220 };
  const visPrior = {
    region: {
      id: 'reg-vis',
      name: 'VisBay',
      type: 'suburb' as const,
      bbox: null,
      postalCodes: ['0629'],
      suburbAliases: [],
      status: 'ready' as const,
      priorsActive: true,
      lastIngestAt: null,
      outlineCount: 3,
      profileVersion: 1,
      curatorNote: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    profile: suburbProf,
    matchMethod: 'bbox' as const
  };

  const highDet = assessAerialIntakeConfidence({
    candidates: rectRanked,
    primaryCandidate: rectRanked[0],
    resolvedPrior: visPrior,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    regionLinks: []
  });
  assert.equal(highDet.tier, 'high');

  const vetoedBlend = blendVisualIntoConfidence(highDet, {
    outlineFit: 0.42,
    structureFit: 0.75,
    overall: 0.5,
    preferredFamily: 'hipped',
    agreesWithProposal: true,
    vetoHigh: true,
    reason: 'outline clips tree overhang'
  });
  assert.equal(vetoedBlend.tier, 'medium');
  assert.ok(vetoedBlend.score <= 68);
  assert.equal(vetoedBlend.shouldAutoBuildSeed, false);
  assert.ok(vetoedBlend.reasonSummary.startsWith('Medium · visual:'));

  const agreeingBlend = blendVisualIntoConfidence(highDet, {
    outlineFit: 0.92,
    structureFit: 0.88,
    overall: 0.9,
    preferredFamily: 'hipped',
    agreesWithProposal: true,
    vetoHigh: false,
    reason: 'clean hip matches roof'
  });
  assert.equal(agreeingBlend.tier, 'high');
  assert.equal(agreeingBlend.shouldAutoBuildSeed, true);

  // Medium/Low deterministic never promoted to High by visual
  const medDet = { ...highDet, tier: 'medium' as const, score: 62, shouldAutoBuildSeed: false, shouldAutoApplyTypology: false };
  const medBlend = blendVisualIntoConfidence(medDet, {
    outlineFit: 0.98,
    structureFit: 0.96,
    overall: 0.97,
    preferredFamily: 'hipped',
    agreesWithProposal: true,
    vetoHigh: false,
    reason: 'perfect match'
  });
  assert.equal(medBlend.tier, 'medium');
  assert.ok(medBlend.score <= 68);

  // Null visual preserves deterministic result intact
  assert.deepEqual(blendVisualIntoConfidence(highDet, null), highDet);

  // 13e. runVisualVerificationPass: Low deterministic skips transport completely
  clearVisualVerifyCache();
  let lowCalls = 0;
  const lowRes = await runVisualVerificationPass({
    outlineId: 'vis-low',
    ringsLatLng: [rectRing],
    areaM2: 140,
    deterministicAssessment: { ...highDet, tier: 'low', score: 34, shouldAutoBuildSeed: false },
    initialTypology: 'hipped',
    initialPitchDeg: 17.5,
    initialSplitWing: false,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    hasBasemapsKey: true,
    allowTypologySwitch: true,
    chipOverrideDataUrl: mockChip,
    transport: async () => {
      lowCalls += 1;
      return { available: true, result: null };
    }
  });
  assert.equal(lowCalls, 0);
  assert.equal(lowRes.visualState.status, 'skipped');
  assert.equal(lowRes.visualState.skippedReason, 'low_confidence');
  assert.equal(lowRes.assessment.tier, 'low');

  // 13f. Fail-safe on transport error / unavailable preserves deterministic assessment
  clearVisualVerifyCache();
  const failRes = await runVisualVerificationPass({
    outlineId: 'vis-fail',
    ringsLatLng: [rectRing],
    areaM2: 140,
    deterministicAssessment: highDet,
    initialTypology: 'hipped',
    initialPitchDeg: 17.5,
    initialSplitWing: false,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    hasBasemapsKey: true,
    allowTypologySwitch: true,
    chipOverrideDataUrl: mockChip,
    transport: async () => {
      throw new Error('network down');
    }
  });
  assert.equal(failRes.visualState.status, 'skipped');
  assert.equal(failRes.visualState.skippedReason, 'network_error');
  assert.equal(failRes.assessment.tier, 'high');

  // 13g. Typology mismatch switches once + rebuilds seed + enforces MAX_REVERIFY_ATTEMPTS = 1 (never loops)
  clearVisualVerifyCache();
  const seenProposals: string[] = [];
  const switchRes = await runVisualVerificationPass({
    outlineId: 'vis-switch',
    ringsLatLng: [rectRing],
    areaM2: 140,
    deterministicAssessment: highDet,
    initialTypology: 'hipped',
    initialPitchDeg: 17.5,
    initialSplitWing: false,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    hasBasemapsKey: true,
    allowTypologySwitch: true,
    chipOverrideDataUrl: mockChip,
    seedPreviewProvider: (typ) => ({
      segments: [{ from: origin, to: origin, type: typ === 'gable' ? 'ridge' : 'hip' }]
    }),
    transport: async (payload) => {
      seenProposals.push(payload.proposedTypology);
      if (payload.proposedTypology === 'hipped') {
        return {
          available: true,
          result: {
            outlineFit: 0.88,
            structureFit: 0.32,
            overall: 0.62,
            preferredFamily: 'gable',
            agreesWithProposal: false,
            vetoHigh: true,
            reason: 'clear gable end visible'
          }
        };
      }
      // Even if re-verify still flags something (say prefers mono), it must NOT trigger a 3rd call!
      return {
        available: true,
        result: {
          outlineFit: 0.9,
          structureFit: 0.42,
          overall: 0.65,
          preferredFamily: 'mono',
          agreesWithProposal: false,
          vetoHigh: true,
          reason: 'low ridge ambiguous'
        }
      };
    }
  });
  assert.deepEqual(seenProposals, ['hipped', 'gable']);
  assert.equal(switchRes.finalTypology, 'gable');
  assert.equal(switchRes.visualState.switchedFromTypology, 'hipped');
  assert.equal(switchRes.visualState.switchedToTypology, 'gable');
  assert.equal(switchRes.visualState.reverified, true);
  assert.equal(switchRes.visualState.vetoedHigh, true);
  assert.equal(switchRes.assessment.tier, 'medium');

  // 13h. Cache hit avoids duplicate transport calls for identical outline + typology + bbox + zoom
  clearVisualVerifyCache();
  let cacheCalls = 0;
  const goodResult: AerialVisualVerifyResult = {
    outlineFit: 0.9,
    structureFit: 0.88,
    overall: 0.89,
    preferredFamily: 'hipped',
    agreesWithProposal: true,
    vetoHigh: false,
    reason: 'solid hip roof match'
  };
  const cacheTransport = async () => {
    cacheCalls += 1;
    return { available: true, result: goodResult };
  };
  const firstRun = await runVisualVerificationPass({
    outlineId: 'vis-cache',
    ringsLatLng: [rectRing],
    areaM2: 140,
    deterministicAssessment: highDet,
    initialTypology: 'hipped',
    initialPitchDeg: 17.5,
    initialSplitWing: false,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    hasBasemapsKey: true,
    allowTypologySwitch: true,
    chipOverrideDataUrl: mockChip,
    transport: cacheTransport
  });
  const secondRun = await runVisualVerificationPass({
    outlineId: 'vis-cache',
    ringsLatLng: [rectRing],
    areaM2: 140,
    deterministicAssessment: highDet,
    initialTypology: 'hipped',
    initialPitchDeg: 17.5,
    initialSplitWing: false,
    templates: DEFAULT_TYPOLOGY_LIBRARY,
    hasBasemapsKey: true,
    allowTypologySwitch: true,
    chipOverrideDataUrl: mockChip,
    transport: cacheTransport
  });
  assert.equal(cacheCalls, 1);
  assert.equal(firstRun.visualState.cached, false);
  assert.equal(secondRun.visualState.cached, true);
  assert.equal(secondRun.assessment.tier, 'high');

  // 13i. Audit summary counts visual evaluated, skipped, High veto rate, and typology switch rate
  const nowV = Date.now();
  const visualAuditEvents: ProjectEventRow[] = [
    // Evaluated + High vetoed + typology switched
    {
      id: 'va1',
      project_id: 'vp1',
      actor_id: 'u1',
      type: 'aerial_visual_verified',
      title: 'Visual veto',
      details: {
        region_id: 'reg-vis',
        visual_overall: 0.58,
        visual_veto_high: true,
        visual_typology_switched: true
      },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(nowV - 30000).toISOString()
    },
    // Evaluated + clean pass
    {
      id: 'va2',
      project_id: 'vp2',
      actor_id: 'u1',
      type: 'aerial_visual_verified',
      title: 'Visual pass',
      details: {
        region_id: 'reg-vis',
        visual_overall: 0.91,
        visual_veto_high: false,
        visual_typology_switched: false
      },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(nowV - 20000).toISOString()
    },
    // Skipped (low confidence or no key)
    {
      id: 'va3',
      project_id: 'vp3',
      actor_id: 'u1',
      type: 'aerial_visual_verified',
      title: 'Visual skipped',
      details: {
        region_id: 'reg-vis',
        visual_skipped: 'low_confidence'
      },
      related_file_id: null,
      is_client_visible: false,
      created_at: new Date(nowV - 10000).toISOString()
    }
  ];
  const visualAudit = computeAerialHypothesisAudit({
    events: visualAuditEvents,
    outlineCacheByRegion: {},
    regionId: 'reg-vis'
  });
  assert.equal(visualAudit.visualEvaluatedCount, 2);
  assert.equal(visualAudit.visualSkippedCount, 1);
  assert.equal(visualAudit.visualVetoedHighCount, 1);
  assert.equal(visualAudit.visualVetoedHighRatePct, 50);
  assert.equal(visualAudit.visualTypologySwitchedCount, 1);
  assert.equal(visualAudit.visualTypologySwitchedRatePct, 50);
})();

console.log('✓ All LINZ Aerial Intelligence tests passed.');




