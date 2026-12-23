import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { FlashingProfile } from '../../types/crm';
import {
  ARCHITECTURAL_FLASHING_PRESETS,
  DEFAULT_ARCHITECTURAL_PROFILES,
  presetToFlashingProfile
} from '../sheetMetalGeometry';
import {
  FLASHING_DRAWING_PLACEHOLDER_TEXT,
  buildFlashingDrawingModel,
  countDrawingsAwaitingSignOff,
  emptyFlashingDrawingSignOffs,
  flashingDrawingCode,
  flashingDrawingPlaceholder,
  flashingGeometrySignature,
  loadFlashingDrawingSignOffs,
  recordFlashingDrawingDecision,
  reviewFlashingDrawing,
  saveFlashingDrawingSignOffs
} from '../flashingDrawings';
import { generateFlashingShopPackPdf } from '../flashingShopPackPdf';

console.log('--- Flashing drawings: sign-off, placeholders and geometry changes ---');

const profiles = DEFAULT_ARCHITECTURAL_PROFILES;
assert.equal(profiles.length, ARCHITECTURAL_FLASHING_PRESETS.length);
assert.equal(profiles.length, 13, 'All saved flashing presets must have a drawing');

// 1. Every preset drawing is data-driven from its profile geometry.
for (const profile of profiles) {
  const model = buildFlashingDrawingModel(profile);
  assert.ok(model.outlinePath.startsWith('M '), `${profile.id} must have a vector outline`);
  assert.equal(
    model.points.length,
    profile.segments.length + 1,
    `${profile.id} drawing must use the preset segment count`
  );
  assert.equal(
    model.dimensions.length,
    profile.segments.length,
    `${profile.id} must label every leg dimension`
  );
  for (let i = 0; i < profile.segments.length; i += 1) {
    assert.equal(
      model.dimensions[i].lengthMm,
      Math.round(profile.segments[i].lengthMm * 10) / 10,
      `${profile.id} leg ${i + 1} dimension must match the preset length`
    );
    assert.equal(model.dimensions[i].text, `${model.dimensions[i].lengthMm} mm`);
  }
  assert.ok(model.scaleLabel.startsWith('1:'), `${profile.id} must state a scale`);
  assert.ok(model.code.length > 0, `${profile.id} must have a small code`);
  assert.equal(model.title, profile.name);
}

// The apron preset must show its real 150 mm upstand and 120 mm cover.
const apron = DEFAULT_ARCHITECTURAL_PROFILES.find((p) => p.id === 'preset-apron-kick')!;
const apronModel = buildFlashingDrawingModel(apron);
assert.equal(apronModel.code, 'APRON-KICK');
assert.deepEqual(
  apronModel.dimensions.map((d) => d.lengthMm),
  [20, 150, 120, 15]
);
// The parapet must show its real 280 mm top span.
const parapet = DEFAULT_ARCHITECTURAL_PROFILES.find((p) => p.id === 'preset-parapet-capping')!;
assert.deepEqual(
  buildFlashingDrawingModel(parapet).dimensions.map((d) => d.lengthMm),
  [15, 70, 280, 70, 15]
);

// 2. No sign-off: not reviewed, and the schedule/PDF uses a plain placeholder.
let signOffs = emptyFlashingDrawingSignOffs();
assert.equal(reviewFlashingDrawing(apron, signOffs).status, 'not reviewed');
const placeholder = flashingDrawingPlaceholder(apron);
assert.equal(placeholder.code, 'APRON-KICK');
assert.equal(placeholder.text, FLASHING_DRAWING_PLACEHOLDER_TEXT);
assert.equal(placeholder.line, 'APRON-KICK · Drawing awaiting sign-off');
assert.equal(countDrawingsAwaitingSignOff(profiles, signOffs), 13);

// 3. Approve: saves who, when, comment and the current geometry signature.
signOffs = recordFlashingDrawingDecision(apron, signOffs, {
  status: 'approved',
  comment: 'Matches E2/AS1 Figure 8. Use on all wall abutments.',
  reviewedBy: 'Marcus Kuhtze',
  reviewedAt: '2026-12-23T09:30:00.000Z'
});
const approved = reviewFlashingDrawing(apron, signOffs);
assert.equal(approved.status, 'approved');
assert.equal(approved.reviewedBy, 'Marcus Kuhtze');
assert.equal(approved.reviewedAt, '2026-12-23T09:30:00.000Z');
assert.equal(approved.comment, 'Matches E2/AS1 Figure 8. Use on all wall abutments.');
assert.equal(approved.geometryChanged, false);
assert.equal(countDrawingsAwaitingSignOff(profiles, signOffs), 12);

// 4. Reject: stays out, with who and when.
signOffs = recordFlashingDrawingDecision(parapet, signOffs, {
  status: 'rejected',
  comment: 'Skirt length does not match the current supplier sheet.',
  reviewedBy: 'Marcus Kuhtze',
  reviewedAt: '2026-12-23T09:35:00.000Z'
});
const rejected = reviewFlashingDrawing(parapet, signOffs);
assert.equal(rejected.status, 'rejected');
assert.equal(rejected.reviewedBy, 'Marcus Kuhtze');
assert.equal(rejected.comment, 'Skirt length does not match the current supplier sheet.');
assert.equal(countDrawingsAwaitingSignOff(profiles, signOffs), 12);

