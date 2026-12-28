import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

const phase3Tools = [
  'src/components/exactroofing/ExactRoofingHub.tsx',
  'src/components/exactroofing/ExactRoofingCanvas.tsx',
  'src/components/exactroofing/MeasureToolbar.tsx',
  'src/components/exactroofing/ExactRoofingInspectorDrawer.tsx',
  'src/components/exactroofing/ExactRoofing3DViewer.tsx',
  'src/components/exactroofing/WallPlanWorkspace.tsx',
  'src/components/exactroofing/WallElevationWorkbench.tsx',
  'src/components/exactroofing/SiteMeasureCheckView.tsx',
  'src/components/exactroofing/ExactRoofingOrderModal.tsx',
  'src/components/FlashingDesigner.tsx',
  'src/components/FlashingWorkshop.tsx',
  'src/components/flashing/FlashingsStreamShell.tsx',
  'src/components/flashing/FieldLegListPanel.tsx',
  'src/components/flashing/ProfileCanvas2D.tsx',
  'src/components/flashing/FlashingThreeViewer.tsx',
  'src/components/TakeoffOrderStage.tsx',
  'src/components/PurchaseOrdersPanel.tsx',
  'src/components/SupplierOrderInvoiceModal.tsx'
];

const forbidden = [
  {
    label: 'legacy slate/sky/amber/emerald/rose palette class',
    pattern:
      /\b(?:bg|text|border|ring|from|via|to|stroke|fill|divide|placeholder|outline|accent)-(?:slate|sky|cyan|orange|emerald|amber|yellow|green|red|blue|indigo|violet|purple|rose|pink|neutral|zinc|gray)-\d{2,3}\b/
  },
  {
    label: 'hard-coded dark hex background',
    pattern: /bg-\[#[0-9a-fA-F]{3,8}\]/
  },
  {
    label: 'legacy BENCH token',
    pattern: /\bBENCH_[A-Z_]+\b/
  },
  { label: 'rounded-2xl or rounded-3xl surface', pattern: /\brounded-(?:2xl|3xl)\b/ },
  { label: 'text below the 11px/12px floor', pattern: /\btext-\[(?:8\.5|9|10)px\]/ },
  { label: 'legacy drop shadow utility', pattern: /\bshadow-(?:2xs|xs|sm|md|lg|xl|2xl)\b/ },
  { label: 'backdrop blur utility', pattern: /\bbackdrop-blur(?:-\w+)?\b/ },
  { label: 'font weight 800 or heavier', pattern: /\bfont-(?:black|extrabold)\b/ }
];

for (const file of phase3Tools) {
  const source = read(file);
  for (const rule of forbidden) {
    assert.equal(rule.pattern.test(source), false, `${file} must not use ${rule.label}`);
  }
}

// Measure workspace stays light around a paper canvas, with one primary Save.
const hub = read('src/components/exactroofing/ExactRoofingHub.tsx');
assert.doesNotMatch(hub, /theme="dark"/, 'Measure must not pass the dark canvas theme');
assert.match(hub, /theme="paper"/, 'Measure must use the paper canvas theme');
const canvas = read('src/components/exactroofing/ExactRoofingCanvas.tsx');
assert.match(canvas, /theme = 'paper'/, 'ExactRoofingCanvas must default to the paper theme');
const toolbar = read('src/components/exactroofing/MeasureToolbar.tsx');
for (const label of ['Plan', 'Check', '3D']) {
  assert.match(toolbar, new RegExp(`label: '${label}'`), `Measure toolbar must keep ${label}`);
}
assert.match(toolbar, /Tools/, 'Measure toolbar must keep Tools');
assert.match(toolbar, /Trace roof/, 'Measure toolbar must keep Trace roof');
assert.match(toolbar, /onSave/, 'Measure toolbar must keep Save');

// Flashings has one mode switch in the shell and no repeated suite switch inside tools.
const shell = read('src/components/flashing/FlashingsStreamShell.tsx');
for (const [id, label] of [
  ['assign', 'Assign'],
  ['designer', 'Design'],
  ['workshop', 'Workshop']
] as const) {
  assert.match(shell, new RegExp(`id: '${id}'`), `Flashings shell must keep ${label} mode`);
  assert.match(shell, new RegExp(`\\b${label}\\b`), `Flashings shell must label ${label}`);
}
assert.match(shell, /<SegmentedControl/, 'Flashings mode switch must use the shared segmented control');
assert.doesNotMatch(shell, /suiteNav=\{\{[\s\S]*?\}\}\s*\n\s*onClose=\{\s*\(\) => \{\s*\n\s*setDesignerAssignLine/, 'Designer must not receive a repeated suite switch');
assert.doesNotMatch(shell, /theme="dark"/, 'Flashings workshop must not be forced dark');
const designer = read('src/components/FlashingDesigner.tsx');
assert.doesNotMatch(designer, /suiteNav\./, 'Designer must not repeat the Assign/Design/Workshop switch');
const workshop = read('src/components/FlashingWorkshop.tsx');
assert.doesNotMatch(workshop, /suiteNav\./, 'Workshop must not repeat the Assign/Design/Workshop switch');
assert.match(workshop, /view === 'library'/, 'Workshop must keep the library view');
assert.match(workshop, /view === 'orders'/, 'Workshop must keep the orders view');

// 2D flashing canvas is paper, not a dark canvas.
const profileCanvas = read('src/components/flashing/ProfileCanvas2D.tsx');
assert.match(profileCanvas, /fill="#F5F2EC"/, 'Flashing 2D canvas must use paper background');
assert.doesNotMatch(profileCanvas, /fill="#070b12"/, 'Flashing 2D canvas must not use the dark background');

// Order empty state points to Measure with a cobalt action.
const order = read('src/components/TakeoffOrderStage.tsx');
assert.match(order, /No roof model saved yet\./, 'Order must keep the plain empty-state title');
assert.match(order, /Open Measure/, 'Order empty state must offer Open Measure');
assert.match(order, /from '\.\.\/ui\/primitives'/, 'Order actions must use the shared primitives');
const orderPrimitives = read('src/ui/primitives.tsx');
assert.match(orderPrimitives, /primary: '[^']*bg-cobalt/, 'Shared primary buttons must use cobalt');

// Wall 3D is a dark viewport with light controls and a read-only Check walls mode.
const viewer = read('src/components/exactroofing/ExactRoofing3DViewer.tsx');
assert.match(viewer, /bg-graphite/, '3D viewport frame must use the graphite token');
assert.match(viewer, /Check walls/, '3D viewer must keep the Check walls mode');
assert.match(viewer, /All walls/, 'Check walls must keep the All walls filter');
assert.match(viewer, /Needs detail/, 'Check walls must keep the Needs detail filter');
assert.match(viewer, /Click a wall to read it/, 'Check walls must explain the read-only check');
assert.match(viewer, /wallSummary\.count/, 'Check walls must show a summary line');
assert.match(viewer, /resolveWallProfileForFacet/, 'Check walls badge must read the same wall profile path');

console.log('phase3Tools: ok');
