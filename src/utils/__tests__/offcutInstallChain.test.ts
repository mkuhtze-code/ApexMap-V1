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

// Four-face hip roof like the owner's job. Codes stay fixed to the same
// physical faces: 1D South 14m, 4C East 10m, 3B North 14m, 2A West 10m.
const preset = getMultiLevelPreset('rectangle_14x10', 22.5);
const OWNER_CODES_BY_PLANE_INDEX = ['1D', '4C', '3B', '2A'];
const planes = preset.planes.map((p, i) => ({
  ...p,
  code: OWNER_CODES_BY_PLANE_INDEX[i] ?? p.code
}));
assert.equal(planes.length, 4, 'Hip roof must have four faces');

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
    ['1D', '4C', '3B', '2A'],
    `${mode}: install sequence must start on longest face 1D (14m) then 4C, 3B, 2A`
  );
  assert.equal(plan.startFaceCode, '1D', `${mode}: longest face 1D must be first`);
  assert.equal(
    oldLayout.sections.find((s) => s.sequenceIndex === 1)?.eaveWidthM,
    14,
    `${mode}: start face must be the 14m face`
  );
  assert.ok(
    seq.every((s) => s.layDirection === 'LTR'),
    `${mode}: every face must lay one way (LTR), with no parity flip`
  );

  const links = plan.chainLinks || [];
  const to4C = links.find(
    (l) =>
      l.sourceFaceCode === '1D' &&
      l.targetFaceCode === '4C' &&
      l.sourceHipRole === 'exit' &&
      l.targetHipRole === 'entry'
  );
  const to3B = links.find(
    (l) =>
      l.sourceFaceCode === '4C' &&
      l.targetFaceCode === '3B' &&
      l.sourceHipRole === 'exit' &&
      l.targetHipRole === 'entry'
  );
  assert.ok(to4C, `${mode}: 1D hip offcut must carry to 4C opposite hip`);
  assert.ok(to3B, `${mode}: 4C hip offcut must carry to 3B opposite hip`);
  assert.ok((to4C?.pieceCount || 0) >= 1, `${mode}: 1D -> 4C chain must carry pieces`);
  assert.ok((to3B?.pieceCount || 0) >= 1, `${mode}: 4C -> 3B chain must carry pieces`);
  assert.match(to4C!.label, /^1D hip offcut → 4C opposite hip/, `${mode}: plain chain label`);

  for (const link of [to4C!, to3B!]) {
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
    s.pieces.some((pc) => pc.chainLabel === to4C!.label && pc.fromOffcut)
  );
  assert.ok(
    markedSheet &&
      markedSheet.pieces.filter((pc) => pc.chainLabel === to4C!.label).length >= 2,
    `${mode}: matching chain marks must sit on both pieces on the sheet drawing`
  );

  console.log(
    `  ${mode}: ${plan.sheetsUsed} sheets (old ${oldLayout.parents.length}); 1D→4C ${to4C!.pieceCount} pcs, 4C→3B ${to3B!.pieceCount} pcs`
  );
}

console.log('✓ hip offcuts follow install sequence 1D → 4C → 3B → 2A, start longest face, lay one way, and reuse offcuts');
