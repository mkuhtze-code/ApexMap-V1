import assert from 'node:assert';
import { mkdirSync, writeFileSync } from 'node:fs';
import { INITIAL_PRICING_CATALOGUE } from '../../data/pricingCatalogue';
import { SUPER_SEAM_38_KIT } from '../../data/systemKits';
import type { KitResolution, RoofFacts } from '../../types/systemKit';
import { resolveSystemKit } from '../systemKitResolver';

console.log('--- System Kit: Super Seam 38mm ---');

const GST_RATE = 0.15;

const hipRoof: RoofFacts = {
  roofAreaM2: 180,
  pitchDeg: 20,
  ridgeLm: 12,
  hipLm: 24,
  valleyLm: 0,
  bargeLm: 0,
  eaveLm: 42,
  abutmentLm: 0,
  penetrationCount: 2,
  outletCount: 4,
  storeys: 1,
};

const monoRoof: RoofFacts = {
  roofAreaM2: 96,
  pitchDeg: 6,
  ridgeLm: 0,
  hipLm: 0,
  valleyLm: 0,
  bargeLm: 10,
  eaveLm: 12,
  abutmentLm: 8,
  penetrationCount: 1,
  outletCount: 2,
  storeys: 1,
};

const valleyRoof: RoofFacts = {
  roofAreaM2: 260,
  pitchDeg: 25,
  ridgeLm: 18,
  hipLm: 0,
  valleyLm: 14,
  bargeLm: 12,
  eaveLm: 40,
  abutmentLm: 10,
  penetrationCount: 3,
  outletCount: 5,
  storeys: 2,
};

const labourRule = INITIAL_PRICING_CATALOGUE.labourMatrixRules.find(
  (rule) =>
    rule.profile === SUPER_SEAM_38_KIT.profile && rule.application === 'Roofing'
);
assert.ok(labourRule, 'The Super Seam 38 kit needs a Roofing labour matrix rule');

const flashingRate = INITIAL_PRICING_CATALOGUE.priceBook.find(
  (item) => item.itemCode === 'LBR-FL-SEAM'
)?.sellPriceNZD;
assert.ok(flashingRate, 'The flashing labour rate must exist');

const steepRoof: RoofFacts = { ...hipRoof, pitchDeg: 32, storeys: 2 };
const steep = resolveSystemKit(SUPER_SEAM_38_KIT, steepRoof);

function money(value: number): string {
  const fixed = value.toFixed(2);
  const [whole, cents] = fixed.split('.');
  return `$${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${cents}`;
}

function clip(text: string, width: number): string {
  return text.length <= width ? text : `${text.slice(0, width - 1)}…`;
}

function factsLine(facts: RoofFacts): string {
  return [
    `${facts.roofAreaM2} m²`,
    `${facts.pitchDeg}°`,
    `ridge ${facts.ridgeLm ?? '?'} lm`,
    `hip ${facts.hipLm ?? '?'} lm`,
    `valley ${facts.valleyLm ?? '?'} lm`,
    `barge ${facts.bargeLm ?? '?'} lm`,
    `eave ${facts.eaveLm ?? '?'} lm`,
    `abutment ${facts.abutmentLm ?? '?'} lm`,
    `penetrations ${facts.penetrationCount ?? '?'}`,
    `outlets ${facts.outletCount ?? '?'}`,
    `${facts.storeys} ${facts.storeys === 1 ? 'storey' : 'storeys'}`,
  ].join(' · ');
}

