import assert from 'node:assert/strict';
import { parseWallProfileCsv } from '../wallProfileCsv';
import { createDefaultWallProfiles } from '../../types/wallProfiles';
import {
  mergeWallProfilesIntoLibrary,
  readWallProfilesFromCatalogue,
  setActiveWallProfiles
} from '../wallProfileLibrary';
import { buildWallQuoteRows, buildWallTakeoff } from '../wallTakeoff';
import { WALL_DEMO_MODEL } from '../../data/wallDemoModel';

console.log('--- Starting wall profile CSV import tests ---');

// Test supplier file (made-up suppliers and products) used the same way the owner would import it.
const SUPPLIER_CSV = [
  'Product,Manufacturer,Profile Type,Effective Cover (mm),BMT (mm),Rate per lm,Stock Lengths (m),Finish,Colour',
  'Corrugate 762,TEST Tray,metal tray,762,0.55,28.50,3.0|4.8|6.0,Powder coat,Ironstone',
  'Trapezoid 760,TEST Tray,metal tray,760,0.55,29.75,3.0|4.8|6.0,Powder coat,FlaxPod',
  'Nu-Wall 40,TEST Nu-Wall,extruded aluminium,40,1.6,64.00,4.0|5.0,Powder coat,Matte Black',
  'Nu-Wall 90,TEST Nu-Wall,extruded aluminium,90,1.6,78.50,4.0|5.0,Anodised,Clear',
  'Sculptform 25,TEST Sculptform,extruded aluminium,25,1.2,52.00,3.0|4.8,Powder coat,White',
  'Bevelback 150,TEST Boards,weatherboard,150,18,22.40,4.8|6.1,Paint,Resene Gull Grey'
].join('\n');

// 1. All six rows read with the supplier headings: no errors, no missing columns.
const preview = parseWallProfileCsv(SUPPLIER_CSV);
assert.equal(preview.rows.length, 6, 'All six rows appear in the preview');
assert.equal(preview.errorCount, 0, 'No row is rejected');
assert.equal(preview.warningCount + preview.okCount, 6, 'Every row can be imported');
assert.deepEqual(preview.missingColumns, [], 'All required columns are found');
[
  'name',
  'supplier',
  'category',
  'cover_width_mm',
  'thickness_mm',
  'price_per_lm',
  'stock_lengths_mm',
  'finish',
  'colour_name'
].forEach((col) => {
  assert.ok(preview.headersFound.includes(col), `Column ${col} is matched from the supplier heading`);
});

// 2. The values land in the right fields.
const byName = (name: string) => preview.rows.find((r) => r.name === name)!;
const corrugate = byName('Corrugate 762').profile!;
assert.equal(corrugate.coverWidthMm, 762);
assert.equal(corrugate.sheetThicknessMm, 0.55, 'BMT (mm) is read as sheet thickness');
assert.deepEqual(corrugate.stockLengthsMm, [3000, 4800, 6000], 'Stock lengths in metres become mm');
assert.equal(corrugate.pricePerLm, 28.5);
assert.equal(corrugate.category, 'longrun_tray');
assert.equal(corrugate.direction, 'vertical');
assert.equal(corrugate.finish, 'powder_coat');
assert.equal(corrugate.colourName, 'Ironstone');
assert.equal(corrugate.colourHex, '#3b3d3c');
assert.equal(corrugate.ribHeightMm, 16, 'A tray with no rib data gets a real corrugation');
assert.equal(corrugate.ribCentresMm, 76);
assert.equal(corrugate.flashingRatePerLm, 24, 'Tray flashings fall back to the tray starter rate');
assert.equal(corrugate.battenRatePerLm, 4.2);
assert.equal(corrugate.cavityRatePerM2, 6.5);
assert.ok(
  byName('Corrugate 762').messages.some((m) => /flashing, batten or cavity rates/.test(m)),
  'Preview says starter rates were used for flashings, battens and cavity'
);

const nuWall90 = byName('Nu-Wall 90').profile!;
assert.equal(nuWall90.sheetThicknessMm, 1.6);
assert.equal(nuWall90.finish, 'anodised');
assert.equal(nuWall90.pricePerLm, 78.5);
assert.deepEqual(nuWall90.stockLengthsMm, [4000, 5000]);
assert.equal(nuWall90.category, 'extruded_aluminium');
assert.equal(nuWall90.flashingRatePerLm, 36, 'Aluminium flashings fall back to the aluminium starter rate');

const bevelback = byName('Bevelback 150').profile!;
assert.equal(bevelback.coverWidthMm, 150);
assert.equal(bevelback.sheetThicknessMm, 18);
assert.deepEqual(bevelback.stockLengthsMm, [4800, 6100]);
assert.equal(bevelback.pricePerLm, 22.4);
assert.equal(bevelback.finish, 'paint');
assert.equal(bevelback.colourName, 'Resene Gull Grey');
assert.equal(bevelback.colourHex, '#b6b4aa');
assert.equal(bevelback.category, 'horizontal_weatherboard');

// 3. Bad rows are rejected with a message a builder can act on.
const broken = SUPPLIER_CSV
  .replace('Corrugate 762,TEST Tray,metal tray,762,', 'Corrugate 762,TEST Tray,metal tray,,')
  .replace('29.75', 'abc');
const badPreview = parseWallProfileCsv(broken);
assert.equal(badPreview.errorCount, 2, 'Two bad rows are rejected');
assert.equal(badPreview.warningCount + badPreview.okCount, 4, 'The four good rows still import');
const badCover = badPreview.rows.find((r) => r.name === 'Corrugate 762')!;
assert.equal(badCover.status, 'error');
assert.ok(!badCover.profile, 'A rejected row has no profile to import');
assert.ok(
  badCover.messages.some((m) => /No cover width\. Enter the width one sheet covers in mm/.test(m)),
  'Missing cover message explains what to type'
);
const badRate = badPreview.rows.find((r) => r.name === 'Trapezoid 760')!;
assert.equal(badRate.status, 'error');
assert.ok(
  badRate.messages.some((m) => /Rate per lm is "abc", which is not a number/.test(m)),
  'Text rate message names the bad value and the unit'
);

