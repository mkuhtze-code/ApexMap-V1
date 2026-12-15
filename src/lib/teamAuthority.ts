import { AppRoleName } from '../types/database';
import { ROLE_PERMISSIONS } from './authority';

/**
 * Per-person switches that sit on top of the role.
 * The role gives the default. An override changes one switch for one person.
 */
export type TeamAuthorityKey =
  | 'viewAllJobs'
  | 'viewCosts'
  | 'createJobs'
  | 'changeStage'
  | 'manageTeam'
  | 'approveItems'
  | 'uploadFiles'
  | 'manageSettings';

export type TeamAuthority = Record<TeamAuthorityKey, boolean>;
export type TeamAuthorityOverrides = Partial<Record<TeamAuthorityKey, boolean>>;

export interface TeamAuthoritySwitch {
  key: TeamAuthorityKey;
  label: string;
  description: string;
}

export const TEAM_AUTHORITY_SWITCHES: TeamAuthoritySwitch[] = [
  {
    key: 'viewAllJobs',
    label: 'See all jobs',
    description: 'Off means only jobs assigned to this person.'
  },
  {
    key: 'viewCosts',
    label: 'See costs and GP',
    description: 'Shows cost, margin and gross profit figures.'
  },
  {
    key: 'createJobs',
    label: 'Create and edit jobs',
    description: 'Start a new job and change job details.'
  },
  {
    key: 'changeStage',
    label: 'Change job stages',
    description: 'Move a job through the workflow stages.'
  },
  {
    key: 'manageTeam',
    label: 'Manage job team',
    description: 'Add or remove people on a job.'
  },
  {
    key: 'approveItems',
    label: 'Approve items',
    description: 'Approve or decline job approvals.'
  },
  {
    key: 'uploadFiles',
    label: 'Upload files',
    description: 'Upload plans, photos and documents.'
  },
  {
    key: 'manageSettings',
    label: 'Manage company settings',
    description: 'Change company details, pricing and team.'
  }
];

const AUTHORITY_KEYS = TEAM_AUTHORITY_SWITCHES.map((item) => item.key);
const AUTHORITY_KEY_SET = new Set<string>(AUTHORITY_KEYS);

function permissionForRole(role: AppRoleName): Record<string, boolean> {
  return (ROLE_PERMISSIONS[role] ?? ROLE_PERMISSIONS.client) as Record<string, boolean>;
}

/** Role default for every switch. Client access is always fixed. */
export function getRoleAuthorityDefaults(role: AppRoleName): TeamAuthority {
  const caps = permissionForRole(role);
  const staff = role !== 'client';
  return {
    viewAllJobs: Boolean(caps.view_all_projects),
    viewCosts: role === 'admin' || role === 'pm' || role === 'estimator',
    createJobs: Boolean(caps.create_project),
    changeStage: Boolean(caps.change_stage),
    manageTeam: Boolean(caps.manage_members),
    approveItems: Boolean(caps.approve_items),
    uploadFiles: Boolean(caps.upload_files),
    manageSettings: Boolean(caps.manage_roles),
    ...(staff ? {} : { viewAllJobs: false, viewCosts: false })
  };
}

/** Keep only known keys with boolean values. Unknown keys are ignored. */
export function normalizeAuthorityOverrides(
  raw: unknown
): TeamAuthorityOverrides {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const source = raw as Record<string, unknown>;
  const next: TeamAuthorityOverrides = {};
  for (const key of AUTHORITY_KEYS) {
    if (typeof source[key] === 'boolean') {
      next[key] = source[key] as boolean;
    }
  }
  return next;
}

/**
 * Resolve the switches for one person. Client is always fixed to the role
 * default, so an override can never open back-office access for a client.
 */
export function resolveAuthority(
  role: AppRoleName,
  overrides?: TeamAuthorityOverrides | null
): TeamAuthority {
  const defaults = getRoleAuthorityDefaults(role);
  if (role === 'client') return defaults;
  const clean = normalizeAuthorityOverrides(overrides);
  const resolved = { ...defaults };
  for (const key of AUTHORITY_KEYS) {
    const value = clean[key];
    if (typeof value === 'boolean') {
      resolved[key] = value;
    }
  }
  return resolved;
}

/**
 * Set one switch. If the new value equals the role default, the override is
 * removed, so the list stays plain and the role default is visible again.
 */
export function withAuthorityOverride(
  role: AppRoleName,
  current: TeamAuthorityOverrides | null | undefined,
  key: TeamAuthorityKey,
  value: boolean
): TeamAuthorityOverrides {
  const next = { ...normalizeAuthorityOverrides(current) };
  const defaults = getRoleAuthorityDefaults(role);
  if (value === defaults[key]) {
    delete next[key];
  } else {
    next[key] = value;
  }
  return next;
}

export function countAuthorityOverrides(
  role: AppRoleName,
  overrides?: TeamAuthorityOverrides | null
): number {
  const clean = normalizeAuthorityOverrides(overrides);
  const defaults = getRoleAuthorityDefaults(role);
  return AUTHORITY_KEYS.filter(
    (key) => typeof clean[key] === 'boolean' && clean[key] !== defaults[key]
  ).length;
}

export function canViewCosts(
  role: AppRoleName,
  overrides?: TeamAuthorityOverrides | null
): boolean {
  if (role === 'client') return false;
  return resolveAuthority(role, overrides).viewCosts;
}

export function canViewAllJobs(
  role: AppRoleName,
  overrides?: TeamAuthorityOverrides | null
): boolean {
  if (role === 'client') return false;
  return resolveAuthority(role, overrides).viewAllJobs;
}

export function isKnownAuthorityKey(value: string): value is TeamAuthorityKey {
  return AUTHORITY_KEY_SET.has(value);
}
