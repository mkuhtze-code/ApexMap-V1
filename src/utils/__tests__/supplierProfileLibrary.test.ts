import assert from 'node:assert/strict';
import {
  createDefaultWallProfiles,
  DEFAULT_PROFILE_SUPPLIERS,
  DEFAULT_ROOF_PROFILE_IDS,
  normaliseWallProfile,
  type WallProfile
} from '../../types/wallProfiles';
import {
  ensureDefaultWallProfiles,
  readProfileSuppliersFromCatalogue,
  removeWallProfileFromList,
  supplierForProfile,
  upsertSupplierInList
} from '../wallProfileLibrary';
import {
  applyProfileToOffcutConfig,
  applyProfileToSheetSpec,
  describeProfileLayRule,
  offcutRuleForProfile,
  resolveRoofProfileForJob
} from '../offcutProfileRuntime';
import {
  DEFAULT_OFFCUT_CONFIG,
  describeLayRule,
  normalizeOffcutConfig,
  offcutProfileKeyForFamily,
  validateLayAttempt
} from '../offcutPlan/config';
import { keepLengthMm, keepWidthMm, newSheetPiece, planOffcuts, type OffcutNeedInput } from '../offcutPlan/engine';
import { buildWallProfileCsvTemplate, parseWallProfileCsv } from '../wallProfileCsv';

console.log('--- Supplier and profile library tests ---');

const profiles = createDefaultWallProfiles();

// 1. Defaults keep the old profiles and add the three roof starter profiles.
assert.ok(profiles.some((p) => p.id === 'wp-nz-weatherboard-150'));
assert.ok(profiles.some((p) => p.id === 'wp-sample-tray-corrugate-762'));
const corrugate = profiles.find((p) => p.id === DEFAULT_ROOF_PROFILE_IDS.corrugate)!;
const standing = profiles.find((p) => p.id === DEFAULT_ROOF_PROFILE_IDS.standing_seam)!;
const trapezoidal = profiles.find((p) => p.id === DEFAULT_ROOF_PROFILE_IDS.trapezoidal)!;
assert.equal(corrugate.hiddenFixing, false);
assert.equal(corrugate.turn180Allowed, true);
assert.equal(corrugate.kerfMm, 3);
assert.equal(standing.hiddenFixing, true);
assert.equal(standing.backLayAllowed, false);
assert.equal(standing.turn180Allowed, false);
assert.equal(standing.layRule, 'hidden_fixing');
assert.equal(trapezoidal.roofFamily, 'trapezoidal');
assert.equal(trapezoidal.backLayAllowed, true);

// 2. Suppliers: starter list, add/edit, link a profile, and keep default profiles safe.
const suppliers = readProfileSuppliersFromCatalogue({});
assert.equal(suppliers.length, DEFAULT_PROFILE_SUPPLIERS.length);
const addedSupplier = upsertSupplierInList(suppliers, {
  id: 'sup-test',
  name: 'Test Roofing',
  contactName: 'Sam',
  phone: '021 555 000',
  email: 'sam@test.co.nz',
  address: '1 Yard Road',
  notes: ''
});
assert.equal(addedSupplier.length, suppliers.length + 1);
assert.equal(supplierForProfile(corrugate, addedSupplier)?.id, 'sup-standard-nz');
const renamed = upsertSupplierInList(addedSupplier, { ...addedSupplier[addedSupplier.length - 1], name: 'Test Roofing Ltd' });
assert.ok(renamed.some((s) => s.name === 'Test Roofing Ltd'));
assert.equal(
  removeWallProfileFromList(profiles, DEFAULT_ROOF_PROFILE_IDS.corrugate).length,
  profiles.length,
  'Default profiles stay even if remove is called'
);

