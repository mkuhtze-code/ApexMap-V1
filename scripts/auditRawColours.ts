import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from './lib/frozenProposalCss';

const root = REPO_ROOT;
const auditedFiles = [
  'src/index.css',
  'src/styles/base.css',
  'src/styles/shell.css',
  'src/styles/components.css',
  'src/styles/surfaces.css'
];

const rules = [
  { label: 'hex colour', pattern: /#[0-9a-fA-F]{3,8}\b/g },
  { label: 'rgb/hsl colour', pattern: /\b(?:rgba?|hsla?)\(/gi },
  {
    label: 'named colour',
    pattern:
      /(?:^|[:\s,(])(?:white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|maroon|navy|teal|aqua|fuchsia|lime|olive)(?=\s*[;,)\s])/gi
  }
];

for (const rel of auditedFiles) {
  const source = readFileSync(path.join(root, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const rule of rules) {
    const hits = Array.from(source.matchAll(rule.pattern), (match) => match[0].trim());
    assert.equal(
      hits.length,
      0,
      `${rel} must use tokens, not raw ${rule.label}: ${hits.slice(0, 5).join(', ')}`
    );
  }
}

console.log(
  `rawColours: ok (${auditedFiles.length} CSS files use tokens only; raw colour values live only in tokens.css and frozen proposal.css)`
);
