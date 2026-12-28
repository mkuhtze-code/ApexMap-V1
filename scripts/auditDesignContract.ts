import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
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
  { label: 'legacy BENCH token', pattern: /\bBENCH_[A-Z_]+\b/ }
];

for (const file of coreFiles) {
  const source = read(file);
  for (const rule of forbidden) {
    assert.equal(rule.pattern.test(source), false, `${file} must not use ${rule.label}`);
  }
}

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
