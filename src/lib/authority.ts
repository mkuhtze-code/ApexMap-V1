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
    manage_roles: true
  },
  pm: {
    view_all_projects: false,
    create_project: true,
    change_stage: true,
    manage_members: true,
    upload_files: true,
    approve_items: true,
    manage_roles: false
  },
  estimator: {
    view_all_projects: false,
    create_project: true,
    change_stage: true,
    manage_members: false,
    upload_files: true,
    approve_items: false,
    manage_roles: false
  },
  site_lead: {
    view_all_projects: false,
    create_project: false,
    change_stage: true,
    manage_members: false,
    upload_files: true,
    approve_items: false,
    manage_roles: false
  },
  lbp: {
    view_all_projects: false,
    create_project: false,
    change_stage: true,
    manage_members: false,
    upload_files: true,
    approve_items: true,
    manage_roles: false
  },
  client: {
    view_all_projects: false,
    create_project: false,
    change_stage: false,
    manage_members: false,
    upload_files: false,
    approve_items: false,
    manage_roles: false
  }
};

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

export function canUploadDriveFiles(role: AppRoleName): boolean {
  return getCapabilitiesForRole(role).upload_files;
}

export function canApproveItem(role: AppRoleName): boolean {
  return getCapabilitiesForRole(role).approve_items;
}

export function isClientRole(role: AppRoleName): boolean {
  return role === 'client';
}

/**
 * Prepared Phase 2 stage transition graph.
 * Kept permissive in Phase 1 unless `enforceStrictSequence` is enabled.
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
    return {
      allowed: false,
      reason: `Stage jump from ${opts.fromStage} to ${opts.toStage} is blocked by workflow rules.`
    };
  }

  if (!sequentialOk) {
    return {
      allowed: true,
      warning: `Out-of-order transition (${opts.fromStage} -> ${opts.toStage}) permitted in Phase 1.`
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
