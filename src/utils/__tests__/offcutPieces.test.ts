import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateCuttingLayout } from '../exactRoofingEngine';
import { getMultiLevelPreset } from '../roofPipeline';
import { buildRoofOffcutLayout } from '../offcutPlan/roofAdapter';
import { DEFAULT_OFFCUT_CONFIG, normalizeOffcutConfig } from '../offcutPlan/config';
import {
  buildOffcutSections,
  offcutSectionsForFace
} from '../offcutPlan/offcutSections';
import type { OffcutConfig, OffcutPlanSummary } from '../../types/offcutPlan';
import type { Point2D, RoofPlane } from '../../types/exactRoofing';

console.log('--- Offcut section block tests (88 Matakana roof shape) ---');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

const CONFIG = normalizeOffcutConfig(DEFAULT_OFFCUT_CONFIG) as OffcutConfig;
const preset = getMultiLevelPreset('rectangle_14x10', 22.5);
// Owner codes stay fixed to the same physical faces.
// 1D South 14m, 4C East 10m, 3B North 14m, 2A West 10m.
const OWNER_CODES = ['1D', '4C', '3B', '2A'];
const planes: RoofPlane[] = preset.planes.map((p, i) => ({
  ...p,
  code: OWNER_CODES[i] ?? p.code
}));
assert.equal(planes.length, 4, 'Matakana roof must have four faces');

