import assert from 'node:assert/strict';
import { generateCuttingLayout } from '../exactRoofingEngine';
import { getMultiLevelPreset } from '../roofPipeline';
import { buildRoofOffcutLayout } from '../offcutPlan/roofAdapter';
import { DEFAULT_OFFCUT_CONFIG, normalizeOffcutConfig } from '../offcutPlan/config';
import type { OffcutConfig } from '../../types/offcutPlan';
import type { SheetOrderMode, SheetSpec } from '../../types/exactRoofing';
import { MATAKANA_SITE_OVERRIDE } from '../../data/initialData';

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

// Chain links only join forward consecutive faces in lay order. The wrap pair
// (last face back to first face) is same-day reuse, not a chain link.
for (const mode of ['practical', 'optimized'] as SheetOrderMode[]) {
  const oldLayout = generateCuttingLayout(planes, SPEC, { sheetOrderMode: mode });
  const engineLayout = buildRoofOffcutLayout(oldLayout, planes, SPEC, {
    sheetOrderMode: mode,
    config: CONFIG
  });
  const plan = engineLayout.offcutPlan!;
  const seq = plan.installSequence || [];
  const seqByCode = new Map(seq.map((s) => [s.faceCode, s.sequence]));
  const links = plan.chainLinks || [];
  assert.ok(links.length >= 2, `${mode}: hip roof must show a face-to-face chain`);
  for (const link of links) {
    assert.equal(link.sourceHipRole, 'exit', `${mode}: chain must leave the exit hip`);
    assert.equal(link.targetHipRole, 'entry', `${mode}: chain must arrive at the entry hip`);
    const sourceSeq = seqByCode.get(link.sourceFaceCode);
    const targetSeq = seqByCode.get(link.targetFaceCode);
    assert.ok(sourceSeq !== undefined && targetSeq !== undefined, `${mode}: chain faces must be in sequence`);
    assert.equal(
      targetSeq,
      sourceSeq + 1,
      `${mode}: chain must follow the next face in lay order (${link.sourceFaceCode} -> ${link.targetFaceCode})`
    );
  }
  const firstCode = seq[0].faceCode;
  const lastCode = seq[seq.length - 1].faceCode;
  assert.ok(
    !links.some((l) => l.sourceFaceCode === lastCode && l.targetFaceCode === firstCode),
    `${mode}: wrap reuse ${lastCode} -> ${firstCode} must not be a chain link`
  );
}

// Saved 88 Matakana job: start 2A West is kept, 38 sheets are kept (old 40),
// and the hip chain runs face to face in lay order: 2A -> 1D -> 4C -> 3B.
{
  const MAT_SPEC: SheetSpec = { ...SPEC, maxLength: 5.8 };
  const matOld = generateCuttingLayout(planes, MAT_SPEC, {
    sheetOrderMode: 'practical',
    siteOverride: MATAKANA_SITE_OVERRIDE
  });
  const matLayout = buildRoofOffcutLayout(matOld, planes, MAT_SPEC, {
    sheetOrderMode: 'practical',
    config: CONFIG,
    profileKey: 'standing_seam',
    siteOverride: MATAKANA_SITE_OVERRIDE
  });
  const matPlan = matLayout.offcutPlan!;
  assert.equal(matPlan.startFaceCode, '2A', 'Matakana saved start 2A West must not be overwritten');
  assert.match(matPlan.startReason || '', /full sheet/i, 'Matakana saved start reason must be kept');
  assert.deepEqual(
    (matPlan.installSequence || []).map((s) => s.faceCode),
    ['2A', '1D', '4C', '3B'],
    'Matakana install order must be 2A, 1D, 4C, 3B'
  );
  assert.equal(matLayout.parents.length, 38, 'Matakana must stay at 38 sheets');
  assert.ok(
    matLayout.parents.length <= matOld.parents.length,
    'Matakana must never use more sheets than the old layout'
  );
  const matLinks = matPlan.chainLinks || [];
  assert.deepEqual(
    matLinks.map((l) => `${l.sourceFaceCode}.${l.sourceHipRole}->${l.targetFaceCode}.${l.targetHipRole}`),
    ['2A.exit->1D.entry', '1D.exit->4C.entry', '4C.exit->3B.entry'],
    'Matakana chain must follow install order face to face'
  );
  assert.ok(
    !matLinks.some((l) => l.sourceFaceCode === '3B' && l.targetFaceCode === '2A'),
    'Matakana 3B -> 2A wrap must not be a chain link'
  );
  assert.ok(
    (matPlan.offcutSections || []).some(
      (s) => s.kind !== 'mother' && s.kind !== 'spare' && s.sourceFaceCode === '2A' && s.destinationFaceCode === '3B'
    ),
    'Matakana 2A first-hip offcuts kept for 3B must still show as a same-day block'
  );
  console.log(
    `  Matakana: ${matLayout.parents.length} sheets (old ${matOld.parents.length}); chain ${matLinks
      .map((l) => `${l.sourceFaceCode}->${l.targetFaceCode}`)
      .join(' -> ')}`
  );
}

