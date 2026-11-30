/**
 * Unit Test Suite: Extreme Flashing Suite
 * Covers brake manufacturability validation, unfolded blank geometry, CAD transforms,
 * smart rules + pitch matching, penetration suggestions, edge staleness detection, and PDF export.
 */

import {
  DEFAULT_ARCHITECTURAL_PROFILES,
  computeUnfoldedBlankLayout,
  mirrorFlashingSegments,
  reverseFlashingSegments,
  splitFlashingSegment,
  validateFlashingManufacturability
} from '../sheetMetalGeometry';
import { orthoSnapPoint } from '../flashingDrawingEngine';
import {
  createSeedFlashingRuleSet,
  detectStaleFlashingAssignments,
  generatePenetrationFlashingSuggestions,
  recommendFlashingForRoofLine,
  resolveMatchingFlashingRule
} from '../flashingRules';
import { generateFlashingShopPackPdf } from '../flashingShopPackPdf';
import {
  exportFlashingCutListCsv,
  exportFlashingCutListJson,
  summarizeWorkshopOrderRollup
} from '../exactRoofingFlashingBridge';
import { FlashingProfile, FlashingSegment } from '../../types/crm';
import { AssignableRoofLine, RoofAsset, RoofFlashingAssignment } from '../../types/exactRoofing';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`TEST FAILED: ${message}`);
  }
}

