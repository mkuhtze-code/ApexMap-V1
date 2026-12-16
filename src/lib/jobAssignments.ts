import type { Project } from '../types/crm';
import type { CrewRecord, DirectoryPerson } from './teamTypes';
import { resolveJobWorkflowStage } from '../ops/signals';
import { STAGE_META } from './authority';
import { getTeamRoleLabel } from './teamAccess';
import { canViewAllJobs, type TeamAuthorityOverrides } from './teamAuthority';
import type { AppRoleName } from '../types/database';

export const UNASSIGNED_LABEL = 'Unassigned';

/**
 * Job scope for staff: assigned to the person, assigned to an active crew the
 * person belongs to, or created by the person.
 */
export function isProjectVisibleToStaff(
  project: Project,
  actorId: string | null,
  crewIds: Iterable<string>
): boolean {
  if (!actorId) return false;
  if (project.assignedProfileId === actorId) return true;
  if (project.createdBy === actorId) return true;
  if (!project.assignedCrewId) return false;
  for (const crewId of crewIds) {
    if (crewId === project.assignedCrewId) return true;
  }
  return false;
}

/**
 * Apply the saved See all jobs switch. When off, a person sees only jobs
 * assigned to them, assigned to an active crew they belong to, or created by
 * them. Client access is handled before this filter.
 */
export function filterProjectsForAuthority(
  projects: Project[],
  opts: {
    role: AppRoleName;
    overrides?: TeamAuthorityOverrides | null;
    actorId: string | null;
    crews: CrewRecord[];
  }
): Project[] {
  if (opts.role === 'client') return [];
  if (canViewAllJobs(opts.role, opts.overrides)) return projects;
  if (!opts.actorId) return [];
  const crewIds = opts.crews
    .filter((crew) => crew.isActive && crew.memberIds.includes(opts.actorId as string))
    .map((crew) => crew.id);
  return projects.filter((project) =>
    isProjectVisibleToStaff(project, opts.actorId, crewIds)
  );
}

export interface ResolvedAssignment {
  type: 'person' | 'crew' | 'none';
  id: string | null;
  label: string;
  memberIds: string[];
}

export interface AssignedJobRow {
  id: string;
  projectNumber: string;
  clientName: string;
  siteAddress: string;
  stageLabel: string;
  nextDate: string | null;
}

export interface AssignmentGroupRow {
  kind: 'person' | 'crew';
  id: string;
  name: string;
  detail: string;
  jobCount: number;
  nextDate: string | null;
  jobs: AssignedJobRow[];
}

