import assert from 'node:assert/strict';
import { INITIAL_PRICING_CATALOGUE } from '../../data/pricingCatalogue';
import type { MasterPricingCatalogue, Quote } from '../../types/crm';
import {
  checkOrderLinesPriceBook,
  checkPriceBook,
  checkQuotePriceBook,
  formatPriceBookRevision,
  getPriceBookRevision,
  stampCataloguePriceBookRevision,
  stampQuotePriceBookRevision,
  type PriceBookRuntime
} from '../priceBookGate';

const healthy = JSON.parse(JSON.stringify(INITIAL_PRICING_CATALOGUE)) as MasterPricingCatalogue;
healthy.priceBookRevision = 1;
healthy.priceBookRevisionDate = '2026-12-01';
healthy.priceBookUpdatedAt = '2026-12-01T00:00:00.000Z';

function quoteWith(rows: Quote['spreadsheetRows']): Quote {
  return {
    id: 'quote-test',
    quoteNumber: 'Q-TEST-001',
    version: 1,
    status: 'draft',
    profile: 'Archtech Super Seam 38mm' as Quote['profile'],
    material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)' as Quote['material'],
    spreadsheetRows: rows,
    quoteRows: rows,
    items: []
  } as unknown as Quote;
}

// 1. Missing table blocks, with a plain message and a fix.
{
  const runtime: PriceBookRuntime = {
    catalogue: healthy,
    loadStatus: 'missing_table',
    loadError: 'relation "public.pricing_catalogue" does not exist'
  };
  const result = checkPriceBook(healthy, runtime);
  assert.equal(result.ok, false);
  assert.equal(result.status, 'missing_table');
  assert.match(result.title, /price book/i);
  assert.match(result.message, /pricing_catalogue/);
  assert.match(result.fix, /back office/i);
  assert.match(result.fix, /005_pricing_catalogue\.sql/);

  const quoteResult = checkQuotePriceBook(quoteWith([]), healthy, runtime);
  assert.equal(quoteResult.ok, false);
  assert.equal(quoteResult.status, 'missing_table');
}

// Missing default row also blocks.
{
  const result = checkPriceBook(healthy, {
    catalogue: healthy,
    loadStatus: 'missing_row'
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, 'missing_row');
}

// 2. Empty price book blocks.
{
  const emptyCatalogue: MasterPricingCatalogue = {
    ...healthy,
    priceBook: []
  };
  const result = checkPriceBook(emptyCatalogue, {
    catalogue: emptyCatalogue,
    loadStatus: 'ok'
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, 'empty');
  assert.match(result.title, /empty/i);

  const loadEmpty = checkPriceBook(healthy, {
    catalogue: healthy,
    loadStatus: 'empty'
  });
  assert.equal(loadEmpty.ok, false);
  assert.equal(loadEmpty.status, 'empty');
}

// 3. A product with no price blocks sending and is named.
{
  const quote = quoteWith([
    {
      id: 'row-1',
      sectionId: 'sec-1',
      itemCode: 'UNKNOWN-PRODUCT-99',
      description: 'Mystery Ridge Vent 999',
      category: 'Flashings',
      quantity: 10,
      unit: 'lm',
      wastagePercent: 0,
      unitCostNZD: 12,
      markupPercent: 20,
      unitSellNZD: 14.4,
      totalNZD: 144
    }
  ]);
  const result = checkQuotePriceBook(quote, healthy, {
    catalogue: healthy,
    loadStatus: 'ok'
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, 'missing_products');
  assert.deepEqual(result.products, ['Mystery Ridge Vent 999']);
  assert.match(result.title, /1 product has no price/i);
  assert.match(result.message, /no price/i);
  assert.match(result.fix, /back office/i);

  const noPriceRow = quoteWith([
    {
      id: 'row-np',
      sectionId: 'sec-1',
      itemCode: 'TRS-SS38-VIT',
      description: 'Archtech Super Seam 38mm (Kiwicolour Vitor+)',
      category: 'Roofing Trays',
      quantity: 5,
      unit: 'lm',
      wastagePercent: 0,
      unitCostNZD: 20,
      markupPercent: 20,
      unitSellNZD: 24,
      totalNZD: 120,
      noPrice: true
    }
  ]);
  const noPriceResult = checkQuotePriceBook(noPriceRow, healthy, {
    catalogue: healthy,
    loadStatus: 'ok'
  });
  assert.equal(noPriceResult.ok, false);
  assert.equal(noPriceResult.status, 'missing_products');

  const orderLineResult = checkOrderLinesPriceBook(
    [{ itemDescription: 'Mystery Ridge Vent 999', category: 'Flashings' }],
    healthy,
    { catalogue: healthy, loadStatus: 'ok' }
  );
  assert.equal(orderLineResult.ok, false);
  assert.equal(orderLineResult.status, 'missing_products');
}

// 4. Healthy book allows matching products.
{
  const quote = quoteWith([
    {
      id: 'row-ok',
      sectionId: 'sec-1',
      itemCode: 'TRS-SS38-VIT',
      description: 'Archtech Super Seam 38mm (Kiwicolour Vitor+)',
      category: 'Roofing Trays',
      quantity: 100,
      unit: 'lm',
      wastagePercent: 5,
      unitCostNZD: 20,
      markupPercent: 20,
      unitSellNZD: 24,
      totalNZD: 2400,
      profile: 'Archtech Super Seam 38mm' as Quote['profile'],
      material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)' as Quote['material'],
      matrixType: 'tray'
    }
  ]);
  const runtime: PriceBookRuntime = { catalogue: healthy, loadStatus: 'ok' };
  assert.equal(checkPriceBook(healthy, runtime).ok, true);
  assert.equal(checkQuotePriceBook(quote, healthy, runtime).ok, true);
  assert.equal(
    checkOrderLinesPriceBook(
      [{ itemDescription: 'Archtech Super Seam 38mm (Kiwicolour Vitor+)' }],
      healthy,
      runtime
    ).ok,
    true
  );
  // A quote with no rows still checks its main profile and material.
  assert.equal(checkQuotePriceBook(quoteWith([]), healthy, runtime).ok, true);
}

// 5. Revision stamp appears on a quote, and back-office price edits bump it.
{
  const stamped = stampQuotePriceBookRevision(quoteWith([]), {
    ...healthy,
    priceBookRevision: 7,
    priceBookRevisionDate: '2026-12-20'
  });
  assert.equal(stamped.priceBookRevision?.revision, 7);
  assert.equal(stamped.priceBookRevision?.date, '2026-12-20');
  assert.match(formatPriceBookRevision(stamped.priceBookRevision), /Rev 7/);

  const unchanged = stampCataloguePriceBookRevision(healthy, { ...healthy });
  assert.equal(getPriceBookRevision(unchanged).revision, 1);

  const edited = {
    ...healthy,
    priceBook: healthy.priceBook.map((item, index) =>
      index === 0 ? { ...item, sellPriceNZD: item.sellPriceNZD + 1 } : item
    )
  };
  const bumped = stampCataloguePriceBookRevision(healthy, edited);
  assert.equal(getPriceBookRevision(bumped).revision, 2);
  assert.equal(getPriceBookRevision(bumped).date.length, 10);
}

console.log('priceBookStop tests passed');
