/**
 * Server-side opening of the live job card when a quote is accepted.
 *
 * The projects table is the staff record. When the client accepts a quote on
 * the secure link, the job row moves to Pre-Start with the start checklist,
 * accepted scope and activity log straight away. No staff device is needed.
 */
import type { Project, Quote } from '../types/crm';
import type { ProjectRow } from '../types/database';
import { openLiveJobCardOnAcceptance } from '../utils/liveJobCard';
import { mapProjectRowForDashboard } from './homeDashboardStore';
import { mirrorJobStage2ToJob } from './jobPlansAndOrdersStore';
import { mirrorJobStage3ToJob } from './jobStage3Store';
import { getServerSupabaseAdmin } from './serverSupabase';

export interface OpenedJobUpdate {
  project: Project;
  updates: {
    name: string;
    client_name: string;
    site_address: string;
    stage: Project['jobStage'];
    status: Project['status'];
    roof_area_m2: number;
    metadata: Record<string, unknown>;
  };
  event: {
    type: string;
    title: string;
    details: Record<string, unknown>;
  };
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

/** Pure mapping from a saved project row and accepted quote to the new row update. */
export function buildOpenedJobUpdate(
  row: ProjectRow,
  quote: Quote,
  opts?: { openedAt?: string }
): OpenedJobUpdate {
  const { project } = mapProjectRowForDashboard(row);
  const opened = openLiveJobCardOnAcceptance(project, quote, {
    openedAt: opts?.openedAt || quote.acceptedBy?.timestamp,
    source: 'client_link'
  });
  const {
    id: _id,
    projectNumber: _projectNumber,
    title: _title,
    clientName: _clientName,
    siteAddress: _siteAddress,
    jobStage: _jobStage,
    status: _status,
    driveFolderId: _driveFolderId,
    roofAreaM2: _roofAreaM2,
    assignedProfileId: _assignedProfileId,
    assignedCrewId: _assignedCrewId,
    createdBy: _createdBy,
    quoteRevisionStatus: _quoteRevisionStatus,
    layoutPlanRevisionStatus: _layoutPlanRevisionStatus,
    salesOrdersRevisionStatus: _salesOrdersRevisionStatus,
    purchaseOrdersRevisionStatus: _purchaseOrdersRevisionStatus,
    activityLogRevisionStatus: _activityLogRevisionStatus,
    invoicesRevisionStatus: _invoicesRevisionStatus,
    siteSurveyRevisionStatus: _siteSurveyRevisionStatus,
    ...projectMeta
  } = opened;
  const existingMeta =
    row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
      ? row.metadata
      : {};
  // Keep unknown metadata such as embedded MCP quotes while overwriting the
  // live job card fields.
  const metadata = { ...existingMeta, ...projectMeta } as Record<string, unknown>;

  return {
    project: opened,
    updates: {
      name: opened.title,
      client_name: opened.clientName,
      site_address: opened.siteAddress,
      stage: opened.jobStage || 'pre_start',
      status: opened.status,
      roof_area_m2: Number(opened.roofAreaM2) || 0,
      metadata
    },
    event: {
      type: 'job_opened_live',
      title: 'Job opened live from accepted quote',
      details: {
        quote_id: quote.id,
        quote_number: quote.quoteNumber,
        quote_version: Number(quote.version) || 1,
        accepted_by: quote.acceptedBy?.name || quote.clientName || null,
        accepted_at: quote.acceptedBy?.timestamp || opts?.openedAt || null,
        stage: opened.jobStage || 'pre_start',
        source: 'client_link'
      }
    }
  };
}

/**
 * Persist the live job card onto the saved project row. Best effort: the quote
 * acceptance is already stored, so a project update fault must not undo it.
 * The staff sync still opens the job card on the device if this write fails.
 */
export async function persistAcceptedJobForProject(
  projectId: string | undefined,
  quote: Quote,
  opts?: { openedAt?: string }
): Promise<boolean> {
  const db = getServerSupabaseAdmin();
  if (!db || !projectId || !isUuid(projectId)) return false;
  const loose = db as unknown as { from: (table: string) => any };
  try {
    const { data: row, error: readError } = await loose
      .from('projects')
      .select('*')
      .eq('id', projectId)
      .maybeSingle();
    if (readError || !row) return false;
    const update = buildOpenedJobUpdate(row as ProjectRow, quote, opts);
    const { error: updateError } = await loose
      .from('projects')
      .update(update.updates)
      .eq('id', projectId);
    if (updateError) return false;
    // Stage 2 and 3: keep the new plan, order, activity, invoice and survey
    // tables in step. Best effort so a missing table never undoes an accepted quote.
    await mirrorJobStage2ToJob(db, projectId, update.project);
    await mirrorJobStage3ToJob(db, projectId, update.project);
    const { error: eventError } = await loose.from('events').insert({
      project_id: projectId,
      actor_id: null,
      type: update.event.type,
      title: update.event.title,
      details: update.event.details,
      related_file_id: null,
      is_client_visible: true
    });
    if (eventError) return false;
    return true;
  } catch {
    return false;
  }
}
