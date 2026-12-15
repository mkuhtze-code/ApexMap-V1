import type { CompanySettings } from '../lib/companySettings';
import { getToolSettings } from '../lib/toolSettings';
import type { JobCostEntry, Project, Quote } from '../types/crm';
import { jobMaterialCostNZD, receiptInvoiceCostNZD, roundCostNZD } from './materialOrderCost';
import { getQuotesForProject } from './projectScoping';
import { approvedVariationSummary, resolveVariationGstPercent } from './variations';

export type JobCostLineCategory = 'materials' | 'labour' | 'subcontract' | 'other';

export interface JobCostLine {
  id: string;
  category: JobCostLineCategory;
  date: string;
  description: string;
  detail?: string;
  amountExGst: number;
}

export interface JobCosting {
  projectId: string;
  projectNumber: string;
  title: string;
  clientName: string;
  siteAddress: string;
  status: Project['status'];
  gstPercent: number;
  hasAcceptedQuote: boolean;
  acceptedQuoteId?: string;
  acceptedQuoteNumber?: string;
  quoteSellExGst: number;
  quoteSellIncGst: number;
  quoteCostBudgetExGst: number;
  quoteGpExGst: number;
  approvedVariationsExGst: number;
  approvedVariationsIncGst: number;
  sellExGst: number;
  sellIncGst: number;
  materialsCostExGst: number;
  labourCostExGst: number;
  subcontractCostExGst: number;
  otherCostExGst: number;
  labourHours: number;
  labourRatePerHour: number;
  timeEntryCount: number;
  costSoFarExGst: number;
  forecastCostToFinishExGst: number;
  forecastTotalCostExGst: number;
  gpSoFarExGst: number;
  gpSoFarPercent: number;
  forecastGpExGst: number;
  forecastGpPercent: number;
  sellVarianceExGst: number;
  costVarianceExGst: number;
  gpVarianceExGst: number;
  minimumGpPercent: number;
  belowMinimumGp: boolean;
  costLines: JobCostLine[];
}

