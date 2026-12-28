/**
 * Phase 6: one unit rule across the app.
 * A number and its unit are printed with one space, e.g. "14.00 m" and "22.5 °".
 * Product names, gauge codes ("0.55mm") and stored option values are data, not
 * measured output, so this test checks printed measurement output only.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { formatAngleDeg, formatAreaM2, formatLengthM } from '../measureFormat';

let failures = 0;
function check(ok: boolean, message: string) {
  if (!ok) {
    failures += 1;
    console.error('FAIL:', message);
  }
}

// 1. Shared formatters always print one space before the unit.
check(formatLengthM(14) === '14.00 m', `formatLengthM should print "14.00 m", got "${formatLengthM(14)}"`);
check(formatAreaM2(151.5) === '151.5 m²', `formatAreaM2 should print "151.5 m²", got "${formatAreaM2(151.5)}"`);
check(formatAngleDeg(22.5) === '22.5 °', `formatAngleDeg should print "22.5 °", got "${formatAngleDeg(22.5)}"`);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (entry === '__tests__' || entry === 'node_modules' || entry === 'data' || entry === 'types') continue;
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(entry)) out.push(p);
  }
  return out;
}

const files = walk('src');
const unit = '(?:mm|m²|m³|lm|m|°)';

for (const file of files) {
  // Product PDFs and the vector-PDF reader parser hold frozen layouts and parser regexes.
  // Frozen quote descriptions and PDF layouts keep their stored strings (data/version limit).
  if (/Pdf\.ts$/.test(file) || /readVectorPdf\.ts$/.test(file) || /exactRoofingBomBridge\.ts$/.test(file) || /dashboardReport\.ts$/.test(file) || /cutPack\.ts$/.test(file)) continue;
  const lines = readFileSync(file, 'utf8').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const line = raw.trim();
    if (line.startsWith('//') || line.startsWith('*') || line.startsWith('/*')) continue;
    // 2. Any printed value (template or JSX expression) must put a space before its unit.
    const tightExpr = new RegExp(`\\}${unit}(?![A-Za-z0-9])`, 'g');
    const tight = raw.match(tightExpr);
    check(!tight, `${file}:${i + 1} prints a value and unit with no space: ${tight?.join(', ')}`);

    // 3. Static measurement labels in rendered TSX text/attributes: "14m", "22.5°", "3m²".
    if (file.endsWith('.tsx') && !/class(Name)?=|\/\/|\/\*|title="Grid/.test(raw)) {
      const literal = /(?<![A-Za-z0-9$\s])\d+(?:\.\d+)?(?:m²|m³|lm|°|m)(?![A-Za-z0-9])/g;
      const hits = raw.match(literal);
      check(!hits, `${file}:${i + 1} prints a static number and unit with no space: ${hits?.join(', ')}`);
    }
  }
}

if (failures > 0) {
  console.error(`\n${failures} unit spacing failure(s).`);
  process.exit(1);
}
console.log(`Unit spacing rule passed across ${files.length} source files.`);
