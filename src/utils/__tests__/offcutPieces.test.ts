import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateCuttingLayout } from '../exactRoofingEngine';
import { getMultiLevelPreset } from '../roofPipeline';
import { buildRoofOffcutLayout } from '../offcutPlan/roofAdapter';
import { DEFAULT_OFFCUT_CONFIG, normalizeOffcutConfig } from '../offcutPlan/config';
import { buildOffcutPieceViews, offcutPiecesForFace } from '../offcutPlan/offcutPieces';
import type { OffcutConfig, OffcutPlanSummary } from '../../types/offcutPlan';
import type { RoofPlane } from '../../types/exactRoofing';

console.log('--- Offcut piece list tests (88 Matakana roof shape) ---');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

// 88 Matakana Valley Road is a four-face 14 x 10 hip roof. The saved job on
// the owner's phone reports 38 sheets; the same roof with 6.0 m blanks is the
// 36-sheet plan from the current engine. Both are checked so the list is
// tested against the real engine for the 38-sheet job and the current plan.
const CONFIG = normalizeOffcutConfig(DEFAULT_OFFCUT_CONFIG) as OffcutConfig;
const preset = getMultiLevelPreset('rectangle_14x10', 22.5);
const probe = generateCuttingLayout(preset.planes, {
  coverWidth: 0.762,
  maxLength: 6.0,
  endLap: 0.15,
  overhang: 0.05
});
const installOrderIds = [...probe.sections]
  .sort((a, b) => (a.sequenceIndex ?? 0) - (b.sequenceIndex ?? 0))
  .map((s) => s.planeId);
const OWNER_CODES = ['2A', '1D', '4C', '3B'];
assert.equal(installOrderIds.length, 4, 'Matakana roof must have four faces');
const planes: RoofPlane[] = preset.planes.map((p) => ({
  ...p,
  code: OWNER_CODES[installOrderIds.indexOf(p.id)] ?? p.code
}));

