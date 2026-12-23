/**
 * The shared price book gate.
 *
 * The owner keeps prices in the Apex back office. Every screen reads the same
 * shared price book. This module answers one question: can this action use the
 * price book, and if not, what is missing and how does the owner fix it?
 *
 * Built-in prices are placeholders only. If a product has no price book row it
 * is marked "no price" and the quote or order cannot be sent.
 */

import type {
  MasterPricingCatalogue,
  PriceBookItem,
  ProjectSalesOrder,
  Quote,
  SpreadsheetRow
} from '../types/crm';
import type { OrderPack as ExactOrderPack } from '../types/exactRoofing';

export interface PriceBookRevisionStamp {
  revision: number;
  date: string;
  label: string;
}

export type PriceBookLoadStatus =
  | 'local'
  | 'checking'
  | 'ok'
  | 'missing_table'
  | 'missing_row'
  | 'empty'
  | 'error';

export interface PriceBookRuntime {
  catalogue: MasterPricingCatalogue | null;
  loadStatus: PriceBookLoadStatus;
  loadError?: string;
}

export type PriceBookGateStatus =
  | 'healthy'
  | 'missing_table'
  | 'missing_row'
  | 'empty'
  | 'missing_products';

export interface PriceBookGateResult {
  ok: boolean;
  status: PriceBookGateStatus;
  title: string;
  message: string;
  fix: string;
  products: string[];
  revision: PriceBookRevisionStamp;
}

export interface PriceBookNeed {
  name: string;
  itemCode?: string;
  description?: string;
  category?: string;
  profile?: string;
  material?: string;
  girthTier?: string;
  matrixType?: string;
  noPrice?: boolean;
}

export const OPEN_BACK_OFFICE_EVENT = 'archtech-open-back-office';
const FALLBACK_DATE = '2026-01-01';

const defaultRuntime: PriceBookRuntime = {
  catalogue: null,
  loadStatus: 'local'
};

let runtime: PriceBookRuntime = defaultRuntime;
const listeners = new Set<() => void>();

export function setPriceBookRuntime(patch: Partial<PriceBookRuntime>): void {
  runtime = { ...runtime, ...patch };
  for (const listener of Array.from(listeners)) listener();
}

export function getPriceBookRuntime(): PriceBookRuntime {
  return runtime;
}

export function resetPriceBookRuntimeForTests(): void {
  runtime = defaultRuntime;
  for (const listener of Array.from(listeners)) listener();
}

export function subscribePriceBookRuntime(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Opens the Apex back office from any stop card. App listens for this event. */
export function openBackOffice(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_BACK_OFFICE_EVENT));
  }
}

export function getPriceBookRevision(
  catalogue: MasterPricingCatalogue | null | undefined
): PriceBookRevisionStamp {
  const rawRevision = Number(catalogue?.priceBookRevision);
  const revision =
    Number.isFinite(rawRevision) && rawRevision > 0 ? Math.floor(rawRevision) : 1;
  const rawDate =
    catalogue?.priceBookRevisionDate ||
    (catalogue?.priceBookUpdatedAt ? catalogue.priceBookUpdatedAt.slice(0, 10) : '') ||
    catalogue?.lastUpdatedDate ||
    FALLBACK_DATE;
  const date = String(rawDate).slice(0, 10);
  return {
    revision,
    date,
    label: `Price book Rev ${revision} · ${date}`
  };
}

function priceBookSignature(catalogue: MasterPricingCatalogue): string {
  try {
    return JSON.stringify(catalogue.priceBook ?? []);
  } catch {
    return '';
  }
}

/**
 * Stamp a new revision when the back office changes price book rows.
 * Other catalogue changes (profile library, wall profiles) do not bump it.
 */
export function stampCataloguePriceBookRevision(
  previous: MasterPricingCatalogue,
  updated: MasterPricingCatalogue
): MasterPricingCatalogue {
  const changed = priceBookSignature(previous) !== priceBookSignature(updated);
  if (!changed) return updated;
  const previousRevision = getPriceBookRevision(previous).revision;
  const now = new Date().toISOString();
  return {
    ...updated,
    priceBookRevision: previousRevision + 1,
    priceBookUpdatedAt: now,
    priceBookRevisionDate: now.slice(0, 10)
  };
}

export function stampQuotePriceBookRevision(
  quote: Quote,
  catalogue: MasterPricingCatalogue | null | undefined
): Quote {
  return { ...quote, priceBookRevision: getPriceBookRevision(catalogue) };
}

