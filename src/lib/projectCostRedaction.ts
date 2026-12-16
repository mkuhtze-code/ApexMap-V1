import type { Project, Quote } from '../types/crm';
import type { HomeDashboard, HomeRow } from '../utils/homeDashboard';

/**
 * Cost and gross-profit keys stored inside project and quote JSON.
 * Keep this list in sync with public.is_cost_field_key in migration 018.
 */
export const COST_FIELD_KEYS = [
  'costTotalNZD',
  'costExGst',
  'cost_ex_gst',
  'costNZD',
  'unitCostNZD',
  'unitCost',
  'costPriceNZD',
  'defaultCostNZD',
  'additionalCostNZD',
  'invoiceUnitCostNZD',
  'invoiceCostNZD',
  'materialCostNZD',
  'flashingsCostNZD',
  'hardwareCostNZD',
  'freightCostNZD',
  'labourCostNZD',
  'markupAmountNZD',
  'markupPercent',
  'markupMode',
  'marginPercent',
  'categoryMarkups',
  'gpPercent',
  'gpExGst',
  'grossProfit',
  'grossProfitNZD',
  'forecastGpExGst',
  'forecastGpPercent',
  'defaultMarkupPercent',
  'jobCostEntries',
  'extraFoldCostPerLm',
  'coilCostPerLm',
  'costPending'
] as const;

const COST_KEY_SET = new Set<string>(COST_FIELD_KEYS);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Deep copy a JSON value with cost/GP keys removed. The input is not changed.
 * Arrays are copied and their object items are cleaned the same way.
 */
export function stripCostFields<T = unknown>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripCostFields(item)) as unknown as T;
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (COST_KEY_SET.has(key)) continue;
      out[key] = stripCostFields(entry);
    }
    return out as T;
  }
  return value;
}

export function redactProjectCosts(project: Project): Project {
  return stripCostFields(project);
}

export function redactQuoteCosts(quote: Quote): Quote {
  return stripCostFields(quote);
}

export function redactProjectsCosts(projects: Project[]): Project[] {
  return projects.map((project) => redactProjectCosts(project));
}

export function redactQuotesCosts(quotes: Quote[]): Quote[] {
  return quotes.map((quote) => redactQuoteCosts(quote));
}

export function hasCostFields(value: unknown): boolean {
  if (Array.isArray(value)) return value.some((item) => hasCostFields(item));
  if (isPlainObject(value)) {
    return Object.entries(value).some(([key, entry]) => {
      if (COST_KEY_SET.has(key)) return true;
      return hasCostFields(entry);
    });
  }
  return false;
}

function stripRowCost(row: HomeRow): HomeRow {
  const { valueExGst: _valueExGst, gpPercent: _gpPercent, minimumGpPercent: _minimumGpPercent, ...rest } =
    row;
  return rest;
}

/**
 * Remove cost and GP figures from a dashboard for a person whose See costs and
 * GP switch is off. Sell-side pipeline, wins, invoices and variations stay.
 */
export function redactHomeDashboardCosts(dashboard: HomeDashboard): HomeDashboard {
  const note = 'Cost and gross profit figures are hidden for your access.';
  const notes = dashboard.notes.includes(note) ? dashboard.notes : [...dashboard.notes, note];
  return {
    ...dashboard,
    notes,
    grossProfit: {
      ...dashboard.grossProfit,
      meaning: 'Cost and gross profit are hidden for your access.',
      empty: 'Cost and gross profit are hidden for your access.',
      count: 0,
      valueExGst: 0,
      percent: null,
      previousValueExGst: 0,
      previousPercent: null,
      previousCount: 0,
      comparison: 'Hidden for your access.',
      rows: []
    },
    belowMinimumGp: {
      ...dashboard.belowMinimumGp,
      empty: 'Cost and gross profit are hidden for your access.',
      count: 0,
      rows: []
    },
    gpTrend: {
      ...dashboard.gpTrend,
      empty: 'Cost and gross profit are hidden for your access.',
      hasActivity: false,
      months: []
    },
    posAwaiting: {
      ...dashboard.posAwaiting,
      valueExGst: 0,
      rows: dashboard.posAwaiting.rows.map(stripRowCost)
    },
    posLate: {
      ...dashboard.posLate,
      valueExGst: 0,
      rows: dashboard.posLate.rows.map(stripRowCost)
    }
  };
}
