import assert from 'node:assert/strict';
import {
  buildBlankDraftQuoteForProject,
  getQuotesForProject,
  resolveProjectScopedQuote
} from '../projectScoping';
import { Project, Quote } from '../../types/crm';

function makeProject(id: string, clientName: string, siteAddress: string): Project {
  return {
    id,
    projectNumber: `JOB-${id}`,
    title: `${clientName} Residence`,
    clientName,
    clientEmail: '',
    siteAddress,
    region: 'Auckland',
    architect: '',
    headContractor: '',
    profile: 'Archtech Super Seam 38mm',
    material: 'The Roofing Store MagnaFlow®',
    colorName: 'FlaxPod',
    roofAreaM2: 180,
    roofPitchDegrees: 15,
    windZone: 'High',
    exposureZone: 'Zone C (Medium)',
    contractValueNZD: 0,
    startDate: '2026-05-01',
    targetCompletionDate: '2026-08-01',
    status: 'pre_construction',
    progressPercent: 10,
    estimatedCompletionDate: '2026-08-01',
    milestones: [],
    variations: [],
    photos: [],
    ps3Status: 'pending',
    activityFeed: []
  };
}

function makeQuote(
  id: string,
  projectId: string | undefined,
  clientName: string,
  siteAddress: string,
  version = 1,
  status: Quote['status'] = 'draft'
): Quote {
  return {
    id,
    quoteNumber: `QT-${id}`,
    projectId,
    clientName,
    clientEmail: '',
    clientPhone: '',
    architect: '',
    siteAddress,
    region: 'Auckland',
    windZone: 'High',
    exposureZone: 'Zone C (Medium)',
    accessDifficulty: 'Two Storey Standard',
    category: 'Architectural Bespoke',
    profile: 'Archtech Super Seam 38mm',
    material: 'The Roofing Store MagnaFlow®',
    colorName: 'FlaxPod',
    roofAreaM2: 180,
    status,
    version,
    createdAt: '2026-05-01',
    validUntil: '2026-06-01',
    expiresAt: '2026-06-01',
    scopeZones: [],
    flashings: [],
    hardwareItems: [],
    freightItems: [],
    labourItems: [],
    upgrades: [],
    materialTotalNZD: 0,
    flashingsTotalNZD: 0,
    hardwareTotalNZD: 0,
    freightTotalNZD: 0,
    labourTotalNZD: 0,
    subtotalNZD: 1000,
    costTotalNZD: 800,
    gstNZD: 150,
    totalNZD: 1150,
    markupPercent: 25,
    marginPercent: 20,
    notes: '',
    spreadsheetSections: [],
    spreadsheetRows: []
  };
}

const jobA = makeProject('p-a', 'Alice Smith', '10 Ocean View Rd');
const jobB = makeProject('p-b', 'Bob Jones', '25 Ridgeway Ave');

const quoteA1 = makeQuote('q-a1', 'p-a', 'Alice Smith', '10 Ocean View Rd', 1, 'superseded');
const quoteA2 = makeQuote('q-a2', 'p-a', 'Alice Smith', '10 Ocean View Rd', 2, 'sent');
const quoteOther = makeQuote('q-c', 'p-c', 'Charlie Brown', '99 Valley Rd', 1, 'draft');
// Legacy unlinked quote matching Bob's name ONLY should not match if address differs
const quoteLegacyWrongAddress = makeQuote('q-leg', undefined, 'Bob Jones', 'Different St', 1, 'draft');

const allQuotes = [quoteA1, quoteA2, quoteOther, quoteLegacyWrongAddress];

// 1. Job A resolves newest active quote (v2 sent), preferring non-superseded
const resolvedA = resolveProjectScopedQuote(allQuotes, jobA);
assert.equal(resolvedA?.id, 'q-a2', 'Job A should resolve to newest non-superseded quote q-a2');

// 2. Passing another job's preferredQuoteId MUST NOT leak into Job A
const leakedAttempt = resolveProjectScopedQuote(allQuotes, jobA, 'q-c');
assert.equal(leakedAttempt?.id, 'q-a2', 'Preferred quote from another project must be ignored');

// 3. Job B has NO quote — MUST return undefined, NEVER quotes[0] (quoteA1)
const resolvedB = resolveProjectScopedQuote(allQuotes, jobB);
assert.equal(resolvedB, undefined, 'Job with no quote must return undefined instead of quotes[0]');

// 4. getQuotesForProject returns only quotes bound to Job A
const jobAQuotes = getQuotesForProject(allQuotes, jobA);
assert.deepEqual(
  jobAQuotes.map((q: Quote) => q.id),
  ['q-a2', 'q-a1']
);

// 5. Blank draft quote binds strictly to Job B with empty line items
const draftB = buildBlankDraftQuoteForProject(jobB);
assert.equal(draftB.projectId, 'p-b');
assert.equal(draftB.clientName, 'Bob Jones');
assert.equal(draftB.siteAddress, '25 Ridgeway Ave');
assert.equal(draftB.spreadsheetRows?.length, 0);
assert.equal(draftB.totalNZD, 0);

console.log('projectScoping.test.ts passed!');
