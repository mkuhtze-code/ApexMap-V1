import type { Project } from '../types/crm';
import type { RoofPlane } from '../types/exactRoofing';
import { buildPresetPipelineState } from './roofPipeline';

/**
 * The Measure screen stores each job's working model under this key.
 * Keep this in sync with ExactRoofingHub's per-project storage.
 */
const ROOF_STATE_PREFIX = 'archtech_exact_roofing_state_v1';

/** Per-job storage key for the Measure screen working model. */
export function getProjectRoofStorageKey(projectId?: string): string {
  return projectId ? `${ROOF_STATE_PREFIX}:${projectId}` : ROOF_STATE_PREFIX;
}

function hasUsablePlanes(planes: unknown): planes is RoofPlane[] {
  return (
    Array.isArray(planes) &&
    planes.some(
      (plane) =>
        Array.isArray((plane as RoofPlane)?.planPolygon) &&
        (plane as RoofPlane).planPolygon.length >= 3
    )
  );
}

function readStoredPlanes(projectId: string): RoofPlane[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(getProjectRoofStorageKey(projectId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { planes?: RoofPlane[] };
    return hasUsablePlanes(parsed?.planes) ? parsed.planes : [];
  } catch {
    return [];
  }
}

/**
 * Returns the roof planes a job card should draw.
 * 1. The model saved on the project.
 * 2. The working model saved by the Measure screen on this device.
 * 3. The same starter preset the Measure screen opens for an unmeasured job.
 */
export function readProjectRoofPlanes(project?: Project): RoofPlane[] {
  if (!project) return [];

  const model = project.roofPlanModel as { planes?: RoofPlane[] } | undefined;
  if (hasUsablePlanes(model?.planes)) return model.planes;

  const stored = readStoredPlanes(project.id);
  if (stored.length > 0) return stored;

  try {
    // Match the fresh starter the Measure screen opens when a job has no saved model.
    const starter = buildPresetPipelineState('rectangle_14x10', 22.5);
    return hasUsablePlanes(starter?.planes) ? starter.planes : [];
  } catch {
    return [];
  }
}