export function formatPriceBookRevision(
  stamp: PriceBookRevisionStamp | null | undefined
): string {
  if (!stamp) return 'Priced before price book revisions were recorded';
  return stamp.label || `Price book Rev ${stamp.revision} · ${stamp.date}`;
}

export function quotePriceBookLabel(quote: Quote): string {
  return formatPriceBookRevision(quote.priceBookRevision);
}

/* -------------------------------------------------------------------------- */
/* Product matching                                                           */
/* -------------------------------------------------------------------------- */

function norm(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[®™]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'mm',
  'm',
  'of',
  'to',
  'a',
  'in',
  'on',
  'per',
  'length',
  'standard'
]);

function tokens(value: unknown): string[] {
  return norm(value)
    .split(' ')
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word));
}

function tokenOverlap(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setB = new Set(b);
  const common = a.filter((word) => setB.has(word)).length;
  return common / Math.max(1, Math.min(a.length, b.length));
}

function textMatches(needText: string, itemText: string): boolean {
  const a = norm(needText);
  const b = norm(itemText);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 10 && b.length >= 10 && (a.includes(b) || b.includes(a))) return true;
  const aTokens = tokens(needText);
  const bTokens = tokens(itemText);
  if (Math.min(aTokens.length, bTokens.length) < 2) return false;
  return tokenOverlap(aTokens, bTokens) >= 0.65;
}

function profileMatches(needProfile: string, itemProfile: string): boolean {
  const a = norm(needProfile);
  const b = norm(itemProfile);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const aTokens = tokens(needProfile);
  const bTokens = tokens(itemProfile);
  if (Math.min(aTokens.length, bTokens.length) < 2) return false;
  const setB = new Set(bTokens);
  const common = aTokens.filter((word) => setB.has(word)).length;
  // "TRS Corrugate 0.55mm" matches "TRS Corrugate / Plumbdeck 0.55"
  return common >= 2 && common / Math.min(aTokens.length, bTokens.length) >= 0.6;
}

function priceBookItemMatchesNeed(item: PriceBookItem, need: PriceBookNeed): boolean {
  if (need.noPrice) return false;
  const needCode = norm(need.itemCode || need.name);
  const itemCode = norm(item.itemCode);
  const itemId = norm(item.id);
  if (needCode && (needCode === itemCode || needCode === itemId)) return true;

  const needsTray = need.matrixType === 'tray' || Boolean(need.profile);
  if (needsTray && need.profile && need.material && item.profile && item.material) {
    if (profileMatches(need.profile, item.profile) && textMatches(need.material, item.material)) {
      return true;
    }
  }

  if (need.matrixType === 'flashing' || need.girthTier) {
    if (
      need.material &&
      item.material &&
      textMatches(need.material, item.material) &&
      need.girthTier &&
      item.girthTier &&
      norm(need.girthTier) === norm(item.girthTier)
    ) {
      return true;
    }
  }

  const needTexts = [need.itemCode, need.description, need.name].filter(Boolean) as string[];
  for (const text of needTexts) {
    if (textMatches(text, item.name)) return true;
    if (item.specification && textMatches(text, item.specification)) return true;
  }

  // A tray or flashing row is never satisfied by an unrelated hardware row.
  if (needsTray && item.profile && item.material) return false;
  return false;
}

export function priceBookHasProduct(
  catalogue: MasterPricingCatalogue | null | undefined,
  need: PriceBookNeed
): boolean {
  const items = Array.isArray(catalogue?.priceBook) ? catalogue!.priceBook : [];
  if (items.length === 0) return false;
  return items.some((item) => priceBookItemMatchesNeed(item, need));
}

export function rowPriceBookNeed(row: SpreadsheetRow): PriceBookNeed {
  return {
    name: row.description || row.itemCode || 'Quote line',
    itemCode: row.itemCode,
    description: row.description,
    category: row.category,
    profile: row.profile,
    material: row.material,
    girthTier: row.girthTier,
    matrixType: row.matrixType,
    noPrice: row.noPrice
  };
}

