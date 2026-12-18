/**
 * One-time cleanup of sample data already saved in a browser.
 *
 * Removing sample rows from the repo seeds does not remove rows that were
 * saved earlier in localStorage. This cleanup keeps a backup of the affected
 * keys first, then removes only known sample IDs. Real rows and unknown rows
 * are left alone.
 */

export const SAMPLE_CLEANUP_MARKER_KEY = 'apex_sample_cleanup_v1';
export const SAMPLE_CLEANUP_BACKUP_KEY = 'apex_sample_cleanup_v1_backup';

const KEYS = {
  projects: 'archtech_projects',
  leads: 'archtech_leads',
  quotes: 'archtech_quotes',
  coils: 'archtech_coils',
  accessories: 'archtech_accessories',
  emailRules: 'archtech_email_rules',
  outbox: 'archtech_outbox',
  team: 'archtech_team_members',
  wallProfiles: 'archtech_wall_profile_library',
  pricingCatalogue: 'archtech_pricing_catalogue'
} as const;

const CLEANUP_STORAGE_KEYS: string[] = Object.values(KEYS);

export const SAMPLE_PROJECT_IDS = new Set([
  'proj-2', 'proj-3', 'proj-4', 'proj-5', 'proj-6', 'proj-7'
]);
export const SAMPLE_LEAD_IDS = new Set([
  'lead-reroof-1', 'lead-reroof-2', 'lead-2', 'lead-3', 'lead-4', 'lead-5'
]);
export const SAMPLE_QUOTE_IDS = new Set(['quote-02-v1', 'quote-03-v1']);
export const SAMPLE_COIL_IDS = new Set([
  'coil-01', 'coil-02', 'coil-03', 'coil-04', 'coil-05', 'coil-06'
]);
export const SAMPLE_ACCESSORY_IDS = new Set([
  'acc-1', 'acc-2', 'acc-3', 'acc-4', 'acc-5', 'acc-6'
]);
export const SAMPLE_EMAIL_RULE_IDS = new Set(['rule-1', 'rule-2', 'rule-3', 'rule-4']);
export const SAMPLE_OUTBOX_IDS = new Set(['out-2', 'out-3']);
export const SAMPLE_TEAM_MEMBER_IDS = new Set(['team-2', 'team-3', 'team-4', 'team-5']);
export const SAMPLE_WALL_PROFILE_IDS = new Set([
  'wp-sample-linea-150',
  'wp-sample-tray-trapezoidal-760',
  'wp-sample-sculptform',
  'wp-sample-nuwall'
]);

export type CleanupStorage = Pick<Storage, 'getItem' | 'setItem'>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseArray(raw: string | null): unknown[] | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function parseRecord(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function idOf(item: unknown): string | null {
  return isRecord(item) && typeof item.id === 'string' ? item.id : null;
}

/**
 * Runs once per browser. Returns true when this call made the backup and ran
 * the cleanup. If the backup cannot be saved, nothing is deleted.
 */
export function runSampleDataCleanupOnce(storage?: CleanupStorage): boolean {
  const store =
    storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!store) return false;
  if (store.getItem(SAMPLE_CLEANUP_MARKER_KEY)) return false;

  const backup: Record<string, string | null> = {};
  for (const key of CLEANUP_STORAGE_KEYS) backup[key] = store.getItem(key);

  try {
    store.setItem(SAMPLE_CLEANUP_BACKUP_KEY, JSON.stringify(backup));
  } catch {
    // Keep the data in place when the backup cannot be saved.
    return false;
  }

  const updates = new Map<string, string>();

  const projects = parseArray(backup[KEYS.projects]);
  const keptProjects = projects
    ? projects.filter((project) => {
        const id = idOf(project);
        return !(id && SAMPLE_PROJECT_IDS.has(id));
      })
    : null;
  if (projects && keptProjects && keptProjects.length !== projects.length) {
    updates.set(KEYS.projects, JSON.stringify(keptProjects));
  }

  // Keep any stock row that a kept project still points to.
  const referencedCoils = new Set<string>();
  const referencedAccessories = new Set<string>();
  for (const project of keptProjects ?? []) {
    if (isRecord(project) && typeof project.allocatedCoilId === 'string') {
      referencedCoils.add(project.allocatedCoilId);
    }
    let text = '';
    try {
      text = JSON.stringify(project) ?? '';
    } catch {
      text = '';
    }
    for (const id of SAMPLE_COIL_IDS) {
      if (text.includes(`"${id}"`)) referencedCoils.add(id);
    }
    for (const id of SAMPLE_ACCESSORY_IDS) {
      if (text.includes(`"${id}"`)) referencedAccessories.add(id);
    }
  }

  const filterList = (key: string, removeIds: Set<string>, keepIds?: Set<string>) => {
    const list = parseArray(backup[key]);
    if (!list) return;
    const next = list.filter((item) => {
      const id = idOf(item);
      if (!id || !removeIds.has(id)) return true;
      return Boolean(keepIds?.has(id));
    });
    if (next.length !== list.length) updates.set(key, JSON.stringify(next));
  };

  filterList(KEYS.leads, SAMPLE_LEAD_IDS);
  filterList(KEYS.quotes, SAMPLE_QUOTE_IDS);
  filterList(KEYS.coils, SAMPLE_COIL_IDS, referencedCoils);
  filterList(KEYS.accessories, SAMPLE_ACCESSORY_IDS, referencedAccessories);
  filterList(KEYS.emailRules, SAMPLE_EMAIL_RULE_IDS);
  filterList(KEYS.outbox, SAMPLE_OUTBOX_IDS);
  filterList(KEYS.team, SAMPLE_TEAM_MEMBER_IDS);
  filterList(KEYS.wallProfiles, SAMPLE_WALL_PROFILE_IDS);

  const catalogue = parseRecord(backup[KEYS.pricingCatalogue]);
  if (catalogue && Array.isArray(catalogue.wallProfiles)) {
    const rawProfiles = catalogue.wallProfiles;
    const profiles = rawProfiles.filter((profile) => {
      const id = idOf(profile);
      return !(id && SAMPLE_WALL_PROFILE_IDS.has(id));
    });
    if (profiles.length !== rawProfiles.length) {
      updates.set(
        KEYS.pricingCatalogue,
        JSON.stringify({ ...catalogue, wallProfiles: profiles })
      );
    }
  }

  try {
    for (const [key, value] of updates) store.setItem(key, value);
    store.setItem(SAMPLE_CLEANUP_MARKER_KEY, '1');
  } catch {
    return false;
  }
  return true;
}
