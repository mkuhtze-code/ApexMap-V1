import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateCuttingLayout } from '../exactRoofingEngine';
import { getMultiLevelPreset } from '../roofPipeline';
import { buildRoofOffcutLayout } from '../offcutPlan/roofAdapter';
import { DEFAULT_OFFCUT_CONFIG, normalizeOffcutConfig } from '../offcutPlan/config';
import {
  newSheetPiece,
  planOffcuts,
  type OffcutNeedInput
} from '../offcutPlan/engine';
import {
  buildOffcutSections,
  offcutSectionDetailText,
  offcutSectionSizeText
} from '../offcutPlan/offcutSections';
import type { OffcutConfig } from '../../types/offcutPlan';
import type { RoofPlane } from '../../types/exactRoofing';

console.log('--- Owner offcut keep rule tests ---');

const W = 762;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');
const CONFIG = normalizeOffcutConfig(DEFAULT_OFFCUT_CONFIG) as OffcutConfig;

function need(
  id: string,
  faceId: string,
  polygon: OffcutNeedInput['polygon'],
  faceSequence = 0
): OffcutNeedInput {
  return {
    id,
    faceId,
    faceCode: faceId.toUpperCase(),
    faceName: faceId,
    faceColor: '#2563eb',
    faceSequence,
    colIndex: 1,
    polygon,
    drawing: polygon,
    direction: 'LTR',
    poolKey: 'mat|gauge|profile',
    groupKey: 'roof'
  };
}

function rectNeed(id: string, faceId: string, lengthMm: number, faceSequence = 0) {
  return need(id, faceId, newSheetPiece(lengthMm, W), faceSequence);
}

function runEngine(
  needs: OffcutNeedInput[],
  over: Partial<OffcutConfig> = {},
  extra: Record<string, unknown> = {}
) {
  return planOffcuts(needs, {
    coverWidthMm: W,
    maxLengthMm: 6000,
    sheetOrderMode: 'practical',
    config: { ...normalizeOffcutConfig(DEFAULT_OFFCUT_CONFIG), ...over },
    symmetric: true,
    ...extra
  });
}

// 1. A hip offcut used on the next face in install order is kept for next face.
{
  const res = runEngine(
    [rectNeed('a', 'faceA', 4400, 0), rectNeed('b', 'faceB', 500, 1)],
    { minKeepMm: 300 },
    { stockLengthsMm: [5000] }
  );
  assert.equal(res.pieces.find((p) => p.need.id === 'b')?.fromOffcut, true, 'b must reuse a');
  const o = res.offcuts.find((x) => x.sourceFaceId === 'faceA' && x.outcome === 'reused');
  assert.ok(o, 'the faceA offcut must be recorded as reused');
  assert.equal(o!.usedOnFaceId, 'faceB', 'the offcut must be used on the next face');
  assert.equal(o!.keepDecision, 'next_face', 'next-face reuse wins the keep decision');
  assert.match(o!.keepReason || '', /next face/i, 'keep reason must say next face');
  assert.equal(res.keptForNextFaceCount, 1, 'next-face keep count must be 1');
  console.log('✓ kept for next face');
}

// 2. Reuse later in the plan, when the next face does not take it, is same-day reuse.
{
  const res = runEngine(
    [
      rectNeed('a', 'faceA', 4400, 0),
      rectNeed('b', 'faceB', 5000, 1),
      rectNeed('c', 'faceC', 500, 2)
    ],
    { minKeepMm: 300 },
    { stockLengthsMm: [5000] }
  );
  assert.equal(res.pieces.find((p) => p.need.id === 'c')?.fromOffcut, true, 'c must reuse a');
  const o = res.offcuts.find((x) => x.sourceFaceId === 'faceA' && x.outcome === 'reused');
  assert.ok(o, 'the faceA offcut must be recorded as reused');
  assert.equal(o!.usedOnFaceId, 'faceC', 'the offcut skips the next face and is used on faceC');
  assert.equal(o!.keepDecision, 'same_day', 'non-next-face reuse is kept as same-day reuse');
  assert.match(o!.keepReason || '', /same-day/i, 'keep reason must say same-day');
  assert.equal(res.keptForSameDayCount, 1, 'same-day keep count must be 1');
  console.log('✓ kept for same-day reuse');
}

// 3. A remnant shorter than 300 mm is scrap.
{
  const res = runEngine([rectNeed('a', 'faceA', 4750, 0)], { minKeepMm: 300 }, { stockLengthsMm: [5000] });
  assert.equal(res.keptOffcutCount, 0, 'a 247 mm long remnant must not be kept');
  const scrap = res.offcuts.find((o) => o.outcome === 'scrap');
  assert.ok(scrap, 'the short remnant must be recorded as scrap');
  assert.equal(scrap!.keepDecision, 'scrap', 'scrap must carry the scrap keep decision');
  assert.ok(scrap!.lengthMm < 300, 'scrap length must be under 300 mm');
  assert.ok(scrap!.widthMm >= 300, 'scrap width is still above 300 mm');
  assert.match(scrap!.reason, /minimum length/i, 'scrap reason must name minimum length');
  console.log('✓ scrapped under 300 mm length');
}

