import assert from 'node:assert/strict';
import {
  INITIAL_ACCESSORY_STOCK,
  INITIAL_COIL_STOCK,
  INITIAL_EMAIL_RULES,
  INITIAL_LEADS,
  INITIAL_OUTBOX,
  INITIAL_PROJECTS,
  INITIAL_QUOTES,
  INITIAL_SITE_INSPECTIONS,
  INITIAL_TEAM_MEMBERS
} from '../../data/initialData';
import { createDefaultWallProfiles } from '../../types/wallProfiles';
import {
  SAMPLE_CLEANUP_BACKUP_KEY,
  SAMPLE_CLEANUP_MARKER_KEY,
  runSampleDataCleanupOnce
} from '../sampleDataCleanup';

console.log('--- Starting sample data cleanup tests ---');

// 1. Repo seeds keep the real job, one demo project and required reference data.
assert.deepEqual(
  INITIAL_PROJECTS.map((p) => p.id),
  ['proj-1', 'proj-wall-demo'],
  'Seed holds only the real job and the one demo project'
);
assert.equal(
  INITIAL_PROJECTS[0].siteAddress,
  '88 Matakana Valley Road, Matakana Coast',
  'Real job stays at 88 Matakana Valley Road'
);
assert.equal(INITIAL_PROJECTS[1].projectNumber, 'DEMO-WALL-001', 'Demo job stays');
assert.deepEqual(INITIAL_LEADS.map((l) => l.id), ['lead-1'], 'Only the real lead stays');
assert.deepEqual(
  INITIAL_QUOTES.map((q) => q.id),
  ['quote-01-v2', 'quote-01-v1'],
  'Only the real job quotes stay'
);
assert.deepEqual(INITIAL_COIL_STOCK.map((c) => c.id), ['coil-01'], 'Only the real job coil stays');
assert.equal(INITIAL_ACCESSORY_STOCK.length, 0, 'Sample accessories are removed');
assert.equal(INITIAL_EMAIL_RULES.length, 0, 'Sample email rules are removed');
assert.deepEqual(INITIAL_OUTBOX.map((o) => o.id), ['out-1'], 'Only the real client email stays');
assert.deepEqual(INITIAL_SITE_INSPECTIONS.map((i) => i.id), ['insp-1'], 'Real inspection stays');
assert.deepEqual(INITIAL_TEAM_MEMBERS.map((m) => m.id), ['team-1'], 'Only the real team member stays');
assert.deepEqual(
  createDefaultWallProfiles().map((p) => p.id),
  [
    'wp-nz-weatherboard-150',
    'wp-sample-tray-corrugate-762',
    'rp-default-corrugate',
    'rp-default-standing-seam',
    'rp-default-trapezoidal'
  ],
  'Existing defaults stay and the three roof starter profiles are added'
);

// 2. One-time browser cleanup keeps real and unknown rows, removes known sample IDs.
const mem = new Map<string, string>();
const storage = {
  getItem: (key: string) => mem.get(key) ?? null,
  setItem: (key: string, value: string) => {
    mem.set(key, String(value));
  }
};

