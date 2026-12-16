import assert from 'node:assert/strict';
import type { Project } from '../../types/crm';
import {
  buildWhoIsOnWhat,
  filterProjectsForAuthority,
  formatShortDate,
  getNextJobDate,
  getOpenJobsForPerson,
  getPersonJobSummary,
  resolveProjectAssignment
} from '../../lib/jobAssignments';
import type { CrewRecord, DirectoryPerson } from '../../lib/teamTypes';

const TODAY = '2026-12-15';

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'p1',
    projectNumber: 'ARCH-2026-001',
    title: 'Test Job',
    clientName: 'Test Client',
    clientEmail: 'test@example.co.nz',
    siteAddress: '1 Test Road, Auckland',
    region: 'Auckland',
    roofAreaM2: 200,
    roofPitchDegrees: 8,
    profile: 'Archtech Super Seam 38mm',
    material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
    colorName: 'FlaxPod',
    windZone: 'High',
    exposureZone: 'Zone C (Medium)',
    contractValueNZD: 250000,
    startDate: '2026-12-20',
    targetCompletionDate: '2027-01-20',
    progressPercent: 40,
    status: 'in_progress',
    jobStage: 'active_onsite',
    milestones: [],
    variations: [],
    photos: [],
    ps3Status: 'pending',
    ...overrides
  } as Project;
}

const people: DirectoryPerson[] = [
  { id: 'p1', fullName: 'Tane Williams', email: 'tane@archtech.co.nz', role: 'site_lead', isActive: true },
  { id: 'p2', fullName: 'Lachlan Smith', email: 'lachlan@archtech.co.nz', role: 'lbp', isActive: true },
  { id: 'p3', fullName: 'Aroha Davis', email: 'aroha@archtech.co.nz', role: 'pm', isActive: true }
];

const crews: CrewRecord[] = [
  {
    id: 'c1',
    name: 'Site Crew A',
    memberIds: ['p1', 'p2'],
    isActive: true,
    createdAt: '2026-12-01T00:00:00.000Z'
  }
];

const projects: Project[] = [
  makeProject({ id: 'j1', projectNumber: 'ARCH-2026-001', assignedProfileId: 'p3', startDate: '2026-12-18' }),
  makeProject({ id: 'j2', projectNumber: 'ARCH-2026-002', assignedCrewId: 'c1', installStartDate: '2026-12-16' }),
  makeProject({
    id: 'j3',
    projectNumber: 'ARCH-2026-003',
    assignedProfileId: 'p3',
    status: 'completed',
    jobStage: 'completed',
    startDate: '2026-12-10'
  }),
  makeProject({ id: 'j4', projectNumber: 'ARCH-2026-004', startDate: '2026-12-30' })
];

// 1. One person or one crew resolves to a plain label.
assert.equal(resolveProjectAssignment(projects[0], people, crews).label, 'Aroha Davis');
assert.equal(resolveProjectAssignment(projects[1], people, crews).label, 'Site Crew A');
assert.equal(resolveProjectAssignment(projects[3], people, crews).label, 'Unassigned');

// 2. Person jobs include their own jobs and jobs assigned to their crew.
const taneJobs = getOpenJobsForPerson('p1', projects, crews, TODAY);
assert.deepEqual(
  taneJobs.map((job) => job.projectNumber),
  ['ARCH-2026-002']
);
const arohaJobs = getOpenJobsForPerson('p3', projects, crews, TODAY);
assert.deepEqual(
  arohaJobs.map((job) => job.projectNumber),
  ['ARCH-2026-001'],
  'completed jobs must not count as open'
);
const arohaSummary = getPersonJobSummary('p3', projects, crews, TODAY);
assert.equal(arohaSummary.jobs.length, 1);
assert.equal(arohaSummary.nextDate, '2026-12-18');

// 3. Next date picks the earliest date on or after today.
assert.equal(getNextJobDate(projects[1], TODAY), '2026-12-16');
assert.equal(
  getNextJobDate(makeProject({ startDate: '2026-11-01', targetCompletionDate: '2027-01-05' }), TODAY),
  '2027-01-05'
);
assert.equal(
  getNextJobDate(makeProject({ startDate: '2026-11-01', targetCompletionDate: '2026-12-01' }), TODAY),
  null
);
assert.equal(formatShortDate('2026-12-18'), '18 Dec');
assert.equal(formatShortDate(null), 'No date');

// 4. Who is on what groups by person or crew and skips unassigned and completed jobs.
const who = buildWhoIsOnWhat(projects, people, crews, TODAY);
assert.equal(who.length, 2);
const crewRow = who.find((row) => row.kind === 'crew');
const personRow = who.find((row) => row.kind === 'person');
assert.ok(crewRow);
assert.ok(personRow);
assert.equal(crewRow?.name, 'Site Crew A');
assert.equal(crewRow?.detail, 'Crew · Tane Williams, Lachlan Smith');
assert.equal(crewRow?.jobCount, 1);
assert.equal(crewRow?.nextDate, '2026-12-16');
assert.equal(personRow?.name, 'Aroha Davis');
assert.equal(personRow?.jobCount, 1);
assert.equal(personRow?.nextDate, '2026-12-18');
assert.equal(
  who.reduce((sum, row) => sum + row.jobCount, 0),
  2,
  'unassigned and completed jobs must not appear'
);

// 5. Empty data gives an empty card.
assert.deepEqual(buildWhoIsOnWhat([], people, crews, TODAY), []);

// 6. See all jobs off keeps only jobs assigned to the person or their crew.
assert.deepEqual(
  filterProjectsForAuthority(projects, {
    role: 'estimator',
    overrides: { viewAllJobs: false },
    actorId: 'p3',
    crews
  }).map((job) => job.id),
  ['j1', 'j3']
);
assert.deepEqual(
  filterProjectsForAuthority(projects, {
    role: 'site_lead',
    overrides: {},
    actorId: 'p1',
    crews
  }).map((job) => job.id),
  ['j2']
);
assert.deepEqual(
  filterProjectsForAuthority(projects, {
    role: 'estimator',
    overrides: { viewAllJobs: true },
    actorId: 'p3',
    crews
  }).map((job) => job.id),
  ['j1', 'j2', 'j3', 'j4']
);
assert.deepEqual(
  filterProjectsForAuthority(projects, {
    role: 'estimator',
    overrides: { viewAllJobs: false },
    actorId: null,
    crews
  }),
  []
);
assert.deepEqual(
  filterProjectsForAuthority(projects, {
    role: 'client',
    overrides: { viewAllJobs: true },
    actorId: 'p3',
    crews
  }),
  []
);

// 7. See all jobs off also keeps jobs created by the person.
const createdByP1 = makeProject({ id: 'j5', projectNumber: 'ARCH-2026-005', createdBy: 'p1' });
const unassignedOther = makeProject({
  id: 'j6',
  projectNumber: 'ARCH-2026-006',
  createdBy: 'p3'
});
assert.deepEqual(
  filterProjectsForAuthority([...projects, createdByP1, unassignedOther], {
    role: 'site_lead',
    overrides: {},
    actorId: 'p1',
    crews
  }).map((job) => job.id),
  ['j2', 'j5']
);

console.log('jobAssignments tests passed');