export function quotePriceBookNeeds(quote: Quote): PriceBookNeed[] {
  const rows = [...(quote.quoteRows || []), ...(quote.spreadsheetRows || [])];
  const seen = new Set<string>();
  const needs: PriceBookNeed[] = [];
  const add = (need: PriceBookNeed) => {
    const key = `${need.itemCode || need.name}|${need.profile || ''}|${need.material || ''}|${need.girthTier || ''}|${need.noPrice ? 'noprice' : ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    needs.push(need);
  };

  for (const row of rows) {
    if ((row.quantity || 0) <= 0) continue;
    if (row.isOptionalUpgrade) continue;
    add(rowPriceBookNeed(row));
  }
  if (needs.length === 0) {
    if (quote.profile) {
      add({
        name: `${quote.profile}${quote.material ? ` — ${quote.material}` : ''}`,
        profile: quote.profile,
        material: quote.material,
        matrixType: 'tray'
      });
    }
    for (const item of quote.items || []) {
      if (!item.description) continue;
      add({ name: item.description, description: item.description, itemCode: item.id });
    }
  }
  return needs;
}

export function orderLinesPriceBookNeeds(
  lines: Array<{ description?: string; itemDescription?: string; itemCode?: string; category?: string }>
): PriceBookNeed[] {
  return lines
    .map((line) => ({
      name: line.itemDescription || line.description || line.itemCode || '',
      itemCode: line.itemCode,
      description: line.itemDescription || line.description,
      category: line.category
    }))
    .filter((need) => Boolean(need.name));
}

export function salesOrderPriceBookNeeds(order: ProjectSalesOrder): PriceBookNeed[] {
  return orderLinesPriceBookNeeds(
    (order.lines || []).map((line) => ({ description: line.description }))
  );
}

export function orderPackPriceBookNeeds(orderPack: ExactOrderPack): PriceBookNeed[] {
  const needs: PriceBookNeed[] = [];
  const assumptions = (orderPack as ExactOrderPack).assumptions;
  if (assumptions?.profile) {
    needs.push({
      name: `${assumptions.profile}${assumptions.material ? ` — ${assumptions.material}` : ''}`,
      profile: assumptions.profile,
      material: assumptions.material,
      matrixType: 'tray'
    });
  }
  for (const sheet of (orderPack as ExactOrderPack).sheets || []) {
    needs.push({
      name: sheet.description || sheet.code || 'Roof sheet',
      itemCode: sheet.code,
      description: sheet.description,
      profile: assumptions?.profile,
      material: assumptions?.material,
      matrixType: 'tray'
    });
  }
  for (const flashing of (orderPack as ExactOrderPack).flashings || []) {
    needs.push({
      name: flashing.description || flashing.code || 'Flashing',
      itemCode: flashing.code,
      description: flashing.description,
      material: assumptions?.material,
      girthTier: flashing.girth_tier,
      matrixType: 'flashing'
    });
  }
  for (const hardware of (orderPack as ExactOrderPack).hardware || []) {
    needs.push({
      name: hardware.description || hardware.code || 'Hardware',
      itemCode: hardware.code,
      description: hardware.description,
      category: 'Hardware'
    });
  }
  return needs;
}

/* -------------------------------------------------------------------------- */
/* Checks                                                                     */
/* -------------------------------------------------------------------------- */

function emptyResult(
  status: PriceBookGateStatus,
  revision: PriceBookRevisionStamp,
  products: string[] = []
): PriceBookGateResult {
  const base = { ok: false, status, products, revision };
  switch (status) {
    case 'missing_table':
      return {
        ...base,
        title: 'The shared price book is not set up yet',
        message:
          'The live database is missing the pricing_catalogue table, so Apex cannot read the shared price book. This action is stopped so no fallback price is used.',
        fix: 'Open the back office to check the price book. If the table is still missing, run the setup migration 005_pricing_catalogue.sql on the live database.'
      };
    case 'missing_row':
      return {
        ...base,
        title: 'The shared price book has no saved row yet',
        message:
          'The price book table exists but the shared default row is missing. This action is stopped so no fallback price is used.',
        fix: 'Open the back office and save your prices. Or run the setup migration 005_pricing_catalogue.sql, which adds the default row safely.'
      };
    case 'missing_products':
      return {
        ...base,
        title: `${products.length} product${products.length === 1 ? '' : 's'} ${
          products.length === 1 ? 'has' : 'have'
        } no price`,
        message: `These products have no price in the shared price book: ${products.join(
          ', '
        )}. They are marked "no price". Sending is blocked until the owner adds a real price.`,
        fix: 'Open the back office and add a price for each product, or link it to an existing price book row. Then try again.'
      };
    case 'empty':
    default:
      return {
        ...base,
        title: 'The shared price book is empty',
        message:
          'The shared price book has no product rows. This action is stopped so no built-in placeholder price is used.',
        fix: 'Open the back office and add your prices. The action will work again as soon as the shared price book has rows.'
      };
  }
}

export function checkPriceBook(
  catalogue: MasterPricingCatalogue | null | undefined,
  runtimeState: PriceBookRuntime = runtime
): PriceBookGateResult {
  const effectiveCatalogue = catalogue ?? runtimeState.catalogue ?? null;
  const revision = getPriceBookRevision(effectiveCatalogue);

  if (runtimeState.loadStatus === 'missing_table') {
    return emptyResult('missing_table', revision);
  }
  if (runtimeState.loadStatus === 'missing_row') {
    return emptyResult('missing_row', revision);
  }
  if (runtimeState.loadStatus === 'empty') {
    return emptyResult('empty', revision);
  }
  if (runtimeState.loadStatus === 'error') {
    const result = emptyResult('missing_table', revision);
    return {
      ...result,
      title: 'The shared price book could not be loaded',
      message:
        runtimeState.loadError
          ? `Apex could not read the shared price book: ${runtimeState.loadError}. This action is stopped so no fallback price is used.`
          : 'Apex could not read the shared price book. This action is stopped so no fallback price is used.',
      fix: 'Open the back office to check the price book. If the setup table is missing, run 005_pricing_catalogue.sql on the live database.'
    };
  }

  if (!effectiveCatalogue || !Array.isArray(effectiveCatalogue.priceBook) || effectiveCatalogue.priceBook.length === 0) {
    return emptyResult('empty', revision);
  }

  const usableRows = effectiveCatalogue.priceBook.filter(
    (item) => Number(item.sellPriceNZD) > 0 && Number(item.costPriceNZD) > 0
  );
  if (usableRows.length === 0) {
    return emptyResult('empty', revision);
  }

  return {
    ok: true,
    status: 'healthy',
    title: 'Price book ready',
    message: '',
    fix: '',
    products: [],
    revision
  };
}

export function checkPriceBookProducts(
  catalogue: MasterPricingCatalogue | null | undefined,
  needs: PriceBookNeed[],
  runtimeState: PriceBookRuntime = runtime
): PriceBookGateResult {
  const base = checkPriceBook(catalogue, runtimeState);
  if (!base.ok) return base;
  const effectiveCatalogue = catalogue ?? runtimeState.catalogue ?? null;
  const missing: string[] = [];
  const seen = new Set<string>();
  for (const need of needs) {
    const label = need.name || need.itemCode || 'Product';
    if (priceBookHasProduct(effectiveCatalogue, need)) continue;
    const key = norm(label);
    if (seen.has(key)) continue;
    seen.add(key);
    missing.push(label);
  }
  if (missing.length > 0) {
    return emptyResult('missing_products', base.revision, missing);
  }
  return base;
}

export function checkQuotePriceBook(
  quote: Quote,
  catalogue: MasterPricingCatalogue | null | undefined,
  runtimeState?: PriceBookRuntime
): PriceBookGateResult {
  return checkPriceBookProducts(catalogue, quotePriceBookNeeds(quote), runtimeState);
}

export function checkOrderLinesPriceBook(
  lines: Array<{ description?: string; itemDescription?: string; itemCode?: string; category?: string }>,
  catalogue: MasterPricingCatalogue | null | undefined,
  runtimeState?: PriceBookRuntime
): PriceBookGateResult {
  return checkPriceBookProducts(catalogue, orderLinesPriceBookNeeds(lines), runtimeState);
}

export function checkSalesOrderPriceBook(
  order: ProjectSalesOrder,
  catalogue: MasterPricingCatalogue | null | undefined,
  runtimeState?: PriceBookRuntime
): PriceBookGateResult {
  return checkPriceBookProducts(catalogue, salesOrderPriceBookNeeds(order), runtimeState);
}

export function checkOrderPackPriceBook(
  orderPack: ExactOrderPack,
  catalogue: MasterPricingCatalogue | null | undefined,
  runtimeState?: PriceBookRuntime
): PriceBookGateResult {
  return checkPriceBookProducts(catalogue, orderPackPriceBookNeeds(orderPack), runtimeState);
}

/** Plain, calm sentence used for toasts and errors when an action is blocked. */
export function priceBookBlockedMessage(result: PriceBookGateResult): string {
  return `${result.title}. ${result.message} ${result.fix}`.trim();
}
