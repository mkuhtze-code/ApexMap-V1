import { INITIAL_PROJECTS } from '../data/initialData';
import { JobWorkflowStage, Project, Quote, QuoteRevisionStatus } from '../types/crm';
import {
  AppRoleName,
  ApprovalRow,
  JobActivityLogRow,
  JobInvoiceRow,
  JobLayoutPlanRow,
  JobPurchaseOrderRow,
  JobQuoteVersionInsert,
  JobQuoteVersionRow,
  JobSalesOrderRow,
  JobSiteSurveyRow,
  OperationalEventType,
  ProfileRow,
  ProjectEventRow,
  ProjectMemberRow,
  ProjectRow,
  QuoteMetaRow,
  RoleRow
} from '../types/database';
import {
  JOB_ACTIVITY_LOG_TABLE,
  JOB_INVOICES_TABLE,
  JOB_SITE_SURVEYS_TABLE,
  resolveProjectStage3Data,
  stage3StatusAfterWrite,
  type ResolvedProjectStage3Data
} from './jobActivityInvoicesSurveys';
import { mirrorJobStage3ToJob } from '../server/jobStage3Store';
import {
  JOB_LAYOUT_PLANS_TABLE,
  JOB_PURCHASE_ORDERS_TABLE,
  JOB_SALES_ORDERS_TABLE,
  extractProjectBlobLayoutPlan,
  extractProjectBlobPurchaseOrders,
  extractProjectBlobSalesOrders,
  mergeJobLayoutPlans,
  mergeJobPurchaseOrders,
  mergeJobSalesOrders,
  resolveProjectJobData,
  stage2StatusAfterWrite,
  type ResolvedProjectJobData
} from './jobPlansAndOrders';
import { mirrorJobStage2ToJob } from '../server/jobPlansAndOrdersStore';
import {
  canApproveItem,
  canRequestApproval,
  evaluateStageTransition,
  STAGE_META
} from './authority';
import { quoteFactsToRow, type QuoteMetaFacts } from './quoteFacts';
import {
  JOB_QUOTE_VERSIONS_TABLE,
  extractBlobQuotes,
  extractProjectBlobQuotes,
  mergeJobQuoteVersions,
  quoteToJobQuoteVersionRow,
  upsertBlobQuote
} from './jobQuoteVersions';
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

// Local fallback stores used when Supabase is not configured / unauthenticated.
const localEventsStore = new Map<string, ProjectEventRow[]>();
const localApprovalsStore = new Map<string, ApprovalRow[]>();
const localQuotesMetaStore = new Map<string, QuoteMetaRow[]>();
const localMembersStore = new Map<string, ProjectMemberRow[]>();
const AERIAL_EVENTS_STORAGE_KEY = 'archtech_aerial_events_v1';

function readStoredAerialEvents(): ProjectEventRow[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(AERIAL_EVENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ProjectEventRow[]) : [];
  } catch {
    return [];
  }
}

