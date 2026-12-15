import { OnsiteMaterialOrder, Project, Quote, QuoteStatus } from '../types/crm';
import { resolveJobWorkflowStage } from '../ops/signals';
import { extractModelMetrics } from './jobStages';
import { getQuotesForProject } from './projectScoping';

/**
 * Display-only four-step job flow.
 *
 * The stored stage model stays as it is. This helper reads existing fields
 * (roof planes, take-off/BOM, quotes and orders) and answers one question:
 * where is this job on Map -> Price -> Quote -> Order, and what is next?
 */
export type JobFlowStepId = 'map' | 'price' | 'quote' | 'order';
export type JobFlowStepState = 'done' | 'current' | 'todo';

export interface JobFlowStep {
  id: JobFlowStepId;
  label: string;
  state: JobFlowStepState;
}

export interface JobFlowSummary {
  steps: JobFlowStep[];
  currentStep: JobFlowStepId;
  currentLabel: string;
  allDone: boolean;
  orderStatusLabel: string | null;
}

export const JOB_FLOW_LABELS: Record<JobFlowStepId, string> = {
  map: 'Map',
  price: 'Price',
  quote: 'Quote',
  order: 'Order'
};

const FLOW_ORDER: JobFlowStepId[] = ['map', 'price', 'quote', 'order'];

const QUOTE_SENT_STATUSES: QuoteStatus[] = [
  'sent',
  'viewed',
  'viewed_by_client',
  'accepted'
];

/**
 * Existing orders saved before sending existed use the stored status
 * "Sent to The Roofing Store". Keep that stored value for compatibility,
 * but show it truthfully until a real send route exists.
 */
export function displayOrderStatus(status: OnsiteMaterialOrder['status'] | string): string {
  if (status === 'Sent to The Roofing Store') return 'Ready to send';
  return status;
}

export function deriveJobFlow(project: Project, quotes: Quote[] = []): JobFlowSummary {
  const isCompleted = project.status === 'completed' || project.jobStage === 'completed';
  const metrics = extractModelMetrics(project);
  const model = (project.roofPlanModel || {}) as Record<string, any>;
  const projectQuotes = getQuotesForProject(quotes, project);

  const hasGeometry = metrics.hasPlanes;
  const hasBom = Boolean(
    model.bom ||
      model.orderPack ||
      model.envelopeSnapshot?.bom ||
      (project.materialOrders?.length ?? 0) > 0
  );
  const hasPricedQuote = projectQuotes.some(
    (quote) => quote.status !== 'draft' || Number(quote.totalNZD || 0) > 0
  );
  const quoteSent = projectQuotes.some((quote) => QUOTE_SENT_STATUSES.includes(quote.status));

  const workflowStage = resolveJobWorkflowStage(project);
  const orderReachedByStage =
    workflowStage === 'active_onsite' || workflowStage === 'qa_snagging';
  const orderMoved = (project.materialOrders || []).some(
    (order) =>
      order.status === 'Dispatched / In Transit' || order.status === 'Received On Site'
  );

  const mapDone = isCompleted || hasGeometry;
  const priceDone = isCompleted || (mapDone && (hasBom || hasPricedQuote));
  const quoteDone = isCompleted || (priceDone && quoteSent);
  const orderDone =
    isCompleted || (quoteDone && (orderReachedByStage || orderMoved));

  const doneByStep: Record<JobFlowStepId, boolean> = {
    map: mapDone,
    price: priceDone,
    quote: quoteDone,
    order: orderDone
  };

  const allDone = doneByStep.order;
  let currentIndex = FLOW_ORDER.findIndex((id) => !doneByStep[id]);
  if (currentIndex === -1) currentIndex = FLOW_ORDER.length - 1;

  // Keep the line straight: later steps cannot show done before the current one.
  let blocked = false;
  const steps: JobFlowStep[] = FLOW_ORDER.map((id, index) => {
    const done = !blocked && doneByStep[id];
    if (!done) blocked = true;
    return {
      id,
      label: JOB_FLOW_LABELS[id],
      state: done ? 'done' : index === currentIndex ? 'current' : 'todo'
    };
  });

  const currentStep = FLOW_ORDER[currentIndex];
  const latestOrder = (project.materialOrders || [])[0];

  return {
    steps,
    currentStep,
    currentLabel: allDone ? 'Complete' : JOB_FLOW_LABELS[currentStep],
    allDone,
    orderStatusLabel: latestOrder ? displayOrderStatus(latestOrder.status) : null
  };
}
