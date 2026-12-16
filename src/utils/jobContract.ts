import type { CompanySettings } from '../lib/companySettings';
import type { Project, Quote } from '../types/crm';
import { roundCostNZD } from './materialOrderCost';
import { getQuotesForProject } from './projectScoping';
import { approvedVariationSummary, resolveVariationGstPercent } from './variations';

export interface JobContractValue {
  acceptedQuote?: Quote;
  /** Accepted quote value inc GST. This is the base contract value. */
  baseIncGst: number;
  /** Accepted quote value ex GST, or the base value less GST when no subtotal exists. */
  baseExGst: number;
  approvedVariationCount: number;
  approvedVariationsExGst: number;
  approvedVariationsGst: number;
  approvedVariationsIncGst: number;
  /** The one contract value: accepted quote plus approved variations. */
  contractValueExGst: number;
  contractValueIncGst: number;
  gstPercent: number;
}

/**
 * One source for the job's contract value.
 *
 * An approved variation changes this value once because it is derived from the
 * latest approved edition of each variation. Screens read this helper and do
 * not add variations to the contract a second time.
 */
export function resolveJobContractValue(
  project: Project | undefined | null,
  quotes: Quote[] = [],
  settings?: Partial<CompanySettings> | null
): JobContractValue {
  const gstPercent = resolveVariationGstPercent(settings);
  const scopedQuotes = project ? getQuotesForProject(quotes, project) : quotes || [];
  const acceptedQuote =
    (project?.currentAcceptedQuoteId
      ? scopedQuotes.find(
          (quote) => quote.id === project.currentAcceptedQuoteId && quote.status === 'accepted'
        )
      : undefined) || scopedQuotes.find((quote) => quote.status === 'accepted');
  const fallbackQuote = project?.currentAcceptedQuoteId
    ? scopedQuotes.find((quote) => quote.id === project.currentAcceptedQuoteId)
    : undefined;

  const fallbackContract = Number(project?.contractValueNZD) || 0;
  const baseIncGst = acceptedQuote
    ? Number(acceptedQuote.totalNZD) || 0
    : fallbackContract || Number(fallbackQuote?.totalNZD) || 0;
  const subtotal = Number(acceptedQuote?.subtotalNZD);
  const baseExGst =
    acceptedQuote && Number.isFinite(subtotal)
      ? roundCostNZD(subtotal)
      : gstPercent > 0
        ? roundCostNZD(baseIncGst / (1 + gstPercent / 100))
        : roundCostNZD(baseIncGst);

  const variationSummary = approvedVariationSummary(project || undefined, gstPercent);
  const approvedVariationsExGst = variationSummary.totals.subtotalExGst;
  const approvedVariationsGst = variationSummary.totals.gstNZD;
  const approvedVariationsIncGst = variationSummary.totals.totalIncGstNZD;

  return {
    ...(acceptedQuote ? { acceptedQuote } : {}),
    baseIncGst: roundCostNZD(baseIncGst),
    baseExGst,
    approvedVariationCount: variationSummary.records.length,
    approvedVariationsExGst,
    approvedVariationsGst,
    approvedVariationsIncGst,
    contractValueExGst: roundCostNZD(baseExGst + approvedVariationsExGst),
    contractValueIncGst: roundCostNZD(baseIncGst + approvedVariationsIncGst),
    gstPercent
  };
}
