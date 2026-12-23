import assert from 'node:assert/strict';
import type { FlashingProfile } from '../../types/crm';
import type { FlashingDrawingSignOffInsert, FlashingDrawingSignOffRow } from '../../types/database';
import { DEFAULT_ARCHITECTURAL_PROFILES } from '../sheetMetalGeometry';
import {
  FLASHING_DRAWING_PLACEHOLDER_TEXT,
  emptyFlashingDrawingSignOffs,
  flashingDrawingPlaceholder,
  reviewFlashingDrawing
} from '../flashingDrawings';
import {
  FLASHING_DRAWING_SIGNOFFS_TABLE,
  loadSharedFlashingDrawingSignOffs,
  saveSharedFlashingDrawingDecision
} from '../../lib/flashingDrawingSignOffs';
import { generateFlashingShopPackPdf } from '../flashingShopPackPdf';

console.log('--- Shared flashing drawing sign-off table ---');

type SharedRows = Map<string, FlashingDrawingSignOffRow>;

function makeStorage() {
  const memory = new Map<string, string>();
  return {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    }
  };
}

function makeClient(rows: SharedRows, options: { missingTable?: boolean } = {}) {
  const missing = () => ({
    message: `relation "public.${FLASHING_DRAWING_SIGNOFFS_TABLE}" does not exist`
  });
  const from = (table: string) => {
    if (table !== FLASHING_DRAWING_SIGNOFFS_TABLE) throw new Error(`Unexpected table ${table}`);
    return {
      select: async () => {
        if (options.missingTable) return { data: null, error: missing() };
        return { data: [...rows.values()].map((row) => ({ ...row })), error: null };
      },
      upsert: async (insert: FlashingDrawingSignOffInsert) => {
        if (options.missingTable) return { error: missing() };
        const now = '2026-12-23T12:00:00.000Z';
        const existing = rows.get(insert.preset_id);
        rows.set(insert.preset_id, {
          id: existing?.id || `row-${insert.preset_id}`,
          preset_id: insert.preset_id,
          state: insert.state,
          comment: insert.comment || '',
          signed_off_by: insert.signed_off_by || '',
          signed_off_at: insert.signed_off_at ?? null,
          geometry_fingerprint: insert.geometry_fingerprint || '',
          created_at: existing?.created_at || now,
          updated_at: now
        });
        return { error: null };
      }
    };
  };
  return { from } as any;
}

const apron = DEFAULT_ARCHITECTURAL_PROFILES.find((p) => p.id === 'preset-apron-kick')!;
const parapet = DEFAULT_ARCHITECTURAL_PROFILES.find((p) => p.id === 'preset-parapet-capping')!;

// 1. Approve on one client (phone) and read it on another client (office laptop).
const sharedRows: SharedRows = new Map();
const phoneClient = makeClient(sharedRows);
const phoneBrowser = makeStorage();
const phoneResult = await saveSharedFlashingDrawingDecision(
  phoneClient,
  apron,
  emptyFlashingDrawingSignOffs(),
  {
    status: 'approved',
    comment: 'Approved on the phone at site.',
    reviewedBy: 'Marcus Kuhtze',
    reviewedAt: '2026-12-23T09:45:00.000Z'
  },
  phoneBrowser
);
assert.equal(phoneResult.savedToTable, true, 'Phone approve must save to the shared table');
assert.equal(phoneResult.tableAvailable, true);
assert.equal(phoneResult.signOffs[apron.id].status, 'approved');
assert.equal(sharedRows.size, 1);
const storedRow = sharedRows.get(apron.id)!;
assert.equal(storedRow.state, 'approved');
assert.equal(storedRow.signed_off_by, 'Marcus Kuhtze');
assert.equal(storedRow.signed_off_at, '2026-12-23T09:45:00.000Z');
assert.equal(storedRow.geometry_fingerprint, phoneResult.signOffs[apron.id].geometrySignature);

const officeClient = makeClient(sharedRows);
const officeBrowser = makeStorage();
const officeResult = await loadSharedFlashingDrawingSignOffs(officeClient, officeBrowser);
assert.equal(officeResult.source, 'table');
assert.equal(officeResult.tableAvailable, true);
assert.equal(
  reviewFlashingDrawing(apron, officeResult.signOffs).status,
  'approved',
  'Approval made on the phone must read as approved on another device'
);
assert.equal(officeResult.signOffs[apron.id].reviewedBy, 'Marcus Kuhtze');
assert.equal(officeResult.signOffs[apron.id].comment, 'Approved on the phone at site.');
assert.equal(
  officeBrowser.getItem('apexmap.flashingDrawingSignOffs.v1'),
  null,
  'Office browser starts empty; the shared table is the source'
);

// 2. Missing table falls back to the browser copy and never loses a sign-off.
const fallbackBrowser = makeStorage();
await saveSharedFlashingDrawingDecision(
  makeClient(sharedRows),
  apron,
  emptyFlashingDrawingSignOffs(),
  {
    status: 'approved',
    comment: 'Local sign-off before the table was ready.',
    reviewedBy: 'Marcus Kuhtze',
    reviewedAt: '2026-12-23T10:00:00.000Z'
  },
  fallbackBrowser
);
const missingClient = makeClient(new Map(), { missingTable: true });
const fallback = await loadSharedFlashingDrawingSignOffs(missingClient, fallbackBrowser);
assert.equal(fallback.tableAvailable, false, 'A missing table must be reported to the screen');
assert.equal(fallback.source, 'browser');
assert.deepEqual(fallback.localOnlyProfileIds, [apron.id]);
assert.equal(
  reviewFlashingDrawing(apron, fallback.signOffs).status,
  'approved',
  'Fallback browser sign-off must keep working when the table is missing'
);

