import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
} from '../src/data/initialData';
import { SAMPLE_CLEANUP_MARKER_KEY } from '../src/utils/sampleDataCleanup';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'tests/visual/fixtures');
const outFile = path.join(outDir, 'local-workspace.json');

type Fixture = {
  description: string;
  storage: Record<string, string>;
};

const fixture: Fixture = {
  description:
    'Fixed local fixture for Apex visual and control audits. No server or network data is required.',
  storage: {
    [SAMPLE_CLEANUP_MARKER_KEY]: '1',
    archtech_local_profile_v1: JSON.stringify({
      id: 'local-operator',
      full_name: 'Marcus Kuhtze',
      email: 'marcus@archtech.co.nz',
      avatar_url: null,
      role_default: 'admin',
      is_active: true,
      phone: null,
      lbp_number: null,
      created_at: '2026-12-28T00:00:00.000Z',
      updated_at: '2026-12-28T00:00:00.000Z'
    }),
    archtech_leads: JSON.stringify(INITIAL_LEADS),
    archtech_projects: JSON.stringify(INITIAL_PROJECTS),
    archtech_coils: JSON.stringify(INITIAL_COIL_STOCK),
    archtech_accessories: JSON.stringify(INITIAL_ACCESSORY_STOCK),
    archtech_quotes: JSON.stringify(INITIAL_QUOTES),
    archtech_email_rules: JSON.stringify(INITIAL_EMAIL_RULES),
    archtech_outbox: JSON.stringify(INITIAL_OUTBOX),
    archtech_inspections: JSON.stringify(INITIAL_SITE_INSPECTIONS),
    archtech_team_members: JSON.stringify(INITIAL_TEAM_MEMBERS)
  }
};

mkdirSync(outDir, { recursive: true });
writeFileSync(outFile, `${JSON.stringify(fixture, null, 2)}\n`);
console.log(`Wrote ${path.relative(root, outFile)} (${Object.keys(fixture.storage).length} storage keys)`);
