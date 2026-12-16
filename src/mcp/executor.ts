import { stripCostFields } from '../lib/projectCostRedaction';
import {
  actorUsesAuthority,
  assertMcpAuthority,
  assertMcpCanSeeProject
} from './authority';
import { getMcpTool } from './registry';
import { isUuidV4, validateJsonSchema } from './schemaValidator';
import { hashArguments, type McpStore } from './store';
import {
  McpError,
  type McpActor,
  type McpFailureResponse,
  type McpToolResponse
} from './types';

export interface ExecuteMcpRequest {
  tool: string;
  arguments?: unknown;
  requestId?: unknown;
  confirmed?: unknown;
  actor: McpActor;
  store: McpStore;
}

function buildFailure(
  tool: string,
  requestId: string | null,
  err: McpError
): McpFailureResponse {
  return {
    ok: false,
    tool,
    requestId,
    error: {
      code: err.code,
      message: err.message
    },
    conflicts: err.conflicts
  };
}

export async function executeMcpTool(req: ExecuteMcpRequest): Promise<{
  httpStatus: number;
  body: McpToolResponse<unknown>;
}> {
  const toolName = typeof req.tool === 'string' ? req.tool.trim() : '';
  const requestId =
    typeof req.requestId === 'string' && req.requestId.trim() ? req.requestId.trim() : null;

  const toolDef = getMcpTool(toolName);
  if (!toolDef) {
    const err = new McpError('not_found', `MCP tool "${toolName}" does not exist.`);
    return {
      httpStatus: err.httpStatus,
      body: buildFailure(toolName, requestId, err)
    };
  }

  // 1. Strict Authentication & Role-Based Authorization (RBAC)
  if (!req.actor.authenticated) {
    const err = new McpError(
      'unauthorized',
      'Authentication is required to invoke MCP tools.',
      { httpStatus: 401 }
    );
    return { httpStatus: err.httpStatus, body: buildFailure(toolName, requestId, err) };
  }

  if (req.actor.authSource === 'client_portal' && !toolDef.allowPortalToken) {
    const err = new McpError(
      'unauthorized',
      `Client portal tokens cannot invoke "${toolName}".`
    );
    return { httpStatus: err.httpStatus, body: buildFailure(toolName, requestId, err) };
  }

  if (!toolDef.allowedRoles.includes(req.actor.role)) {
    const err = new McpError(
      'unauthorized',
      `Role "${req.actor.role}" is not permitted to invoke "${toolName}".`
    );
    await req.store.recordAudit({
      tool: toolName,
      mode: toolDef.mode,
      requestId,
      actorId: req.actor.actorId,
      actorName: req.actor.actorName,
      role: req.actor.role,
      authSource: req.actor.authSource,
      apiKeyId: req.actor.apiKeyId,
      keyPrefix: req.actor.keyPrefix,
      ok: false,
      summary: `Role denied (${req.actor.role})`
    });
    return { httpStatus: err.httpStatus, body: buildFailure(toolName, requestId, err) };
  }

  // 1b. Scope Gate (read_* vs write_*)
  if (!req.actor.scopes.includes(toolDef.requiredScope)) {
    const err = new McpError(
      'unauthorized',
      `Credential lacks required scope "${toolDef.requiredScope}" for "${toolName}".`
    );
    await req.store.recordAudit({
      tool: toolName,
      mode: toolDef.mode,
      requestId,
      actorId: req.actor.actorId,
      actorName: req.actor.actorName,
      role: req.actor.role,
      authSource: req.actor.authSource,
      apiKeyId: req.actor.apiKeyId,
      keyPrefix: req.actor.keyPrefix,
      ok: false,
      summary: `Scope denied: missing ${toolDef.requiredScope}`
    });
    return { httpStatus: err.httpStatus, body: buildFailure(toolName, requestId, err) };
  }

  // 2. Write safety guardrails: explicit confirmation + UUID v4 requestId
  const confirmed = req.confirmed === true;
  if (toolDef.mode === 'write') {
    if (!confirmed) {
      const err = new McpError(
        'not_confirmed',
        `Write tool "${toolName}" requires confirmed: true to mutate state.`
      );
      return { httpStatus: err.httpStatus, body: buildFailure(toolName, requestId, err) };
    }
    if (!isUuidV4(requestId)) {
      const err = new McpError(
        'validation',
        `Write tool "${toolName}" requires a valid UUID v4 requestId for idempotency.`
      );
      return { httpStatus: err.httpStatus, body: buildFailure(toolName, requestId, err) };
    }
  }

  // 3. Schema Validation
  const validated = validateJsonSchema(toolDef.inputSchema, req.arguments);
  if (!validated.ok) {
    const err = new McpError('validation', validated.errors.join(' '));
    return { httpStatus: err.httpStatus, body: buildFailure(toolName, requestId, err) };
  }

  // 4. Write Idempotency Check
  const argsHash = hashArguments(validated.value);
  if (toolDef.mode === 'write' && requestId) {
    try {
      const cached = req.store.getIdempotentResponse(toolName, requestId, argsHash);
      if (cached) {
        return { httpStatus: 200, body: cached };
      }
    } catch (err) {
      if (err instanceof McpError) {
        return { httpStatus: err.httpStatus, body: buildFailure(toolName, requestId, err) };
      }
      throw err;
    }
  }

  const targetJobIdHint =
    typeof validated.value.jobId === 'string'
      ? validated.value.jobId
      : typeof validated.value.expectedProjectId === 'string'
      ? validated.value.expectedProjectId
      : undefined;

  // 5. Execute Domain Handler
  try {
    // Per-person authority switches apply to staff JWTs only. Machine API
    // keys keep their existing role/scopes model.
    if (actorUsesAuthority(req.actor)) {
      if (toolName === 'apex_create_job') {
        assertMcpAuthority(req.actor, 'createJobs', 'Create and edit jobs');
      }
      if (toolName === 'apex_create_quote_version' || toolName === 'apex_set_quote_status') {
        assertMcpAuthority(req.actor, 'viewCosts', 'See costs and GP');
      }
      if (targetJobIdHint && toolName !== 'apex_create_job') {
        const scopedJob = await req.store.getJob(targetJobIdHint);
        if (scopedJob) assertMcpCanSeeProject(req.actor, scopedJob.project);
      }
    }

    const result = await toolDef.handler(validated.value, {
      actor: req.actor,
      requestId,
      confirmed,
      store: req.store
    });

    const responseData =
      actorUsesAuthority(req.actor) && req.actor.authority?.viewCosts === false
        ? stripCostFields(result.data)
        : result.data;

    const response: McpToolResponse<unknown> = {
      ok: true,
      tool: toolName,
      requestId,
      data: responseData,
      warnings: result.warnings ?? [],
      conflicts: result.conflicts ?? []
    };

    if (toolDef.mode === 'write' && requestId) {
      req.store.storeIdempotentResponse(toolName, requestId, argsHash, response);
    }

    await req.store.recordAudit({
      tool: toolName,
      mode: toolDef.mode,
      requestId,
      actorId: req.actor.actorId,
      actorName: req.actor.actorName,
      role: req.actor.role,
      authSource: req.actor.authSource,
      apiKeyId: req.actor.apiKeyId,
      keyPrefix: req.actor.keyPrefix,
      jobId: result.targetJobId ?? targetJobIdHint,
      ok: true,
      summary: result.auditSummary || `Executed ${toolName}`
    });

    return { httpStatus: 200, body: response };
  } catch (err) {
    if (err instanceof McpError) {
      await req.store.recordAudit({
        tool: toolName,
        mode: toolDef.mode,
        requestId,
        actorId: req.actor.actorId,
        actorName: req.actor.actorName,
        role: req.actor.role,
        authSource: req.actor.authSource,
        apiKeyId: req.actor.apiKeyId,
        keyPrefix: req.actor.keyPrefix,
        jobId: targetJobIdHint,
        ok: false,
        summary: `${err.code}: ${err.message}`
      });
      return {
        httpStatus: err.httpStatus,
        body: buildFailure(toolName, requestId, err)
      };
    }

    console.error(`[MCP ${toolName}] unexpected error:`, err);
    const internal = new McpError(
      'internal',
      err instanceof Error ? err.message : 'Unexpected internal error.'
    );
    return {
      httpStatus: internal.httpStatus,
      body: buildFailure(toolName, requestId, internal)
    };
  }
}