const missingSave = await saveSharedFlashingDrawingDecision(
  missingClient,
  parapet,
  fallback.signOffs,
  {
    status: 'rejected',
    comment: 'Rejected while the table is missing.',
    reviewedBy: 'Marcus Kuhtze',
    reviewedAt: '2026-12-23T10:05:00.000Z'
  },
  fallbackBrowser
);
assert.equal(missingSave.savedToBrowser, true, 'A missing table must not lose the local sign-off');
assert.equal(missingSave.savedToTable, false);
assert.match(missingSave.error || '', /only on this device/i);
const missingReload = await loadSharedFlashingDrawingSignOffs(missingClient, fallbackBrowser);
assert.equal(reviewFlashingDrawing(apron, missingReload.signOffs).status, 'approved');
assert.equal(reviewFlashingDrawing(parapet, missingReload.signOffs).status, 'rejected');

// 3. A changed geometry fingerprint sends the shared row back to not reviewed.
const changedApron: FlashingProfile = {
  ...apron,
  segments: apron.segments.map((segment, idx) =>
    idx === 1 ? { ...segment, lengthMm: 160 } : segment
  )
};
const changedCheck = await loadSharedFlashingDrawingSignOffs(makeClient(sharedRows), makeStorage());
assert.equal(
  reviewFlashingDrawing(apron, changedCheck.signOffs).status,
  'approved',
  'Same geometry keeps the approval'
);
const changedReview = reviewFlashingDrawing(changedApron, changedCheck.signOffs);
assert.equal(changedReview.status, 'not reviewed', 'Changed profile geometry must reset the row');
assert.equal(changedReview.geometryChanged, true);

// 4. Rejected stays out of the schedule and PDF, on every client.
const rejectClient = makeClient(sharedRows);
const rejectSave = await saveSharedFlashingDrawingDecision(
  rejectClient,
  parapet,
  changedCheck.signOffs,
  {
    status: 'rejected',
    comment: 'Not the current supplier profile.',
    reviewedBy: 'Marcus Kuhtze',
    reviewedAt: '2026-12-23T10:10:00.000Z'
  },
  makeStorage()
);
assert.equal(rejectSave.savedToTable, true);
const otherDevice = await loadSharedFlashingDrawingSignOffs(makeClient(sharedRows), makeStorage());
assert.equal(
  reviewFlashingDrawing(parapet, otherDevice.signOffs).status,
  'rejected',
  'A rejection made on one device must read on another device'
);
const placeholder = flashingDrawingPlaceholder(parapet);
assert.equal(placeholder.text, FLASHING_DRAWING_PLACEHOLDER_TEXT);
assert.equal(placeholder.code, 'PARAPET-CAPPING');
const pdfBase = {
  projectNumber: 'ARCH-2026-041',
  projectTitle: 'Matakana Coastal Ridge',
  profiles: [parapet],
  lines: [
    {
      profileId: parapet.id,
      profileName: parapet.name,
      productCode: 'PARAPET',
      quantity: 1,
      pieceLengthLm: 3,
      totalLinearMetres: 3
    }
  ]
};
const unsignedPdf = await generateFlashingShopPackPdf(pdfBase);
const rejectedPdf = await generateFlashingShopPackPdf({
  ...pdfBase,
  drawingSignOffs: otherDevice.signOffs
});
assert.deepEqual(
  Buffer.from(rejectedPdf),
  Buffer.from(unsignedPdf),
  'A rejected drawing must print the same placeholder as an unsigned drawing'
);

// 5. Browser-only sign-offs are kept visible when the shared table is live but empty for them.
const browserWithOldSignOff = makeStorage();
await saveSharedFlashingDrawingDecision(
  makeClient(new Map(), { missingTable: true }),
  apron,
  emptyFlashingDrawingSignOffs(),
  {
    status: 'approved',
    comment: 'Old browser-only sign-off.',
    reviewedBy: 'Marcus Kuhtze',
    reviewedAt: '2026-12-23T10:15:00.000Z'
  },
  browserWithOldSignOff
);
const merged = await loadSharedFlashingDrawingSignOffs(makeClient(new Map()), browserWithOldSignOff);
assert.equal(merged.tableAvailable, true);
assert.equal(merged.source, 'table');
assert.ok(
  merged.localOnlyProfileIds.includes(apron.id),
  'The screen must be told about a sign-off that exists only on this device'
);
assert.equal(
  reviewFlashingDrawing(apron, merged.signOffs).status,
  'approved',
  'An old browser sign-off is never dropped silently'
);

console.log('  approve on client A / read on client B, missing-table fallback, fingerprint reset, rejected placeholder passed');
console.log('✓ shared sign-off rows are read across devices, with browser fallback when the table is missing');