function appendStoredAerialEvent(ev: ProjectEventRow): void {
  if (typeof localStorage === 'undefined') return;
  if (!String(ev.type || '').startsWith('aerial_')) return;
  try {
    const existing = readStoredAerialEvents().filter((item) => item.id !== ev.id);
    const next = [ev, ...existing].slice(0, 600);
    localStorage.setItem(AERIAL_EVENTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota
  }
}

export function isUuid(value: string): boolean {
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
    assignedProfileId: _api,
    assignedCrewId: _aci,
    createdBy: _cb,
    quoteRevisionStatus: _qrs,
    layoutPlanRevisionStatus: _lprs,
    salesOrdersRevisionStatus: _sors,
    purchaseOrdersRevisionStatus: _pors,
    activityLogRevisionStatus: _alrs,
    invoicesRevisionStatus: _irs,
    siteSurveyRevisionStatus: _ssrs,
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
    assignedProfileId: row.assigned_profile_id || undefined,
    assignedCrewId: row.assigned_crew_id || undefined,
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

async function fetchSafeProjectRow(projectId: string): Promise<ProjectRow | null> {
  if (!isSupabaseConfigured || !supabase || !isUuid(projectId)) return null;
  const { data, error } = await supabase
    .from('staff_jobs_safe')
    .select('*')
    .eq('id', projectId)
    .maybeSingle();
  if (error || !data) return null;
  return data as ProjectRow;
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

  // The view enforces job scope and removes cost/GP fields unless allowed.
  const { data, error } = await supabase
    .from('staff_jobs_safe')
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
      role_default: 'client',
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
  actorName?: string | null;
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
    await logProjectEvent({
      projectId: normalizedProject.id,
      actorId: opts.actorId || 'local-operator',
      actorName: opts.actorName || 'Marcus Kuhtze',
      type: 'project_created',
      title: 'Project created',
      details: {
        project_number: normalizedProject.projectNumber,
        stage: normalizedProject.jobStage,
        drive_folder_id: normalizedProject.driveFolderId || null
      },
      relatedFileId: normalizedProject.driveFolderId || null,
      isClientVisible: true
    });

    return {
      project: normalizedProject,
      dbSaved: false,
      driveFolderCreated,
      driveError
    };
  }

  const { error: insertError } = await supabase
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
      assigned_profile_id: normalizedProject.assignedProfileId || null,
      assigned_crew_id: normalizedProject.assignedCrewId || null,
      created_by: opts.actorId
    });

  if (insertError) {
    return {
      project: normalizedProject,
      dbSaved: false,
      driveFolderCreated,
      driveError,
      dbError: insertError.message
    };
  }

  // Read the new row through the cost-safe view, never through a raw RETURNING payload.
  const safeInsertedRow = await fetchSafeProjectRow(normalizedProject.id);
  const mirrored = await mirrorJobStage2ToJob(supabase, normalizedProject.id, normalizedProject);
  const mirroredStage3 = await mirrorJobStage3ToJob(
    supabase,
    normalizedProject.id,
    normalizedProject
  );
  const savedProject = {
    ...(safeInsertedRow ? mapRowToProject(safeInsertedRow) : normalizedProject),
    ...stage2StatusAfterWrite(normalizedProject, mirrored),
    ...stage3StatusAfterWrite(normalizedProject, mirroredStage3)
  };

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
    actorName: opts.actorName,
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
  actorName?: string | null;
  actorRole?: AppRoleName;
  enforceStrictSequence?: boolean;
}): Promise<{
  project: Project;
  dbSaved: boolean;
  dbError?: string;
  transitionError?: string;
}> {
  const nextStage: JobWorkflowStage = opts.updated.jobStage || 'enquiry_measure';
  const prevStage: JobWorkflowStage | undefined = opts.previous?.jobStage;

  if (prevStage && prevStage !== nextStage && opts.actorRole) {
    const check = evaluateStageTransition({
      fromStage: prevStage,
      toStage: nextStage,
      role: opts.actorRole,
      enforceStrictSequence: opts.enforceStrictSequence ?? true
    });
    if (!check.allowed) {
      return {
        project: opts.previous || opts.updated,
        dbSaved: false,
        transitionError: check.reason
      };
    }
  }

  if (!isSupabaseConfigured || !supabase || !opts.actorId || !isUuid(opts.updated.id)) {
    if (prevStage && prevStage !== nextStage) {
      await logProjectEvent({
        projectId: opts.updated.id,
        actorId: opts.actorId || 'local-operator',
        actorName: opts.actorName || 'Marcus Kuhtze',
        type: 'stage_changed',
        title: `Stage changed to ${STAGE_META[nextStage]?.shortLabel || nextStage}`,
        details: { from_stage: prevStage, to_stage: nextStage },
        isClientVisible: true
      });
    }
    return { project: opts.updated, dbSaved: false };
  }

  const { error } = await supabase
    .from('projects')
    .update({
      name: opts.updated.title,
      client_name: opts.updated.clientName,
      site_address: opts.updated.siteAddress,
      stage: nextStage,
      status: opts.updated.status,
      drive_folder_id: opts.updated.driveFolderId || null,
      roof_area_m2: opts.updated.roofAreaM2,
      metadata: projectToMetadata(opts.updated),
      assigned_profile_id: opts.updated.assignedProfileId || null,
      assigned_crew_id: opts.updated.assignedCrewId || null
    })
    .eq('id', opts.updated.id);

  if (error) {
    return { project: opts.updated, dbSaved: false, dbError: error.message };
  }

  if (prevStage && prevStage !== nextStage) {
    await logProjectEvent({
      projectId: opts.updated.id,
      actorId: opts.actorId,
      actorName: opts.actorName,
      type: 'stage_changed',
      title: `Stage changed to ${STAGE_META[nextStage]?.shortLabel || nextStage}`,
      details: { from_stage: prevStage, to_stage: nextStage },
      isClientVisible: true
    });
  }

  // Stage 2 and 3: copy the plan, order, activity, invoice and survey blobs
  // into their tables. A missing table never blocks the metadata save above;
  // the flags say when the blob is still the only copy.
  const mirrored = await mirrorJobStage2ToJob(supabase, opts.updated.id, opts.updated);
  const mirroredStage3 = await mirrorJobStage3ToJob(supabase, opts.updated.id, opts.updated);

  // Read back through the cost-safe view so a direct write never returns raw costs.
  const safeUpdatedRow = await fetchSafeProjectRow(opts.updated.id);
  const baseProject = safeUpdatedRow ? mapRowToProject(safeUpdatedRow) : opts.updated;
  return {
    project: {
      ...baseProject,
      ...stage2StatusAfterWrite(opts.updated, mirrored),
      ...stage3StatusAfterWrite(opts.updated, mirroredStage3)
    },
    dbSaved: true
  };
}