function billFor(title: string, facts: RoofFacts, resolution: KitResolution): string {
  const out: string[] = [];
  const rule = '='.repeat(96);

  out.push(rule);
  out.push(` SYSTEM KIT BILL — ${title}`);
  out.push(` ${resolution.kitName} · kit ${resolution.kitVersion} · rules ${resolution.rulesVersion}`);
  out.push(` Facts: ${factsLine(facts)}`);
  out.push(rule);
  out.push(
    `${'RULE'.padEnd(9)}${'DESCRIPTION'.padEnd(46)}${'QTY'.padStart(8)}  ` +
    `${'UNIT'.padEnd(17)}${'RATE'.padStart(10)}${'TOTAL'.padStart(13)}`
  );
  out.push(' * = assumption, listed below');

  for (const line of resolution.lines) {
    const mark = line.basis.kind === 'assumption' ? '*' : ' ';
    out.push(
      `${(line.ruleId + mark).padEnd(9)}${clip(line.description, 45).padEnd(46)}` +
      `${line.quantity.toFixed(2).padStart(8)}  ` +
      `${clip(line.unit, 16).padEnd(17)}` +
      `${money(line.rateNZD).padStart(10)}${money(line.totalNZD).padStart(13)}`
    );
    out.push(
      `${''.padEnd(9)}↳ ${line.driver} = ${line.driverQty} · ${line.formula} · ${line.itemCode}`
    );
  }

  out.push('');
  out.push(' ASSUMPTIONS TO CONFIRM (marked * above):');
  if (resolution.assumptions.length === 0) {
    out.push('   none');
  } else {
    for (const assumption of resolution.assumptions) {
      out.push(
        `   ${assumption.ruleId.padEnd(9)}${clip(assumption.description, 45)} — ${assumption.note}`
      );
    }
  }

  out.push('');
  out.push(' NOT FIRED (conditions were checked, so nothing is silently missing):');
  if (resolution.skippedLines.length === 0) {
    out.push('   none');
  } else {
    for (const skipped of resolution.skippedLines) {
      out.push(`   ${skipped.ruleId.padEnd(9)}${clip(skipped.description, 45)} — ${skipped.reason}`);
    }
  }

  out.push('');
  out.push(' NEEDS YOUR INPUT:');
  if (resolution.questions.length === 0) {
    out.push('   none — every fact this kit needs was given');
  } else {
    for (const question of resolution.questions) {
      out.push(`   ${question.message}`);
    }
  }

  out.push('');
  out.push(' STOP / CHECK:');
  if (resolution.exceptions.length === 0) {
    out.push('   none');
  } else {
    for (const exception of resolution.exceptions) {
      out.push(`   [${exception.severity}] ${exception.ruleId}: ${exception.message}`);
    }
  }

  out.push('');
  for (const [section, value] of Object.entries(resolution.subtotalsBySection)) {
    out.push(`   ${section.padEnd(30)}${money(value).padStart(14)}`);
  }
  const gst = Math.round(resolution.subtotalNZD * GST_RATE * 100) / 100;
  out.push(`   ${'-'.repeat(44)}`);
  out.push(`   ${'Subtotal ex GST'.padEnd(30)}${money(resolution.subtotalNZD).padStart(14)}`);
  out.push(`   ${'GST 15%'.padEnd(30)}${money(gst).padStart(14)}`);
  out.push(`   ${'Total inc GST'.padEnd(30)}${money(resolution.subtotalNZD + gst).padStart(14)}`);
  out.push('');

  return out.join('\n');
}

function labourLine(resolution: KitResolution) {
  const line = resolution.lines.find((entry) => entry.ruleId === 'SS38-22');
  assert.ok(line, 'The tray installation labour line must be present');
  return line;
}

function flashingLabour(resolution: KitResolution) {
  const line = resolution.lines.find((entry) => entry.ruleId === 'SS38-23');
  assert.ok(line, 'The flashing labour line must be present');
  return line;
}

const hip = resolveSystemKit(SUPER_SEAM_38_KIT, hipRoof);
const mono = resolveSystemKit(SUPER_SEAM_38_KIT, monoRoof);
const valley = resolveSystemKit(SUPER_SEAM_38_KIT, valleyRoof);

const steepTrayLabour = labourLine(steep);
const steepFlashingLabour = flashingLabour(steep);
const steepRow =
  ` STEEP, TWO-STOREY CHECK — same hip roof at ${steepRoof.pitchDeg}°, ${steepRoof.storeys} storeys` +
  `\n   Tray labour ${money(labourRule.baseRatePerM2)}/m² × ` +
  `${labourRule.pitchFactors.steepPitch26to35} pitch × ` +
  `${labourRule.accessFactors.twoStorey} access = ${money(steepTrayLabour.rateNZD)}/m²` +
  ` · ${steepRoof.roofAreaM2} m² → ${money(steepTrayLabour.totalNZD)}` +
  `\n   Flashing labour ${money(flashingRate)}/lm × ` +
  `${labourRule.pitchFactors.steepPitch26to35} pitch × ` +
  `${labourRule.accessFactors.twoStorey} access = ${money(steepFlashingLabour.rateNZD)}/lm` +
  ` · ${steepFlashingLabour.driverQty} lm → ${money(steepFlashingLabour.totalNZD)}`;

const multiplierHeader = [
  'LABOUR MULTIPLIERS',
  ` Base rate from the price book: ${money(labourRule.baseRatePerM2)}/m²`,
  ` Pitch: 3-10° ×${labourRule.pitchFactors.lowPitch3to10} · ` +
    `11-25° ×${labourRule.pitchFactors.standardPitch11to25} · ` +
    `26-35° ×${labourRule.pitchFactors.steepPitch26to35} · ` +
    `over 35° ×${labourRule.pitchFactors.extremePitchOver35}`,
  ` Access: 1 storey ×${labourRule.accessFactors.singleStorey} · ` +
    `2 storeys ×${labourRule.accessFactors.twoStorey} · ` +
    `3+ storeys ×${labourRule.accessFactors.threeStoreyOrCliff}`,
  '',
  steepRow,
  '',
].join('\n');

