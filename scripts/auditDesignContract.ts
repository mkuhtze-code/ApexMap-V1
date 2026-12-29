import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import {
  REPO_ROOT,
  hashFrozenProposalCss,
  readFrozenProposalCss
} from './lib/frozenProposalCss';

const root = REPO_ROOT;
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

const hashFile = 'scripts/fixtures/frozen-proposal-css.sha256';
assert.ok(existsSync(path.join(root, hashFile)), `${hashFile} must exist`);
const expectedHash = read(hashFile).trim().split(/\s+/)[0];
const actualHash = hashFrozenProposalCss(root);
assert.equal(
  actualHash,
  expectedHash,
  'The frozen proposal/print CSS changed. Restore it unless the owner approved a print/proposal change.'
);
assert.ok(readFrozenProposalCss(root).length > 3_000, 'Frozen proposal CSS block is unexpectedly small');

const coreFiles = [
  'src/ui/primitives.tsx',
  'src/components/AppTopBar.tsx',
  'src/components/ToolRail.tsx',
  'src/components/JobRail.tsx',
  'src/components/JobBar.tsx',
  'src/components/JobShell.tsx',
  'src/components/JobFlowStrip.tsx',
  'src/components/ops/OpsField.tsx'
];

const forbidden = [
  {
    label: 'legacy palette class',
    pattern:
      /\b(?:bg|text|border|ring|from|via|to|divide|placeholder|outline|accent)-(?:slate|sky|cyan|orange|emerald|amber|yellow|green|red|blue|indigo|violet|purple|rose|pink|neutral|zinc|gray)-\d{2,3}\b/
  },
  { label: 'hard-coded dark hex background', pattern: /bg-\[#[0-9a-fA-F]{3,8}\]/ },
  { label: 'oversized surface radius', pattern: /\brounded-(?:2xl|3xl)\b/ },
  { label: 'text below the floor', pattern: /\btext-\[(?:8\.5|9|10)px\]/ },
  { label: 'broken light text class', pattern: /\btext-white-2\b|\bhover:text-white\b/ },
  { label: 'font weight 800 or heavier', pattern: /\bfont-(?:black|extrabold)\b/ },
  { label: 'backdrop blur utility', pattern: /\bbackdrop-blur(?:-\w+)?\b/ },
  { label: 'legacy BENCH token', pattern: /\bBENCH_[A-Z_]+\b/ },
  { label: 'legacy token alias', pattern: /var\(--(?:bench|brand|stage|surface|border|text|color-legacy)-[a-z0-9-]+\)/ },
  {
    label: 'raw hex colour utility',
    pattern: /\b(?:bg|text|border|ring|fill|stroke|from|via|to|divide|placeholder|outline|accent)-\[#[0-9a-fA-F]{3,8}\]/
  }
];

for (const file of coreFiles) {
  const source = read(file);
  for (const rule of forbidden) {
    assert.equal(rule.pattern.test(source), false, `${file} must not use ${rule.label}`);
  }
}

// Design locks across every UI file, not only the shell core.
const walk = (dir: string): string[] =>
  readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : walk(rel);
    return /\.(tsx?|css)$/.test(entry.name) && !entry.name.endsWith('.test.ts') ? [rel] : [];
  });
const uiFiles = walk('src');
const rawUiColourAllowed = new Set([
  'src/components/exactroofing/OffcutLayoutVisualizer.tsx',
  'src/components/longrun/OffcutPlannerHub.tsx',
  'src/components/longrun/CadAerialRoofPlan.tsx',
  'src/components/longrun/ApexMapSectionLayout.tsx',
  'src/components/planTriage/PlanMarkupTool.tsx',
  'src/planTriage/PlanTriageOverlayEditor.tsx',
  'src/planTriage/PlanTriageModal.tsx',
  'src/components/longrun/RoofMapOffcutVisualizer.tsx',
  'src/components/exactroofing/WallPlanWorkspace.tsx',
  'src/components/exactroofing/PlanScaleModals.tsx',
  'src/linzAerial/LinzAerialModal.tsx',
  'src/components/VariationsPanel.tsx',
  'src/components/ProjectDrivePanel.tsx',
  'src/components/QuoteBuilder.tsx',
  'src/components/ClientVariationPage.tsx',
  'src/components/SalesOrdersPanel.tsx',
  'src/components/ProposalPreview.tsx',
  'src/components/OfflineIndicator.tsx',
  'src/components/PWAInstallButton.tsx',
  'src/utils/purchaseOrders.ts'
]);
for (const file of uiFiles) {
  const source = read(file);
  assert.equal(
    /\bBENCH_[A-Z_]+\b|var\(--(?:bench|stage|brand|surface|border|text|color-legacy)-/.test(source),
    false,
    `${file} must not use legacy BENCH, brand, stage or old alias tokens`
  );
  if (!rawUiColourAllowed.has(file)) {
    assert.equal(
      /\b(?:bg|text|border|ring|fill|stroke|from|via|to|divide|placeholder|outline|accent)-\[#[0-9a-fA-F]{3,8}\]/.test(source),
      false,
      `${file} must use design tokens, not raw hex colour utilities`
    );
  }
}
// No stray page width or gutter: top-level screens use the single app-page rule.
const pageScreens = [
  'src/components/JobCostReportView.tsx',
  'src/components/SalesOrdersList.tsx',
  'src/components/AdminLearningPage.tsx',
  'src/components/SettingsPage.tsx',
  'src/components/LibraryHub.tsx',
  'src/components/AdminMcpKeysPage.tsx',
  'src/components/TeamPage.tsx',
  'src/components/AccountPage.tsx',
  'src/components/business/BusinessDashboard.tsx',
  'src/components/ClientVariationPage.tsx',
  'src/components/JobStatusBoard.tsx',
  'src/components/LeadPipeline.tsx',
  'src/components/ScheduleSiteHub.tsx',
  'src/components/TakeoffOrderStage.tsx',
  'src/components/ops/OpsField.tsx'
];
for (const file of pageScreens) {
  const source = read(file);
  assert.doesNotMatch(
    source,
    /className="mx-auto max-w-/,
    `${file} must use app-page for its page width and gutter, not a stray max-width/gutter wrapper`
  );
  assert.match(source, /app-page/, `${file} must use the shared app-page shell rule`);
}
// One top bar, one job bar, one stage row and one designer bar: no stacked duplicate bars.
assert.match(read('src/App.tsx'), /<AppTopBar/, 'App must own the single AppTopBar');
assert.doesNotMatch(read('src/components/AppTopBar.tsx'), /sticky|fixed inset-x-0|data-testid="app-topbar"[\s\S]*data-testid="app-topbar"/, 'AppTopBar must be one non-sticky header owned by the shell');
const jobShellSource = read('src/components/JobShell.tsx');
assert.equal((jobShellSource.match(/<JobBar\b/g) ?? []).length, 1, 'JobShell must render one JobBar');
assert.equal((jobShellSource.match(/data-testid="flashing-designer-bar"/g) ?? []).length, 0, 'JobShell must not stack a second bar above the designer');
const designerSource = read('src/components/FlashingDesigner.tsx');
assert.equal((designerSource.match(/data-testid="flashing-designer-bar"/g) ?? []).length, 1, 'Designer must render one compact designer bar');
assert.equal((designerSource.match(/data-testid="flashing-view-tabs"/g) ?? []).length, 1, 'Designer must render one view tab row');
// 44px lock: shell header controls must not shrink below 44 on desktop either.
const appTopBar = read('src/components/AppTopBar.tsx');
assert.doesNotMatch(appTopBar, /\bmd:h-9\b|\bmd:min-h-(?:0|8)\b|\bmd:min-w-(?:0|8)\b/, 'AppTopBar controls must stay at least 44px at every size');
assert.ok((appTopBar.match(/min-h-11|h-11/g) ?? []).length >= 4, 'AppTopBar controls must all carry a 44px minimum');
for (const file of ['src/components/FlashingDesigner.tsx', 'src/components/flashing/FieldLegListPanel.tsx', 'src/components/JobShell.tsx']) {
  assert.match(read(file), /min-h-11|min-h-\[44px\]/, `${file} must keep 44px touch targets`);
}

// AI surfaces: every one confirms, then offers direct Undo (no quote-version-only point).
const quoteBuilderAi = read('src/components/QuoteBuilder.tsx');
assert.match(quoteBuilderAi, /data-testid="ai-undo-bar"/, 'QuoteBuilder must render the direct AI undo bar');
assert.match(quoteBuilderAi, /handleUndoAiChange/, 'QuoteBuilder must apply direct undo');
assert.match(quoteBuilderAi, /applyAiQuoteUpdate/, 'QuoteBuilder must snapshot AI changes for undo');
const aiCopilot = read('src/components/exactroofing/ExactRoofingAiDrawer.tsx');
assert.match(aiCopilot, /Undo roof patch/, 'AI drawer must offer direct undo for roof patches');
assert.match(aiCopilot, /Undo scan change/, 'AI drawer must offer direct undo for scan applies');
assert.match(aiCopilot, /pendingScanApply/, 'AI drawer must confirm scan apply before changing the roof');
assert.match(read('src/components/exactroofing/ExactRoofingHub.tsx'), /onUndoAiChange=/ , 'ExactRoofingHub must wire direct AI undo');
for (const file of [
  'src/components/SmartTakeoffModal.tsx',
  'src/components/SmartProposalAIPolisherModal.tsx',
  'src/components/SmartComplianceAuditorDrawer.tsx'
]) {
  const source = read(file);
  assert.match(source, /Undo/i, `${file} must confirm and point to direct Undo in Quote`);
  assert.doesNotMatch(source, /quote[- ]version undo|cover[- ]letter undo/i, `${file} must not point only at quote-version or cover-letter undo`);
}
// Retired MobileSiteVisit must stay out of the screen registry.
assert.doesNotMatch(read('src/ui/__tests__/phase2Screens.test.ts'), /MobileSiteVisit/, 'Retired MobileSiteVisit must not return to the screen registry');
assert.equal(existsSync(path.join(root, 'src/components/MobileSiteVisit.tsx')), false, 'Retired MobileSiteVisit must stay deleted');

const primitives = read('src/ui/primitives.tsx');
for (const name of [
  'Button',
  'IconButton',
  'Card',
  'CardHeader',
  'PageHeader',
  'StatusChip',
  'Field',
  'Input',
  'Select',
  'Textarea',
  'Modal',
  'ModalFooter',
  'BottomSheet',
  'EmptyState',
  'ActionMenu',
  'SourceStamp',
  'CheckSummary'
]) {
  assert.match(primitives, new RegExp(`export (?:const|function) ${name}\\b`), `primitives must export ${name}`);
}
assert.match(primitives, /UI_FOCUS_RING/, 'shared controls must use the shared focus ring');

const tokens = read('src/ui/tokens.ts');
assert.doesNotMatch(tokens, /BENCH_|#[0-9a-fA-F]{3,8}\b/, 'tokens.ts must expose one light token source and no raw hex or BENCH leftovers');
const tokensCss = read('src/styles/tokens.css');
assert.doesNotMatch(tokensCss, /--(?:bench|brand|stage|surface-page|text-primary|border-subtle|color-legacy|color-brand)\b/, 'tokens.css must not keep legacy brand, stage, bench or old alias tokens');
assert.match(tokens, /#0369a1|bg-cobalt/, 'Apex action token must remain cobalt');
assert.match(tokens, /focus-visible:ring-2/, 'The shared focus ring must be a visible 2px ring');
assert.match(tokens, /focus-visible:ring-offset-2/, 'The shared focus ring must keep its offset');

const indexHtml = read('index.html');
assert.match(indexHtml, /<meta name="theme-color" content="#f5f2ec"/, 'PWA theme colour must be paper');
assert.match(
  indexHtml,
  /<meta name="apple-mobile-web-app-status-bar-style" content="default"/,
  'iOS status bar must stay light'
);
for (const manifest of [
  'public/manifest.webmanifest',
  'public/manifest-roofing.webmanifest',
  'public/manifest-site.webmanifest'
]) {
  const data = JSON.parse(read(manifest)) as { theme_color?: string; background_color?: string };
  assert.equal(data.theme_color, '#f5f2ec', `${manifest} theme_color must be paper`);
  assert.equal(data.background_color, '#f5f2ec', `${manifest} background_color must be paper`);
}

assert.ok(
  existsSync(path.join(root, 'tests/visual/fixtures/local-workspace.json')),
  'The fixed local visual fixture must exist'
);

console.log(
  `designContract: ok (${coreFiles.length} core files, frozen proposal ${actualHash.slice(0, 12)})`
);
