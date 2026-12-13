import assert from 'node:assert/strict';
import { INITIAL_PRICING_CATALOGUE } from '../../data/pricingCatalogue';
import { SUPER_SEAM_38_KIT } from '../../data/systemKits';
import type { Quote } from '../../types/crm';
import type { RoofFacts } from '../../types/systemKit';
import { resolveSystemKit } from '../systemKitResolver';
import { applySystemKitToQuote } from '../systemKitQuote';

const facts: RoofFacts = {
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
  panWidthMm: 450,
  material: SUPER_SEAM_38_KIT.material
};

const quote = {
  id: 'q-kit-1',
  quoteNumber: 'QT-KIT-1',
  status: 'draft',
  clientName: 'Test Client',
  clientEmail: 'test@example.com',
  clientPhone: '',
  architect: '',
  siteAddress: '1 Test Road',
  region: 'Auckland',
  windZone: 'High',
  exposureZone: 'Zone C (Medium)',
  accessDifficulty: 'Single Storey Easy',
  profile: SUPER_SEAM_38_KIT.profile,
  material: SUPER_SEAM_38_KIT.material,
  colorName: 'FlaxPod',
  roofAreaM2: 180,
  markupPercent: 18,
  marginPercent: 15,
  markupAmountNZD: 0,
  costTotalNZD: 0,
  materialCostNZD: 0,
  materialTotalNZD: 0,
  flashingsCostNZD: 0,
  flashingsTotalNZD: 0,
  hardwareCostNZD: 0,
  hardwareTotalNZD: 0,
  freightCostNZD: 0,
  freightTotalNZD: 0,
  labourCostNZD: 0,
  labourTotalNZD: 0,
  spreadsheetSections: [],
  spreadsheetRows: [
    {
      id: 'row-manual',
      sectionId: 'sec-manual',
      description: 'Manual row',
      category: 'Roof Cladding',
      quantity: 1,
      unit: 'ea',
      wastagePercent: 0,
      unitCostNZD: 10,
      markupPercent: 20,
      unitSellNZD: 12,
      totalNZD: 12
    }
  ],
  quoteSections: [],
  quoteRows: [],
  scopeZones: [],
  flashings: [],
  hardwareItems: [],
  freightItems: [],
  labourItems: [],
  upgrades: [],
  subtotalNZD: 0,
  gstNZD: 0,
  totalNZD: 0,
  createdAt: '2026-12-01',
  expiresAt: '2099-12-31',
  auditTrail: []
} as unknown as Quote;

const resolution = resolveSystemKit(SUPER_SEAM_38_KIT, facts, INITIAL_PRICING_CATALOGUE);
assert.ok(resolution.lines.length > 10, 'The kit must resolve a full bill');
assert.equal(resolution.exceptions.filter((item) => item.severity === 'stop').length, 0);

const appliedAt = '2026-12-13T00:00:00.000Z';
const applied = applySystemKitToQuote({ quote, resolution, facts, appliedAt });
const kitRows = applied.spreadsheetRows?.filter((row) => row.id.startsWith('row-kit-')) || [];

assert.ok(kitRows.length > 10, 'The quote must receive the kit rows');
assert.ok(
  kitRows.every((row) => row.autoFilled && row.autoSource === 'System kit'),
  'Every kit row must carry the auto mark'
);
assert.equal(
  applied.spreadsheetRows?.filter((row) => row.id === 'row-manual').length,
  1,
  'Manual rows must stay'
);
assert.equal(applied.appliedSystemKit?.id, SUPER_SEAM_38_KIT.id);
assert.equal(applied.lastTakeoffSource, 'system-kit');
assert.equal(applied.lastTakeoffAppliedAt, appliedAt);
assert.ok((applied.costTotalNZD || 0) > 0, 'The kit must keep a cost total');
assert.ok((applied.totalNZD || 0) > (applied.costTotalNZD || 0), 'Sell must exceed cost');
assert.ok((applied.materialTotalNZD || 0) > 0);
assert.ok((applied.flashingsTotalNZD || 0) > 0);
assert.ok((applied.labourTotalNZD || 0) > 0);
assert.ok((applied.freightTotalNZD || 0) > 0);

const twice = applySystemKitToQuote({
  quote: applied,
  resolution,
  facts,
  appliedAt: '2026-12-13T01:00:00.000Z'
});
const twiceKitRows = twice.spreadsheetRows?.filter((row) => row.id.startsWith('row-kit-')) || [];
assert.equal(twiceKitRows.length, kitRows.length, 'A second apply must not duplicate kit rows');
assert.equal(
  twice.spreadsheetRows?.filter((row) => row.id === 'row-manual').length,
  1,
  'A second apply must not duplicate manual rows'
);

console.log('✓ System kit quote apply, auto marks and idempotency checks passed');