async function run() {
  console.log('--- Starting Extreme Flashing Suite Tests ---');

  // 1. Brake manufacturability validation
  const overwideReport = validateFlashingManufacturability(
    [
      { id: '1', lengthMm: 650, interiorAngleDeg: 90, turnDirection: 1 },
      { id: '2', lengthMm: 620 }
    ],
    'vitor_055',
    3.0
  );
  assert(!overwideReport.isValid, 'Blank width > 1200mm should fail validation');
  assert(
    overwideReport.errors.some((e) => e.code === 'COIL_LIMIT_EXCEEDED'),
    'Expected COIL_LIMIT_EXCEEDED error'
  );

  const shortFlangeCopper = validateFlashingManufacturability(
    [
      { id: '1', lengthMm: 7, interiorAngleDeg: 22, turnDirection: 1, kind: 'leg' },
      { id: '2', lengthMm: 120 }
    ],
    'copper_060',
    4.0
  );
  assert(
    shortFlangeCopper.warnings.some((w) => w.code === 'FLANGE_TOO_SHORT'),
    'Expected FLANGE_TOO_SHORT warning for 7mm flange'
  );
  assert(
    shortFlangeCopper.warnings.some((w) => w.code === 'ACUTE_COLLISION'),
    'Expected ACUTE_COLLISION warning for 22deg interior angle'
  );
  assert(
    shortFlangeCopper.warnings.some((w) => w.code === 'RUN_LENGTH_EXCEEDED'),
    'Expected RUN_LENGTH_EXCEEDED warning for 4.0m copper run'
  );
  console.log('✓ Test 1 passed: Brake press manufacturability checks');

  // 2. Unfolded blank layout
  const apronProfile = DEFAULT_ARCHITECTURAL_PROFILES[0];
  const apronLegs = apronProfile.segments.map((s) => ({
    id: s.id,
    lengthMm: s.lengthMm,
    interiorAngleDeg: s.angleDeg,
    turnDirection: s.turnDirection,
    kind: (s.kind === 'hem' ? 'open_hem' : s.kind) as any
  }));
  const unfolded = computeUnfoldedBlankLayout(apronLegs, 'vitor_055', 'outside', 3000, {
    left: { type: 'mitre_left_45', angleDeg: 45 },
    right: { type: 'stop_end', turnMm: 25 }
  });
  assert(unfolded.legSpans.length === apronLegs.length, 'Leg span count matches leg count');
  assert(unfolded.bendLines.length === apronLegs.length - 1, 'Bend line count matches bends');
  const flatSum = unfolded.legSpans.reduce((acc, s) => acc + s.flatWidthMm, 0);
  assert(
    Math.abs(flatSum - unfolded.totalBlankWidthMm) <= 0.6,
    `Unfolded leg spans (${flatSum}) should sum close to totalBlankWidthMm (${unfolded.totalBlankWidthMm})`
  );
  assert(unfolded.leftEnd?.type === 'mitre_left_45', 'Left end treatment preserved');
  console.log('✓ Test 2 passed: Unfolded blank pattern geometry');

  // 3. CAD Segment operations & ortho snap
  const segs: FlashingSegment[] = [
    { id: 's1', lengthMm: 100, angleDeg: 90, turnDirection: 1, kind: 'leg' },
    { id: 's2', lengthMm: 150, angleDeg: 135, turnDirection: -1, kind: 'leg' }
  ];
  const mirrored = mirrorFlashingSegments(segs);
  assert(mirrored[0].turnDirection === -1, 'Mirror should flip first turnDirection');
  const reversed = reverseFlashingSegments(segs);
  assert(reversed[0].lengthMm === 150 && reversed[1].lengthMm === 100, 'Reverse should flip segment order');
  const split = splitFlashingSegment(segs, 0);
  assert(split.length === 3, 'Split should insert a segment');
  assert(split[0].lengthMm + split[1].lengthMm === 100, 'Split legs preserve total length');

  const snapped90 = orthoSnapPoint({ x: 100, y: 100 }, { x: 200, y: 106 }, 'ortho90');
  assert(snapped90.y === 100 && snapped90.x > 190, '90deg ortho should snap near-horizontal to y=100');
  const snapped45 = orthoSnapPoint({ x: 0, y: 0 }, { x: 100, y: 95 }, 'angle45');
  assert(Math.abs(snapped45.x - snapped45.y) < 1, '45deg snap should snap near-diagonal to 45 deg');
  console.log('✓ Test 3 passed: CAD transforms & ortho snapping');

  // 4. Smart rules with pitch bounds & penetrations
  const seedRules = createSeedFlashingRuleSet().rules;
  const lowPitchRule = {
    ...seedRules[0],
    id: 'low-pitch-valley',
    label: 'Low Pitch Wide Valley',
    lineKind: 'valley' as const,
    profileFamily: '*' as const,
    windMin: null,
    windMax: null,
    ventedRidge: null,
    pitchMinDeg: 3,
    pitchMaxDeg: 10,
    coverMm: 400,
    priority: 500,
    reason: 'Low pitch (<10°) requires wide valley trough'
  };
  const customRules = [lowPitchRule, ...seedRules];
  const matchedLow = resolveMatchingFlashingRule(customRules, 'valley', {
    roofProfileFamily: 'corrugate',
    windZone: 'H',
    ventedRidge: 'none',
    pitchDeg: 6
  });
  assert(matchedLow?.id === 'low-pitch-valley', 'Pitch 6° should match low-pitch valley rule');
  const matchedSteep = resolveMatchingFlashingRule(customRules, 'valley', {
    roofProfileFamily: 'corrugate',
    windZone: 'H',
    ventedRidge: 'none',
    pitchDeg: 25
  });
  assert(matchedSteep?.id !== 'low-pitch-valley', 'Pitch 25° must not match 3-10° pitch rule');

  const skylightLine: AssignableRoofLine = {
    lineId: 'asset-sky-1-kit',
    sourceType: 'asset_edge',
    label: 'Skylight Flashings',
    flashingKind: 'dormer_apron',
    from: { x: 1, y: 1 },
    to: { x: 3.8, y: 1 },
    midPoint: { x: 2.4, y: 1 },
    planLengthM: 2.8,
    trueSlopeLengthM: 2.9,
    lapAllowanceM: 0.1,
    totalOrderLengthM: 3.0,
    recommendedPieceLengthM: 2.9,
    recommendedQuantity: 1,
    associatedPlaneIds: ['p1'],
    pitchesDeg: [22],
    suggestedCategory: 'Window & Penetration'
  };
  const penRec = recommendFlashingForRoofLine(
    skylightLine,
    { roofProfileFamily: 'standing_seam', windZone: 'VH', ventedRidge: 'none' },
    seedRules,
    DEFAULT_ARCHITECTURAL_PROFILES
  );
  assert(
    penRec.profile?.id === 'preset-penetration-back-tray',
    'Penetration kit should recommend back-tray diverter'
  );
  assert(penRec.confidence === 'high', 'Penetration recommendation should be high confidence');

  const sampleAssets: RoofAsset[] = [
    {
      id: 'sky-1',
      type: 'skylight',
      label: 'Velux Skylight 1',
      planeId: 'p1',
      center: { x: 2, y: 2 },
      widthM: 0.9,
      depthM: 1.2
    }
  ];
  const penSuggestions = generatePenetrationFlashingSuggestions(
    sampleAssets,
    'standing_seam',
    'VH',
    DEFAULT_ARCHITECTURAL_PROFILES
  );
  assert(penSuggestions.length === 1 && penSuggestions[0].backTrayWidthMm === 1200, 'Penetration suggestion builds 1200mm back-tray span');
  console.log('✓ Test 4 passed: Smart pitch rules & penetration recommendations');

  // 5. Edge staleness detection
  const linesAfterResize: AssignableRoofLine[] = [
    {
      lineId: 'ridge-1',
      sourceType: 'skeleton_line',
      label: 'Main Ridge',
      flashingKind: 'ridge',
      from: { x: 0, y: 5 },
      to: { x: 9, y: 5 },
      midPoint: { x: 4.5, y: 5 },
      planLengthM: 9.0,
      trueSlopeLengthM: 9.0,
      lapAllowanceM: 0.3,
      totalOrderLengthM: 9.3,
      pitchesDeg: [22.5],
      associatedPlaneIds: ['p1', 'p2'],
      recommendedPieceLengthM: 3.0,
      recommendedQuantity: 3,
      suggestedCategory: 'Ridge & Hip'
    }
  ];
  const staleAssignments: RoofFlashingAssignment[] = [
    {
      id: 'assign-1',
      lineId: 'ridge-1',
      lineLabel: 'Main Ridge',
      flashingKind: 'ridge',
      profileId: 'preset-ventilated-ridge',
      profileName: 'Ventilated Ridge Cap',
      planLengthM: 6.0,
      trueSlopeLengthM: 6.0,
      pieceLengthLm: 3.0,
      quantity: 2,
      totalLinearMetres: 6.0,
      assignedAt: new Date().toISOString(),
      source: 'user',
      preferredStickMm: 2400,
      maxStickMm: 3000,
      joinAllowanceMm: 150,
      endAllowanceMm: 30
    }
  ];
  const staleReport = detectStaleFlashingAssignments(linesAfterResize, staleAssignments);
  assert(staleReport.hasChanges && staleReport.staleItems.length === 1, 'Should detect 3.0m slope drift');
  assert(
    staleReport.syncedAssignments[0].source === 'user' &&
      staleReport.syncedAssignments[0].trueSlopeLengthM === 9.0 &&
      staleReport.syncedAssignments[0].quantity >= 3,
    'Synced assignment preserves user ownership while updating cut quantity'
  );
  console.log('✓ Test 5 passed: Edge staleness detection & non-destructive sync');

  // 6. Shop Pack PDF generation (with unicode characters to verify WinAnsi sanitization)
  const pdfBytes = await generateFlashingShopPackPdf({
    projectNumber: 'JOB-2026-99',
    projectTitle: 'Coastal Ridge → North Wing',
    clientName: 'Smith Residence',
    siteAddress: '12 Ocean View Rd',
    generatedBy: 'Detailer ✓',
    profiles: DEFAULT_ARCHITECTURAL_PROFILES,
    lines: [
      {
        profileId: 'preset-apron-kick',
        profileName: 'Standard Apron Flashing w/ Kick',
        colorName: 'FlaxPod',
        material: '0.55mm Vitor+',
        quantity: 4,
        pieceLengthLm: 2.8,
        totalLinearMetres: 11.2,
        notes: 'North wall → 150mm upstand ≥ 10°',
        leftEndTreatment: 'stop_end',
        rightEndTreatment: 'kick_out'
      },
      {
        profileId: 'preset-penetration-back-tray',
        profileName: 'Skylight / Penetration Back-Tray Diverter',
        colorName: 'FlaxPod',
        material: '0.55mm Vitor+',
        quantity: 2,
        pieceLengthLm: 1.5,
        totalLinearMetres: 3.0,
        notes: 'Skylight saddle & back tray'
      }
    ]
  });
  const pdfHeader = new TextDecoder().decode(pdfBytes.slice(0, 5));
  assert(pdfHeader === '%PDF-', `Expected %PDF- header, got "${pdfHeader}"`);
  assert(pdfBytes.length > 2000, 'Expected substantial multi-page PDF output');
  console.log(`✓ Test 6 passed: Shop Pack PDF generated (${pdfBytes.length} bytes)`);

  // 7. Commercial-neutral Cut-List CSV, CNC JSON & Tapered Coil Roll-Up
  const taperedProfile: FlashingProfile = {
    ...DEFAULT_ARCHITECTURAL_PROFILES[0],
    id: 'custom-tapered-apron',
    name: 'Tapered Rake Apron',
    paintSide: 'outside',
    taper: { enabled: true },
    segments: [
      { id: 'ts1', lengthMm: 15, endLengthMm: 15, angleDeg: 0, turnDirection: -1, kind: 'crush_fold' },
      { id: 'ts2', lengthMm: 140, endLengthMm: 220, angleDeg: 95, turnDirection: 1, kind: 'leg' },
      { id: 'ts3', lengthMm: 110, endLengthMm: 180, angleDeg: 135, turnDirection: 1, kind: 'leg' },
      { id: 'ts4', lengthMm: 15, endLengthMm: 15, angleDeg: 90, turnDirection: 1, kind: 'drip' }
    ]
  };
  const cutListLines = [
    {
      profileId: taperedProfile.id,
      profileName: taperedProfile.name,
      productCode: 'FL-APR-TAPER',
      colorName: 'FlaxPod',
      material: '0.55mm ColorCote Vitor+',
      quantity: 2,
      pieceLengthLm: 3.2,
      totalLinearMetres: 6.4,
      notes: 'Raking north parapet apron ($0 cost note stripped)'
    }
  ];
  const rollup = summarizeWorkshopOrderRollup(cutListLines, [taperedProfile]);
  assert(rollup.length === 1 && rollup[0].isTapered === true, 'Rollup detects tapered blank');
  assert(
    (rollup[0].endBlankWidthMm ?? 0) > (rollup[0].startBlankWidthMm ?? 0),
    'Rollup exposes wider end blank'
  );

  const cutCsv = exportFlashingCutListCsv({
    projectNumber: 'JOB-2026-99',
    projectTitle: 'Tapered Apron Test',
    profiles: [taperedProfile],
    lines: cutListLines
  });
  assert(!cutCsv.includes('$'), 'Cut-List CSV must be strictly commercial-neutral (zero $)');
  assert(cutCsv.includes('F1(#'), 'Cut-List CSV should include optimal fold sequence F1(#...)');

  const cutJsonStr = exportFlashingCutListJson({
    projectNumber: 'JOB-2026-99',
    projectTitle: 'Tapered Apron Test',
    profiles: [taperedProfile],
    lines: cutListLines
  });
  assert(!cutJsonStr.includes('$'), 'Cut-List JSON must be strictly commercial-neutral (zero $)');
  const parsedJson = JSON.parse(cutJsonStr);
  assert(parsedJson.commercialNeutral === true, 'JSON marks commercialNeutral=true');
  assert(parsedJson.fabricationLines[0].isTapered === true, 'JSON preserves tapered fabrication metadata');
  console.log('✓ Test 7 passed: Commercial-neutral Cut-List CSV, CNC JSON & Coil Roll-Up');

  // 8. Tapered Shop Pack PDF generation
  const taperedPdfBytes = await generateFlashingShopPackPdf({
    projectNumber: 'JOB-2026-100',
    projectTitle: 'Tapered Parapet Run',
    clientName: 'Coastal Build',
    siteAddress: '44 Marine Pde',
    generatedBy: 'Detailer',
    profiles: [taperedProfile],
    lines: cutListLines
  });
  const taperedHeader = new TextDecoder().decode(taperedPdfBytes.slice(0, 5));
  assert(taperedHeader === '%PDF-', `Expected %PDF- header for tapered PDF, got "${taperedHeader}"`);
  assert(taperedPdfBytes.length > 2000, 'Expected substantial tapered Shop Pack PDF');
  console.log(`✓ Test 8 passed: Tapered Shop Pack PDF generated (${taperedPdfBytes.length} bytes)`);

  console.log('\nALL EXTREME FLASHING SUITE TESTS PASSED! ✓');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