// 3. Profile fields round-trip and normalise: hidden fixing forces one-way lay.
const custom: WallProfile = normaliseWallProfile({
  ...corrugate,
  id: 'wp-custom-1',
  name: 'Owner Corrugate',
  supplierId: 'sup-test',
  supplier: 'Test Roofing',
  stockLengthsMm: [4200, 4800],
  kerfMm: 5,
  minKeepLengthMm: 350,
  minKeepWidthMm: 420,
  turn180Allowed: false,
  backLayAllowed: false,
  isDefault: false
});
assert.deepEqual(custom.stockLengthsMm, [4200, 4800]);
assert.equal(custom.kerfMm, 5);
assert.equal(custom.minKeepLengthMm, 350);
assert.equal(custom.minKeepWidthMm, 420);
assert.equal(custom.turn180Allowed, false);
assert.equal(custom.backLayAllowed, false);
const forcedHidden = normaliseWallProfile({ ...custom, hiddenFixing: true, backLayAllowed: true, turn180Allowed: true });
assert.equal(forcedHidden.layRule, 'hidden_fixing');
assert.equal(forcedHidden.backLayAllowed, false);
assert.equal(forcedHidden.turn180Allowed, false);

// 4. Roof job resolves the active library profile by family and by name.
const editedLibrary = ensureDefaultWallProfiles([...profiles, custom]);
assert.equal(
  resolveRoofProfileForJob('trapezoidal_5rib', null, editedLibrary).id,
  DEFAULT_ROOF_PROFILE_IDS.trapezoidal
);
assert.equal(resolveRoofProfileForJob('corrugate', null, editedLibrary).id, DEFAULT_ROOF_PROFILE_IDS.corrugate);
assert.equal(
  resolveRoofProfileForJob('corrugate', 'Owner Corrugate', editedLibrary).id,
  'wp-custom-1',
  'An exact profile name on the job wins'
);

// 5. Sheet spec uses profile cover width, stock max length and end lap.
const baseSpec = { coverWidth: 0.762, maxLength: 6, endLap: 0.15, overhang: 0.05 };
const customSpec = applyProfileToSheetSpec(baseSpec, custom);
assert.equal(customSpec.coverWidth, 0.762);
assert.equal(customSpec.maxLength, 4.8);
assert.equal(customSpec.endLap, custom.endLapMm / 1000);
const wideSpec = applyProfileToSheetSpec(baseSpec, { ...custom, coverWidthMm: 900, stockLengthsMm: [] });
assert.equal(wideSpec.coverWidth, 0.9);
assert.equal(wideSpec.maxLength, 6, 'Empty stock list stays form to cut length');

// 6. Offcut rule carries every engine value and the engine uses stock, kerf and keep limits.
const rule = offcutRuleForProfile(custom);
assert.deepEqual(rule.stockLengthsMm, [4200, 4800]);
assert.equal(rule.kerfMm, 5);
assert.equal(rule.minKeepLengthMm, 350);
assert.equal(rule.minKeepWidthMm, 420);
assert.equal(rule.backLayAllowed, false);
assert.equal(rule.symmetric, false);
const hiddenRule = offcutRuleForProfile(standing);
assert.equal(hiddenRule.layRule, 'hidden_fixing');
assert.equal(hiddenRule.backLayAllowed, false);
assert.equal(validateLayAttempt('hidden_fixing', 'back_lay', 'standing_seam').allowed, false);
assert.equal(validateLayAttempt('long_run', 'back_lay', 'corrugate_762', false).allowed, false);
assert.equal(validateLayAttempt('long_run', 'back_lay', 'corrugate_762', true).allowed, true);
assert.match(describeLayRule('long_run', 'corrugate_762', false), /switched off/i);
assert.match(describeProfileLayRule(standing), /Hidden fixing/i);

const baseCfg = normalizeOffcutConfig(DEFAULT_OFFCUT_CONFIG);
const profileCfg = applyProfileToOffcutConfig(baseCfg, custom, 'corrugate');
assert.equal(keepLengthMm(profileCfg), 350);
assert.equal(keepWidthMm(profileCfg), 420);
assert.equal(profileCfg.kerfMm, 5);
const key = offcutProfileKeyForFamily('corrugate');
assert.equal(profileCfg.profiles[key]?.stockLengthsMm?.join(','), '4200,4800');
assert.equal(profileCfg.profiles[key]?.backLayAllowed, false);