// Owner rules: saved start face and reason, leading-hand order override and
// profile-dependent lay direction (editable on symmetric profiles only).
{
  const MAT_SPEC: SheetSpec = { ...SPEC, maxLength: 5.8 };
  const buildPlan = (
    override: typeof MATAKANA_SITE_OVERRIDE,
    profileKey = 'standing_seam'
  ) => {
    const oldLayout = generateCuttingLayout(planes, MAT_SPEC, {
      sheetOrderMode: 'practical',
      siteOverride: override,
      offcutConfig: CONFIG,
      offcutProfileKey: profileKey
    });
    const layout = buildRoofOffcutLayout(oldLayout, planes, MAT_SPEC, {
      sheetOrderMode: 'practical',
      config: CONFIG,
      profileKey,
      siteOverride: override
    });
    return { oldLayout, layout, plan: layout.offcutPlan! };
  };

  // Order override changes the install sequence and the first face.
  const reordered = buildPlan({
    ...MATAKANA_SITE_OVERRIDE,
    faceOrder: ['3B', '2A', '1D', '4C']
  });
  assert.deepEqual(
    (reordered.plan.installSequence || []).map((s) => s.faceCode),
    ['3B', '2A', '1D', '4C'],
    'Leading-hand order override must set the install sequence'
  );
  assert.ok(
    reordered.layout.parents.length <= reordered.oldLayout.parents.length,
    'Order override must never use more sheets than the old layout'
  );
  const reorderedLinks = reordered.plan.chainLinks || [];
  assert.deepEqual(
    reorderedLinks.map((l) => `${l.sourceFaceCode}->${l.targetFaceCode}`),
    ['3B->2A', '2A->1D', '1D->4C'],
    'Chain must follow the overridden install order'
  );

  // Lay direction edit is allowed on a symmetric (long-run) profile.
  const corrugate = buildPlan(
    { ...MATAKANA_SITE_OVERRIDE, layDirectionByFace: { '1D': 'RTL' } },
    'corrugate_762'
  );
  const corrugateSeq = corrugate.plan.installSequence || [];
  assert.equal(
    corrugateSeq.find((s) => s.faceCode === '1D')?.layDirection,
    'RTL',
    'Symmetric profile must accept a lay direction edit'
  );
  assert.ok(
    corrugateSeq.filter((s) => s.faceCode !== '1D').every((s) => s.layDirection === 'LTR'),
    'Other faces must keep their direction'
  );
  assert.ok(
    corrugateSeq.every((s) => s.layDirection === 'LTR' || s.layDirection === 'RTL'),
    'Every face must lay one way only'
  );

  // Lay direction edit is ignored on a hidden-fixing (standing seam) profile.
  const hidden = buildPlan(
    { ...MATAKANA_SITE_OVERRIDE, layDirectionByFace: { '1D': 'RTL' } },
    'standing_seam'
  );
  assert.ok(
    (hidden.plan.installSequence || []).every((s) => s.layDirection === 'LTR'),
    'Hidden-fixing profile must refuse a back-lay direction edit'
  );
}

console.log('✓ hip offcuts follow install sequence 1D → 4C → 3B → 2A, start longest face, lay one way, and reuse offcuts');
