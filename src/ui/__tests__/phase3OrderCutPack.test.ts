import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildCutPackCopyText,
  buildCutPackCsv,
  buildSectionCutPackCopyText,
  buildSectionCutPackCsv,
  getAttentionSheets
} from '../../utils/cutPack';
import type { Project } from '../../types/crm';
import type { LongRunFlashingItem, RoofFacet } from '../../types/longrun';
import type { GroupedCutListItem, SectionEngineStats } from '../../types/sections';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

const orderPath = 'src/components/TakeoffOrderStage.tsx';
const cutPackPath = 'src/components/longrun/CutPack.tsx';
const drawerPath = 'src/components/longrun/SectionCutListDrawer.tsx';
const order = read(orderPath);
const cutPack = read(cutPackPath);
const drawer = read(drawerPath);

// Site Office Light v2 contract on the touched files.
const forbidden = [
  {
    label: 'legacy slate/sky/amber/emerald/rose palette class',
    pattern:
      /\b(?:bg|text|border|ring|from|via|to|stroke|fill|divide|placeholder|outline|accent)-(?:slate|sky|cyan|orange|emerald|amber|yellow|green|red|blue|indigo|violet|purple|rose|pink|neutral|zinc|gray)-\d{2,3}\b/
  },
  { label: 'hard-coded dark hex background', pattern: /bg-\[#[0-9a-fA-F]{3,8}\]/ },
  { label: 'rounded-2xl or rounded-3xl surface', pattern: /\brounded-(?:2xl|3xl)\b/ },
  { label: 'text below the 11px/12px floor', pattern: /\btext-\[(?:8\.5|9|10)px\]/ },
  { label: 'legacy drop shadow utility', pattern: /\bshadow-(?:2xs|xs|sm|md|lg|xl|2xl)\b/ },
  { label: 'backdrop blur utility', pattern: /\bbackdrop-blur(?:-\w+)?\b/ },
  { label: 'font weight 800 or heavier', pattern: /\bfont-(?:black|extrabold)\b/ },
  { label: 'broken light text class', pattern: /\btext-white-2\b|\bhover:text-white\b/ },
  { label: 'dark page surface', pattern: /\bbg-(?:slate-900|slate-950|black\/80|black\/70|\[\#1b2434\])/ }
];

for (const [file, source] of [
  [orderPath, order],
  [cutPackPath, cutPack],
  [drawerPath, drawer]
] as const) {
  for (const rule of forbidden) {
    assert.equal(rule.pattern.test(source), false, `${file} must not use ${rule.label}`);
  }
}

// 1. Order is one decision screen: one source stamp, one blocker summary,
// one Export menu, one cobalt primary Ready to send.
assert.match(order, /<SourceStamp/, 'Order must show one source stamp');
assert.match(order, /From roof model rev /, 'Order source stamp must name the roof model revision');
assert.match(order, /<CheckSummary/, 'Order must show one blocker summary');
assert.match(order, /<ActionMenu/, 'Order must put exports in one menu');
for (const item of ['Print order', 'Copy summary', 'CSV', 'Crew Pack PDF', 'Flashing PDF']) {
  assert.match(order, new RegExp(item), `Order Export menu must keep ${item}`);
}
assert.match(order, /<span>Ready to send<\/span>/, 'Order must keep Ready to send');
assert.equal(
  (order.match(/bg-cobalt\b/g) || []).length,
  0,
  'Order must use the shared Button, not raw cobalt-filled controls'
);
assert.equal(
  (order.match(/onClick=\{handleSaveMaterialOrder\}/g) || []).length,
  1,
  'Order must have one Ready to send action'
);
assert.match(order, /disabled=\{isBlocked\}/, 'Ready to send must be blocked while blockers exist');
assert.match(order, /<span>Build quote<\/span>/, 'Order must keep Build quote as a secondary action');
assert.match(order, /Open Quote &amp; Proposal/, 'Order must keep the saved orders quote link');
assert.match(order, /<EmptyState[\s\S]*?No roof model saved yet/, 'Order empty state must use the shared empty state');
assert.match(order, /Edit flashings →/, 'Order must keep the Edit flashings link');
assert.match(order, /handleUpdateToCurrentCounts/, 'Order must keep updating stale counts');
assert.match(order, /handleRefreshStaleOrders/, 'Order must keep refreshing stale saved orders');
for (const label of ['Long-run sheet schedule', 'Flashings schedule', 'Underlay and fasteners']) {
  assert.match(order, new RegExp(label), `Order must keep the ${label} section`);
}
for (const header of ['Length', 'Qty', 'Faces', 'Linear m']) {
  assert.match(order, new RegExp(`>${header}<`), `Order sheet table must keep the ${header} column`);
}
assert.match(order, /No roof model saved yet\./, 'Order must keep the plain empty-state title');

// 2. Cut pack replaces the 9-column table and dark drawer with one calm pack.
assert.match(cutPack, /title="Cut pack"/, 'Cut pack must name the one pack');
assert.match(cutPack, /<ActionMenu/, 'Cut pack must put Print, Copy and CSV in one menu');
for (const label of ['Print cut pack', 'Copy for ground crew', 'Download CSV']) {
  assert.match(cutPack, new RegExp(label), `Cut pack Export menu must include ${label}`);
}
assert.match(cutPack, /Needs attention/, 'Cut pack must show the Needs attention list');
assert.match(cutPack, /Full table/, 'Cut pack must keep the full table reachable');
for (const header of [
  'Sheet',
  'Roof plane',
  'Pitch',
  'Order blank',
  'Cut length',
  'Top end angle',
  'Bottom end',
  'Offcut reuse / destination',
  'Status'
]) {
  assert.match(cutPack, new RegExp(header), `Cut pack full table must keep the ${header} column`);
}
assert.match(cutPack, /Flashing cuts/, 'Cut pack must keep the flashing cut list');
assert.match(cutPack, /Set status/, 'Cut pack must keep bulk status reachable');
assert.match(cutPack, /getAttentionSheets/, 'Cut pack must read the shared attention helper');

const onsite = read('src/components/OnsiteJobHub.tsx');
assert.match(onsite, /import \{ CutPack \} from '\.\/longrun\/CutPack'/, 'Site Commercials must use CutPack');
assert.doesNotMatch(onsite, /LongRunCutLists/, 'Site Commercials must not use the old cut table');
assert.equal(
  existsSync(path.join(root, 'src/components/longrun/LongRunCutLists.tsx')),
  false,
  'The old LongRunCutLists table must be removed'
);

// 3. The dark grouped cut-list drawer is now a light Cut pack using shared primitives.
assert.match(drawer, /<Modal/, 'Grouped cut pack must use the shared Modal');
assert.match(drawer, /<ActionMenu/, 'Grouped cut pack must put exports in one menu');
for (const label of ['Print cut pack', 'Copy cut pack', 'Download CSV']) {
  assert.match(drawer, new RegExp(label), `Grouped cut pack menu must include ${label}`);
}
for (const header of ['Section', 'Order blank', 'Sheets', 'Offcut source', 'Crew notes']) {
  assert.match(drawer, new RegExp(`>${header}<`), `Grouped cut pack must keep the ${header} column`);
}
assert.match(drawer, /<Button onClick=\{onClose\}>Done<\/Button>/, 'Grouped cut pack must keep one Done action');

// 4. Shared primitives keep their contract.
const primitives = read('src/ui/primitives.tsx');
assert.match(primitives, /export const SourceStamp/, 'primitives must export SourceStamp');
assert.match(primitives, /export const CheckSummary/, 'primitives must export CheckSummary');
assert.match(primitives, /export const ActionMenu/, 'primitives must export ActionMenu');
assert.match(primitives, /aria-haspopup="menu"/, 'ActionMenu must expose menu semantics');
assert.match(primitives, /role="menuitem"/, 'ActionMenu items must use menuitem roles');

// 5. Cut pack data helpers keep the old numbers and text.
const project = {
  id: 'p1',
  projectNumber: 'ARCH-1',
  title: 'Test Roof'
} as unknown as Project;

const flashing = {
  id: 'fl-1',
  mark: 'FL-01',
  name: 'Barge',
  category: 'Barge / Gable',
  girthMm: 300,
  foldsCount: 3,
  standardLengthMm: 4000,
  quantity: 2,
  totalLengthLm: 8,
  status: 'ordered',
  colorName: 'FlaxPod',
  gauge: '0.55mm',
  softEdgeFitted: false
} as unknown as LongRunFlashingItem;

const facets = [
  {
    id: 'f1',
    name: 'North Plane',
    pitchDeg: 25,
    facetType: 'gable',
    sheetCount: 3,
    sheets: [
      {
        id: 's1',
        sheetNumber: 'H-01',
        facetId: 'f1',
        facetName: 'North Plane',
        pitchDeg: 25,
        orderLengthMm: 4000,
        cutLengthMm: 3950,
        topCut: 'square',
        topAngleDeg: 0,
        bottomCut: 'square',
        bottomAngleDeg: 0,
        offcutLengthMm: 0,
        offcutReused: false,
        hasDiagonalCut: false,
        status: 'pending'
      },
      {
        id: 's2',
        sheetNumber: 'H-02',
        facetId: 'f1',
        facetName: 'North Plane',
        pitchDeg: 25,
        orderLengthMm: 5000,
        cutLengthMm: 4800,
        topCut: 'rake_left',
        topAngleDeg: 24,
        bottomCut: 'square',
        bottomAngleDeg: 0,
        offcutLengthMm: 200,
        offcutReused: true,
        offcutDestinationNotes: 'Hip',
        hasDiagonalCut: true,
        status: 'cut'
      },
      {
        id: 's3',
        sheetNumber: 'H-03',
        facetId: 'f1',
        facetName: 'North Plane',
        pitchDeg: 25,
        orderLengthMm: 0,
        cutLengthMm: 3000,
        topCut: 'rake_left',
        topAngleDeg: 20,
        bottomCut: 'rake_right',
        bottomAngleDeg: 20,
        offcutLengthMm: 0,
        offcutReused: false,
        isFlippedOffcutPiece: true,
        offcutSourceNotes: 'Reused from valley',
        hasDiagonalCut: true,
        status: 'fixed'
      }
    ]
  }
] as unknown as RoofFacet[];

const attention = getAttentionSheets(facets);
assert.deepEqual(
  attention.map((s) => s.sheetNumber),
  ['H-02'],
  'Needs attention must include open angled/reused sheets and skip square or fixed sheets'
);

const copyText = buildCutPackCopyText(project, facets, 'corrugate_762', '0.55mm', 'FlaxPod');
assert.match(copyText, /GROUND CUTTER ROOFING SHEET CUT LIST/);
assert.match(copyText, /\[H-01\] Cut: 3950mm \(Order: 4000mm\) \| Top: SQUARE \(0°\) \| Bottom: SQUARE \| Status: PENDING/);
assert.match(copyText, /KEEP OFFCUT: 200mm -> Hip/);
assert.match(copyText, /Status: FIXED/);

const csv = buildCutPackCsv(facets);
const csvLines = csv.split('\n');
assert.equal(
  csvLines[0],
  'Sheet Number,Roof Facet,Pitch (Deg),Order Length (mm),Cut Length (mm),Top Cut Type,Top Angle (Deg),Bottom Cut Type,Bottom Angle (Deg),Offcut Length (mm),Offcut Destination / Source,Status'
);
assert.equal(csvLines.length, 4, 'CSV must keep one row per sheet');
assert.match(csvLines[2], /H-02,"North Plane",25,5000,4800,rake_left,24,square,0,200,"Hip",cut/);

const cutList = [
  {
    sectionId: 'sec-1',
    sectionCode: 'S1',
    sectionLabel: 'West Section',
    sectionColor: '#0369A1',
    orderLengthM: 6.4,
    sheetCountOrdered: 2,
    piecesOnRoof: 3,
    reusedFromOffcuts: 1,
    offcutsHarvested: 1,
    notes: 'Run downhill'
  }
] as unknown as GroupedCutListItem[];
const stats = {
  totalSheetsOrdered: 2,
  metresSaved: 1.2,
  utilisationPercent: 91,
  estimatedValueNZD: 44
} as unknown as SectionEngineStats;

assert.match(
  buildSectionCutPackCsv(cutList),
  /^Section Code,Section Description,Ordered Length \(m\),Sheets Ordered \(Blanks\),Pieces on Roof,Reused from Offcuts,Offcuts Harvested,Workflow Instructions\nS1,"West Section",6\.400,2,3,1,1,"Run downhill"$/
);
const sectionCopy = buildSectionCutPackCopyText(cutList, 'Test Roof', stats);
assert.match(sectionCopy, /ROLL-FORMER CUT PACK \(GROUPED BY SECTION\)/);
assert.match(sectionCopy, /\[S1\] West Section/);
assert.match(sectionCopy, /Order blank: 6\.400 m \| Sheets: 2 \| Pieces on roof: 3/);

// Keep flashings in the fixture used by the shape check.
void flashing;

console.log('phase3OrderCutPack: ok');
