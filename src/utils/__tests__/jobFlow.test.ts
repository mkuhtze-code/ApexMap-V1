import assert from 'node:assert/strict';
import { OnsiteMaterialOrder, Project, Quote } from '../../types/crm';
import { deriveJobFlow, displayOrderStatus } from '../jobFlow';

function project(overrides: Partial<Project> = {}): Project {
  return {
    id: 'p-1',
    projectNumber: 'P-1',
    title: 'Flow test job',
    clientName: 'Test Client',
    siteAddress: '1 Test Street',
    region: 'Auckland',
    roofAreaM2: 100,
    profile: 'Corrugated',
    material: 'Steel',
    colorName: 'FlaxPod',
    windZone: 'M',
    exposureZone: 'Zone C',
    contractValueNZD: 0,
    startDate: '2026-12-01',
    targetCompletionDate: '2027-01-01',
    progressPercent: 0,
    status: 'pre_construction',
    jobStage: 'enquiry_measure',
    milestones: [],
    variations: [],
    photos: [],
    ps3Status: 'pending',
    roofPlanModel: { planes: [{ trueAreaM2: 100 }] } as any,
    ...overrides
  } as unknown as Project;
}

function quote(overrides: Partial<Quote> = {}): Quote {
  return {
    id: 'q-1',
    quoteNumber: 'Q-1',
    projectId: 'p-1',
    clientName: 'Test Client',
    status: 'draft',
    totalNZD: 1000,
    ...overrides
  } as Quote;
}

function order(overrides: Partial<OnsiteMaterialOrder> = {}): OnsiteMaterialOrder {
  return {
    id: 'o-1',
    orderNumber: 'O-1',
    projectId: 'p-1',
    projectNumber: 'P-1',
    orderedBy: 'Tester',
    supplier: 'The Roofing Store (Albany)',
    orderDate: '2026-12-15',
    urgency: 'Standard Delivery',
    items: [],
    deliverySiteAddress: '1 Test Street',
    status: 'Draft',
    ...overrides
  };
}

function states(summary: ReturnType<typeof deriveJobFlow>) {
  return summary.steps.map((step) => `${step.id}:${step.state}`).join(',');
}

// No roof model -> Map is current, even when an old order record exists.
{
  const flow = deriveJobFlow(
    project({
      roofPlanModel: undefined,
      materialOrders: [order({ status: 'Sent to The Roofing Store' })]
    }),
    []
  );
  assert.equal(states(flow), 'map:current,price:todo,quote:todo,order:todo');
  assert.equal(flow.currentLabel, 'Map');
  assert.equal(flow.orderStatusLabel, 'Ready to send');
}

// Roof model only -> Price is current.
{
  const flow = deriveJobFlow(project(), []);
  assert.equal(states(flow), 'map:done,price:current,quote:todo,order:todo');
  assert.equal(flow.currentStep, 'price');
}

// BOM exists, draft quote -> Quote is current (Price done).
{
  const flow = deriveJobFlow(
    project({ roofPlanModel: { planes: [{ trueAreaM2: 100 }], orderPack: { totals: {} } } as any }),
    [quote({ status: 'draft', totalNZD: 0 })]
  );
  assert.equal(states(flow), 'map:done,price:done,quote:current,order:todo');
}

// Quote sent -> Order is current, never Quote after Order.
{
  const flow = deriveJobFlow(
    project({ jobStage: 'quote_sent' }),
    [quote({ status: 'sent' })]
  );
  assert.equal(states(flow), 'map:done,price:done,quote:done,order:current');
  assert.equal(flow.currentStep, 'order');
}

// Expired quote -> Quote is current again, even if stage moved to pre-start.
{
  const flow = deriveJobFlow(
    project({ jobStage: 'pre_start' }),
    [quote({ status: 'expired' })]
  );
  assert.equal(states(flow), 'map:done,price:done,quote:current,order:todo');
}

// Saved ready-to-send order is not treated as sent when the stage has not moved.
{
  const flow = deriveJobFlow(
    project({
      jobStage: 'pre_start',
      materialOrders: [order({ status: 'Sent to The Roofing Store' })]
    }),
    [quote({ status: 'accepted' })]
  );
  assert.equal(states(flow), 'map:done,price:done,quote:done,order:current');
  assert.equal(flow.allDone, false);
}

// Accepted quote + order moved to site -> all four done, line stays straight.
{
  const flow = deriveJobFlow(
    project({
      jobStage: 'active_onsite',
      materialOrders: [order({ status: 'Received On Site' })]
    }),
    [quote({ status: 'accepted' })]
  );
  assert.equal(states(flow), 'map:done,price:done,quote:done,order:done');
  assert.equal(flow.allDone, true);
  assert.equal(flow.currentLabel, 'Complete');
}

// An old order present before quote is shown straight: Quote current, Order todo.
{
  const flow = deriveJobFlow(
    project({
      jobStage: 'quoting',
      materialOrders: [order({ status: 'Received On Site' })]
    }),
    [quote({ status: 'draft', totalNZD: 0 })]
  );
  assert.equal(states(flow), 'map:done,price:done,quote:current,order:todo');
}

// Order status display stays truthful without changing the stored value.
assert.equal(displayOrderStatus('Sent to The Roofing Store'), 'Ready to send');
assert.equal(displayOrderStatus('Draft'), 'Draft');
assert.equal(displayOrderStatus('Dispatched / In Transit'), 'Dispatched / In Transit');
assert.equal(displayOrderStatus('Received On Site'), 'Received On Site');

console.log('✓ Job flow checks passed: four-step line, Quote before Order and truthful order labels.');
