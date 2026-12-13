import type { Quote, SpreadsheetRow, SpreadsheetSection } from '../types/crm';
import type { KitResolution, KitSection, RoofFacts } from '../types/systemKit';
import { calculateGST } from './formatters';

const SECTION_META: Record<
  KitSection,
  {
    title: string;
    colorTag: string;
    sectionType: NonNullable<SpreadsheetSection['sectionType']>;
    category: string;
  }
> = {
  'Roof envelope': {
    title: 'Roof envelope',
    colorTag: '#0f766e',
    sectionType: 'roof',
    category: 'Roof Cladding'
  },
  Flashings: {
    title: 'Flashings',
    colorTag: '#b45309',
    sectionType: 'flashings',
    category: 'Flashings'
  },
  Rainwater: {
    title: 'Rainwater',
    colorTag: '#0369a1',
    sectionType: 'rainwater',
    category: 'Rainwater'
  },
  Labour: {
    title: 'Labour',
    colorTag: '#6d28d9',
    sectionType: 'labour',
    category: 'Labour'
  },
  Logistics: {
    title: 'Logistics',
    colorTag: '#475569',
    sectionType: 'custom',
    category: 'Freight'
  }
};

const SECTION_ORDER: KitSection[] = [
  'Roof envelope',
  'Flashings',
  'Rainwater',
  'Labour',
  'Logistics'
];

function round2(value: number): number {
  return Math.round((value + 1e-9) * 100) / 100;
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

/**
 * Put a resolved system kit bill into a quote.
 * Kit rows are replaced on each apply, so the same bill cannot duplicate.
 * Manual rows and sections stay untouched.
 */
export function applySystemKitToQuote(params: {
  quote: Quote;
  resolution: KitResolution;
  facts: RoofFacts;
  appliedAt?: string;
}): Quote {
  const { quote, resolution, facts } = params;
  if (quote.status === 'accepted' || quote.isLocked) {
    throw new Error('An accepted quote cannot change. Create a new version first.');
  }
  const appliedAt = params.appliedAt || new Date().toISOString();

  const sections: SpreadsheetSection[] = [];
  const rows: SpreadsheetRow[] = [];

  for (const section of SECTION_ORDER) {
    const lines = resolution.lines.filter((line) => line.section === section);
    if (lines.length === 0) continue;

    const meta = SECTION_META[section];
    const sectionId = `sec-kit-${slug(section)}`;
    sections.push({
      id: sectionId,
      title: meta.title,
      colorTag: meta.colorTag,
      sectionType: meta.sectionType
    });

    for (const line of lines) {
      const markupPercent =
        line.unitCostNZD > 0 ? round2((line.rateNZD / line.unitCostNZD - 1) * 100) : 0;
      rows.push({
        id: `row-kit-${line.ruleId}`,
        sectionId,
        itemCode: line.itemCode,
        description: line.description,
        category: meta.category,
        quantity: line.quantity,
        unit: line.unit,
        wastagePercent: 0,
        unitCostNZD: line.unitCostNZD,
        markupPercent,
        unitSellNZD: line.rateNZD,
        totalNZD: line.totalNZD,
        formula: line.formula,
        notes: line.basis.kind === 'assumption' ? line.basis.note : undefined,
        autoFilled: true,
        autoSource: 'System kit'
      });
    }
  }

  const baseSections = (quote.spreadsheetSections || []).filter(
    (section) => !section.id.startsWith('sec-kit-')
  );
  const baseRows = (quote.spreadsheetRows || []).filter(
    (row) => !row.sectionId.startsWith('sec-kit-') && !row.id.startsWith('row-kit-')
  );
  const nextSections = [...sections, ...baseSections];
  const nextRows = [...rows, ...baseRows];

  const sumSell = (categories: string[]) =>
    round2(
      nextRows
        .filter((row) => categories.includes(row.category))
        .reduce((sum, row) => sum + (row.totalNZD || 0), 0)
    );
  const sumCost = (categories: string[]) =>
    round2(
      nextRows
        .filter((row) => categories.includes(row.category))
        .reduce(
          (sum, row) =>
            sum + (row.unitCostNZD || 0) * (row.quantity || 0) * (1 + (row.wastagePercent || 0) / 100),
          0
        )
    );

  const materialTotalNZD = sumSell(['Roof Cladding', 'Wall Cladding', 'Sheets']);
  const materialCostNZD = sumCost(['Roof Cladding', 'Wall Cladding', 'Sheets']);
  const flashingsTotalNZD = sumSell(['Flashings']);
  const flashingsCostNZD = sumCost(['Flashings']);
  const hardwareTotalNZD = sumSell(['Hardware', 'Underlay', 'Fixings']);
  const hardwareCostNZD = sumCost(['Hardware', 'Underlay', 'Fixings']);
  const labourTotalNZD = sumSell(['Labour']);
  const labourCostNZD = sumCost(['Labour']);

  const freightRows = nextRows.filter((row) => row.category === 'Freight');
  const freightRowTotal = round2(
    freightRows.reduce((sum, row) => sum + (row.totalNZD || 0), 0)
  );
  const freightRowCost = round2(
    freightRows.reduce(
      (sum, row) =>
        sum + (row.unitCostNZD || 0) * (row.quantity || 0) * (1 + (row.wastagePercent || 0) / 100),
      0
    )
  );
  const freightTotalNZD = freightRows.length > 0 ? freightRowTotal : quote.freightTotalNZD || 0;
  const freightCostNZD = freightRows.length > 0 ? freightRowCost : quote.freightCostNZD || 0;

  const goodsSubtotal = nextRows
    .filter((row) => row.category !== 'Freight')
    .reduce((sum, row) => sum + (row.totalNZD || 0), 0);
  const subtotalNZD = round2(goodsSubtotal + freightTotalNZD);
  const rowCost = nextRows.reduce(
    (sum, row) =>
      sum + (row.unitCostNZD || 0) * (row.quantity || 0) * (1 + (row.wastagePercent || 0) / 100),
    0
  );
  const costTotalNZD = round2(rowCost + (freightRows.length > 0 ? 0 : quote.freightCostNZD || 0));
  const { gst, total } = calculateGST(subtotalNZD);
  const markupAmountNZD = round2(subtotalNZD - costTotalNZD);
  const markupPercent =
    costTotalNZD > 0 ? round2((subtotalNZD / costTotalNZD - 1) * 100) : quote.markupPercent;
  const marginPercent =
    subtotalNZD > 0 ? round2(((subtotalNZD - costTotalNZD) / subtotalNZD) * 100) : 0;

  return {
    ...quote,
    roofAreaM2: facts.roofAreaM2,
    spreadsheetSections: nextSections,
    spreadsheetRows: nextRows,
    quoteSections: nextSections,
    quoteRows: nextRows,
    materialCostNZD,
    materialTotalNZD,
    flashingsCostNZD,
    flashingsTotalNZD,
    hardwareCostNZD,
    hardwareTotalNZD,
    labourCostNZD,
    labourTotalNZD,
    freightCostNZD,
    freightTotalNZD,
    costTotalNZD,
    markupAmountNZD,
    markupPercent,
    marginPercent,
    subtotalNZD,
    gstNZD: gst,
    totalNZD: total,
    lastTakeoffAppliedAt: appliedAt,
    lastTakeoffSource: 'system-kit',
    appliedSystemKit: {
      id: resolution.kitId,
      name: resolution.kitName,
      version: resolution.kitVersion,
      rulesVersion: resolution.rulesVersion,
      appliedAt,
      facts: { ...facts }
    }
  };
}
