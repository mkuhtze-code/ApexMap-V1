import assert from 'node:assert/strict';
import { generateCuttingLayout } from '../exactRoofingEngine';
import { getMultiLevelPreset } from '../roofPipeline';
import { buildRoofOffcutLayout } from '../offcutPlan/roofAdapter';
import { DEFAULT_OFFCUT_CONFIG, normalizeOffcutConfig } from '../offcutPlan/config';
import type { OffcutConfig } from '../../types/offcutPlan';
import type { SheetOrderMode, SheetSpec } from '../../types/exactRoofing';

console.log('--- Offcut install sequence and hip chain regression tests ---');

const SPEC: SheetSpec = { coverWidth: 0.762, maxLength: 6.0, endLap: 0.15, overhang: 0.05 };
const CONFIG = normalizeOffcutConfig(DEFAULT_OFFCUT_CONFIG) as OffcutConfig;

// Four-face hip roof like the owner's job. Name faces in install order:
// 2A first, then 1D, then 4C, then 3B.
const preset = getMultiLevelPreset('rectangle_14x10', 22.5);
const probe = generateCuttingLayout(preset.planes, SPEC, { sheetOrderMode: 'practical' });
const installOrderIds = [...probe.sections]
  .sort((a, b) => (a.sequenceIndex ?? 0) - (b.sequenceIndex ?? 0))
  .map((s) => s.planeId);
const CODES = ['2A', '1D', '4C', '3B'];
assert.equal(installOrderIds.length, 4, 'Hip roof must have four faces');
const planes = preset.planes.map((p) => ({
  ...p,
  code: CODES[installOrderIds.indexOf(p.id)] ?? p.code
}));

for (const mode of ['practical', 'optimized'] as SheetOrderMode[]) {
  const oldLayout = generateCuttingLayout(planes, SPEC, { sheetOrderMode: mode });
  const engineLayout = buildRoofOffcutLayout(oldLayout, planes, SPEC, {
    sheetOrderMode: mode,
    config: CONFIG
  });
  const plan = engineLayout.offcutPlan!;
  assert.equal(plan.mode, 'engine', `${mode}: engine plan must be active`);
  assert.ok(
    engineLayout.parents.length <= oldLayout.parents.length,
    `${mode}: engine must not use more sheets than the old layout`
  );

  const seq = plan.installSequence || [];
  assert.deepEqual(
    seq.map((s) => s.faceCode),
    ['2A', '1D', '4C', '3B'],
    `${mode}: install sequence must start on 2A then 1D then 4C then 3B`
  );
  assert.equal(plan.startFaceCode, '2A', `${mode}: start face must be 2A`);
  assert.notEqual(seq[0].layDirection, seq[1].layDirection, `${mode}: lay direction must turn at the hip`);

  const links = plan.chainLinks || [];
  const to13 = links.find(
    (l) =>
      l.sourceFaceCode === '2A' &&
      l.targetFaceCode === '1D' &&
      l.sourceHipRole === 'exit' &&
      l.targetHipRole === 'entry'
  );
  const to4C = links.find(
    (l) =>
      l.sourceFaceCode === '1D' &&
      l.targetFaceCode === '4C' &&
      l.sourceHipRole === 'exit' &&
      l.targetHipRole === 'entry'
  );
  assert.ok(to13, `${mode}: 2A hip offcut must carry to 1D opposite hip`);
  assert.ok(to4C, `${mode}: 1D hip offcut must carry to 4C opposite hip`);
  assert.ok((to13?.pieceCount || 0) >= 1, `${mode}: 2A -> 1D chain must carry pieces`);
  assert.ok((to4C?.pieceCount || 0) >= 1, `${mode}: 1D -> 4C chain must carry pieces`);
  assert.match(to13!.label, /^2A hip offcut → 1D opposite hip/, `${mode}: plain chain label`);

  for (const link of [to13!, to4C!]) {
    assert.equal(link.reusedCount, link.pieceCount, `${mode}: chain pieces must be reused offcuts`);
    for (const piece of link.pieces) {
      const drawing = plan.sheets
        .flatMap((s) => s.pieces)
        .find(
          (pc) =>
            pc.faceId === link.targetFaceId &&
            pc.colIndex === piece.targetColumn &&
            pc.fromOffcut &&
            pc.chainLabel === link.label
        );
      assert.ok(
        drawing,
        `${mode}: ${link.label} col ${piece.targetColumn} must be a marked reused offcut on the sheet drawing`
      );
      // The offcut record for this carry must be reused, not scrap.
      const record = plan.offcuts.find(
        (o) =>
          o.outcome === 'reused' &&
          o.chainLabel === link.label &&
          o.usedOnFaceId === link.targetFaceId &&
          o.usedOnColIndex === piece.targetColumn
      );
      assert.ok(
        record,
        `${mode}: ${link.label} col ${piece.targetColumn} must be recorded as reused, not scrapped`
      );
    }
  }

  // Matching mark sits on both the cut piece and the offcut on the same sheet.
  const markedSheet = plan.sheets.find((s) =>
    s.pieces.some((pc) => pc.chainLabel === to13!.label && pc.fromOffcut)
  );
  assert.ok(
    markedSheet &&
      markedSheet.pieces.filter((pc) => pc.chainLabel === to13!.label).length >= 2,
    `${mode}: matching chain marks must sit on both pieces on the sheet drawing`
  );

  console.log(
    `  ${mode}: ${plan.sheetsUsed} sheets (old ${oldLayout.parents.length}); 2A→1D ${to13!.pieceCount} pcs, 1D→4C ${to4C!.pieceCount} pcs`
  );
}

console.log('✓ hip offcuts follow install sequence 2A → 1D → 4C and are reused, not scrapped');