function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    const cross = (a.y > pt.y) !== (b.y > pt.y);
    if (cross && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function centroid(poly: Array<{ x: number; y: number }>): Point2D {
  return {
    x: poly.reduce((sum, p) => sum + p.x, 0) / poly.length,
    y: poly.reduce((sum, p) => sum + p.y, 0) / poly.length
  };
}

function checkPlan(label: string, plan: OffcutPlanSummary, sectionPlanes?: RoofPlane[]) {
  assert.equal(plan.mode, 'engine', `${label}: engine plan must be active`);
  const seq = plan.installSequence || [];
  const seqIds = new Set(seq.map((s) => s.faceId));
  const seqCodeById = new Map(seq.map((s) => [s.faceId, s.faceCode]));
  const sections = buildOffcutSections(plan, {
    planes: sectionPlanes,
    coverWidthMm: 762
  });
  const mothers = sections.filter((s) => s.kind === 'mother');
  const offcuts = sections.filter((s) => s.kind !== 'mother');
  const reused = offcuts.filter((s) => s.kind !== 'spare');
  const spares = offcuts.filter((s) => s.kind === 'spare');

  assert.equal(
    offcuts.reduce((sum, s) => sum + s.pieceCount, 0),
    plan.reusedPieceCount + plan.keptOffcutCount,
    `${label}: every reused and kept offcut must belong to one section`
  );
  assert.equal(
    reused.reduce((sum, s) => sum + s.pieceCount, 0),
    plan.reusedPieceCount,
    `${label}: reused section pieces must match the engine`
  );
  assert.equal(
    spares.reduce((sum, s) => sum + s.pieceCount, 0),
    plan.keptOffcutCount,
    `${label}: spare section pieces must match the engine`
  );
  assert.equal(
    new Set(offcuts.flatMap((s) => s.offcutIds)).size,
    plan.reusedPieceCount + plan.keptOffcutCount,
    `${label}: an offcut may not appear in two sections`
  );

  const offcutById = new Map(plan.offcuts.map((o) => [o.id, o]));
  const allPieces = plan.sheets.flatMap((sh) => sh.pieces);
  const pieceById = new Map(allPieces.map((pc) => [pc.pieceId, pc]));
  const maxRowByFace = new Map<string, number>();
  for (const pc of allPieces) {
    if (!pc.colIndex) continue;
    maxRowByFace.set(pc.faceId, Math.max(maxRowByFace.get(pc.faceId) || 0, pc.colIndex));
  }

  for (const section of offcuts) {
    const rows: number[] = [];
    for (const id of section.offcutIds) {
      const o = offcutById.get(id);
      assert.ok(o, `${label}: section ${section.id} must only use real offcut rows`);
      if (section.kind === 'spare') {
        assert.equal(o!.outcome, 'kept', `${label}: spare section member ${id} must be kept`);
        assert.equal(o!.usedOnFaceId, undefined, `${label}: spare ${id} has no destination`);
        continue;
      }
      assert.equal(o!.outcome, 'reused', `${label}: reused section member ${id} must be reused`);
      assert.ok(
        section.destinationFaceId && seqIds.has(section.destinationFaceId),
        `${label}: section ${section.id} must map to a real destination face`
      );
      assert.equal(
        section.destinationFaceCode,
        seqCodeById.get(section.destinationFaceId!),
        `${label}: section ${section.id} destination code must match install sequence`
      );
      assert.equal(
        o!.usedOnFaceId,
        section.destinationFaceId,
        `${label}: ${id} must be used on the section destination face`
      );
      const drawing =
        (o!.usedOnPieceId ? pieceById.get(o!.usedOnPieceId) : undefined) ||
        allPieces.find(
          (pc) =>
            pc.fromOffcut &&
            pc.faceId === o!.usedOnFaceId &&
            pc.colIndex === o!.usedOnColIndex &&
            pc.sourceSheetNumber === o!.sourceSheetNumber
        );
      assert.ok(drawing, `${label}: ${id} must map to a real target cut piece`);
      assert.equal(drawing!.fromOffcut, true, `${label}: ${id} target must be cut from an offcut`);
      assert.equal(drawing!.faceId, section.destinationFaceId, `${label}: ${id} target face`);
      const row = o!.usedOnRow ?? o!.usedOnColIndex ?? drawing!.colIndex;
      assert.equal(drawing!.colIndex, row, `${label}: ${id} target row`);
      assert.ok(row && row >= 1, `${label}: ${id} must have a real destination row`);
      assert.ok(
        row <= (maxRowByFace.get(section.destinationFaceId!) || 0),
        `${label}: ${id} row must exist on the destination face`
      );
      rows.push(row!);
    }
    if (section.kind === 'spare') {
      assert.equal(section.destinationFaceId, undefined, `${label}: spare section has no destination`);
      assert.equal(section.reusedCount, 0, `${label}: spare section has no reused count`);
      continue;
    }
    assert.equal(section.pieceCount, rows.length, `${label}: section ${section.id} piece count`);
    assert.equal(section.reusedCount, rows.length, `${label}: section ${section.id} reused count`);
    assert.equal(section.rowStart, Math.min(...rows), `${label}: section ${section.id} row start`);
    assert.equal(section.rowEnd, Math.max(...rows), `${label}: section ${section.id} row end`);
    assert.ok(
      section.maxLengthMm > 0,
      `${label}: section ${section.id} must show a real piece length`
    );
    if (sectionPlanes) {
      const destPlane = sectionPlanes.find((p) => p.id === section.destinationFaceId);
      assert.ok(destPlane, `${label}: section ${section.id} destination plane must exist`);
      assert.ok(
        section.planPolygon && section.planPolygon.length >= 3,
        `${label}: section ${section.id} must have a real destination block outline`
      );
      assert.ok(
        pointInPolygon(centroid(section.planPolygon!), destPlane!.planPolygon),
        `${label}: section ${section.id} block must sit on its destination face`
      );
    }
  }

  // Mother blocks: stable distinct colours, shared with their offcuts.
  const motherColorByMotherId = new Map<string, string>();
  for (const s of [...mothers, ...offcuts]) {
    const existing = motherColorByMotherId.get(s.motherId);
    if (existing) {
      assert.equal(existing, s.motherColor, `${label}: mother ${s.motherId} colour must stay stable`);
    } else {
      motherColorByMotherId.set(s.motherId, s.motherColor);
    }
  }
  assert.equal(
    new Set(motherColorByMotherId.values()).size,
    motherColorByMotherId.size,
    `${label}: different mothers must have different colours`
  );
  for (const s of mothers) {
    const step = seq.find((st) => st.faceId === s.sourceFaceId);
    assert.ok(step, `${label}: mother ${s.label} must map to a real face`);
    assert.equal(s.motherColor, step!.color, `${label}: mother ${s.label} must keep its roof colour`);
    assert.ok(s.pieceCount > 0, `${label}: mother ${s.label} must have new sheets`);
  }
  for (const s of offcuts) {
    const step = seq.find((st) => st.faceId === s.sourceFaceId);
    assert.ok(step, `${label}: section ${s.id} source face must be a real roof face`);
    assert.equal(
      s.motherColor,
      step!.color,
      `${label}: section ${s.id} must carry its mother's roof colour`
    );
  }

  // Face view helpers use the same sections.
  for (const step of seq) {
    const face = offcutSectionsForFace(sections, step.faceId);
    assert.equal(
      face.used.length,
      reused.filter((s) => s.destinationFaceId === step.faceId).length,
      `${label}: face ${step.faceCode} must list every block used on it`
    );
    assert.equal(
      face.produced.length,
      offcuts.filter((s) => s.sourceFaceId === step.faceId).length,
      `${label}: face ${step.faceCode} must list every block cut on it`
    );
    for (const s of face.used) assert.equal(s.destinationFaceId, step.faceId);
    for (const s of face.produced) assert.equal(s.sourceFaceId, step.faceId);
  }

  // Calling again gives the same colours and blocks (stable).
  const again = buildOffcutSections(plan, { planes: sectionPlanes, coverWidthMm: 762 });
  assert.deepEqual(
    again.map((s) => [s.id, s.motherId, s.motherColor, s.pieceCount, s.rowStart, s.rowEnd]),
    sections.map((s) => [s.id, s.motherId, s.motherColor, s.pieceCount, s.rowStart, s.rowEnd]),
    `${label}: section colours and grouping must stay stable`
  );
  return { sections, mothers, offcuts, reused, spares };
}

// Current-engine plans: 6.0 m and the 5.8 m blank that reproduces the saved 38-sheet job.
for (const maxLength of [6.0, 5.8]) {
  const spec = { coverWidth: 0.762, maxLength, endLap: 0.15, overhang: 0.05 };
  const oldLayout = generateCuttingLayout(planes, spec, { sheetOrderMode: 'practical' });
  const engineLayout = buildRoofOffcutLayout(oldLayout, planes, spec, {
    sheetOrderMode: 'practical',
    config: CONFIG
  });
  const plan = engineLayout.offcutPlan!;
  if (maxLength === 5.8) {
    assert.equal(plan.sheetsUsed, 38, '5.8m blank must reproduce the 38-sheet Matakana job');
  }
  assert.ok(
    plan.offcutSections && plan.offcutSections.length > 0,
    `${maxLength}m: engine must store grouped offcut sections`
  );
  const result = checkPlan(`${maxLength}m engine`, plan, planes);
  assert.ok(
    result.reused.some((s) => s.label === '1D hip offcuts → 4C'),
    `${maxLength}m: 1D -> 4C hip offcut block must be one section`
  );
  assert.ok(
    result.reused.some((s) => s.label === '1D first-hip offcuts → 2A'),
    `${maxLength}m: 1D first hip -> 2A hip offcut block must be one section`
  );
  console.log(
    `  ${maxLength}m engine: ${plan.sheetsUsed} sheets, ${result.sections.length} sections (${result.mothers.length} mother, ${result.reused.length} offcut blocks, ${result.spares.length} spare blocks)`
  );
}

// The 88 Matakana plan snapshot uses the saved per-job 2A West start override,
// standing-seam hidden-fixing lay rule, one-way lay, and 300 mm keep rule.
// Snapshot: start 2A (10m), 38 sheets, 26 reused, 16 kept spares, 26 scrap, 15 blocks.
// Keep decisions: 20 next face, 6 same-day reuse, 16 held spares.
{
  const plan = JSON.parse(readFileSync(path.join(root, 'src/utils/__tests__/fixtures/matakana88OffcutPlan.json'), 'utf8')) as OffcutPlanSummary;
  assert.equal(plan.sheetsUsed, 38, 'Matakana snapshot must be the 38-sheet job');
  assert.deepEqual(
    (plan.installSequence || []).map((s) => s.faceCode),
    ['2A', '1D', '4C', '3B'],
    'Matakana snapshot install order must start on 2A then 1D, 4C, 3B'
  );
  assert.equal(plan.priority, 'offcuts_first', 'Matakana snapshot must keep offcuts-first priority');
  assert.equal(plan.startFaceCode, '2A', 'Matakana snapshot must start on 2A West 10m');
  assert.match(plan.startReason || '', /full sheet/i, 'Matakana snapshot must save the owner start reason');
  assert.match(plan.startReason || '', /square/i, 'Matakana start reason must mention starting square');
  assert.match(plan.startReason || '', /raking/i, 'Matakana start reason must mention raking setup');
  assert.equal(plan.layRule, 'hidden_fixing', 'Matakana standing seam must use hidden-fixing lay rule');
  assert.equal(plan.keptForNextFaceCount, 20, 'Matakana snapshot must keep 20 pieces for next face');
  assert.equal(plan.keptForSameDayCount, 6, 'Matakana snapshot must keep 6 pieces for same-day reuse');
  assert.equal(plan.keptSpareCount, 16, 'Matakana snapshot must hold 16 spares');
  assert.ok(
    (plan.installSequence || []).every((s) => s.layDirection === 'LTR'),
    'Matakana snapshot must lay every face one way (LTR)'
  );
  const result = checkPlan('Matakana snapshot', plan);
  assert.equal(result.sections.length, 15, 'Matakana snapshot must group into 15 blocks');
  assert.equal(result.mothers.length, 4, 'Matakana snapshot must have 4 mother blocks');
  assert.equal(result.reused.length, 6, 'Matakana snapshot must have 6 reused offcut blocks');
  assert.equal(result.spares.length, 5, 'Matakana snapshot must have 5 spare blocks');
  assert.equal(result.reused.reduce((sum, s) => sum + s.pieceCount, 0), 26);
  assert.equal(result.spares.reduce((sum, s) => sum + s.pieceCount, 0), 16);
  assert.ok(
    result.spares.every(
      (s) =>
        s.keepDecision === 'spare' &&
        s.sparePieces?.length === s.pieceCount &&
        s.sparePieces.every((p) => p.heldAt?.startsWith('Face '))
    ),
    'Matakana spare blocks must mark each spare with its holding face'
  );
  assert.deepEqual(
    result.mothers.map((s) => [s.sourceFaceCode, s.motherColor]),
    [
      ['2A', '#9333ea'],
      ['1D', '#2563eb'],
      ['4C', '#16a34a'],
      ['3B', '#ea580c']
    ],
    'Matakana mother colours must stay stable and different'
  );
  const example = result.reused.find(
    (s) => s.label === '1D hip offcuts → 4C' && s.sourceHipRole === 'exit'
  );
  assert.ok(example, '1D hip offcuts -> 4C must be one block');
  assert.equal(example!.pieceCount, 6, '1D hip offcut block must have 6 pieces');
  assert.equal(example!.rowStart, 1, '1D hip offcut block must start at row 1 on 4C');
  assert.equal(example!.rowEnd, 6, '1D hip offcut block must end at row 6 on 4C');
  assert.equal(example!.destinationFaceCode, '4C');
  assert.equal(example!.motherColor, '#2563eb', '1D hip offcut block must use the 1D colour');
  assert.equal(example!.sourceSheetNumbers.length, 6, 'block must record its 6 source sheets');

  const firstHip = result.reused.find((s) => s.label === '2A first-hip offcuts → 3B');
  assert.ok(firstHip, '2A first hip offcuts -> 3B must be one block');
  assert.equal(firstHip!.pieceCount, 6);
  assert.equal(firstHip!.keepDecision, 'same_day', '2A first-hip block skips the next face and is same-day reuse');
  assert.equal(Math.round(firstHip!.maxLengthMm), 4999, 'real longest piece comes from engine data');
  assert.equal(firstHip!.motherColor, '#9333ea');
  assert.equal(firstHip!.rowStart, 1);
  assert.equal(firstHip!.rowEnd, 6);
  console.log(
    `  Matakana snapshot: ${result.sections.length} blocks (${result.mothers.length} mother, ${result.reused.length} offcut blocks, ${result.spares.length} spare blocks)`
  );
  console.log(
    `  example: 1D hip offcuts → 4C, ${example!.pieceCount} pieces, ${Math.round(
      example!.maxLengthMm
    )} mm, rows ${example!.rowStart}–${example!.rowEnd}, colour ${example!.motherColor}`
  );
}

// UI wiring: every screen must use section blocks, not individual pieces or sheets.
const panel = read('src/components/exactroofing/OffcutPlanPanel.tsx');
const layout = read('src/components/exactroofing/OffcutLayoutVisualizer.tsx');
const viewer = read('src/components/exactroofing/ExactRoofing3DViewer.tsx');
const sectionsUi = read('src/components/exactroofing/OffcutSectionList.tsx');
const order = read('src/components/TakeoffOrderStage.tsx');
const cutPack = read('src/components/longrun/CutPack.tsx');
const adapter = read('src/utils/offcutPlan/roofAdapter.ts');
const mesh = read('src/components/exactroofing/three/roofMeshBuilder.ts');

assert.match(panel, /OffcutSectionList/, 'Measure / Order / Cut pack panel must show section blocks');
assert.match(panel, /Offcut sections \(/, 'Panel must name the offcut sections section');
assert.match(panel, /Show all \$\{sections\.length\} sections in roof order/, 'Panel must offer all sections');
assert.doesNotMatch(panel, /OffcutPieceList/, 'Panel must not list individual offcut pieces');
assert.doesNotMatch(panel, /Sheet drawings/, 'Panel must not list individual sheets for offcuts');
assert.match(order, /<OffcutPlanPanel layout=\{layout\} compact \/>/, 'Order must render the section panel');
assert.match(cutPack, /<OffcutPlanPanel layout=\{\{ offcutPlan \} as LayoutResult\} compact \/>/, 'Cut pack must render the section panel');
assert.match(layout, /OffcutSectionList/, 'Measure screen must render section blocks');
assert.match(layout, /offcutSectionsForFace/, 'Measure face sheet must filter sections by face');
assert.match(layout, /offcut-section-block/, 'Measure roof must draw offcut section blocks');
assert.match(layout, /data-mother-color=\{section\.motherColor\}/, 'Measure block must carry mother colour');
assert.match(layout, /All roof sections/, 'Measure phone layers must offer all roof sections');
assert.match(layout, /setOffcutSheet\(\{ faceId: plane\.id \}\)/, 'Tapping a roof face on phone must open its sections');
assert.match(layout, /setOffcutSheet\(\{ faceId: activeMobilePack\.planeId \}\)/, 'Tapping the +N off chip must open that face sections');
assert.doesNotMatch(layout, /OffcutPieceList/, 'Measure must not list individual offcut pieces');
assert.match(viewer, /OffcutSectionList/, '3D Sheets legend must render section blocks');
assert.match(viewer, /sheet-source-sections/, '3D Sheets view must mark the section legend');
assert.match(viewer, /fullHeight: true/, '3D sheet map must paint destination row-range blocks');
assert.doesNotMatch(viewer, /OffcutPieceList/, '3D Sheets legend must not list individual offcut pieces');
assert.match(sectionsUi, /OffcutSectionShape/, 'Section card must draw a real block shape');
assert.match(sectionsUi, /data-testid="offcut-section-card"/, 'Section card must be one block card');
assert.match(sectionsUi, /style=\{\{ borderLeftColor: section\.motherColor \}\}/, 'Section card must use mother colour');
assert.match(sectionsUi, /REUSED/, 'Reused blocks must be marked');
assert.match(sectionsUi, /KEPT SPARE/, 'Kept spare blocks must be marked');
assert.match(sectionsUi, /MOTHER/, 'Mother blocks must be marked');
assert.match(adapter, /offcutPlan\.offcutSections = buildOffcutSections/, 'Engine adapter must store sections');
assert.match(mesh, /fullHeight/, '3D mesh builder must support full-height section blocks');

console.log('✓ offcut sections group the engine data, map every block to a real destination, and keep mother colours stable and different');
