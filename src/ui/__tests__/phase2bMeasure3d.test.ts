import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

const viewerPath = 'src/components/exactroofing/ExactRoofing3DViewer.tsx';
const toolbarPath = 'src/components/exactroofing/MeasureToolbar.tsx';
const inspectorPath = 'src/components/exactroofing/ExactRoofingInspectorDrawer.tsx';

const viewer = read(viewerPath);
const toolbar = read(toolbarPath);
const inspector = read(inspectorPath);

// Broken light classes are unreadable on light surfaces. They must be gone from
// the Measure 3D controls, toolbar, and inspector.
for (const [file, source] of [
  [viewerPath, viewer],
  [toolbarPath, toolbar],
  [inspectorPath, inspector]
] as const) {
  assert.doesNotMatch(source, /\btext-white-2\b/, `${file} must not use the undefined text-white-2 class`);
  assert.doesNotMatch(source, /\bhover:text-white\b/, `${file} must not put white text on a light hover`);
  assert.doesNotMatch(source, /\bbg-raised text-white\b/, `${file} must not put white text on a raised light control`);
}

// Toolbar tabs and Tools menu use readable ink text on the light toolbar.
assert.match(toolbar, /text-ink-2 hover:bg-surface hover:text-ink/, 'Measure toolbar idle tabs must use ink text');

// Dock controls meet the desktop 40px / phone 44px touch target and show a focus ring.
assert.match(viewer, /min-h-11 md:min-h-10/, '3D dock controls must be at least 40px desktop and 44px phone');
assert.match(viewer, /UI_FOCUS_RING/, '3D dock controls must show a visible focus ring');
assert.match(viewer, /import \{ BottomSheet \} from '\.\.\/\.\.\/ui\/primitives'/, 'Studio must use the shared BottomSheet');
assert.match(viewer, /import \{ UI_FOCUS_RING \} from '\.\.\/\.\.\/ui\/tokens'/, '3D controls must reuse the shared focus token');

// Default dock is quiet: one camera menu, reset, Check walls, and Studio.
assert.match(viewer, /aria-haspopup="menu"/, 'Default dock must fold camera presets into a camera menu');
assert.match(viewer, /role="menu"/, 'Camera menu must expose menu semantics');
for (const label of ["label: 'Iso'", "label: 'Top'", "label: 'North'", "label: 'East'", "label: 'South'", "label: 'West'"]) {
  assert.match(viewer, new RegExp(label), `Camera menu must include ${label}`);
}
assert.match(viewer, /aria-label="Reset view"/, 'Default dock must keep a reset view control');
assert.match(viewer, /<span>Check walls<\/span>/, 'Default dock must keep Check walls as a first-class button');
assert.match(viewer, /<span>Studio<\/span>/, 'Default dock must open Studio from a single button');

// Studio sheet carries the deep cockpit controls, out of the default dock.
const sheetStart = viewer.indexOf('<BottomSheet');
const sheetEnd = viewer.indexOf('</BottomSheet>', sheetStart);
assert.ok(sheetStart > 0 && sheetEnd > sheetStart, 'Viewer must render the Studio BottomSheet');
const studioSheet = viewer.slice(sheetStart, sheetEnd);
for (const token of [
  'setProfileKey',
  'COLORSTEEL_SWATCHES',
  'setLightingMode',
  'setEnvMode',
  'setWeatheringMode',
  'setShadingMode',
  'setShowFlashings',
  'setShowWalls',
  'setShowSheetSeams',
  'setIsAutoRotating',
  'setActiveWallFilter',
  'All Walls',
  'Returns',
  'Parapets',
  'Secondary',
  'Wings'
]) {
  assert.match(studioSheet, new RegExp(token), `Studio sheet must hold ${token}`);
}

// Check walls is one calm read-only dock: summary first, then Walls, filters, Done.
const checkStart = viewer.indexOf('data-testid="check-walls-dock"');
const defaultBranchMarker =
  ') : (\n            <div className="flex flex-wrap items-center justify-between gap-1.5 px-2 py-1.5">';