const bill = [
  'SYSTEM KIT BILLS',
  `Kit: ${SUPER_SEAM_38_KIT.name} (${SUPER_SEAM_38_KIT.id} v${SUPER_SEAM_38_KIT.version})`,
  `Rules version: ${SUPER_SEAM_38_KIT.rulesVersion}`,
  '',
  multiplierHeader,
  billFor('Simple hip roof', hipRoof, hip),
  billFor('Mono-pitch roof', monoRoof, mono),
  billFor('Roof with valleys', valleyRoof, valley),
].join('\n');

console.log(bill);
mkdirSync('docs', { recursive: true });
writeFileSync('docs/system-kit-bill.txt', bill, 'utf8');
console.log('Bill written to docs/system-kit-bill.txt');

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

// Every rule id is unique and every line states its basis.
assert.strictEqual(
  new Set(SUPER_SEAM_38_KIT.lines.map((line) => line.id)).size,
  SUPER_SEAM_38_KIT.lines.length,
  'Rule ids must be unique'
);
for (const line of SUPER_SEAM_38_KIT.lines) {
  assert.ok(line.basis, `${line.id} must state a basis`);
}

// Simple hip: hip cap fires, barge and valley do not.
assert.strictEqual(hip.questions.length, 0, 'Hip roof must need no more facts');
assert.strictEqual(hip.exceptions.length, 0, 'Hip roof must raise no exceptions');
const hipIds = new Set(hip.lines.map((line) => line.ruleId));
assert.ok(hipIds.has('SS38-09'), 'Hip capping must fire on a hip roof');
assert.ok(!hipIds.has('SS38-13'), 'Valley gutter must not fire when valley = 0');
assert.ok(!hipIds.has('SS38-10'), 'Barge must not fire when barge = 0');
assert.ok(
  hip.skippedLines.some((line) => line.ruleId === 'SS38-13'),
  'The valley line must be shown as not fired, not dropped'
);

// Mono-pitch: barge and abutment fire, ridge, hip and valley do not.
const monoIds = new Set(mono.lines.map((line) => line.ruleId));
assert.ok(monoIds.has('SS38-10'), 'Barge must fire on a mono-pitch');
assert.ok(monoIds.has('SS38-12'), 'Apron must fire when the roof meets a wall');
assert.ok(!monoIds.has('SS38-08'), 'Ridge cap must not fire when ridge = 0');
assert.ok(!monoIds.has('SS38-09'), 'Hip cap must not fire when hip = 0');
assert.ok(!monoIds.has('SS38-13'), 'Valley gutter must not fire when valley = 0');
assert.ok(monoIds.has('SS38-04'), 'Breather underlay fires at 6°');
assert.ok(!monoIds.has('SS38-05'), 'Low-pitch membrane must not fire at 6°');

// Roof with valleys: valley line fires with the measured length.
const valleyIds = new Set(valley.lines.map((line) => line.ruleId));
assert.ok(valleyIds.has('SS38-13'), 'Valley gutter must fire when valley > 0');
const valleyLine = valley.lines.find((line) => line.ruleId === 'SS38-13');
assert.ok(valleyLine, 'Valley line must be present');
assert.strictEqual(valleyLine.driverQty, 14, 'Valley length must come from the facts');

// Two storeys give two 3m downpipe lengths per outlet (5 outlets = 10 lengths).
const downpipeLine = valley.lines.find((line) => line.ruleId === 'SS38-19');
assert.ok(downpipeLine, 'Downpipe line must be present');
assert.strictEqual(downpipeLine.quantity, 10, 'Downpipes must follow outlets × storeys');

// Labour multipliers: standard pitch, low pitch, two storeys, steep two storeys.
assert.strictEqual(labourLine(hip).rateNZD, 46.2, '20° single storey labour must be 44 × 1.05');
assert.strictEqual(labourLine(mono).rateNZD, 44, '6° single storey labour must stay at the base rate');
assert.strictEqual(labourLine(valley).rateNZD, 53.13, '25° two storey labour must be 44 × 1.05 × 1.15');
assert.strictEqual(labourLine(steep).rateNZD, 63.25, '32° two storey labour must be 44 × 1.25 × 1.15');
assert.strictEqual(labourLine(steep).totalNZD, 11385, 'Steep two-storey labour total must be 180 × 63.25');
assert.strictEqual(labourLine(hip).totalNZD, 8316, 'Hip labour total must be 180 × 46.20');
assert.strictEqual(labourLine(valley).totalNZD, 13813.8, 'Valley labour total must be 260 × 53.13');

