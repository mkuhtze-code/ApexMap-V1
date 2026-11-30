import assert from 'node:assert/strict';
import {
  buildAerialEnvelopeIntent,
  classifyOutlineCandidates,
  compareAerialVsPlanArea,
  convertLatLngRingsToNormalizedMetres,
  latLngToTileXY,
  latLngToWorldPx,
  metersPerDegreeAtLat,
  metersPerPixelAtLat,
  simplifyNearColinearMetreRing,
  worldPxToLatLng
} from '../linzGeometry';
import type { LatLng, LinzOutlineFeature } from '../types';
import { importEnvelopeIntent } from '../../planTriage/importToApexMap';
import {
  applyRoofStylePreset,
  computeTruthfulRoofAreaM2,
  createRoofPipelineState,
  runTakeoffPlaybook
} from '../../utils/roofPipeline';
import { DEFAULT_ARCHITECTURAL_PROFILES } from '../../utils/sheetMetalGeometry';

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

// 2. WGS84 -> Local Metres conversion with courtyard void + colinear jitter cleanup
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

  // Near-colinear jitter removal keeps corners crisp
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

// 3. Multi-structure classification & composition (Main House + Garage, exclude shed)
{
  const pin: LatLng = { lat: -41.2865, lng: 174.7762 }; // Wellington
  const mainHouse: LinzOutlineFeature = {
    id: 'linz-1001',
    captureFrom: '2023-02-10',
    captureTo: '2023-02-15',
    ringsLatLng: [makeLatLngRect(pin, -8, -5, 15, 10)], // 150 m2 centred on pin
    centroid: pin,
    areaM2: 150
  };
  const garage: LinzOutlineFeature = {
    id: 'linz-1002',
    captureFrom: '2023-02-10',
    captureTo: '2023-02-15',
    ringsLatLng: [makeLatLngRect(pin, 12, 2, 6, 6)], // 36 m2 nearby garage
    centroid: { lat: pin.lat - 0.00004, lng: pin.lng + 0.00018 },
    areaM2: 36
  };
  const gardenShed: LinzOutlineFeature = {
    id: 'linz-1003',
    ringsLatLng: [makeLatLngRect(pin, -18, 18, 3, 3)], // 9 m2 shed
    centroid: { lat: pin.lat - 0.00018, lng: pin.lng - 0.0002 },
    areaM2: 9
  };

  const classified = classifyOutlineCandidates([gardenShed, garage, mainHouse], pin);
  assert.equal(classified[0].id, 'linz-1001');
  assert.equal(classified[0].role, 'primary_main');
  assert.equal(classified[0].label, 'Likely Main Roof');

  const garageCand = classified.find((c) => c.id === 'linz-1002');
  assert.equal(garageCand?.role, 'secondary_garage');

  const shedCand = classified.find((c) => c.id === 'linz-1003');
  assert.equal(shedCand?.role, 'outbuilding');

  // 4. Compose Main House + Garage (exclude shed) -> EnvelopeIntent -> ExactRoofing takeoff!
  const intent = buildAerialEnvelopeIntent({
    selectedCandidates: [classified[0], garageCand!],
    primaryCandidateId: 'linz-1001',
    centerLatLng: pin,
    address: '42 Kelburn Parade, Wellington',
    pitchDeg: 22.5,
    typology: 'hipped',
    windZone: 'VH',
    profileFamily: 'trapezoidal',
    imageryAttribution: 'LINZ Data Service & LINZ Basemaps · CC BY 4.0'
  });

  assert.equal(intent.intakeSource, 'linz_aerial');
  assert.equal(intent.blockers.length, 0);
  assert.equal(intent.bodies.length, 2);
  assert.equal(intent.aerialProvenance?.pitchAssumed, true);
  assert.ok(
    intent.warnings?.some((w) => /Pitch assumed/i.test(w)),
    'Must include explicit Pitch assumed honesty warning'
  );
  assert.ok(
    Math.abs((intent.aerialProvenance?.footprintAreaM2 || 0) - 186) < 1.5,
    'Composed main + garage footprint should sum to ~186 m2'
  );

  // Import into the exact same Plan Triage / ExactRoofing spine
  const imported = importEnvelopeIntent(intent);
  assert.equal(imported.intakeSource, 'linz_aerial');
  assert.equal(imported.windZone, 'VH');
  assert.equal(imported.roofProfileFamily, 'trapezoidal');
  assert.equal(imported.additionalLevels.length, 1);

  const hipMain = applyRoofStylePreset(imported.level.outline, 'hipped');
  const hipGarage = applyRoofStylePreset(imported.additionalLevels[0].outline, 'hipped');
  const levels = [
    { ...imported.level, outline: hipMain.outline, skeleton: hipMain.skeleton },
    { ...imported.additionalLevels[0], outline: hipGarage.outline, skeleton: hipGarage.skeleton }
  ];

  const pipeState = createRoofPipelineState({ levels, planes: [], layout: null });
  const takeoff = runTakeoffPlaybook(pipeState, {
    sheetSpec: {
      coverWidth: 0.762,
      maxLength: 6.3,
      endLap: 0.15,
      overhang: 0.05
    },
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
  assert.ok(slopedArea > 186, `22.5° sloped area (${slopedArea} m2) must exceed 186 m2 flat footprint`);
}

// 5. Manual Trace Override + Ridge Hint -> Gable EnvelopeIntent
{
  const origin: LatLng = { lat: -43.5321, lng: 172.6362 }; // Christchurch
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

// 6. Plans-Later area comparison accounts for slope pitch cleanly
{
  // 180 m2 footprint at 22.5 deg = 194.8 m2 sloped; plan has 195 m2 => match
  const matched = compareAerialVsPlanArea(180, 195, 22.5);
  assert.equal(matched.severity, 'match');

  // 180 m2 footprint vs 265 m2 architectural plans (missing garage/extension) => major_mismatch
  const mismatch = compareAerialVsPlanArea(180, 265, 22.5);
  assert.equal(mismatch.severity, 'major_mismatch');
}

console.log('✓ All LINZ Aerial Intelligence tests passed.');