export async function logProjectEvent(opts: {
  projectId: string;
  actorId?: string | null;
  actorName?: string | null;
  type: OperationalEventType | string;
  title: string;
  details?: Record<string, unknown>;
  relatedFileId?: string | null;
  isClientVisible?: boolean;
}): Promise<ProjectEventRow | null> {
  if (!isSupabaseConfigured || !supabase || !opts.actorId || !isUuid(opts.projectId)) {
    const localEv: ProjectEventRow = {
      id: generateProjectUuid(),
      project_id: opts.projectId,
      actor_id: opts.actorId || 'local-operator',
      type: opts.type,
      title: opts.title,
      details: opts.details || {},
      related_file_id: opts.relatedFileId ?? null,
      is_client_visible: Boolean(opts.isClientVisible),
      created_at: new Date().toISOString(),
      actor: {
        id: opts.actorId || 'local-operator',
        full_name: opts.actorName || 'Marcus Kuhtze',
        email: ''
      }
    };
    const existing = localEventsStore.get(opts.projectId) || [];
    localEventsStore.set(opts.projectId, [localEv, ...existing].slice(0, 60));
    appendStoredAerialEvent(localEv);
    return localEv;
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
    .select('*, actor:profiles(id, full_name, email)')
    .single();

  if (error) return null;
  const inserted = data as ProjectEventRow;
  appendStoredAerialEvent(inserted);
  return inserted;
}

export async function fetchProjectEvents(
  projectId: string,
  opts?: { isClient?: boolean }
): Promise<ProjectEventRow[]> {
  if (!isSupabaseConfigured || !supabase || !isUuid(projectId)) {
    const localRows = localEventsStore.get(projectId) || [];
    return opts?.isClient ? localRows.filter((ev) => ev.is_client_visible) : localRows;
  }

  const { data, error } = await supabase
    .from('events')
    .select('*, actor:profiles(id, full_name, email)')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) return localEventsStore.get(projectId) || [];
  return (data ?? []) as ProjectEventRow[];
}

export async function fetchAerialLearningEvents(limit = 400): Promise<ProjectEventRow[]> {
  const localAerial = readStoredAerialEvents();
  if (!isSupabaseConfigured || !supabase) {
    return localAerial.slice(0, limit);
  }
  const { data, error } = await supabase
    .from('events')
    .select('*, actor:profiles(id, full_name, email)')
    .like('type', 'aerial_%')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error || !data) {
    return localAerial.slice(0, limit);
  }
  const remoteRows = data as ProjectEventRow[];
  const merged = new Map<string, ProjectEventRow>();
  for (const ev of [...remoteRows, ...localAerial]) {
    if (!merged.has(ev.id)) merged.set(ev.id, ev);
  }
  return Array.from(merged.values())
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, limit);
}