function positiveNumber(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function percentOf(amount: number, base: number): number {
  if (!(base > 0)) return 0;
  return Math.round((amount / base) * 1000) / 10;
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Newest accepted quote for a job, scoped to that job. */
export function resolveAcceptedQuote(project: Project, quotes: Quote[] = []): Quote | undefined {
  const scoped = getQuotesForProject(quotes, project);
  if (project.currentAcceptedQuoteId) {
    const preferred = scoped.find(
      (quote) => quote.id === project.currentAcceptedQuoteId && quote.status === 'accepted'
    );
    if (preferred) return preferred;
  }
  return scoped.find((quote) => quote.status === 'accepted');
}

function buildMaterialCostLines(project: Project): JobCostLine[] {
  const lines: JobCostLine[] = [];
  for (const order of project.materialOrders || []) {
    if (Array.isArray(order.receipts)) {
      for (const receipt of order.receipts) {
        const amount = receiptInvoiceCostNZD(receipt);
        if (amount <= 0) continue;
        lines.push({
          id: `mat-${order.id}-${receipt.id}`,
          category: 'materials',
          date: (receipt.receivedAt || order.receivedAt || order.orderDate || '').slice(0, 10),
          description: `${order.orderNumber} · ${order.supplier}`,
          detail: receipt.invoiceNumber ? `Receipt ${receipt.invoiceNumber}` : 'Supplier receipt',
          amountExGst: amount
        });
      }
    } else {
      const amount = jobMaterialCostNZD({ materialOrders: [order] });
      if (amount <= 0) continue;
      lines.push({
        id: `mat-${order.id}-legacy`,
        category: 'materials',
        date: (order.receivedAt || order.invoiceDate || order.orderDate || '').slice(0, 10),
        description: `${order.orderNumber} · ${order.supplier}`,
        detail: order.invoiceNumber ? `Invoice ${order.invoiceNumber}` : 'Received order cost',
        amountExGst: amount
      });
    }
  }
  return lines;
}

/**
 * Live job cost and gross profit from existing data:
 * - materials: PO receipts, GST exclusive
 * - labour: time records x labour rate in tool settings, GST exclusive
 * - subcontract and other: hand-added entries, GST exclusive
 * - sell: accepted quote subtotal plus approved variations, GST exclusive
 */
export function computeJobCosting(
  project: Project,
  quotes: Quote[] = [],
  settings?: Partial<CompanySettings> | null
): JobCosting {
  const tools = getToolSettings(settings);
  const gstPercent = resolveVariationGstPercent(settings);
  const minimumGpPercent = tools.quoting.minimumGpPercent;
  const labourRatePerHour = tools.quoting.labourRatePerHour;

  const quote = resolveAcceptedQuote(project, quotes);
  const quoteSellExGst = quote ? roundCostNZD(Number(quote.subtotalNZD) || 0) : 0;
  const quoteSellIncGst = quote
    ? roundCostNZD(
        Number.isFinite(Number(quote.totalNZD))
          ? Number(quote.totalNZD)
          : quoteSellExGst + roundCostNZD((quoteSellExGst * gstPercent) / 100)
      )
    : 0;
  const rawBudget = Number(quote?.costTotalNZD);
  const quoteCostBudgetExGst =
    quote && Number.isFinite(rawBudget) && rawBudget > 0 ? roundCostNZD(rawBudget) : 0;

  const variationSummary = approvedVariationSummary(project, gstPercent);
  const approvedVariationsExGst = variationSummary.totals.subtotalExGst;
  const approvedVariationsIncGst = variationSummary.totals.totalIncGstNZD;
  const sellExGst = roundCostNZD(quoteSellExGst + approvedVariationsExGst);
  const sellIncGst = roundCostNZD(quoteSellIncGst + approvedVariationsIncGst);

  const materialLines = buildMaterialCostLines(project);
  const materialsCostExGst = jobMaterialCostNZD(project);

  const labourLines: JobCostLine[] = [];
  let labourHours = 0;
  for (const entry of project.timeEntries || []) {
    const hours = positiveNumber(entry.hours);
    if (hours <= 0) continue;
    labourHours += hours;
    labourLines.push({
      id: `lab-${entry.id}`,
      category: 'labour',
      date: (entry.date || '').slice(0, 10),
      description: `${entry.foreman} · ${entry.taskType}`,
      detail: `${hours} h at $${labourRatePerHour}/h${entry.notes ? ` · ${entry.notes}` : ''}`,
      amountExGst: roundCostNZD(hours * labourRatePerHour)
    });
  }
  labourHours = Math.round(labourHours * 100) / 100;
  const labourCostExGst = roundCostNZD(
    labourLines.reduce((sum, line) => sum + line.amountExGst, 0)
  );

  const manualLines: JobCostLine[] = [];
  for (const entry of project.jobCostEntries || []) {
    const amount = positiveNumber(entry.amountExGstNZD);
    if (amount <= 0) continue;
    const category = entry.category === 'subcontract' ? 'subcontract' : 'other';
    manualLines.push({
      id: `man-${entry.id}`,
      category,
      date: (entry.date || '').slice(0, 10),
      description: cleanText(entry.description) || (category === 'subcontract' ? 'Subcontractor cost' : 'Other cost'),
      detail: [cleanText(entry.supplier), cleanText(entry.notes)].filter(Boolean).join(' · ') || undefined,
      amountExGst: roundCostNZD(amount)
    });
  }
  const subcontractCostExGst = roundCostNZD(
    manualLines.filter((line) => line.category === 'subcontract').reduce((sum, line) => sum + line.amountExGst, 0)
  );
  const otherCostExGst = roundCostNZD(
    manualLines.filter((line) => line.category === 'other').reduce((sum, line) => sum + line.amountExGst, 0)
  );

  const costSoFarExGst = roundCostNZD(
    materialsCostExGst + labourCostExGst + subcontractCostExGst + otherCostExGst
  );
  // The quote cost budget covers base-scope materials and labour. Hand-added
  // costs are real extras on top of it. Never forecast a negative remainder.
  const forecastCostToFinishExGst = roundCostNZD(
    Math.max(0, quoteCostBudgetExGst - materialsCostExGst - labourCostExGst)
  );
  const forecastTotalCostExGst = roundCostNZD(costSoFarExGst + forecastCostToFinishExGst);

  const gpSoFarExGst = roundCostNZD(sellExGst - costSoFarExGst);
  const gpSoFarPercent = percentOf(gpSoFarExGst, sellExGst);
  const forecastGpExGst = roundCostNZD(sellExGst - forecastTotalCostExGst);
  const forecastGpPercent = percentOf(forecastGpExGst, sellExGst);
  const quoteGpExGst = roundCostNZD(quoteSellExGst - quoteCostBudgetExGst);
  const sellVarianceExGst = roundCostNZD(sellExGst - quoteSellExGst);
  const costVarianceExGst = roundCostNZD(quoteCostBudgetExGst - forecastTotalCostExGst);
  const gpVarianceExGst = roundCostNZD(forecastGpExGst - quoteGpExGst);

  const costLines = [...materialLines, ...labourLines, ...manualLines].sort((a, b) =>
    String(b.date).localeCompare(String(a.date))
  );

  return {
    projectId: project.id,
    projectNumber: project.projectNumber,
    title: project.title,
    clientName: project.clientName,
    siteAddress: project.siteAddress,
    status: project.status,
    gstPercent,
    hasAcceptedQuote: Boolean(quote),
    ...(quote ? { acceptedQuoteId: quote.id, acceptedQuoteNumber: quote.quoteNumber } : {}),
    quoteSellExGst,
    quoteSellIncGst,
    quoteCostBudgetExGst,
    quoteGpExGst,
    approvedVariationsExGst,
    approvedVariationsIncGst,
    sellExGst,
    sellIncGst,
    materialsCostExGst,
    labourCostExGst,
    subcontractCostExGst,
    otherCostExGst,
    labourHours,
    labourRatePerHour,
    timeEntryCount: labourLines.length,
    costSoFarExGst,
    forecastCostToFinishExGst,
    forecastTotalCostExGst,
    gpSoFarExGst,
    gpSoFarPercent,
    forecastGpExGst,
    forecastGpPercent,
    sellVarianceExGst,
    costVarianceExGst,
    gpVarianceExGst,
    minimumGpPercent,
    belowMinimumGp: sellExGst > 0 && forecastGpPercent < minimumGpPercent,
    costLines
  };
}

export interface NewJobCostEntryInput {
  category: 'subcontract' | 'other';
  description: string;
  amountExGstNZD: number;
  date?: string;
  supplier?: string;
  notes?: string;
}

/** Creates a cleaned hand-added cost entry for a job. */
export function createJobCostEntry(input: NewJobCostEntryInput): JobCostEntry {
  const amount = positiveNumber(input.amountExGstNZD);
  if (!cleanText(input.description)) throw new Error('Enter a description for the cost.');
  if (amount <= 0) throw new Error('Enter an amount greater than zero, ex GST.');
  const now = new Date().toISOString();
  return {
    id: `jc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    category: input.category === 'subcontract' ? 'subcontract' : 'other',
    description: cleanText(input.description),
    amountExGstNZD: roundCostNZD(amount),
    date: cleanText(input.date) || now.slice(0, 10),
    ...(cleanText(input.supplier) ? { supplier: cleanText(input.supplier) } : {}),
    ...(cleanText(input.notes) ? { notes: cleanText(input.notes) } : {}),
    createdAt: now
  };
}

export function jobStatusLabel(status: Project['status']): string {
  switch (status) {
    case 'in_progress':
      return 'In progress';
    case 'snagging':
      return 'Snagging';
    case 'completed':
      return 'Completed';
    case 'on_hold':
      return 'On hold';
    default:
      return 'Pre-construction';
  }
}
