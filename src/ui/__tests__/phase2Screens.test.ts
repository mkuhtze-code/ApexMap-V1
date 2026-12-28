import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

const phase2Screens = [
  'src/components/JobStatusBoard.tsx',
  'src/components/JobFlowStrip.tsx',
  'src/components/ops/OpsField.tsx',
  'src/components/ops/JobEntity.tsx',
  'src/components/ops/SignalNodeRow.tsx',
  'src/components/business/BusinessDashboard.tsx',
  'src/components/LeadPipeline.tsx',
  'src/components/ScheduleCalendar.tsx',
  'src/components/ScheduleSiteHub.tsx',
  'src/components/MobileSiteVisit.tsx',
  'src/components/OnsiteJobHub.tsx',
  'src/components/ProjectProgress.tsx',
  'src/components/SiteContextStage.tsx'
];

const forbidden = [
  {
    label: 'legacy amber/yellow/slate/sky/emerald colour',
    pattern: /\b(?:bg|text|border|ring|from|via|to)-(?:amber|yellow|slate|sky|emerald)-\d{2,3}\b/
  },
  { label: 'rounded-2xl surface', pattern: /\brounded-2xl\b/ },
  { label: 'text below the 11px/12px floor', pattern: /\btext-\[(?:9|10)px\]/ },
  { label: 'dark navy page surface', pattern: /\bbg-\[#070b14\]\b/ }
];

for (const file of phase2Screens) {
  const source = read(file);
  for (const rule of forbidden) {
    assert.equal(rule.pattern.test(source), false, `${file} must not use ${rule.label}`);
  }
}

const app = read('src/App.tsx');
assert.match(
  app,
  /tabParam === 'business' \|\| tabParam === 'home'[\s\S]*?setActiveTab\('business'\)/,
  'Business and old Home links must share one Business page'
);
assert.doesNotMatch(app, /\b(?:bg|border|text)-amber-\d{2,3}\b/, 'App must not have amber quota banners');

const business = read('src/components/business/BusinessDashboard.tsx');
assert.match(business, /<PageHeader[\s\S]*?title="Business"/, 'Business page header must say Business');
assert.doesNotMatch(business, /title="Home"/, 'Business page must not keep a second Home title');
assert.match(business, /data-testid="home-dashboard"/, 'Business drill-down dashboard must stay');
assert.match(business, /data-testid="home-detail-sheet"/, 'Business detail sheet must stay');

const field = read('src/components/ops/OpsField.tsx');
assert.match(field, /aria-label="Next moves"/, 'Field must keep Next moves');
assert.match(field, /<RoofPlanThumb/, 'Field job cards must keep the roof-plan hero');
assert.match(field, /<StatusChip/, 'Field job cards must keep one status chip');
assert.match(field, /describeJobMove\(signal\)/, 'Field job cards must keep one paired next action');
assert.match(field, /move\.actionLabel/, 'Field job cards must show the matching next action label');

const jobs = read('src/components/JobStatusBoard.tsx');
assert.match(jobs, /data-testid="quote-follow-up-list"/, 'Jobs must keep the quote follow-up list');
assert.match(jobs, /viewFormat === 'list'/, 'Jobs must keep list view');
assert.match(jobs, /viewFormat === 'board'/, 'Jobs must keep board view');
assert.doesNotMatch(jobs, /id: 'enquiries'/, 'Jobs must not repeat the Leads view');

const leads = read('src/components/LeadPipeline.tsx');
assert.match(leads, /label: 'Board'/, 'Leads must keep board view');
assert.match(leads, /label: 'List'/, 'Leads must keep list view');
assert.match(leads, /<SegmentedControl/, 'Leads view switch must use the shared segmented control');
assert.match(leads, /title="New Enquiry"/, 'Leads must keep the New Enquiry modal');

const schedule = read('src/components/ScheduleCalendar.tsx');
assert.match(schedule, /label: 'Week'/, 'Schedule must keep the Week switch');
assert.match(schedule, /label: 'Crew'/, 'Schedule must keep the Crew switch');
assert.match(schedule, /label: 'List'/, 'Schedule must keep the List switch');
assert.match(schedule, /aria-label="Filter by crew"/, 'Schedule must keep the crew filter');
assert.match(schedule, /aria-label="Filter by event type"/, 'Schedule must keep the event type filter');

const site = read('src/components/OnsiteJobHub.tsx');
assert.match(site, /label="Site sections"/, 'Field Sheet must keep one tab row');
for (const label of ['Overview', 'QA & Schedule', 'Commercials', 'Files']) {
  assert.match(site, new RegExp(`label: '${label}'`), `Field Sheet tab ${label} must stay`);
}
assert.match(site, /title="Today's Plan"/, 'Field Sheet must keep the light Today’s Plan card');

console.log('phase2Screens: ok');