// 4. A remnant narrower than 300 mm is scrap, even when it is long enough.
{
  const narrow = { ...newSheetPiece(1000, 600), ribL: true, ribR: false };
  const res = runEngine([need('w', 'faceA', narrow, 0)], { minKeepMm: 300 });
  assert.equal(res.keptOffcutCount, 0, 'a 159 mm wide strip must not be kept');
  const scrap = res.offcuts.find((o) => o.outcome === 'scrap');
  assert.ok(scrap, 'the narrow strip must be recorded as scrap');
  assert.equal(scrap!.keepDecision, 'scrap', 'scrap must carry the scrap keep decision');
  assert.ok(scrap!.widthMm < 300, 'scrap width must be under 300 mm');
  assert.ok(scrap!.lengthMm >= 300, 'scrap length is still above 300 mm');
  assert.match(scrap!.reason, /minimum width/i, 'scrap reason must name minimum width');
  console.log('✓ scrapped under 300 mm width');
}

// 5. Spares stay shown, are marked, and show both size and where they were held.
{
  const preset = getMultiLevelPreset('rectangle_14x10', 22.5);
  const ownerCodes = ['1D', '4C', '3B', '2A'];
  const planes: RoofPlane[] = preset.planes.map((p, i) => ({
    ...p,
    code: ownerCodes[i] ?? p.code
  }));
  const spec = { coverWidth: 0.762, maxLength: 5.8, endLap: 0.15, overhang: 0.05 };
  const oldLayout = generateCuttingLayout(planes, spec, { sheetOrderMode: 'practical' });
  const plan = buildRoofOffcutLayout(oldLayout, planes, spec, {
    sheetOrderMode: 'practical',
    config: CONFIG
  }).offcutPlan!;
  assert.equal(plan.mode, 'engine');
  assert.ok(
    plan.offcuts.every((o) => o.keepDecision && o.keepReason),
    'every offcut must carry an explicit keep decision and reason'
  );
  assert.ok(plan.keptForNextFaceCount! > 0, 'plan must keep pieces for the next face');
  assert.ok(plan.keptForSameDayCount! > 0, 'plan must keep pieces for same-day reuse');
  assert.equal(plan.keptSpareCount, plan.keptOffcutCount, 'spare count must match kept offcuts');
  assert.ok(plan.keptSpareCount! > 0, 'plan must still show kept spares');

  const spares = plan.offcuts.filter((o) => o.outcome === 'kept');
  for (const spare of spares) {
    assert.equal(spare.keepDecision, 'spare', 'unused kept offcut must be marked as a spare');
    assert.ok(spare.heldAt?.startsWith('Face '), 'spare must record where it was held');
    assert.match(spare.keepReason || '', /held as spare/i, 'spare reason must say held as spare');
    assert.match(spare.keepReason || '', /×/, 'spare reason must show length × width');
  }

  const sections = buildOffcutSections(plan, { planes, coverWidthMm: W });
  const spareSections = sections.filter((s) => s.kind === 'spare');
  assert.equal(spareSections.length, 4, 'Matakana plan must still show 4 spare blocks');
  assert.equal(
    spareSections.reduce((sum, s) => sum + s.pieceCount, 0),
    plan.keptSpareCount,
    'spare blocks must cover every kept spare'
  );
  for (const section of spareSections) {
    assert.equal(section.keepDecision, 'spare', 'spare block must carry the spare decision');
    assert.equal(section.sparePieces?.length, section.pieceCount, 'spare block must list each spare size');
    const sizeText = offcutSectionSizeText(section);
    for (const piece of section.sparePieces || []) {
      assert.ok(
        sizeText.includes(`${Math.round(piece.lengthMm)} × ${Math.round(piece.widthMm)} mm`),
        'spare size text must show length × width'
      );
    }
    const detail = offcutSectionDetailText(section);
    assert.match(detail, /Held on Face /, 'spare detail must show where it was held');
    assert.match(detail, /kept as spare/i, 'spare detail must mark it as a spare');
    assert.match(detail, /not used on this roof/i, 'spare detail must say it was not used');
  }

  const nextSection = sections.find((s) => s.label === '1D hip offcuts → 4C');
  assert.equal(nextSection?.keepDecision, 'next_face', '1D → 4C block must be kept for next face');
  const sameDaySection = sections.find((s) => s.label === '1D first-hip offcuts → 2A');
  assert.equal(sameDaySection?.keepDecision, 'same_day', '1D first hip → 2A block must be same-day reuse');

  const sectionsUi = read('src/components/exactroofing/OffcutSectionList.tsx');
  assert.match(sectionsUi, /KEPT SPARE/, 'spare cards must be clearly marked KEPT SPARE');
  assert.match(sectionsUi, /NEXT FACE/, 'reused cards must mark next-face keeps');
  assert.match(sectionsUi, /SAME DAY/, 'reused cards must mark same-day keeps');
  console.log('✓ spare shown and marked with size and holding face');
}

console.log('offcutKeepRule: ok');