for (const maxLength of [6.0, 5.8]) {
  const spec = { coverWidth: 0.762, maxLength, endLap: 0.15, overhang: 0.05 };
  const oldLayout = generateCuttingLayout(planes, spec, { sheetOrderMode: 'practical' });
  const engineLayout = buildRoofOffcutLayout(oldLayout, planes, spec, {
    sheetOrderMode: 'practical',
    config: CONFIG
  });
  const plan = engineLayout.offcutPlan!;
  assert.equal(plan.mode, 'engine', `${maxLength}m: engine plan must be active`);
  if (maxLength === 5.8) {
    assert.equal(plan.sheetsUsed, 38, '5.8m blank must reproduce the 38-sheet Matakana job');
  }
  assert.ok(
    engineLayout.parents.length <= oldLayout.parents.length,
    `${maxLength}m: engine must not use more sheets than the old layout`
  );

  const seq = plan.installSequence || [];
  assert.deepEqual(
    seq.map((s) => s.faceCode),
    OWNER_CODES,
    `${maxLength}m: install order must be 2A -> 1D -> 4C -> 3B`
  );
  const views = buildOffcutPieceViews(plan);
  const reusedViews = views.filter((v) => v.reused);
  const spareViews = views.filter((v) => v.keptSpare);
  const offcutRows = plan.offcuts || [];
  const reusableRows = offcutRows.filter((o) => o.outcome === 'reused' || o.outcome === 'kept');
  const scrapRows = offcutRows.filter((o) => o.outcome === 'scrap');
  const allSheetPieces = plan.sheets.flatMap((s) => s.pieces);
  const pieceById = new Map(allSheetPieces.map((pc) => [pc.pieceId, pc]));
  const offcutById = new Map(offcutRows.map((o) => [o.id, o]));

  assert.equal(
    views.length,
    plan.reusedPieceCount + plan.keptOffcutCount,
    `${maxLength}m: every reused and kept offcut must have a real piece row`
  );
  assert.equal(
    views.length,
    reusableRows.length,
    `${maxLength}m: no kept or reused offcut may be missing from the list`
  );
  assert.equal(
    viewedCount(views, 'reused'),
    plan.reusedPieceCount,
    `${maxLength}m: reused row count must match the engine`
  );
  assert.equal(
    viewedCount(views, 'spare'),
    plan.keptOffcutCount,
    `${maxLength}m: spare row count must match the engine`
  );
  assert.equal(
    views.some((v) => scrapRows.some((o) => o.id === v.id)),
    false,
    `${maxLength}m: scrap must not be listed as an offcut piece`
  );
  assert.ok(reusedViews.length > 0, `${maxLength}m: job must show real reused pieces`);
  assert.ok(
    views.some((v) => /^\d+ x \d+ mm from Sheet \d+ -> Face \w+ row \d+$/.test(v.label)),
    `${maxLength}m: row text must show size, sheet, face and row`
  );

  for (const view of views) {
    const o = offcutById.get(view.id);
    assert.ok(o, `${maxLength}m: offcut ${view.id} must come from the engine`);
    assert.ok(view.polygonMm.length >= 3, `${maxLength}m: ${view.id} must have a real shape`);
    assert.equal(
      view.sourceSheetNumber,
      o.sourceSheetNumber,
      `${maxLength}m: ${view.id} source sheet must match the engine`
    );
    assert.equal(view.sourceFaceCode, o.faceCode, `${maxLength}m: ${view.id} source face must match`);
    assert.ok(
      seq.some((s) => s.faceId === view.sourceFaceId),
      `${maxLength}m: ${view.id} source face must be a real roof face`
    );
    if (view.reused) {
      assert.equal(o.outcome, 'reused', `${maxLength}m: ${view.id} must be reused in the engine`);
      assert.ok(view.destinationFaceId, `${maxLength}m: ${view.id} must map to a real destination face`);
      assert.ok(
        seq.some((s) => s.faceId === view.destinationFaceId),
        `${maxLength}m: ${view.id} destination face must exist in install sequence`
      );
      assert.equal(
        view.destinationFaceCode,
        seq.find((s) => s.faceId === view.destinationFaceId)?.faceCode,
        `${maxLength}m: ${view.id} destination face code must match the install sequence`
      );
      assert.ok(
        Number.isFinite(view.destinationRow) && (view.destinationRow || 0) >= 1,
        `${maxLength}m: ${view.id} must map to a real row on its destination face`
      );
      assert.equal(
        o.usedOnPieceId,
        view.targetPieceId,
        `${maxLength}m: ${view.id} must link to its target piece`
      );
      assert.equal(
        o.usedOnRow,
        view.destinationRow,
        `${maxLength}m: ${view.id} stored row must match the view`
      );
      const drawing = view.targetPieceId ? pieceById.get(view.targetPieceId) : undefined;
      assert.ok(drawing, `${maxLength}m: ${view.id} target piece must exist in the sheet drawings`);
      assert.equal(drawing!.fromOffcut, true, `${maxLength}m: ${view.id} target piece must be an offcut piece`);
      assert.equal(
        drawing!.sourceOffcutId,
        view.id,
        `${maxLength}m: ${view.id} target piece must point back to the offcut`
      );
      assert.equal(drawing!.faceId, view.destinationFaceId, `${maxLength}m: ${view.id} drawing face must match`);
      assert.equal(
        drawing!.colIndex,
        view.destinationRow,
        `${maxLength}m: ${view.id} drawing row must match`
      );
      assert.equal(drawing!.lengthMm, view.lengthMm, `${maxLength}m: ${view.id} length must match the engine`);
      assert.equal(drawing!.widthMm, view.widthMm, `${maxLength}m: ${view.id} width must match the engine`);
      assert.equal(
        drawing!.sourceSheetNumber,
        view.sourceSheetNumber,
        `${maxLength}m: ${view.id} sheet must match the engine`
      );
      assert.match(
        view.label,
        new RegExp(
          `^${Math.round(view.lengthMm)} x ${Math.round(view.widthMm)} mm from Sheet ${view.sourceSheetNumber} -> Face ${view.destinationFaceCode} row ${view.destinationRow}$`
        ),
        `${maxLength}m: ${view.id} row text must match the real engine numbers`
      );
    } else {
      assert.equal(o.outcome, 'kept', `${maxLength}m: ${view.id} must be kept spare in the engine`);
      assert.equal(view.keptSpare, true, `${maxLength}m: ${view.id} must be marked kept spare`);
      assert.equal(o.usedOnFaceId, undefined, `${maxLength}m: spare ${view.id} must have no destination`);
      assert.equal(o.usedOnPieceId, undefined, `${maxLength}m: spare ${view.id} must have no target piece`);
      assert.equal(o.lengthMm, view.lengthMm, `${maxLength}m: spare ${view.id} length must match the engine`);
      assert.equal(o.widthMm, view.widthMm, `${maxLength}m: spare ${view.id} width must match the engine`);
      assert.match(view.label, /kept spare$/, `${maxLength}m: spare ${view.id} must say it is kept spare`);
      assert.match(
        view.detail,
        /not used on this roof/,
        `${maxLength}m: spare ${view.id} must say it is not used`
      );
    }
  }

  // Roof order: reused pieces walk the install sequence, spare pieces follow.
  let lastSeq = 0;
  let sawSpare = false;
  for (const view of views) {
    if (view.reused) {
      assert.equal(sawSpare, false, `${maxLength}m: reused pieces must come before spares`);
      const destSeq = seq.find((s) => s.faceId === view.destinationFaceId)?.sequence ?? 0;
      assert.ok(destSeq >= lastSeq, `${maxLength}m: reused pieces must be in install order`);
      lastSeq = destSeq;
    } else {
      sawSpare = true;
    }
  }
  for (const step of seq) {
    const face = offcutPiecesForFace(views, step.faceId);
    assert.equal(
      face.used.length,
      reusedViews.filter((v) => v.destinationFaceId === step.faceId).length,
      `${maxLength}m: face ${step.faceCode} must list every reused offcut used on it`
    );
    assert.equal(
      face.produced.length,
      views.filter((v) => v.sourceFaceId === step.faceId).length,
      `${maxLength}m: face ${step.faceCode} must list every offcut cut on it`
    );
    for (const v of face.used) assert.equal(v.destinationFaceId, step.faceId);
    for (const v of face.produced) assert.equal(v.sourceFaceId, step.faceId);
  }
  // The 2A -> 1D -> 4C chain must show as real reused pieces with sizes.
  const chainViews = reusedViews.filter((v) => Boolean(v.chainLabel));
  assert.ok(chainViews.length > 0, `${maxLength}m: chain offcuts must appear as real pieces`);
  assert.ok(
    chainViews.some((v) => /2A hip offcut → 1D opposite hip/.test(v.chainLabel || '')),
    `${maxLength}m: 2A -> 1D chain pieces must be listed`
  );

  console.log(
    `  ${maxLength}m blanks: ${plan.sheetsUsed} sheets (old ${oldLayout.parents.length}); ${reusedViews.length} reused pieces, ${spareViews.length} kept spare`
  );
}