export async function fetchProjectMembers(projectId: string): Promise<ProjectMemberRow[]> {
  if (!isSupabaseConfigured || !supabase || !isUuid(projectId)) {
    return localMembersStore.get(projectId) || [];
  }

  const { data, error } = await supabase
    .from('project_members')
    .select(
      '*, profile:profiles(id, full_name, email, avatar_url, role_default), role:roles(id, name)'
    )
    .eq('project_id', projectId)
    .order('added_at', { ascending: true });

  if (error) return localMembersStore.get(projectId) || [];
  return (data ?? []) as ProjectMemberRow[];
}

export async function addProjectMemberByEmail(opts: {
  projectId: string;
  email: string;
  roleName: AppRoleName;
  actorId?: string | null;
  actorName?: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  const cleanEmail = opts.email.trim().toLowerCase();
  if (!cleanEmail) return { ok: false, error: 'Email is required.' };

  if (!isSupabaseConfigured || !supabase || !isUuid(opts.projectId)) {
    const existing = localMembersStore.get(opts.projectId) || [];
    if (existing.some((m) => m.profile?.email.toLowerCase() === cleanEmail)) {
      return { ok: false, error: 'Member is already assigned to this project.' };
    }
    const localMember: ProjectMemberRow = {
      id: generateProjectUuid(),
      project_id: opts.projectId,
      user_id: generateProjectUuid(),
      role_id: opts.roleName,
      added_at: new Date().toISOString(),
      profile: {
        id: cleanEmail,
        full_name: cleanEmail.split('@')[0],
        email: cleanEmail,
        avatar_url: null,
        role_default: opts.roleName
      },
      role: { id: opts.roleName, name: opts.roleName }
    };
    localMembersStore.set(opts.projectId, [...existing, localMember]);
    await logProjectEvent({
      projectId: opts.projectId,
      actorId: opts.actorId || 'local-operator',
      actorName: opts.actorName,
      type: 'member_added',
      title: `Added ${cleanEmail} (${opts.roleName})`,
      details: { email: cleanEmail, role: opts.roleName }
    });
    return { ok: true };
  }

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
    actorName: opts.actorName,
    type: 'member_added',
    title: `Added ${targetProfile.full_name || targetProfile.email} (${opts.roleName})`,
    details: { email: targetProfile.email, role: opts.roleName }
  });

  return { ok: true };
}

export async function fetchProjectApprovals(projectId: string): Promise<ApprovalRow[]> {
  if (!isSupabaseConfigured || !supabase || !isUuid(projectId)) {
    return localApprovalsStore.get(projectId) || [];
  }
  const { data, error } = await supabase
    .from('approvals')
    .select('*')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false });

  if (error) return localApprovalsStore.get(projectId) || [];
  return (data ?? []) as ApprovalRow[];
}

export async function requestProjectApproval(opts: {
  projectId: string;
  type: string;
  notes?: string;
  actorId?: string | null;
  actorName?: string | null;
  actorRole: AppRoleName;
}): Promise<{ ok: boolean; approval?: ApprovalRow; error?: string }> {
  if (!canRequestApproval(opts.actorRole)) {
    return { ok: false, error: 'Your current role cannot request operational approvals.' };
  }

  const cleanType = opts.type.trim();
  if (!cleanType) return { ok: false, error: 'Approval type is required.' };

  if (!isSupabaseConfigured || !supabase || !opts.actorId || !isUuid(opts.projectId)) {
    const now = new Date().toISOString();
    const localRow: ApprovalRow = {
      id: generateProjectUuid(),
      project_id: opts.projectId,
      type: cleanType,
      status: 'pending',
      requested_by: opts.actorId || 'local-operator',
      decided_by: null,
      decided_at: null,
      notes: opts.notes?.trim() || null,
      created_at: now,
      updated_at: now
    };
    const existing = localApprovalsStore.get(opts.projectId) || [];
    localApprovalsStore.set(opts.projectId, [localRow, ...existing]);

    await logProjectEvent({
      projectId: opts.projectId,
      actorId: opts.actorId || 'local-operator',
      actorName: opts.actorName,
      type: 'approval_requested',
      title: `Approval requested: ${cleanType}`,
      details: { approval_id: localRow.id, notes: localRow.notes }
    });
    return { ok: true, approval: localRow };
  }

  const { data, error } = await supabase
    .from('approvals')
    .insert({
      project_id: opts.projectId,
      type: cleanType,
      status: 'pending',
      requested_by: opts.actorId,
      notes: opts.notes?.trim() || null
    })
    .select('*')
    .single();

  if (error || !data) {
    return { ok: false, error: error?.message || 'Unable to request approval.' };
  }

  const saved = data as ApprovalRow;
  await logProjectEvent({
    projectId: opts.projectId,
    actorId: opts.actorId,
    actorName: opts.actorName,
    type: 'approval_requested',
    title: `Approval requested: ${cleanType}`,
    details: { approval_id: saved.id, notes: saved.notes }
  });

  return { ok: true, approval: saved };
}