const checkEnd = viewer.indexOf(defaultBranchMarker, checkStart);
assert.ok(checkStart > 0 && checkEnd > checkStart, 'Check walls dock must be a distinct branch from the default dock');
const checkDock = viewer.slice(checkStart, checkEnd);

assert.match(checkDock, /data-testid="check-walls-summary"/, 'Check walls must show one summary block');
assert.match(checkDock, /wallSummary\.count/, 'Check walls must show the wall count');
assert.match(checkDock, /wallSummary\.netAreaM2/, 'Check walls must show net wall area');
assert.match(checkDock, /wallSummary\.undetailedCount/, 'Check walls must show the undetailed count');
assert.match(checkDock, /Click a wall to read it/, 'Check walls must explain the read-only check');
assert.match(checkDock, /Read-only/, 'Check walls must label the view read-only');
assert.match(checkDock, /Walls \{showWalls \? 'on' : 'off'\}/, 'Check walls must keep Walls on/off');
assert.match(checkDock, /All walls/, 'Check walls must keep the All walls filter');
assert.match(checkDock, /Needs detail/, 'Check walls must keep the Needs detail filter');
assert.match(checkDock, />\s*Done\s*</, 'Check walls must offer one clear way back to the roof view');

for (const forbidden of [
  'setLightingMode',
  'setShadingMode',
  'setWeatheringMode',
  'setProfileKey',
  'setSwatchId',
  'setEnvMode',
  'setShowSheetSeams',
  'setIsAutoRotating',
  'COLORSTEEL_SWATCHES',
  'Studio'
]) {
  assert.equal(
    checkDock.includes(forbidden),
    false,
    `Check walls dock must not show studio or edit control ${forbidden}`
  );
}

// One readable wall badge with code, size, net area, profile, and colour.
const badgeStart = viewer.indexOf('!portalMode && badgeWallFacet && (() => {');
const badgeEnd = viewer.indexOf('})()}', badgeStart);
assert.ok(badgeStart > 0 && badgeEnd > badgeStart, 'Wall check must render one click badge');
const badgeBlock = viewer.slice(badgeStart, badgeEnd);
assert.match(badgeBlock, /data-testid="wall-check-badge"/, 'Wall badge must use the check badge element');
assert.match(badgeBlock, /badgeWallFacet\.code/, 'Wall badge must show the wall code');
assert.match(badgeBlock, /badgeWallFacet\.lengthM/, 'Wall badge must show wall length');
assert.match(badgeBlock, /badgeWallFacet\.heightM/, 'Wall badge must show wall height');
assert.match(badgeBlock, /metrics\.netCladdingAreaM2/, 'Wall badge must show net cladding area');
assert.match(badgeBlock, /resolveWallProfileForFacet/, 'Wall badge must read the shared wall profile path');
assert.match(badgeBlock, /wallProfile\?\.name/, 'Wall badge must show the profile name');
assert.match(badgeBlock, /wallProfile\?\.colourName/, 'Wall badge must show the profile colour name');
assert.match(badgeBlock, /wallProfile\?\.colourHex/, 'Wall badge swatch must use the profile colour');

// Check mode hides the roof title, plane/flashing/conflict badges, and only selects walls.
assert.match(viewer, /\{!wallCheckMode && \(\s*<div className="inline-flex flex-col/, 'Check walls must hide the roof identity badge');
assert.match(viewer, /!portalMode && !wallCheckMode && badgePlane/, 'Check walls must hide the plane badge');
assert.match(viewer, /if \(wallCheckModeRef\.current\) \{\s*renderer\.domElement\.style\.cursor = hit\.wallFacetId \? 'pointer' : 'grab'/, 'Check walls pointer must only target walls');
assert.match(viewer, /if \(wallCheckModeRef\.current\) \{\s*if \(hit\.wallFacetId\) onSelectWallFacetRef\.current\?\.\(hit\.wallFacetId\);\s*return;/, 'Check walls click must only select a wall facet');

console.log('phase2bMeasure3d: ok');