function viewedCount(views: ReturnType<typeof buildOffcutPieceViews>, outcome: 'reused' | 'spare') {
  return views.filter((v) => v.outcome === outcome).length;
}

// The actual 88 Matakana saved 38-sheet plan snapshot (owner face order
// 2A -> 1D -> 4C -> 3B). It predates the new link fields, so this also proves
// the list still maps old saved engine output to real destinations.
{
  const plan = JSON.parse(
    readFileSync(
      path.join(root, 'src/utils/__tests__/fixtures/matakana88OffcutPlan.json'),
      'utf8'
    )
  ) as OffcutPlanSummary;
  assert.equal(plan.mode, 'engine', 'Matakana snapshot must be an engine plan');
  assert.equal(plan.sheetsUsed, 38, 'Matakana snapshot must be the 38-sheet job');
  assert.deepEqual(
    (plan.installSequence || []).map((s) => s.faceCode),
    OWNER_CODES,
    'Matakana snapshot install order must be 2A -> 1D -> 4C -> 3B'
  );
  const views = buildOffcutPieceViews(plan);
  assert.equal(views.length, 35, 'Matakana 38-sheet job must list 35 real offcut pieces');
  assert.equal(views.filter((v) => v.reused).length, 26, 'Matakana must list 26 reused pieces');
  assert.equal(views.filter((v) => v.keptSpare).length, 9, 'Matakana must list 9 kept spare pieces');
  const piecesById = new Map(plan.sheets.flatMap((s) => s.pieces).map((pc) => [pc.pieceId, pc]));
  const offcutsById = new Map(plan.offcuts.map((o) => [o.id, o]));
  const seqIds = new Set((plan.installSequence || []).map((s) => s.faceId));
  for (const view of views) {
    const o = offcutsById.get(view.id);
    assert.ok(o, `Matakana ${view.id} must be a real offcut in the saved plan`);
    assert.equal(view.sourceSheetNumber, o.sourceSheetNumber, `Matakana ${view.id} source sheet`);
    assert.equal(view.sourceFaceCode, o.faceCode, `Matakana ${view.id} source face`);
    if (view.reused) {
      assert.equal(o.outcome, 'reused', `Matakana ${view.id} must be reused`);
      assert.ok(view.destinationFaceId && seqIds.has(view.destinationFaceId), `Matakana ${view.id} real destination face`);
      assert.ok(view.destinationRow && view.destinationRow >= 1, `Matakana ${view.id} real destination row`);
      const drawing = view.targetPieceId ? piecesById.get(view.targetPieceId) : undefined;
      assert.ok(drawing, `Matakana ${view.id} must map to a real cut piece`);
      assert.equal(drawing!.fromOffcut, true, `Matakana ${view.id} target must be from an offcut`);
      assert.equal(drawing!.faceId, view.destinationFaceId, `Matakana ${view.id} target face`);
      assert.equal(drawing!.colIndex, view.destinationRow, `Matakana ${view.id} target row`);
      assert.equal(drawing!.lengthMm, view.lengthMm, `Matakana ${view.id} real length`);
      assert.equal(drawing!.widthMm, view.widthMm, `Matakana ${view.id} real width`);
      assert.equal(drawing!.sourceSheetNumber, view.sourceSheetNumber, `Matakana ${view.id} sheet`);
      assert.match(view.label, /^\d+ x \d+ mm from Sheet \d+ -> Face \w+ row \d+$/);
    } else {
      assert.equal(o.outcome, 'kept', `Matakana ${view.id} must be kept spare`);
      assert.equal(view.destinationFaceId, undefined, `Matakana spare ${view.id} must have no destination`);
      assert.equal(view.targetPieceId, undefined, `Matakana spare ${view.id} must have no target piece`);
      assert.match(view.label, /kept spare$/);
      assert.match(view.detail, /not used on this roof/);
    }
  }
  const example = views.find((v) => v.id === 'offcut-1');
  assert.ok(example, 'Matakana offcut-1 must be listed');
  assert.equal(example!.label, '5462 x 762 mm from Sheet 1 -> Face 3B row 7');
  assert.equal(example!.detail, 'Cut on Face 2A row 1 · reused on this roof');
  assert.equal(example!.chainLabel, '2A first hip offcut → 3B opposite hip');
  assert.equal(example!.targetPieceId, 'piece-3B-7-61');
  console.log(`  Matakana 38-sheet snapshot: ${views.length} real pieces (${views.filter((v) => v.reused).length} reused, ${views.filter((v) => v.keptSpare).length} kept spare)`);
  console.log(`  example: ${example!.label}`);
}

