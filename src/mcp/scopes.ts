import type { AppRoleName } from '../types/database';

export type McpScope =
  | 'read_jobs'
  | 'read_geometry'
  | 'read_quotes'
  | 'read_linz'
  | 'read_portal'
  | 'write_jobs'
  | 'write_geometry'
  | 'write_quotes';

export interface McpScopeDefinition {
  scope: McpScope;
  group: 'read' | 'write';
  label: string;
  description: string;
}

export const MCP_SCOPE_DEFINITIONS: McpScopeDefinition[] = [
  {
    scope: 'read_jobs',
    group: 'read',
    label: 'Read Jobs & Search',
    description: 'List jobs, view job metadata, and run workspace search.'
  },
  {
    scope: 'read_geometry',
    group: 'read',
    label: 'Read Roof Geometry & BOM',
    description: 'Inspect roof models, flashings, take-offs, OrderPacks, completeness, and E2 rules.'
  },
  {
    scope: 'read_quotes',
    group: 'read',
    label: 'Read Quotes',
    description: 'View active quotes, commercial summaries, and version history.'
  },
  {
    scope: 'read_linz',
    group: 'read',
    label: 'Read LINZ Outlines',
    description: 'Geocode NZ addresses and rank LINZ Layer 101290 roof outlines.'
  },
  {
    scope: 'read_portal',
    group: 'read',
    label: 'Read Client Portal Summary',
    description: 'Read sanitized client-facing job summary.'
  },
  {
    scope: 'write_jobs',
    group: 'write',
    label: 'Write Jobs & Stages',
    description: 'Create jobs and update job metadata, visibility, or workflow stage.'
  },
  {
    scope: 'write_geometry',
    group: 'write',
    label: 'Write Geometry, Pins & Flashings',
    description:
      'Seed roof models, pin/clear eave heights, edit plane pitches, assign flashings, and recompute BOM.'
  },
  {
    scope: 'write_quotes',
    group: 'write',
    label: 'Write Quote Versions & Status',
    description: 'Create new quote versions and update non-locked quote statuses.'
  }
];

export const ALL_MCP_SCOPES: McpScope[] = MCP_SCOPE_DEFINITIONS.map((d) => d.scope);

export const READ_ONLY_MCP_SCOPES: McpScope[] = MCP_SCOPE_DEFINITIONS.filter(
  (d) => d.group === 'read'
).map((d) => d.scope);

export const MCP_SCOPE_PRESETS: Array<{
  id: string;
  label: string;
  description: string;
  scopes: McpScope[];
}> = [
  {
    id: 'read_only',
    label: 'Read-Only Inspector',
    description: 'Inspect jobs, models, quotes, BOMs, and E2 compliance with zero mutations.',
    scopes: READ_ONLY_MCP_SCOPES
  },
  {
    id: 'geometry_estimator',
    label: 'Geometry & Flashing Agent',
    description: 'Read jobs/LINZ and mutate roof models, eave pins, pitches, and flashings.',
    scopes: ['read_jobs', 'read_geometry', 'read_linz', 'write_jobs', 'write_geometry']
  },
  {
    id: 'quoting_agent',
    label: 'Estimating & Quoting Agent',
    description: 'Full read access plus creating quote versions and updating open quote statuses.',
    scopes: ['read_jobs', 'read_geometry', 'read_quotes', 'write_quotes']
  },
  {
    id: 'full_staff',
    label: 'Full Staff Automation',
    description: 'All read and write scopes for trusted internal staff workflows.',
    scopes: ALL_MCP_SCOPES
  }
];

export function isValidMcpScope(value: unknown): value is McpScope {
  return typeof value === 'string' && (ALL_MCP_SCOPES as string[]).includes(value);
}

export function normalizeMcpScopes(raw: unknown): McpScope[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<McpScope>();
  for (const item of raw) {
    if (isValidMcpScope(item)) {
      seen.add(item);
    }
  }
  return Array.from(seen);
}

export function defaultScopesForRole(role: AppRoleName): McpScope[] {
  switch (role) {
    case 'admin':
    case 'pm':
    case 'estimator':
      return [...ALL_MCP_SCOPES];
    case 'site_lead':
    case 'lbp':
      return [
        'read_jobs',
        'read_geometry',
        'read_quotes',
        'read_linz',
        'read_portal',
        'write_jobs',
        'write_geometry'
      ];
    case 'client':
    default:
      return ['read_portal'];
  }
}
