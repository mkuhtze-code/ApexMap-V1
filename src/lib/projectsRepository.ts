import { INITIAL_PROJECTS } from '../data/initialData';
import { JobWorkflowStage, Project } from '../types/crm';
import {
  AppRoleName,
  ApprovalRow,
  OperationalEventType,
  ProfileRow,
  ProjectEventRow,
  ProjectMemberRow,
  ProjectRow,
  RoleRow
} from '../types/database';
import { getGoogleDriveAccessToken } from './googleAuth';
import {
  ensureHierarchyAndCreateProjectFolder,
  formatDriveFolderUrl
} from './googleDrive';
import { isSupabaseConfigured, supabase } from './supabase';

export interface CreateProjectFoundationResult {
  project: Project;
  dbSaved: boolean;
  driveFolderCreated: boolean;
  driveError?: string;
  dbError?: string;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

export function generateProjectUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function projectToMetadata(project: Project): Record<string, unknown> {
  const {
    id: _id,
    projectNumber: _pn,
    title: _title,
    clientName: _cn,
    siteAddress: _sa,
    jobStage: _js,
    status: _st,
    driveFolderId: _dfi,
    roofAreaM2: _ram,
    createdBy: _cb,
    ...rest
  } = project;
  return rest as Record<string, unknown>;
}

export function mapRowToProject(row: ProjectRow): Project {
  const meta = (row.metadata || {}) as Partial<Project>;
  return {
    ...meta,
    id: row.id,
    projectNumber: row.project_number,
    title: row.name,
    clientName: row.client_name,
    clientEmail: meta.clientEmail || '',
    architect: meta.architect || 'Direct Architectural Specification',
    headContractor: meta.headContractor || 'Main Contractor TBC',
    siteAddress: row.site_address,
    region: meta.region || 'New Zealand',
    roofAreaM2: Number(row.roof_area_m2) || meta.roofAreaM2 || 0,
    profile: meta.profile || 'Archtech Super Seam 38mm',
    material: meta.material || 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
    colorName: meta.colorName || 'FlaxPod',
    windZone: meta.windZone || 'High',
    exposureZone: meta.exposureZone || 'Zone C (Medium)',
    contractValueNZD: Number(meta.contractValueNZD) || 0,
    startDate: meta.startDate || row.created_at.slice(0, 10),
    targetCompletionDate: meta.targetCompletionDate || row.created_at.slice(0, 10),
    progressPercent: Number(meta.progressPercent) || 0,
    status: row.status,
    jobStage: row.stage,
    milestones: Array.isArray(meta.milestones) ? meta.milestones : [],
    variations: Array.isArray(meta.variations) ? meta.variations : [],
    photos: Array.isArray(meta.photos) ? meta.photos : [],
    ps3Status: meta.ps3Status || 'pending',
    driveFolderId: row.drive_folder_id || meta.driveFolderId,
    driveFolderUrl:
      row.drive_folder_id
        ? formatDriveFolderUrl(row.drive_folder_id)
        : meta.driveFolderUrl,
    createdBy: row.created_by || meta.createdBy
  };
}

export async function fetchVisibleProjects(opts?: {
  hasSupabaseSession?: boolean;
}): Promise<{ projects: Project[]; source: 'supabase' | 'local_fallback'; error?: string }> {
  if (!isSupabaseConfigured || !supabase || !opts?.hasSupabaseSession) {
    return {
      projects: INITIAL_PROJECTS,
      source: 'local_fallback'
    };
  }

  const { data, error } = await supabase
    .from('projects')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    return {
      projects: INITIAL_PROJECTS,
      source: 'local_fallback',
      error: error.message
    };
  }

  const rows = (data ?? []) as ProjectRow[];
  return {
    projects: rows.map(mapRowToProject),
    source: 'supabase'
  };
}

export async function ensureUserProfileFromAuth(authUser: {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
}): Promise<ProfileRow | null> {
  if (!supabase || !authUser.id) return null;

  const { data: existing } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', authUser.id)
    .maybeSingle();

  if (existing) return existing as ProfileRow;

  const fullName =
    (typeof authUser.user_metadata?.full_name === 'string' && authUser.user_metadata.full_name) ||
    (typeof authUser.user_metadata?.name === 'string' && authUser.user_metadata.name) ||
    (authUser.email ? authUser.email.split('@')[0] : 'Archtech User');

  const avatarUrl =
    (typeof authUser.user_metadata?.avatar_url === 'string' && authUser.user_metadata.avatar_url) ||
    (typeof authUser.user_metadata?.picture === 'string' && authUser.user_metadata.picture) ||
    null;

  const { data: inserted } = await supabase
    .from('profiles')
    .upsert({
      id: authUser.id,
      full_name: fullName,
      email: authUser.email || '',
      avatar_url: avatarUrl,
      role_default: 'estimator',
      is_active: true
    })
    .select('*')
    .single();

  return (inserted as ProfileRow) ?? null;
}