export async function decideProjectApproval(opts: {
  approvalId: string;
  projectId: string;
  approvalType: string;
  decision: 'approved' | 'declined';
  notes?: string;
  actorId?: string | null;
  actorName?: string | null;
  actorRole: AppRoleName;
}): Promise<{ ok: boolean; approval?: ApprovalRow; error?: string }> {
  if (!canApproveItem(opts.actorRole)) {
    return {
      ok: false,
      error: 'Only Admin, Project Manager, or LBP can approve or decline items.'
    };
  }

  const decidedAt = new Date().toISOString();

  if (!isSupabaseConfigured || !supabase || !opts.actorId || !isUuid(opts.projectId)) {
    const existing = localApprovalsStore.get(opts.projectId) || [];
    let updatedRow: ApprovalRow | undefined;
    const next = existing.map((row) => {
      if (row.id === opts.approvalId) {
        updatedRow = {
          ...row,
          status: opts.decision,
          decided_by: opts.actorId || 'local-operator',
          decided_at: decidedAt,
          notes: opts.notes?.trim() || row.notes,
          updated_at: decidedAt
        };
        return updatedRow;
      }
      return row;
    });
    localApprovalsStore.set(opts.projectId, next);
    await logProjectEvent({
      projectId: opts.projectId,
      actorId: opts.actorId || 'local-operator',
      actorName: opts.actorName,
      type: 'approval_decided',
      title: `${opts.approvalType}: ${opts.decision}`,
      details: { approval_id: opts.approvalId, decision: opts.decision, notes: opts.notes || null },
      isClientVisible: opts.decision === 'approved'
    });
    return { ok: true, approval: updatedRow };
  }

  const { data, error } = await supabase
    .from('approvals')
    .update({
      status: opts.decision,
      decided_by: opts.actorId,
      decided_at: decidedAt,
      ...(opts.notes?.trim() ? { notes: opts.notes.trim() } : {})
    })
    .eq('id', opts.approvalId)
    .select('*')
    .single();

  if (error || !data) {
    return { ok: false, error: error?.message || 'Unable to record approval decision.' };
  }

  const saved = data as ApprovalRow;
  await logProjectEvent({
    projectId: opts.projectId,
    actorId: opts.actorId,
    actorName: opts.actorName,
    type: 'approval_decided',
    title: `${opts.approvalType}: ${opts.decision}`,
    details: { approval_id: saved.id, decision: opts.decision, notes: saved.notes },
    isClientVisible: opts.decision === 'approved'
  });

  return { ok: true, approval: saved };
}

export async function fetchProjectQuotesMeta(projectId: string): Promise<QuoteMetaRow[]> {
  if (!isSupabaseConfigured || !supabase || !isUuid(projectId)) {
    return localQuotesMetaStore.get(projectId) || [];
  }

  const { data, error } = await supabase
    .from('quotes_meta')
    .select('*')
    .eq('project_id', projectId)
    .order('updated_at', { ascending: false });

  if (error) return localQuotesMetaStore.get(projectId) || [];
  return (data ?? []) as QuoteMetaRow[];
}