const rectNeed = (lengthMm: number): OffcutNeedInput => {
  const poly = newSheetPiece(lengthMm, 762);
  return {
    id: 'need-1',
    faceId: 'faceA',
    faceCode: 'A',
    faceName: 'Face A',
    faceColor: '#2563eb',
    faceSequence: 0,
    colIndex: 1,
    polygon: poly,
    drawing: poly,
    direction: 'LTR',
    poolKey: 'mat|gauge|corrugate',
    groupKey: 'roof'
  };
};
const runPlan = (profile: WallProfile) => {
  const cfg = applyProfileToOffcutConfig(baseCfg, profile, 'corrugate');
  const profileRule = cfg.profiles[key]!;
  const maxStock = Math.max(...(profileRule.stockLengthsMm || [1000]));
  return planOffcuts([rectNeed(1000)], {
    coverWidthMm: 762,
    maxLengthMm: maxStock,
    sheetOrderMode: 'practical',
    config: cfg,
    symmetric: profileRule.symmetric === true,
    stockLengthsMm: profileRule.stockLengthsMm
  });
};
const plan3600 = runPlan({ ...custom, stockLengthsMm: [3600] });
assert.equal(plan3600.sheets[0].lengthMm, 3600, 'Planned sheet follows the profile stock length');
const plan4200 = runPlan({ ...custom, stockLengthsMm: [4200] });
assert.equal(plan4200.sheets[0].lengthMm, 4200, 'Editing the profile stock length changes the plan');
assert.ok(plan3600.sheets[0].kerfAreaMm2 > 0, 'Profile kerf is used by the engine');

// 7. CSV: template clean, new columns readable, and bad rows keep plain errors.
const template = buildWallProfileCsvTemplate();
const templatePreview = parseWallProfileCsv(template);
assert.equal(templatePreview.errorCount, 0, 'Template still previews cleanly');
const csv = [
  'name,supplier,cover_width_mm,category,kerf_mm,min_keep_length_mm,min_keep_width_mm,hidden_fixing,back_lay_allowed,turn_180_allowed,roof_family,stock_lengths_mm,price_book_items',
  'Bad Kerf Roof,Test Roofing,762,long_run_tray,abc,350,420,no,yes,yes,corrugate,4200;4800,',
  'Good Hidden Roof,Test Roofing,762,long_run_tray,4,320,380,yes,yes,yes,standing_seam,4800;6000,pb-1;pb-2'
].join('\n');
const preview = parseWallProfileCsv(csv);
assert.equal(preview.rows.length, 2);
const badRow = preview.rows.find((r) => r.name === 'Bad Kerf Roof')!;
assert.equal(badRow.status, 'error');
assert.equal(badRow.profile, undefined);
assert.ok(badRow.messages.some((m) => /Kerf is "abc", which is not a number/.test(m)));
const goodRow = preview.rows.find((r) => r.name === 'Good Hidden Roof')!;
assert.notEqual(goodRow.status, 'error');
const good = goodRow.profile!;
assert.equal(good.kerfMm, 4);
assert.equal(good.minKeepLengthMm, 320);
assert.equal(good.minKeepWidthMm, 380);
assert.equal(good.hiddenFixing, true);
assert.equal(good.layRule, 'hidden_fixing');
assert.equal(good.backLayAllowed, false);
assert.equal(good.turn180Allowed, false, 'Hidden fixing turns 180 degree turning off');
assert.equal(good.roofFamily, 'standing_seam');
assert.equal(good.application, 'both');
assert.deepEqual(good.stockLengthsMm, [4800, 6000]);
assert.deepEqual(good.priceBookItemIds, ['pb-1', 'pb-2']);

console.log('Supplier and profile library tests passed.');