export interface PersonJobSummary {
  jobs: AssignedJobRow[];
  nextDate: string | null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function dayValue(value?: string | null): string | null {
  if (!value) return null;
  const text = String(value).trim();
  const match = text.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

export function formatShortDate(value?: string | null): string {
  const day = dayValue(value);
  if (!day) return 'No date';
  const [year, month, date] = day.split('-').map(Number);
  if (!year || !month || !date) return 'No date';
  return `${date} ${MONTHS[month - 1] || ''}`.trim();
}

/** Earliest job date on or after today. Past-only jobs return null. */
export function getNextJobDate(project: Project, today: string): string | null {
  const candidates = [
    project.installStartDate,
    project.deliveryDate,
    project.rollFormDueDate,
    project.startDate,
    project.targetCompletionDate,
    project.estimatedCompletionDate
  ]
    .map(dayValue)
    .filter((value): value is string => Boolean(value));
  const upcoming = candidates.filter((value) => value >= today).sort();
  return upcoming[0] || null;
}

export function isOpenJob(project: Project): boolean {
  return project.status !== 'completed';
}

export function resolveProjectAssignment(
  project: Project,
  people: DirectoryPerson[],
  crews: CrewRecord[]
): ResolvedAssignment {
  if (project.assignedProfileId) {
    const person = people.find((item) => item.id === project.assignedProfileId);
    if (person) {
      return {
        type: 'person',
        id: person.id,
        label: person.fullName,
        memberIds: [person.id]
      };
    }
    return {
      type: 'person',
      id: project.assignedProfileId,
      label: 'Assigned person',
      memberIds: [project.assignedProfileId]
    };
  }
  if (project.assignedCrewId) {
    const crew = crews.find((item) => item.id === project.assignedCrewId);
    if (crew) {
      return {
        type: 'crew',
        id: crew.id,
        label: crew.name,
        memberIds: crew.memberIds
      };
    }
    return {
      type: 'crew',
      id: project.assignedCrewId,
      label: 'Assigned crew',
      memberIds: []
    };
  }
  return { type: 'none', id: null, label: UNASSIGNED_LABEL, memberIds: [] };
}

function assignedJobRow(project: Project, today: string): AssignedJobRow {
  const stage = resolveJobWorkflowStage(project);
  return {
    id: project.id,
    projectNumber: project.projectNumber,
    clientName: project.clientName,
    siteAddress: project.siteAddress,
    stageLabel: STAGE_META[stage]?.shortLabel || stage,
    nextDate: getNextJobDate(project, today)
  };
}

export function getOpenJobsForPerson(
  personId: string,
  projects: Project[],
  crews: CrewRecord[],
  today: string
): AssignedJobRow[] {
  const crewIds = new Set(crews.filter((crew) => crew.memberIds.includes(personId)).map((crew) => crew.id));
  return projects
    .filter((project) => {
      if (!isOpenJob(project)) return false;
      if (project.assignedProfileId === personId) return true;
      return Boolean(project.assignedCrewId && crewIds.has(project.assignedCrewId));
    })
    .map((project) => assignedJobRow(project, today))
    .sort((a, b) => {
      const aDate = a.nextDate || '9999-12-31';
      const bDate = b.nextDate || '9999-12-31';
      if (aDate !== bDate) return aDate.localeCompare(bDate);
      return a.projectNumber.localeCompare(b.projectNumber);
    });
}

export function getPersonJobSummary(
  personId: string,
  projects: Project[],
  crews: CrewRecord[],
  today: string
): PersonJobSummary {
  const jobs = getOpenJobsForPerson(personId, projects, crews, today);
  const nextDate = jobs.map((job) => job.nextDate).filter((value): value is string => Boolean(value)).sort()[0] || null;
  return { jobs, nextDate };
}

/** Small "who is on what" list for the Business dashboard. */
export function buildWhoIsOnWhat(
  projects: Project[],
  people: DirectoryPerson[],
  crews: CrewRecord[],
  today: string
): AssignmentGroupRow[] {
  const groups = new Map<string, AssignmentGroupRow>();
  const peopleById = new Map(people.map((person) => [person.id, person]));
  const crewsById = new Map(crews.map((crew) => [crew.id, crew]));

  for (const project of projects) {
    if (!isOpenJob(project)) continue;
    const assignment = resolveProjectAssignment(project, people, crews);
    if (assignment.type === 'none' || !assignment.id) continue;
    const key = `${assignment.type}:${assignment.id}`;
    const row = assignedJobRow(project, today);
    let group = groups.get(key);
    if (!group) {
      if (assignment.type === 'crew') {
        const crew = crewsById.get(assignment.id);
        const names = (crew?.memberIds || [])
          .map((id) => peopleById.get(id)?.fullName)
          .filter((name): name is string => Boolean(name));
        group = {
          kind: 'crew',
          id: assignment.id,
          name: crew?.name || assignment.label,
          detail: names.length > 0 ? `Crew · ${names.join(', ')}` : 'Crew',
          jobCount: 0,
          nextDate: null,
          jobs: []
        };
      } else {
        const person = peopleById.get(assignment.id);
        group = {
          kind: 'person',
          id: assignment.id,
          name: person?.fullName || assignment.label,
          detail: person ? getTeamRoleLabel(person.role) : 'Person',
          jobCount: 0,
          nextDate: null,
          jobs: []
        };
      }
      groups.set(key, group);
    }
    group.jobs.push(row);
    group.jobCount = group.jobs.length;
    if (row.nextDate && (!group.nextDate || row.nextDate < group.nextDate)) {
      group.nextDate = row.nextDate;
    }
  }

  return Array.from(groups.values())
    .map((group) => ({
      ...group,
      jobs: [...group.jobs].sort((a, b) => {
        const aDate = a.nextDate || '9999-12-31';
        const bDate = b.nextDate || '9999-12-31';
        if (aDate !== bDate) return aDate.localeCompare(bDate);
        return a.projectNumber.localeCompare(b.projectNumber);
      })
    }))
    .sort((a, b) => {
      const aDate = a.nextDate || '9999-12-31';
      const bDate = b.nextDate || '9999-12-31';
      if (aDate !== bDate) return aDate.localeCompare(bDate);
      return a.name.localeCompare(b.name);
    });
}