export async function fetchRolesMap(): Promise<Map<AppRoleName, RoleRow>> {
  const map = new Map<AppRoleName, RoleRow>();
  if (!supabase) return map;

  const { data } = await supabase.from('roles').select('*');
  for (const row of (data ?? []) as RoleRow[]) {
    map.set(row.name, row);
  }
  return map;
}

export async function createProjectWithFoundation(opts: {
  project: Project;
  actorId?: string | null;
  actorRole?: AppRoleName;
  createDriveFolder?: boolean;
}): Promise<CreateProjectFoundationResult> {
  const normalizedProject: Project = {
    ...opts.project,
    id: isUuid(opts.project.id) ? opts.project.id : generateProjectUuid(),
    jobStage: opts.project.jobStage || 'enquiry_measure',
    createdBy: opts.actorId || opts.project.createdBy
  };

  let driveFolderCreated = false;
  let driveError: string | undefined;

  if (opts.createDriveFolder !== false && getGoogleDriveAccessToken()) {
    try {
      const folder = await ensureHierarchyAndCreateProjectFolder({
        projectNumber: normalizedProject.projectNumber,
        clientName: normalizedProject.clientName,
        siteAddress: normalizedProject.siteAddress
      });
      normalizedProject.driveFolderId = folder.folderId;
      normalizedProject.driveFolderUrl = folder.webViewLink;
      driveFolderCreated = true;
    } catch (err) {
      driveError = err instanceof Error ? err.message : 'Unable to create Google Drive folder.';
    }
  }

  if (!isSupabaseConfigured || !supabase || !opts.actorId) {
    return {
      project: normalizedProject,
      dbSaved: false,
      driveFolderCreated,
      driveError
    };
  }

  const { data: insertedRow, error: insertError } = await supabase
    .from('projects')
    .insert({
      id: normalizedProject.id,
      project_number: normalizedProject.projectNumber,
      name: normalizedProject.title,
      client_name: normalizedProject.clientName,
      site_address: normalizedProject.siteAddress,
      stage: normalizedProject.jobStage || 'enquiry_measure',
      status: normalizedProject.status,
      drive_folder_id: normalizedProject.driveFolderId || null,
      roof_area_m2: normalizedProject.roofAreaM2,
      metadata: projectToMetadata(normalizedProject),
      created_by: opts.actorId
    })
    .select('*')
    .single();

  if (insertError) {
    return {
      project: normalizedProject,
      dbSaved: false,
      driveFolderCreated,
      driveError,
      dbError: insertError.message
    };
  }

  const savedProject = mapRowToProject(insertedRow as ProjectRow);

  // Add creator to project_members
  const rolesMap = await fetchRolesMap();
  const creatorRoleName: AppRoleName =
    opts.actorRole && opts.actorRole !== 'client' ? opts.actorRole : 'pm';
  const roleRow = rolesMap.get(creatorRoleName) || rolesMap.get('estimator') || rolesMap.get('admin');

  if (roleRow) {
    await supabase.from('project_members').upsert(
      {
        project_id: savedProject.id,
        user_id: opts.actorId,
        role_id: roleRow.id
      },
      { onConflict: 'project_id,user_id' }
    );
  }

  // Write initial operational event
  await logProjectEvent({
    projectId: savedProject.id,
    actorId: opts.actorId,
    type: 'project_created',
    title: 'Project created',
    details: {
      project_number: savedProject.projectNumber,
      stage: savedProject.jobStage,
      drive_folder_id: savedProject.driveFolderId || null
    },
    relatedFileId: savedProject.driveFolderId || null,
    isClientVisible: true
  });

  return {
    project: savedProject,
    dbSaved: true,
    driveFolderCreated,
    driveError
  };
}