// Flashing labour uses the same pitch and access factors.
assert.strictEqual(
  flashingLabour(hip).rateNZD,
  23.1,
  '20° single storey flashing labour must be 22 × 1.05'
);
assert.strictEqual(
  flashingLabour(mono).rateNZD,
  22,
  '6° single storey flashing labour must stay at the base rate'
);
assert.strictEqual(
  flashingLabour(valley).rateNZD,
  26.57,
  '25° two storey flashing labour must be 22 × 1.05 × 1.15'
);
assert.strictEqual(flashingLabour(hip).totalNZD, 1801.8, 'Hip flashing labour must be 78 × 23.10');
assert.strictEqual(
  flashingLabour(valley).totalNZD,
  2497.58,
  'Valley flashing labour must be 94 × 26.57'
);
assert.strictEqual(
  flashingLabour(steep).rateNZD,
  31.63,
  '32° two storey flashing labour must be 22 × 1.25 × 1.15'
);
assert.strictEqual(
  flashingLabour(steep).totalNZD,
  2467.14,
  'Steep flashing labour must be 78 × 31.63'
);

// Every assumption is flagged with a clear note. Pack and fixed lines are not flagged.
assert.ok(hip.assumptions.length > 0, 'Assumptions must be flagged');
for (const assumption of hip.assumptions) {
  assert.ok(assumption.note.length > 10, `${assumption.ruleId} needs a clear assumption note`);
}
assert.ok(
  hip.assumptions.some((assumption) => assumption.ruleId === 'SS38-02'),
  'Clip spacing must be flagged as an assumption'
);
assert.ok(
  !hip.assumptions.some((assumption) => assumption.ruleId === 'SS38-17'),
  'Butyl tape is pack-derived, not an assumption'
);

// Determinism: same facts and same kit give the same bill.
assert.deepStrictEqual(
  resolveSystemKit(SUPER_SEAM_38_KIT, hipRoof),
  hip,
  'The same facts must always give the same bill'
);

// Every fired line is priced and traceable.
for (const resolution of [hip, mono, valley]) {
  for (const line of resolution.lines) {
    assert.ok(line.totalNZD > 0, `${line.ruleId} must have a positive total`);
    assert.ok(line.formula.length > 0, `${line.ruleId} must show its formula`);
  }
  const lineSum = Math.round(
    resolution.lines.reduce((sum, line) => sum + line.totalNZD, 0) * 100
  ) / 100;
  assert.strictEqual(resolution.subtotalNZD, lineSum, 'Subtotal must equal the sum of the lines');
  assert.ok(resolution.subtotalNZD > 0, 'Subtotal must be positive');
}

// A missing fact becomes a question, not a guess.
const missingRidge = resolveSystemKit(SUPER_SEAM_38_KIT, {
  ...hipRoof,
  ridgeLm: undefined,
});
assert.ok(
  missingRidge.questions.some((question) => question.fact === 'ridgeLm'),
  'A missing ridge length must become a question'
);
assert.ok(
  !missingRidge.lines.some((line) => line.ruleId === 'SS38-08'),
  'No ridge line may be priced without a ridge length'
);

// A low pitch stops the quote and swaps the underlay.
const lowPitch = resolveSystemKit(SUPER_SEAM_38_KIT, { ...hipRoof, pitchDeg: 2 });
assert.ok(
  lowPitch.exceptions.some(
    (exception) => exception.ruleId === 'KIT-PITCH' && exception.severity === 'stop'
  ),
  'A pitch below 3° must stop the quote'
);
const lowPitchIds = new Set(lowPitch.lines.map((line) => line.ruleId));
assert.ok(lowPitchIds.has('SS38-05'), 'Low pitch must use the self-adhesive membrane');
assert.ok(!lowPitchIds.has('SS38-04'), 'Low pitch must not use the breather underlay');

// No line may fail to find an item code in any test roof.
for (const resolution of [hip, mono, valley, steep, lowPitch]) {
  assert.ok(
    !resolution.exceptions.some((exception) => exception.ruleId.startsWith('SS38-')),
    'Every kit line must find its item code'
  );
}

// Multipliers must climb with pitch and storeys.
assert.ok(
  labourLine(steep).rateNZD > labourLine(valley).rateNZD &&
    labourLine(valley).rateNZD > labourLine(hip).rateNZD &&
    labourLine(hip).rateNZD > labourLine(mono).rateNZD,
  'Labour rate must rise with pitch and storeys'
);

console.log('All system kit checks passed.');