export async function upsertQuoteMeta(opts: {
  projectId: string;
  quoteNumber: string;
  status: string;
  version: number;
  total: number;
  drivePdfId?: string | null;
  actorId?: string | null;
  actorName?: string | null;
  /** Staff-only facts from migration 016. Old rows keep nulls until saved again. */
  facts?: QuoteMetaFacts;
}): Promise<QuoteMetaRow | null> {
  const now = new Date().toISOString();
  const factsRow = opts.facts ? quoteFactsToRow(opts.facts) : {};

  if (!isSupabaseConfigured || !supabase || !opts.actorId || !isUuid(opts.projectId)) {
    const existing = localQuotesMetaStore.get(opts.projectId) || [];
    const matchIdx = existing.findIndex((q) => q.quote_number === opts.quoteNumber);
    const row: QuoteMetaRow = {
      id: matchIdx >= 0 ? existing[matchIdx].id : generateProjectUuid(),
      project_id: opts.projectId,
      quote_number: opts.quoteNumber,
      status: opts.status,
      version: opts.version,
      total: Number(opts.total) || 0,
      drive_pdf_id: opts.drivePdfId ?? (matchIdx >= 0 ? existing[matchIdx].drive_pdf_id : null),
      created_at: matchIdx >= 0 ? existing[matchIdx].created_at : now,
      updated_at: now,
      ...(opts.facts ? (factsRow as Partial<QuoteMetaRow>) : {})
    };
    const next =
      matchIdx >= 0
        ? existing.map((q, i) => (i === matchIdx ? row : q))
        : [row, ...existing];
    localQuotesMetaStore.set(opts.projectId, next);
    return row;
  }

  const { data: existingRow } = await supabase
    .from('quotes_meta')
    .select('*')
    .eq('project_id', opts.projectId)
    .eq('quote_number', opts.quoteNumber)
    .maybeSingle();

  const baseUpdate = {
    status: opts.status,
    version: opts.version,
    total: Number(opts.total) || 0,
    ...(opts.drivePdfId !== undefined ? { drive_pdf_id: opts.drivePdfId } : {})
  };
  const baseInsert = {
    project_id: opts.projectId,
    quote_number: opts.quoteNumber,
    status: opts.status,
    version: opts.version,
    total: Number(opts.total) || 0,
    drive_pdf_id: opts.drivePdfId ?? null
  };

  if (existingRow) {
    const withFacts = await supabase
      .from('quotes_meta')
      .update({ ...baseUpdate, ...factsRow })
      .eq('id', existingRow.id)
      .select('*')
      .single();
    if (!withFacts.error) return withFacts.data as QuoteMetaRow;
    // Migration 016 may not be run yet. Keep the quote save working without facts.
    if (!opts.facts) return null;
    const withoutFacts = await supabase
      .from('quotes_meta')
      .update(baseUpdate)
      .eq('id', existingRow.id)
      .select('*')
      .single();
    if (withoutFacts.error) return null;
    return withoutFacts.data as QuoteMetaRow;
  }

  const withFacts = await supabase
    .from('quotes_meta')
    .insert({ ...baseInsert, ...factsRow })
    .select('*')
    .single();
  if (!withFacts.error) return withFacts.data as QuoteMetaRow;
  if (!opts.facts) return null;
  const withoutFacts = await supabase
    .from('quotes_meta')
    .insert(baseInsert)
    .select('*')
    .single();
  if (withoutFacts.error) return null;
  return withoutFacts.data as QuoteMetaRow;
}

/** Read quote-version rows for the visible jobs. Missing table = fall back to blob. */
export async function fetchJobQuoteVersions(projectIds: string[]): Promise<{
  rows: JobQuoteVersionRow[];
  tableAvailable: boolean;
  error?: string;
}> {
  const ids = Array.from(new Set((projectIds || []).filter((id) => isUuid(id))));
  if (ids.length === 0) return { rows: [], tableAvailable: true };
  if (!isSupabaseConfigured || !supabase) {
    return { rows: [], tableAvailable: false };
  }
  const { data, error } = await supabase
    .from(JOB_QUOTE_VERSIONS_TABLE)
    .select('*')
    .in('job_id', ids);
  if (error) return { rows: [], tableAvailable: false, error: error.message };
  return { rows: (data ?? []) as JobQuoteVersionRow[], tableAvailable: true };
}