// 4. Import merges into the library and the picker list shows all 6 new profiles.
const starters = createDefaultWallProfiles();
const merged = mergeWallProfilesIntoLibrary(
  starters,
  preview.rows.map((r) => r.profile!)
);
assert.equal(merged.added, 6);
assert.equal(merged.updated, 0);
const library = readWallProfilesFromCatalogue({ wallProfiles: merged.profiles });
assert.equal(library.length, starters.length + 6);
['Corrugate 762', 'Trapezoid 760', 'Nu-Wall 40', 'Nu-Wall 90', 'Sculptform 25', 'Bevelback 150'].forEach(
  (name) => assert.ok(library.some((p) => p.name === name), `${name} is in the library list`)
);

// 5. A wall on the demo job priced with imported rates carries sheets, flashings, battens and cavity.
setActiveWallProfiles(merged.profiles);
const basePlan = WALL_DEMO_MODEL.wallPlan!;
const pricedPlan = {
  ...basePlan,
  facets: basePlan.facets.map((f) => {
    if (f.code === 'C') {
      return { ...f, profileId: 'wp-imp-trapezoid-760', claddingType: 'profiled_metal' as const };
    }
    if (f.code === 'A') {
      return { ...f, profileId: 'wp-imp-bevelback-150', claddingType: 'weatherboard' as const };
    }
    return f;
  })
};
const takeoff = buildWallTakeoff(pricedPlan);
const traySum = takeoff.profileSummaries.find((s) => s.profileId === 'wp-imp-trapezoid-760')!;
assert.ok(traySum, 'Imported tray profile is used by wall C');
assert.equal(traySum.profileName, 'Trapezoid 760');
assert.equal(traySum.supplier, 'TEST Tray');
assert.equal(traySum.pricePerLm, 29.75);
assert.equal(traySum.flashingRatePerLm, 24);
assert.equal(traySum.battenRatePerLm, 4.2);
assert.equal(traySum.cavityRatePerM2, 6.5);
assert.ok(traySum.sheetCount > 0 && traySum.orderedLm > 0, 'Tray sheets are counted and measured');
assert.ok(traySum.flashings.totalLm > 0, 'Flashings are measured');
assert.ok(traySum.battensLm > 0, 'Battens are measured');
assert.ok(traySum.cavityM2 > 0, 'Cavity area is measured');

const rows = buildWallQuoteRows({ takeoff, sectionId: 'sec-apex-walls' });
const find = (code: string) => rows.find((r) => r.itemCode === code);
const round2 = (n: number) => +n.toFixed(2);

const claddingRow = find('WALL-WP-IMP-TRAPEZOID-760')!;
assert.ok(claddingRow, 'Tray cladding row is priced into the quote');
assert.equal(claddingRow.category, 'Wall Cladding');
assert.equal(claddingRow.unitCostNZD, 29.75, 'Cladding uses the imported rate per lm');
assert.equal(claddingRow.quantity, traySum.orderedLm);
assert.equal(claddingRow.totalNZD, round2(traySum.orderedLm * 29.75 * 1.18));
assert.equal(claddingRow.supplier, 'TEST Tray');

const flashingRows = rows.filter((r) => r.itemCode === 'WALL-FLASH-SET');
const trayFlashingRow = flashingRows.find((r) => (r.description || '').includes('Trapezoid 760'))!;
assert.ok(trayFlashingRow, 'Flashing row is priced for the imported tray profile');
assert.equal(trayFlashingRow.category, 'Flashings');
assert.equal(trayFlashingRow.unitCostNZD, 24);
assert.equal(trayFlashingRow.quantity, traySum.flashings.totalLm);
assert.equal(trayFlashingRow.totalNZD, round2(traySum.flashings.totalLm * 24 * 1.18));

const trayBattens = rows.find(
  (r) => r.itemCode === 'WALL-BATTEN' && (r.description || '').includes('Trapezoid 760')
)!;
assert.ok(trayBattens, 'Batten row is priced for the imported tray profile');
assert.equal(trayBattens.unitCostNZD, 4.2);
assert.equal(trayBattens.quantity, traySum.battensLm);

const trayCavity = rows.find(
  (r) => r.itemCode === 'WALL-CAVITY' && (r.description || '').includes('Trapezoid 760')
)!;
assert.ok(trayCavity, 'Cavity row is priced for the imported tray profile');
assert.equal(trayCavity.unitCostNZD, 6.5);
assert.equal(trayCavity.quantity, traySum.cavityM2);

// Weatherboard face priced with the imported Bevelback 150 rate.
const wbSum = takeoff.profileSummaries.find((s) => s.profileId === 'wp-imp-bevelback-150')!;
assert.ok(wbSum, 'Imported weatherboard profile is used by wall A');
assert.equal(wbSum.pricePerLm, 22.4);
assert.equal(wbSum.flashingRatePerLm, 18);
const wbRow = rows.find((r) => r.itemCode === 'WALL-WP-IMP-BEVELBACK-150')!;
assert.equal(wbRow.unitCostNZD, 22.4);
assert.equal(wbRow.quantity, wbSum.orderedLm);
assert.ok(rows.some((r) => r.itemCode === 'WALL-FIX-500' && r.category === 'Hardware'), 'Fixings are priced');

console.log('Wall profile CSV import, picker list and priced quote tests passed.');
