import { AppRoleName } from '../types/database';
import { getCapabilitiesForRole } from './authority';

/**
 * Plain names for the Team screen. The stored role values do not change.
 * Field and LBP both work on site; LBP keeps its separate sign-off authority.
 */
export const TEAM_ROLE_LABELS: Record<AppRoleName, string> = {
  admin: 'Owner / Admin',
  pm: 'PM',
  estimator: 'Estimator',
  site_lead: 'Field / Crew',
  lbp: 'Field / Crew (LBP)',
  client: 'Client'
};

export const TEAM_ROLE_ORDER: AppRoleName[] = [
  'admin',
  'pm',
  'estimator',
  'site_lead',
  'lbp',
  'client'
];

export interface RoleAccess {
  /** Short line for a person card. */
  summary: string;
  /** Plain list of what the role can see. */
  canSee: string[];
  /** Plain list of what the role can change. */
  canChange: string[];
  /** Plain list of what the role cannot do. */
  cannot: string[];
}

const ROLE_ACCESS: Record<AppRoleName, RoleAccess> = {
  admin: {
    summary: 'All jobs, costs, team and settings',
    canSee: [
      'Every job, quote and cost',
      'Team, roles and company settings',
      'Approvals, files and business reports'
    ],
    canChange: [
      'Jobs, stages and quotes',
      'Team roles and access',
      'Company settings and pricing'
    ],
    cannot: []
  },
  pm: {
    summary: 'All jobs, costs and approvals',
    canSee: [
      'Every job, quote and cost',
      'Approvals, files and business reports'
    ],
    canChange: [
      'Jobs, stages and quotes',
      'Project team, approvals and files'
    ],
    cannot: ['Team roles and company settings']
  },
  estimator: {
    summary: 'Jobs, take-offs, quotes and costs',
    canSee: ['Jobs, take-offs and quotes', 'Costs and pricing', 'Files'],
    canChange: ['Jobs, stages, take-offs and quotes', 'Files'],
    cannot: ['Team roles', 'Approvals', 'Company settings']
  },
  site_lead: {
    summary: 'Assigned site work and field updates',
    canSee: ['Assigned site jobs', 'Plans, photos and site notes'],
    canChange: ['Site stages, photos and field notes', 'Files'],
    cannot: ['Costs and pricing', 'Quotes', 'Team roles', 'Company settings']
  },
  lbp: {
    summary: 'Assigned site work and QA sign-off',
    canSee: ['Assigned site jobs', 'QA, PS3 and compliance records'],
    canChange: ['Site stages, QA sign-off and files', 'Approvals'],
    cannot: ['Costs and pricing', 'Quotes', 'Team roles', 'Company settings']
  },
  client: {
    summary: 'Shared quotes and job updates only',
    canSee: ['Only quotes and job updates shared with them', 'Their documents and messages'],
    canChange: ['Nothing in the back office'],
    cannot: ['Jobs, costs, team or settings']
  }
};

export function getRoleAccess(role: AppRoleName): RoleAccess {
  return ROLE_ACCESS[role] ?? ROLE_ACCESS.client;
}

export function getTeamRoleLabel(role: AppRoleName): string {
  return TEAM_ROLE_LABELS[role] ?? TEAM_ROLE_LABELS.client;
}

/** True when the role can see commercial cost or GP figures. */
export function roleCanSeeCosts(role: AppRoleName): boolean {
  return role === 'admin' || role === 'pm' || role === 'estimator';
}

/** True when the role can see every job, not only assigned jobs. */
export function roleCanSeeAllJobs(role: AppRoleName): boolean {
  return getCapabilitiesForRole(role).view_all_projects;
}