/**
 * Stage 1 quote-version write.
 *
 * Writes the full quote version to job_quote_versions and keeps the old
 * projects.metadata.quotes blob in step. If the new table is not there yet,
 * the blob write still runs and the job reads as "revision unknown".
 */
export async function persistJobQuoteVersion(opts: {
  projectId: string;
  quote: Quote;
  project?: Project;
  actorId?: string | null;
}): Promise<{
  rowSaved: boolean;
  blobSaved: boolean;
  revisionStatus: QuoteRevisionStatus;
  rowError?: string;
  blobError?: string;
}> {
  const quoteForJob: Quote = { ...opts.quote, projectId: opts.quote.projectId || opts.projectId };
  if (!isSupabaseConfigured || !supabase || !isUuid(opts.projectId)) {
    return {
      rowSaved: false,
      blobSaved: false,
      revisionStatus: 'revision unknown'
    };
  }

  let rowSaved = false;
  let blobSaved = false;
  let rowError: string | undefined;
  let blobError: string | undefined;

  const { error: rowErr } = await supabase
    .from(JOB_QUOTE_VERSIONS_TABLE)
    .upsert(quoteToJobQuoteVersionRow(opts.projectId, quoteForJob) as JobQuoteVersionInsert, {
      onConflict: 'job_id,quote_id'
    });
  if (rowErr) rowError = rowErr.message;
  else rowSaved = true;

  // Read the latest cost-safe job copy so two quick quote saves never
  // overwrite each other's blob entries. The old blob is caught up on each write.
  let baseProject: Project | undefined;
  const { data: safeRow } = await supabase
    .from('staff_jobs_safe')
    .select('*')
    .eq('id', opts.projectId)
    .maybeSingle();
  if (safeRow) baseProject = mapRowToProject(safeRow as ProjectRow);
  if (!baseProject) baseProject = opts.project;
  if (baseProject) {
    const existing = extractProjectBlobQuotes(baseProject);
    const quotes = upsertBlobQuote(existing, quoteForJob);
    const metadata = { ...projectToMetadata(baseProject), quotes };
    const { error: metaErr } = await supabase
      .from('projects')
      .update({ metadata })
      .eq('id', opts.projectId);
    if (metaErr) blobError = metaErr.message;
    else blobSaved = true;
  } else {
    blobError = 'The job row was not available for the metadata copy.';
  }

  return {
    rowSaved,
    blobSaved,
    revisionStatus: rowSaved && blobSaved ? 'known' : 'revision unknown',
    rowError,
    blobError
  };
}

/** Resolve a job's quote versions: table rows first, blob fallback second. */
export function resolveProjectQuoteVersions(
  project: Project,
  tableRows: JobQuoteVersionRow[]
): {
  project: Project;
  quotes: Quote[];
  revisionStatus: QuoteRevisionStatus;
  blobOnlyQuoteIds: string[];
} {
  const blobQuotes = extractProjectBlobQuotes(project);
  const resolved = mergeJobQuoteVersions(project.id, tableRows, blobQuotes);
  return {
    project: { ...project, quoteRevisionStatus: resolved.revisionStatus },
    quotes: resolved.quotes,
    revisionStatus: resolved.revisionStatus,
    blobOnlyQuoteIds: resolved.blobOnlyQuoteIds
  };
}

