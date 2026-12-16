import type { AppRoleName } from '../types/database';
import type { TeamAuthority, TeamAuthorityOverrides } from '../lib/teamAuthority';
import type { EaveHeightConstraintConflict } from '../types/exactRoofing';
import type { McpScope } from './scopes';

export type McpErrorCode =
  | 'not_found'
  | 'unauthorized'
  | 'validation'
  | 'conflict'
  | 'not_confirmed'
  | 'internal';

export class McpError extends Error {
  readonly code: McpErrorCode;
  readonly conflicts: EaveHeightConstraintConflict[];
  readonly httpStatus: number;

  constructor(
    code: McpErrorCode,
    message: string,
    options?: {
      conflicts?: EaveHeightConstraintConflict[];
      httpStatus?: number;
    }
  ) {
    super(message);
    this.name = 'McpError';
    this.code = code;
    this.conflicts = options?.conflicts ?? [];
    this.httpStatus = options?.httpStatus ?? defaultHttpStatusForCode(code);
  }
}

export function defaultHttpStatusForCode(code: McpErrorCode): number {
  switch (code) {
    case 'not_found':
      return 404;
    case 'unauthorized':
      return 403;
    case 'validation':
    case 'not_confirmed':
      return 400;
    case 'conflict':
      return 409;
    case 'internal':
    default:
      return 500;
  }
}

export interface McpActor {
  actorId: string;
  actorName: string;
  role: AppRoleName;
  scopes: McpScope[];
  authenticated: boolean;
  authSource:
    | 'mcp_db_key'
    | 'supabase_jwt'
    | 'mcp_api_key'
    | 'internal_test'
    | 'client_portal'
    | 'anonymous';
  apiKeyId?: string;
  keyPrefix?: string;
  keyName?: string;
  portalToken?: string;
  /** Staff JWT only: resolved switches from role defaults + overrides. */
  authority?: TeamAuthority;
  authorityOverrides?: TeamAuthorityOverrides;
  /** Staff JWT only: active crew ids for the See all jobs off scope. */
  crewIds?: string[];
}

export interface McpSuccessResponse<T = unknown> {
  ok: true;
  tool: string;
  requestId: string | null;
  data: T;
  warnings: string[];
  conflicts: EaveHeightConstraintConflict[];
}

export interface McpFailureResponse {
  ok: false;
  tool: string;
  requestId: string | null;
  error: {
    code: McpErrorCode;
    message: string;
  };
  conflicts: EaveHeightConstraintConflict[];
}

export type McpToolResponse<T = unknown> = McpSuccessResponse<T> | McpFailureResponse;

export interface JsonSchemaProperty {
  type?: 'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array';
  description?: string;
  enum?: readonly (string | number | boolean)[];
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  items?: JsonSchemaProperty;
  properties?: Record<string, JsonSchemaProperty>;
  required?: string[];
  additionalProperties?: boolean;
  nullable?: boolean;
}

export interface JsonSchemaObject extends JsonSchemaProperty {
  type: 'object';
  properties: Record<string, JsonSchemaProperty>;
  required?: string[];
  additionalProperties?: boolean;
}

export interface McpHandlerResult<T = unknown> {
  data: T;
  warnings?: string[];
  conflicts?: EaveHeightConstraintConflict[];
  auditSummary?: string;
  targetJobId?: string;
}

export interface McpExecutionContext {
  actor: McpActor;
  requestId: string | null;
  confirmed: boolean;
  store: import('./store').McpStore;
}

export interface McpToolDefinition<
  TArgs extends Record<string, unknown> = Record<string, unknown>,
  TResult = unknown
> {
  name: string;
  description: string;
  phase: 1 | 2 | 3;
  mode: 'read' | 'write';
  requiredScope: McpScope;
  allowedRoles: AppRoleName[];
  allowPortalToken?: boolean;
  inputSchema: JsonSchemaObject;
  handler: (args: TArgs, ctx: McpExecutionContext) => Promise<McpHandlerResult<TResult>>;
}

export interface McpAuditRecord {
  id: string;
  timestamp: string;
  tool: string;
  mode?: 'read' | 'write';
  requestId: string | null;
  actorId: string;
  actorName: string;
  role: AppRoleName;
  authSource: McpActor['authSource'];
  apiKeyId?: string;
  keyPrefix?: string;
  jobId?: string;
  ok: boolean;
  summary: string;
}

export const STAFF_ROLES: AppRoleName[] = ['admin', 'pm', 'estimator', 'site_lead', 'lbp'];
export const ALL_ROLES: AppRoleName[] = ['admin', 'pm', 'estimator', 'site_lead', 'lbp', 'client'];