// The new piece list must be wired into Measure, Order / Cut pack and 3D Sheets.
const panel = read('src/components/exactroofing/OffcutPlanPanel.tsx');
const layout = read('src/components/exactroofing/OffcutLayoutVisualizer.tsx');
const viewer = read('src/components/exactroofing/ExactRoofing3DViewer.tsx');
const pieces = read('src/components/exactroofing/OffcutPieceList.tsx');
const order = read('src/components/TakeoffOrderStage.tsx');
const cutPack = read('src/components/longrun/CutPack.tsx');

assert.match(panel, /OffcutPieceList/, 'Measure / Order / Cut pack panel must show OffcutPieceList');
assert.match(panel, /Offcut pieces \(/, 'Panel must name the offcut pieces section');
assert.match(panel, /Show all \$\{pieceViews\.length\} offcut pieces in roof order/, 'Panel must offer the full roof list');
assert.match(order, /<OffcutPlanPanel layout=\{layout\} compact \/>/, 'Order must render the offcut panel');
assert.match(cutPack, /<OffcutPlanPanel layout=\{\{ offcutPlan \} as LayoutResult\} compact \/>/, 'Cut pack must render the offcut panel');
assert.match(layout, /OffcutPieceList/, 'Measure screen must render OffcutPieceList');
assert.match(layout, /offcutPiecesForFace/, 'Measure face sheet must filter the real offcut pieces by face');
assert.match(layout, /All roof offcuts/, 'Measure phone sheet must offer all roof offcuts in order');
assert.match(layout, /setOffcutSheet\(\{ faceId: plane\.id \}\)/, 'Tapping a roof face on phone must open its offcuts');
assert.match(layout, /setOffcutSheet\(\{ faceId: activeMobilePack\.planeId \}\)/, 'Tapping the +N off chip must open that face offcuts');
assert.match(layout, /\+\{summary\.offcutCount\} off/, 'Phone face bar must show the +N off chip');
assert.match(viewer, /OffcutPieceList/, '3D Sheets legend must render OffcutPieceList');
assert.match(viewer, /sheet-source-offcuts/, '3D Sheets view must mark the offcut pieces section');
assert.match(pieces, /OffcutPieceShape/, 'Piece list must draw a real-shape piece');
assert.match(pieces, /viewBox=/, 'Piece shape must scale to the real cut dimensions');
assert.match(pieces, /REUSED/, 'Reused pieces must be clearly marked');
assert.match(pieces, /KEPT SPARE/, 'Kept spare pieces must be clearly marked');

console.log('✓ offcut pieces match the engine on the 88 Matakana roof and every listed piece maps to a real destination');