const dirty = {
  archtech_projects: [
    { id: 'proj-1', allocatedCoilId: 'coil-01' },
    { id: 'proj-2', allocatedCoilId: 'coil-02' },
    { id: 'proj-3' },
    { id: 'proj-4' },
    { id: 'proj-5' },
    { id: 'proj-6' },
    { id: 'proj-7' },
    { id: 'proj-wall-demo' },
    { id: 'proj-real-extra' }
  ],
  archtech_leads: [
    { id: 'lead-reroof-1' },
    { id: 'lead-reroof-2' },
    { id: 'lead-1' },
    { id: 'lead-2' },
    { id: 'lead-3' },
    { id: 'lead-4' },
    { id: 'lead-5' },
    { id: 'lead-custom' }
  ],
  archtech_quotes: [
    { id: 'quote-01-v2' },
    { id: 'quote-01-v1' },
    { id: 'quote-02-v1' },
    { id: 'quote-03-v1' },
    { id: 'quote-custom' }
  ],
  archtech_coils: [
    { id: 'coil-01' },
    { id: 'coil-02' },
    { id: 'coil-03' },
    { id: 'coil-04' },
    { id: 'coil-05' },
    { id: 'coil-06' },
    { id: 'coil-custom' }
  ],
  archtech_accessories: [{ id: 'acc-1' }, { id: 'acc-2' }, { id: 'acc-custom' }],
  archtech_email_rules: [{ id: 'rule-1' }, { id: 'rule-2' }, { id: 'rule-custom' }],
  archtech_outbox: [{ id: 'out-1' }, { id: 'out-2' }, { id: 'out-3' }],
  archtech_team_members: [{ id: 'team-1' }, { id: 'team-2' }, { id: 'team-custom' }],
  archtech_wall_profile_library: [
    { id: 'wp-nz-weatherboard-150' },
    { id: 'wp-sample-tray-corrugate-762' },
    { id: 'wp-sample-linea-150' },
    { id: 'wp-sample-tray-trapezoidal-760' },
    { id: 'wp-sample-sculptform' },
    { id: 'wp-sample-nuwall' },
    { id: 'wp-custom' }
  ],
  archtech_pricing_catalogue: {
    profileMaterialPrices: [{ id: 'keep-me' }],
    wallProfiles: [
      { id: 'wp-nz-weatherboard-150' },
      { id: 'wp-sample-tray-corrugate-762' },
      { id: 'wp-sample-linea-150' },
      { id: 'wp-custom' }
    ]
  }
};
for (const [key, value] of Object.entries(dirty)) {
  mem.set(key, JSON.stringify(value));
}

assert.equal(runSampleDataCleanupOnce(storage), true, 'First run cleans and backs up');
const backup = JSON.parse(mem.get(SAMPLE_CLEANUP_BACKUP_KEY) || '{}') as Record<string, string>;
assert.equal(JSON.parse(backup.archtech_projects).length, 9, 'Backup has the original projects');
assert.equal(JSON.parse(backup.archtech_leads).length, 8, 'Backup has the original leads');
assert.ok(mem.get(SAMPLE_CLEANUP_MARKER_KEY), 'One-time marker is set');

const ids = (key: string) =>
  (JSON.parse(mem.get(key) || '[]') as Array<{ id: string }>).map((row) => row.id);
assert.deepEqual(ids('archtech_projects'), ['proj-1', 'proj-wall-demo', 'proj-real-extra']);
assert.deepEqual(ids('archtech_leads'), ['lead-1', 'lead-custom']);
assert.deepEqual(ids('archtech_quotes'), ['quote-01-v2', 'quote-01-v1', 'quote-custom']);
assert.deepEqual(ids('archtech_coils'), ['coil-01', 'coil-custom'], 'Referenced coil and unknown coil stay');
assert.deepEqual(ids('archtech_accessories'), ['acc-custom']);
assert.deepEqual(ids('archtech_email_rules'), ['rule-custom']);
assert.deepEqual(ids('archtech_outbox'), ['out-1']);
assert.deepEqual(ids('archtech_team_members'), ['team-1', 'team-custom']);
assert.deepEqual(ids('archtech_wall_profile_library'), [
  'wp-nz-weatherboard-150',
  'wp-sample-tray-corrugate-762',
  'wp-custom'
]);
const catalogue = JSON.parse(mem.get('archtech_pricing_catalogue') || '{}');
assert.deepEqual(catalogue.wallProfiles.map((p: { id: string }) => p.id), [
  'wp-nz-weatherboard-150',
  'wp-sample-tray-corrugate-762',
  'wp-custom'
]);
assert.deepEqual(catalogue.profileMaterialPrices, [{ id: 'keep-me' }], 'Pricing rows stay');

const backupAfterFirstRun = mem.get(SAMPLE_CLEANUP_BACKUP_KEY);
assert.equal(runSampleDataCleanupOnce(storage), false, 'Second run does nothing');
assert.equal(mem.get(SAMPLE_CLEANUP_BACKUP_KEY), backupAfterFirstRun, 'Backup is not overwritten');

console.log('Sample data cleanup tests passed.');
