import { isProjectVisibleToStaff } from '../lib/jobAssignments';
import type { TeamAuthorityKey } from '../lib/teamAuthority';
import type { Project } from '../types/crm';
import { McpError, type McpActor } from './types';

/**
 * Machine API keys keep their existing role/scopes model. Only staff JWTs
 * carry the per-person authority switches.
 */
export function actorUsesAuthority(actor: McpActor): boolean {
  return actor.authSource === 'supabase_jwt' && Boolean(actor.authority);
}

export function actorHasScopedJobs(actor: McpActor): boolean {
  return (
    actor.role !== 'client' &&
    actorUsesAuthority(actor) &&
    actor.authority?.viewAllJobs === false
  );
}

export function canMcpActorSeeProject(actor: McpActor, project: Project): boolean {
  if (!actorUsesAuthority(actor)) return true;
  // Client portal access is handled by the portal token path, not staff scope.
  if (actor.role === 'client') return true;
  if (actor.authority?.viewAllJobs) return true;
  return isProjectVisibleToStaff(project, actor.actorId, actor.crewIds || []);
}

export function assertMcpAuthority(
  actor: McpActor,
  permission: TeamAuthorityKey,
  label: string
): void {
  if (!actorUsesAuthority(actor)) return;
  if (!actor.authority?.[permission]) {
    throw new McpError(
      'unauthorized',
      `Authority required: ${label} is off for this account.`
    );
  }
}

export function assertMcpCanSeeProject(actor: McpActor, project: Project): void {
  if (!canMcpActorSeeProject(actor, project)) {
    throw new McpError('unauthorized', 'You do not have access to this job.');
  }
}
