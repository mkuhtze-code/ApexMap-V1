import { describe, it } from 'node:test';
import assert from 'node:assert';
import { recalculateQuoteWithDynamicMatrix } from '../pricingMatrix';
import { resolveFlashingUnitRate, resolveTrayUnitRate } from '../pricingSource';
import { INITIAL_PRICING_CATALOGUE } from '../../data/pricingCatalogue';
import { Quote } from '../../types/crm';

console.log('--- Starting Modular Dynamic Pricing Matrix Test Suite ---');

// Test 1: Tray dynamic rate calculation for Super Seam 38mm in Vitor+ at 450mm
const tray450 = resolveTrayUnitRate(
  'Archtech Super Seam 38mm' as any,
  'Kiwicolour® Vitor+ PVDF (The Roofing Store)' as any,
  450,
  INITIAL_PRICING_CATALOGUE
);
const tray450M2 = +(tray450.sellNZD * tray450.linearFactor).toFixed(2);
console.log('Test 1: Tray at 450mm pan:', {
  costPerLm: tray450.costNZD,
  sellPerLm: tray450.sellNZD,
  sellPerM2: tray450M2,
  slitWidthMm: tray450.slitWidthMm,
  source: tray450.source
});
assert.strictEqual(tray450.sellNZD, 34.50, 'Standard 450mm tray should equal the $34.50 price-book rate');
assert.strictEqual(tray450.costNZD, 26.50, 'Standard 450mm tray should use the $26.50 price-book cost');
assert.strictEqual(tray450.slitWidthMm, 540, 'Blank width should be 450 + 90 = 540mm');
assert.strictEqual(tray450.source, 'price-book', 'Known tray must come from the price book');

// Test 2: Changing pan size to 300mm recalculates the rate from the same source
const tray300 = resolveTrayUnitRate(
  'Archtech Super Seam 38mm' as any,
  'Kiwicolour® Vitor+ PVDF (The Roofing Store)' as any,
  300,
  INITIAL_PRICING_CATALOGUE
);
const tray300M2 = +(tray300.sellNZD * tray300.linearFactor).toFixed(2);
console.log('Test 2: Tray at 300mm pan:', {
  costPerLm: tray300.costNZD,
  sellPerLm: tray300.sellNZD,
  sellPerM2: tray300M2,
  slitWidthMm: tray300.slitWidthMm
});
assert.ok(tray300.sellNZD < tray450.sellNZD, '300mm tray should have a lower linear metre rate due to narrower blank width');
assert.strictEqual(tray300.slitWidthMm, 390, 'Blank width for 300mm pan should be 300 + 90 = 390mm');
assert.ok(tray300M2 > tray450M2, '300mm tray needs more seams per m2, so the m2 rate is higher');

// Test 3: Flashing rate comes from the same price-book source
const flashingApron = resolveFlashingUnitRate(
  'Apron / Abutment Flashing' as any,
  'Kiwicolour® Vitor+ PVDF (The Roofing Store)' as any,
  '301-450mm',
  3,
  INITIAL_PRICING_CATALOGUE
);
console.log('Test 3: Apron Flashing (301-450mm, 3 folds):', flashingApron);
assert.strictEqual(flashingApron.sellNZD, 39.00, 'Baseline 301-450mm Vitor+ flashing should be $39.00/lm');
assert.strictEqual(flashingApron.costNZD, 29.50, 'Baseline flashing cost should be $29.50/lm');
assert.strictEqual(flashingApron.source, 'price-book', 'Known flashing must come from the price book');

const flashingRidgeVent = resolveFlashingUnitRate(
  'Ridge Cap Vent' as any,
  'Kiwicolour® Vitor+ PVDF (The Roofing Store)' as any,
  '301-450mm',
  5, // 2 extra folds
  INITIAL_PRICING_CATALOGUE
);
console.log('Test 3b: Ventilated Ridge Cap (301-450mm, 5 folds + vent mesh):', flashingRidgeVent);
assert.strictEqual(flashingRidgeVent.costNZD, 36.50, '2 extra folds at $3.50 each should add $7.00 cost');
assert.strictEqual(flashingRidgeVent.sellNZD, 51.50, 'Total sell should be 39.00 + 7.00 + 5.50 = 51.50');