export async function updateProjectWithEvents(opts: {
  previous?: Project;
  updated: Project;
  actorId?: string | null;
}): Promise<{ project: Project; dbSaved: boolean; dbError?: string }> {
  if (!isSupabaseConfigured || !supabase || !opts.actorId || !isUuid(opts.updated.id)) {
    return { project: opts.updated, dbSaved: false };
  }

  const nextStage: JobWorkflowStage = opts.updated.jobStage || 'enquiry_measure';
  const prevStage: JobWorkflowStage | undefined = opts.previous?.jobStage;

  const { data: updatedRow, error } = await supabase
    .from('projects')
    .update({
      name: opts.updated.title,
      client_name: opts.updated.clientName,
      site_address: opts.updated.siteAddress,
      stage: nextStage,
      status: opts.updated.status,
      drive_folder_id: opts.updated.driveFolderId || null,
      roof_area_m2: opts.updated.roofAreaM2,
      metadata: projectToMetadata(opts.updated)
    })
    .eq('id', opts.updated.id)
    .select('*')
    .single();

  if (error) {
    return { project: opts.updated, dbSaved: false, dbError: error.message };
  }

  if (prevStage && prevStage !== nextStage) {
    await logProjectEvent({
      projectId: opts.updated.id,
      actorId: opts.actorId,
      type: 'stage_changed',
      title: `Stage changed to ${nextStage}`,
      details: { from_stage: prevStage, to_stage: nextStage },
      isClientVisible: true
    });
  }

  return {
    project: mapRowToProject(updatedRow as ProjectRow),
    dbSaved: true
  };
}

export async function logProjectEvent(opts: {
  projectId: string;
  actorId?: string | null;
  type: OperationalEventType | string;
  title: string;
  details?: Record<string, unknown>;
  relatedFileId?: string | null;
  isClientVisible?: boolean;
}): Promise<ProjectEventRow | null> {
  if (!isSupabaseConfigured || !supabase || !opts.actorId || !isUuid(opts.projectId)) {
    return null;
  }

  const { data, error } = await supabase
    .from('events')
    .insert({
      project_id: opts.projectId,
      actor_id: opts.actorId,
      type: opts.type,
      title: opts.title,
      details: opts.details || {},
      related_file_id: opts.relatedFileId ?? null,
      is_client_visible: Boolean(opts.isClientVisible)
    })
    .select('*')
    .single();

  if (error) return null;
  return data as ProjectEventRow;
}

export async function fetchProjectEvents(projectId: string): Promise<ProjectEventRow[]> {
  if (!isSupabaseConfigured || !supabase || !isUuid(projectId)) return [];

  const { data, error } = await supabase
    .from('events')
    .select('*, actor:profiles(id, full_name, email)')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) return [];
  return (data ?? []) as ProjectEventRow[];
}

export async function fetchProjectMembers(projectId: string): Promise<ProjectMemberRow[]> {
  if (!isSupabaseConfigured || !supabase || !isUuid(projectId)) return [];

  const { data, error } = await supabase
    .from('project_members')
    .select(
      '*, profile:profiles(id, full_name, email, avatar_url, role_default), role:roles(id, name)'
    )
    .eq('project_id', projectId)
    .order('added_at', { ascending: true });

  if (error) return [];
  return (data ?? []) as ProjectMemberRow[];
}

export async function addProjectMemberByEmail(opts: {
  projectId: string;
  email: string;
  roleName: AppRoleName;
  actorId?: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured || !supabase || !isUuid(opts.projectId)) {
    return { ok: false, error: 'Supabase is not active for this project.' };
  }

  const cleanEmail = opts.email.trim().toLowerCase();
  if (!cleanEmail) return { ok: false, error: 'Email is required.' };

  const { data: targetProfile, error: profileErr } = await supabase
    .from('profiles')
    .select('id, full_name, email')
    .ilike('email', cleanEmail)
    .maybeSingle();

  if (profileErr || !targetProfile) {
    return {
      ok: false,
      error: 'No signed-up user profile found with that email yet.'
    };
  }

  const rolesMap = await fetchRolesMap();
  const roleRow = rolesMap.get(opts.roleName);
  if (!roleRow) {
    return { ok: false, error: `Role "${opts.roleName}" was not found.` };
  }

  const { error: upsertErr } = await supabase.from('project_members').upsert(
    {
      project_id: opts.projectId,
      user_id: targetProfile.id,
      role_id: roleRow.id
    },
    { onConflict: 'project_id,user_id' }
  );

  if (upsertErr) {
    return { ok: false, error: upsertErr.message };
  }

  await logProjectEvent({
    projectId: opts.projectId,
    actorId: opts.actorId,
    type: 'member_added',
    title: `Added ${targetProfile.full_name || targetProfile.email} (${opts.roleName})`,
    details: { email: targetProfile.email, role: opts.roleName }
  });

  return { ok: true };
}

export async function fetchProjectApprovals(projectId: string): Promise<ApprovalRow[]> {
  if (!isSupabaseConfigured || !supabase || !isUuid(projectId)) return [];
  const { data, error } = await supabase
    .from('approvals')
    .select('*')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false });

  if (error) return [];
  return (data ?? []) as ApprovalRow[];
}
