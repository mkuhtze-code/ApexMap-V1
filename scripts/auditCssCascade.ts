import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT, hashFrozenProposalCss } from './lib/frozenProposalCss';

const root = REPO_ROOT;
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const expectedImports = [
  'tailwindcss',
  './styles/fonts.css',
  './styles/tokens.css',
  './styles/base.css',
  './styles/shell.css',
  './styles/components.css',
  './styles/surfaces.css',
  './styles/proposal.css'
];

const indexCss = read('src/index.css');
const imports = Array.from(indexCss.matchAll(/@import\s+["']([^"']+)["'];?/g), (match) => match[1]);
assert.deepEqual(
  imports,
  expectedImports,
  'src/index.css must import Tailwind, fonts, token/base/shell/components/surfaces layers and proposal.css in that order'
);

const remainder = indexCss
  .replace(/@import\s+["'][^"']+["'];?/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .trim();
assert.equal(remainder, '', 'src/index.css must contain only the ordered imports; put rules in the layer files');

for (const rel of expectedImports.slice(1)) {
  assert.ok(existsSync(path.join(root, 'src', rel)), `Missing stylesheet src/${rel.replace('./', '')}`);
}

const tokens = read('src/styles/tokens.css');
const base = read('src/styles/base.css');
const shell = read('src/styles/shell.css');
const components = read('src/styles/components.css');
const surfaces = read('src/styles/surfaces.css');
const fonts = read('src/styles/fonts.css');
const proposal = read('src/styles/proposal.css');

const requiredExact: [string, string][] = [
  ['--shell-rail-width', '248px'],
  ['--shell-rail-collapsed-width', '68px'],
  ['--shell-dock-height', '76px'],
  ['--focus-ring-width', '2px'],
  ['--focus-ring-offset', '2px']
];
for (const [name, value] of requiredExact) {
  assert.match(
    tokens,
    new RegExp(`${escape(name)}\\s*:\\s*${escape(value)}\\s*;`),
    `tokens.css must define ${name}: ${value}`
  );
}

const requiredTokens = [
  '--motion-duration-hover',
  '--motion-duration-fast',
  '--motion-duration-base',
  '--motion-duration-pop',
  '--motion-duration-slow',
  '--motion-duration-pulse',
  '--motion-stagger-step',
  '--motion-ease-standard',
  '--motion-ease-settle',
  '--focus-ring-color',
  '--focus-ring-offset-color',
  '--safe-area-top',
  '--safe-area-bottom',
  '--safe-area-left',
  '--safe-area-right',
  '--z-base',
  '--z-sticky',
  '--z-nav',
  '--z-overlay',
  '--z-sheet',
  '--z-toast'
];
for (const name of requiredTokens) {
  assert.match(tokens, new RegExp(`${escape(name)}\\s*:`), `tokens.css must define ${name}`);
}

const forbiddenLegacy = [
  '--brand-primary',
  '--brand-primary-hover',
  '--brand-primary-muted',
  '--brand-navy',
  '--brand-steel',
  '--brand-accent',
  '--surface-page',
  '--surface-card',
  '--surface-subtle',
  '--border-subtle',
  '--border-strong',
  '--text-primary',
  '--text-muted',
  '--stage-enquiry',
  '--stage-quoting',
  '--stage-sent',
  '--stage-prestart',
  '--stage-onsite',
  '--stage-qa',
  '--stage-complete',
  '--bench-canvas',
  '--bench-chrome',
  '--bench-surface',
  '--bench-elevated',
  '--bench-input',
  '--bench-border',
  '--bench-border-subtle',
  '--bench-border-active',
  '--bench-text-primary',
  '--bench-text-secondary',
  '--bench-text-muted',
  '--color-brand'
];
for (const name of forbiddenLegacy) {
  assert.doesNotMatch(
    tokens,
    new RegExp(`^\\s*${escape(name)}\\s*:`, 'm'),
    `Legacy token ${name} must not return; use the one light token source`
  );
}
assert.match(
  shell,
  /\.app-page\s*\{[\s\S]*?max-width:\s*var\(--page-max-width\);/,
  'app-page must be the single page width rule backed by --page-max-width'
);

const allowedDefinitions = new Set(
  Array.from(tokens.matchAll(/(--[a-z0-9-]+)\s*:/g), (match) => match[1])
);
for (const [file, source] of [
  ['base.css', base],
  ['shell.css', shell],
  ['components.css', components]
] as const) {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const match of css.matchAll(/var\((--[a-z0-9-]+)/g)) {
    const name = match[1];
    if (name === '--stagger-index') continue;
    assert.ok(allowedDefinitions.has(name), `${file} references ${name}, which is not defined in tokens.css`);
  }
}

assert.match(tokens, /@theme\s*\{/, 'tokens.css must own the Tailwind @theme block');
assert.doesNotMatch(base + shell + components + surfaces, /@theme\s*\{/, '@theme must live only in tokens.css');
assert.match(fonts, /@font-face\s*\{/, 'fonts.css must define the self-hosted font faces');
assert.doesNotMatch(base + shell + components + surfaces, /@font-face\s*\{/, 'fonts.css must own @font-face');
assert.match(base, /@layer\s+base\s*\{/, 'base.css must own the base layer');
assert.match(shell, /\.safe-area\s*\{/, 'shell.css must own the safe-area helper');
assert.match(shell, /\.archtech-sidebar-shell\s*\{/, 'shell.css must own the app shell motion');
assert.match(shell, /@keyframes\s+archtechFlyoutIn\s*\{/, 'shell.css must own the shell flyout motion');
assert.match(components, /::-webkit-scrollbar\s*\{/, 'components.css must own the shared scrollbar');
assert.match(surfaces, /\.conflict-pulse\s*\{/, 'surfaces.css must own the conflict status motion');
assert.match(surfaces, /\.settle-flash\s*\{/, 'surfaces.css must own the settle motion');
assert.doesNotMatch(surfaces, /archtech-vision|bench-conflict|bench-settle|#[0-9a-fA-F]{3,8}\b/, 'surfaces.css must not keep unused dark Archtech vision or old bench rules');
assert.match(proposal, /\/\* A4 proposal document/, 'proposal.css must own the A4 proposal block');
assert.equal(imports.at(-1), './styles/proposal.css', 'proposal.css must be imported last');

for (const [file, source] of [
  ['base.css', base],
  ['shell.css', shell],
  ['components.css', components],
  ['surfaces.css', surfaces]
] as const) {
  assert.doesNotMatch(source, /\.proposal-|@media\s+print/, `${file} must not carry proposal/print rules`);
}

const expectedHash = read('scripts/fixtures/frozen-proposal-css.sha256').trim().split(/\s+/)[0];
assert.equal(hashFrozenProposalCss(root), expectedHash, 'proposal.css must match the frozen proposal hash');

console.log(
  `cssCascade: ok (${imports.length} imports; tokens, base, shell, components, surfaces, frozen proposal ${expectedHash.slice(0, 12)})`
);