// Test 4: Dynamic quote recalculation on an open quote creates a new dated version
const mockQuote: any = {
  id: 'q-test-1',
  quoteNumber: 'ARCH-Q-2026-999-v1',
  baseQuoteNumber: 'ARCH-Q-2026-999',
  version: 1,
  status: 'sent',
  isLocked: false,
  issueDate: '2026-10-01',
  validUntil: '2026-10-31',
  roofAreaM2: 250,
  profile: 'Archtech Super Seam 38mm' as any,
  material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)' as any,
  colorName: 'FlaxPod',
  markupPercent: 15,
  marginPercent: 13,
  scopeZones: [
    {
      id: 'sz-1',
      title: 'Main Roof',
      application: 'Roofing',
      profile: 'Archtech Super Seam 38mm' as any,
      material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)' as any,
      colorName: 'FlaxPod',
      areaM2: 250,
      trayPanWidthMm: 450,
      calculatedLinearMetres: 555.5,
      ratePerLm: 39.68,
      totalNZD: 22042.24,
      pitchDegrees: 5
    }
  ],
  flashings: [
    {
      id: 'fl-1',
      name: 'Ridge Vent',
      type: 'Ridge Cap Vent' as any,
      girthTier: '301-450mm',
      material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)' as any,
      lengthLm: 20,
      foldsCount: 3,
      baseRatePerLm: 39.00,
      extraFoldRatePerLm: 0,
      calculatedRatePerLm: 39.00,
      totalNZD: 897.00
    }
  ],
  subtotalNZD: 22939.24,
  gstNZD: 3440.89,
  totalNZD: 26380.13,
  clientName: 'Test Client',
  clientEmail: 'test@example.com',
  clientPhone: '021 111 222',
  architect: 'Test Studio',
  siteAddress: '10 Queen St, Auckland',
  region: 'Auckland',
  windZone: 'High' as any,
  exposureZone: 'Zone C (Medium)' as any,
  accessDifficulty: 'Single Storey Easy' as any,
  createdAt: '2026-10-01',
  expiresAt: '2026-10-31'
};

const recalcResult = recalculateQuoteWithDynamicMatrix(
  mockQuote,
  INITIAL_PRICING_CATALOGUE,
  {
    material: 'The Roofing Store MagnaFlow®' as any,
    panWidthMm: 400
  }
);

console.log('Test 4: Recalculated quote versioning:', {
  oldQuoteStatus: recalcResult.updatedPreviousQuote?.status,
  newQuoteNumber: recalcResult.newQuote.quoteNumber,
  newQuoteVersion: recalcResult.newQuote.version,
  newMaterial: recalcResult.newQuote.material,
  newTotal: recalcResult.newQuote.totalNZD
});

assert.strictEqual(recalcResult.updatedPreviousQuote?.status, 'superseded', 'Old quote must be marked superseded');
assert.strictEqual(recalcResult.newQuote.version, 2, 'New quote must be version 2');
assert.strictEqual(recalcResult.newQuote.quoteNumber, 'ARCH-Q-2026-999-v2', 'New quote number must end with -v2');
assert.strictEqual(recalcResult.newQuote.material, 'The Roofing Store MagnaFlow®');
assert.strictEqual(recalcResult.newQuote.roofAreaM2, 250, 'Raw roof area quantity must remain identical');

// Test 4b: A pan switch reprices from the price book, not the old matrix.
const panOnlyResult = recalculateQuoteWithDynamicMatrix(
  mockQuote,
  INITIAL_PRICING_CATALOGUE,
  { panWidthMm: 300 }
);
assert.strictEqual(
  panOnlyResult.newQuote.materialCostNZD,
  15950,
  '300mm pan must scale the $26.50 book cost by 390/540 and 1000/300 lm/m2'
);
assert.strictEqual(
  panOnlyResult.newQuote.flashingsCostNZD,
  590,
  'Ridge flashing must use the $29.50 book cost, not the matrix bending rate'
);

// Test 5: Legal Lock on Accepted Quote
const acceptedQuote: Quote = {
  ...mockQuote,
  status: 'accepted',
  isLocked: true
};

assert.throws(
  () => {
    recalculateQuoteWithDynamicMatrix(acceptedQuote, INITIAL_PRICING_CATALOGUE);
  },
  /Accepted quotes are legally locked/,
  'Accepted quotes must be legally locked against matrix recalculations'
);
console.log('Test 5: Legal lock verified on accepted quote ✓');

console.log('ALL 5 MODULAR DYNAMIC PRICING MATRIX TESTS PASSED DETERMINISTICALLY! ✓');