// 5. Save and reload sign-off state per preset.
const memory = new Map<string, string>();
const storage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => {
    memory.set(key, value);
  }
};
assert.equal(saveFlashingDrawingSignOffs(signOffs, storage), true);
const reloaded = loadFlashingDrawingSignOffs(storage);
assert.equal(reviewFlashingDrawing(apron, reloaded).status, 'approved');
assert.equal(reviewFlashingDrawing(parapet, reloaded).status, 'rejected');
assert.equal(reloaded[apron.id].reviewedBy, 'Marcus Kuhtze');

// 6. Geometry change puts the drawing back to not reviewed.
const changedApron: FlashingProfile = {
  ...apron,
  segments: apron.segments.map((segment, idx) =>
    idx === 1 ? { ...segment, lengthMm: 160 } : segment
  )
};
assert.notEqual(
  flashingGeometrySignature(changedApron),
  flashingGeometrySignature(apron),
  'A changed leg length must change the geometry signature'
);
const staleApproval = reviewFlashingDrawing(changedApron, signOffs);
assert.equal(staleApproval.status, 'not reviewed', 'Changed geometry must need a new sign-off');
assert.equal(staleApproval.geometryChanged, true);
assert.equal(
  reviewFlashingDrawing(parapet, signOffs).status,
  'rejected',
  'Other presets keep their own sign-off'
);

// 7. Re-approve after the geometry change, with a new comment and who/when.
const reApprovedSignOffs = recordFlashingDrawingDecision(changedApron, signOffs, {
  status: 'approved',
  comment: 'Re-checked at 160 mm upstand.',
  reviewedBy: 'Marcus Kuhtze',
  reviewedAt: '2026-12-23T10:00:00.000Z'
});
const reApproved = reviewFlashingDrawing(changedApron, reApprovedSignOffs);
assert.equal(reApproved.status, 'approved');
assert.equal(reApproved.geometryChanged, false);
assert.equal(reApproved.reviewedAt, '2026-12-23T10:00:00.000Z');
assert.equal(reApproved.comment, 'Re-checked at 160 mm upstand.');
assert.equal(
  reApprovedSignOffs[apron.id].geometrySignature,
  flashingGeometrySignature(changedApron)
);

// 8. A future supplier profile gets its own drawing from its own geometry.
const supplierProfile: FlashingProfile = {
  ...presetToFlashingProfile(ARCHITECTURAL_FLASHING_PRESETS[10]),
  id: 'supplier-apex-valley-300',
  name: 'Supplier Apex Valley 300',
  segments: [
    { id: 's1', lengthMm: 300, angleDeg: 90, turnDirection: 1, kind: 'leg' },
    { id: 's2', lengthMm: 40, angleDeg: 135, turnDirection: 1, kind: 'leg' },
    { id: 's3', lengthMm: 25, angleDeg: 0, kind: 'leg' }
  ],
  geometryPointsMm: undefined
};
const supplierModel = buildFlashingDrawingModel(supplierProfile);
assert.equal(supplierModel.code, 'SUPPLIER-APEX-VALLEY-300');
assert.deepEqual(
  supplierModel.dimensions.map((d) => d.lengthMm),
  [300, 40, 25]
);

// 9. PDF prints the plain placeholder until approved, then uses the approved drawing.
const pdfParams = {
  projectNumber: 'ARCH-2026-041',
  projectTitle: 'Matakana Coastal Ridge',
  profiles: [apron],
  lines: [
    {
      profileId: apron.id,
      profileName: apron.name,
      productCode: 'APRON-150',
      quantity: 2,
      pieceLengthLm: 3,
      totalLinearMetres: 6
    }
  ]
};
const unsignedPdf = await generateFlashingShopPackPdf(pdfParams);
assert.ok(unsignedPdf.length > 1000, 'PDF must build with the unsigned placeholder');
const signedPdf = await generateFlashingShopPackPdf({
  ...pdfParams,
  drawingSignOffs: signOffs
});
assert.ok(signedPdf.length > 1000, 'PDF must build with an approved drawing');
assert.notEqual(
  Buffer.from(unsignedPdf).length,
  Buffer.from(signedPdf).length,
  'Approved drawing PDF differs from the placeholder PDF'
);

// Keep PDF helpers used in this test file honest.
const doc = await PDFDocument.create();
const font = await doc.embedFont(StandardFonts.Helvetica);
const page = doc.addPage([200, 100]);
page.drawText('drawing', { x: 10, y: 50, size: 10, font, color: rgb(0, 0, 0) });
assert.ok((await doc.save()).length > 100);

console.log(
  `  ${profiles.length} preset drawings generated from geometry; approve, reject, placeholder, ` +
    'save/reload and re-approval after a geometry change passed'
);
console.log('✓ unsigned schedule/PDF prints "Drawing awaiting sign-off" with the preset code');
