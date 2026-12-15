import { JobWorkflowStage } from '../types/crm';
import { AppRoleName, RolePermissions } from '../types/database';

export const ROLE_LABELS: Record<AppRoleName, string> = {
  admin: 'Admin',
  pm: 'Project Manager',
  estimator: 'Estimator',
  site_lead: 'Site Lead',
  lbp: 'Licensed Building Practitioner',
  client: 'Client'
};

export const ROLE_PERMISSIONS: Record<AppRoleName, RolePermissions> = {
  admin: {
    view_all_projects: true,
    create_project: true,
    change_stage: true,
    manage_members: true,
    upload_files: true,
    approve_items: true,
    manage_roles: true,
    manage_learning: true
  },
  pm: {
    view_all_projects: true,
    create_project: true,
    change_stage: true,
    manage_members: true,
    upload_files: true,
    approve_items: true,
    manage_roles: false,
    manage_learning: false
  },
  estimator: {
    view_all_projects: false,
    create_project: true,
    change_stage: true,
    manage_members: false,
    upload_files: true,
    approve_items: false,
    manage_roles: false,
    manage_learning: false
  },
  site_lead: {
    view_all_projects: false,
    create_project: false,
    change_stage: true,
    manage_members: false,
    upload_files: true,
    approve_items: false,
    manage_roles: false,
    manage_learning: false
  },
  lbp: {
    view_all_projects: false,
    create_project: false,
    change_stage: true,
    manage_members: false,
    upload_files: true,
    approve_items: true,
    manage_roles: false,
    manage_learning: false
  },
  client: {
    view_all_projects: false,
    create_project: false,
    change_stage: false,
    manage_members: false,
    upload_files: false,
    approve_items: false,
    manage_roles: false,
    manage_learning: false
  }
};

export const ASSIGNABLE_ROLES: AppRoleName[] = [
  'admin',
  'pm',
  'estimator',
  'site_lead',
  'lbp',
  'client'
];

export const ROLE_DESCRIPTIONS: Record<AppRoleName, string> = {
  admin: 'Full system access, role assignment, approvals, and user management.',
  pm: 'Manage jobs, stages, project team members, files, and operational approvals.',
  estimator: 'Create jobs, run ExactRoofing & Plan Triage takeoffs, and build quotes.',
  site_lead: 'Run site visits, field updates, photos, and advance site stages.',
  lbp: 'Sign off QA & compliance milestones, LBP Producer Statements, and site approvals.',
  client: 'Read-only client portal access to shared quotes, files, and job milestones.'
};

export function isValidAppRole(value: string): value is AppRoleName {
  return (ASSIGNABLE_ROLES as string[]).includes(value);
}

export function getCapabilitiesForRole(role: AppRoleName): RolePermissions {
  return ROLE_PERMISSIONS[role] ?? ROLE_PERMISSIONS.client;
}

export function canCreateProject(role: AppRoleName): boolean {
  return getCapabilitiesForRole(role).create_project;
}

export function canChangeStage(role: AppRoleName): boolean {
  return getCapabilitiesForRole(role).change_stage;
}

export function canManageMembers(role: AppRoleName): boolean {
  return getCapabilitiesForRole(role).manage_members;
}

export function canManageUsers(role: AppRoleName): boolean {
  return getCapabilitiesForRole(role).manage_roles;
}

export function canManageLearning(role: AppRoleName): boolean {
  const caps = getCapabilitiesForRole(role);
  return Boolean(caps.manage_learning ?? caps.manage_roles);
}

export function canAccessAdmin(role: AppRoleName): boolean {
  return canManageUsers(role);
}

export function canManageCompanySettings(role: AppRoleName): boolean {
  return canManageUsers(role);
}

/** Only Admin and PM can make, edit or remove crews. Overrides cannot open this. */
export function canManageCrews(role: AppRoleName): boolean {
  return role === 'admin' || role === 'pm';
}

export function canAccessSettings(role: AppRoleName): boolean {
  return role !== 'client';
}

/** Pricing rates are commercially sensitive: only Admin and Estimator change them. */
export function canEditPricingCatalogue(role: AppRoleName): boolean {
  return role === 'admin' || role === 'estimator';
}

export function canViewPricingCatalogue(role: AppRoleName): boolean {
  return role !== 'client';
}

/** Business reports are staff-only. Clients never see pipeline, wins or GP. */
export function canViewBusinessReports(role: AppRoleName): boolean {
  return role !== 'client';
}