/** Read stage 2 rows for the visible jobs. A missing table is treated as empty. */
export async function fetchJobPlansAndOrders(projectIds: string[]): Promise<{
  layoutRows: JobLayoutPlanRow[];
  salesOrderRows: JobSalesOrderRow[];
  purchaseOrderRows: JobPurchaseOrderRow[];
  tablesAvailable: { layout: boolean; sales: boolean; purchase: boolean };
}> {
  const ids = Array.from(new Set((projectIds || []).filter((id) => isUuid(id))));
  const empty = {
    layoutRows: [] as JobLayoutPlanRow[],
    salesOrderRows: [] as JobSalesOrderRow[],
    purchaseOrderRows: [] as JobPurchaseOrderRow[],
    tablesAvailable: { layout: false, sales: false, purchase: false }
  };
  if (ids.length === 0 || !isSupabaseConfigured || !supabase) return empty;

  const [layoutRes, salesRes, purchaseRes] = await Promise.all([
    supabase.from(JOB_LAYOUT_PLANS_TABLE).select('*').in('job_id', ids),
    supabase.from(JOB_SALES_ORDERS_TABLE).select('*').in('job_id', ids),
    supabase.from(JOB_PURCHASE_ORDERS_TABLE).select('*').in('job_id', ids)
  ]);

  return {
    layoutRows:
      !layoutRes.error && Array.isArray(layoutRes.data)
        ? (layoutRes.data as JobLayoutPlanRow[])
        : [],
    salesOrderRows:
      !salesRes.error && Array.isArray(salesRes.data)
        ? (salesRes.data as JobSalesOrderRow[])
        : [],
    purchaseOrderRows:
      !purchaseRes.error && Array.isArray(purchaseRes.data)
        ? (purchaseRes.data as JobPurchaseOrderRow[])
        : [],
    tablesAvailable: {
      layout: !layoutRes.error,
      sales: !salesRes.error,
      purchase: !purchaseRes.error
    }
  };
}

/** Resolve a job's plan and orders: table rows first, blob fallback second. */
export function resolveProjectJobDataForJob(
  project: Project,
  rows: {
    layoutRows?: JobLayoutPlanRow[];
    salesOrderRows?: JobSalesOrderRow[];
    purchaseOrderRows?: JobPurchaseOrderRow[];
  }
): ResolvedProjectJobData {
  return resolveProjectJobData(project, rows);
}

/** Read stage 3 rows for the visible jobs. A missing table is treated as empty. */
export async function fetchJobStage3Rows(projectIds: string[]): Promise<{
  activityRows: JobActivityLogRow[];
  invoiceRows: JobInvoiceRow[];
  surveyRows: JobSiteSurveyRow[];
  tablesAvailable: { activity: boolean; invoices: boolean; surveys: boolean };
}> {
  const ids = Array.from(new Set((projectIds || []).filter((id) => isUuid(id))));
  const empty = {
    activityRows: [] as JobActivityLogRow[],
    invoiceRows: [] as JobInvoiceRow[],
    surveyRows: [] as JobSiteSurveyRow[],
    tablesAvailable: { activity: false, invoices: false, surveys: false }
  };
  if (ids.length === 0 || !isSupabaseConfigured || !supabase) return empty;

  const [activityRes, invoiceRes, surveyRes] = await Promise.all([
    supabase.from(JOB_ACTIVITY_LOG_TABLE).select('*').in('job_id', ids),
    supabase.from(JOB_INVOICES_TABLE).select('*').in('job_id', ids),
    supabase.from(JOB_SITE_SURVEYS_TABLE).select('*').in('job_id', ids)
  ]);

  return {
    activityRows:
      !activityRes.error && Array.isArray(activityRes.data)
        ? (activityRes.data as JobActivityLogRow[])
        : [],
    invoiceRows:
      !invoiceRes.error && Array.isArray(invoiceRes.data)
        ? (invoiceRes.data as JobInvoiceRow[])
        : [],
    surveyRows:
      !surveyRes.error && Array.isArray(surveyRes.data)
        ? (surveyRes.data as JobSiteSurveyRow[])
        : [],
    tablesAvailable: {
      activity: !activityRes.error,
      invoices: !invoiceRes.error,
      surveys: !surveyRes.error
    }
  };
}

/** Resolve a job's activity, invoices and surveys: table rows first, blob fallback second. */
export function resolveProjectStage3DataForJob(
  project: Project,
  rows: {
    activityRows?: JobActivityLogRow[];
    invoiceRows?: JobInvoiceRow[];
    surveyRows?: JobSiteSurveyRow[];
  }
): ResolvedProjectStage3Data {
  return resolveProjectStage3Data(project, rows);
}

/** Extract blob quotes for callers that still need the legacy shape. */
export {
  extractBlobQuotes,
  extractProjectBlobLayoutPlan,
  extractProjectBlobSalesOrders,
  extractProjectBlobPurchaseOrders,
  mergeJobLayoutPlans,
  mergeJobSalesOrders,
  mergeJobPurchaseOrders
};