/** GP and margin are limited to Admin, Project Manager and Estimator. */
export function canViewBusinessGp(role: AppRoleName): boolean {
  return role === 'admin' || role === 'pm' || role === 'estimator';
}

export function canUploadDriveFiles(role: AppRoleName): boolean {
  return getCapabilitiesForRole(role).upload_files;
}

export function canApproveItem(role: AppRoleName): boolean {
  return getCapabilitiesForRole(role).approve_items;
}

export function canRequestApproval(role: AppRoleName): boolean {
  return role !== 'client';
}

export function isClientRole(role: AppRoleName): boolean {
  return role === 'client';
}

export const STAGE_ORDER: JobWorkflowStage[] = [
  'enquiry_measure',
  'quoting',
  'quote_sent',
  'pre_start',
  'active_onsite',
  'qa_snagging',
  'completed'
];

export const STAGE_META: Record<
  JobWorkflowStage,
  { label: string; shortLabel: string }
> = {
  enquiry_measure: { label: '1. Enquiry & Measure', shortLabel: '1. Measure' },
  quoting: { label: '2. Quoting & Scope', shortLabel: '2. Quoting' },
  quote_sent: { label: '3. Quote Sent', shortLabel: '3. Quote Sent' },
  pre_start: { label: '4. Pre-Start Prep', shortLabel: '4. Pre-Start' },
  active_onsite: { label: '5. Active On-Site', shortLabel: '5. On-Site' },
  qa_snagging: { label: '6. QA & Handover', shortLabel: '6. QA Handover' },
  completed: { label: '7. Completed', shortLabel: '7. Complete' }
};

/**
 * Prepared Phase 2 stage transition graph.
 */
export const ALLOWED_STAGE_TRANSITIONS: Record<JobWorkflowStage, JobWorkflowStage[]> = {
  enquiry_measure: ['quoting', 'quote_sent'],
  quoting: ['enquiry_measure', 'quote_sent', 'pre_start'],
  quote_sent: ['quoting', 'pre_start'],
  pre_start: ['quote_sent', 'active_onsite'],
  active_onsite: ['pre_start', 'qa_snagging'],
  qa_snagging: ['active_onsite', 'completed'],
  completed: ['qa_snagging']
};

export function isValidStageTransition(
  fromStage: JobWorkflowStage,
  toStage: JobWorkflowStage
): boolean {
  if (fromStage === toStage) return true;
  return (ALLOWED_STAGE_TRANSITIONS[fromStage] || []).includes(toStage);
}

export function getAllowedNextStages(
  currentStage: JobWorkflowStage,
  opts?: { enforceStrictSequence?: boolean }
): JobWorkflowStage[] {
  if (opts?.enforceStrictSequence === false) {
    return STAGE_ORDER.filter((s) => s !== currentStage);
  }
  return ALLOWED_STAGE_TRANSITIONS[currentStage] || [];
}

export function evaluateStageTransition(opts: {
  fromStage: JobWorkflowStage;
  toStage: JobWorkflowStage;
  role: AppRoleName;
  enforceStrictSequence?: boolean;
}): { allowed: boolean; warning?: string; reason?: string } {
  if (!canChangeStage(opts.role)) {
    return {
      allowed: false,
      reason: `Role "${ROLE_LABELS[opts.role]}" cannot modify project workflow stage.`
    };
  }

  const sequentialOk = isValidStageTransition(opts.fromStage, opts.toStage);
  if (!sequentialOk && opts.enforceStrictSequence) {
    const allowedLabels = (ALLOWED_STAGE_TRANSITIONS[opts.fromStage] || [])
      .map((s) => STAGE_META[s]?.shortLabel || s)
      .join(', ');
    return {
      allowed: false,
      reason: `Cannot jump from ${STAGE_META[opts.fromStage]?.shortLabel || opts.fromStage} to ${STAGE_META[opts.toStage]?.shortLabel || opts.toStage}. Allowed next: ${allowedLabels || 'None'}.`
    };
  }

  if (!sequentialOk) {
    return {
      allowed: true,
      warning: `Out-of-order transition (${opts.fromStage} -> ${opts.toStage}) permitted.`
    };
  }

  return { allowed: true };
}

/**
 * Allow only safe http(s) URLs when opening external Drive or file links.
 */
export function sanitizeExternalUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
