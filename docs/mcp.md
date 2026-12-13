# ApexMap MCP (Model Context Protocol) API

ApexMap exposes a typed, server-side MCP tool layer so external agents operate directly against the exact domain engines (`eaveHeightSolver`, `exactRoofingEngine`, `roofPipeline`, `exactRoofingBomBridge`, `flashingRules`, `takeoffCompleteness`, `quoteVersioning`, `nzRoofingProfiles`, `linzGeometry`, `importEnvelopeIntent`, `authority`) instead of scraping UI state.

---

## 1. HTTP Endpoints

All endpoints are served from `server.ts` on port `3000`:

| Endpoint | Method | Purpose |
| :--- | :--- | :--- |
| `/api/mcp/tools` | `GET`, `POST` | Returns MCP server metadata and JSON Schema catalog for all 22 tools (staff auth required). |
| `/api/mcp/invoke` | `POST` | Canonical RPC invocation (`{ tool, arguments, requestId?, confirmed? }`). |
| `/api/mcp/tools/:toolName` | `POST` | Convenience tool-scoped endpoint accepting `{ arguments, requestId?, confirmed? }` or flat `{ ...args, requestId?, confirmed? }`. |

---

## 2. Authentication, App-Issued Keys & Scopes

Every MCP endpoint fails closed when credentials are missing, expired, revoked, or lack the required tool scope.

1. **App-Issued Scoped API Keys (`mcp_api_keys` table)** *(Preferred)*:
   - Managed by company admins under **Company → MCP API Keys** (`/api/admin/mcp-keys`, backed by migration `supabase/migrations/003_mcp_api_keys.sql`).
   - Keys are generated server-side in `amcp_live_<random>` format. Only the SHA-256 / HMAC-SHA-256 hash (`MCP_KEY_PEPPER` when configured) and non-secret `key_prefix` are stored; raw secrets are shown **once** on creation and never persisted or put in `VITE_*` bundles.
   - Invocations pass `Authorization: Bearer amcp_live_...` (or `x-mcp-api-key`). The server verifies the hash in constant time, requires `revoked_at IS NULL` and `expires_at` unelapsed, updates `last_used_at`, and attaches `scopes[]`, `role_hint`, and `apiKeyId` to `McpActor`.
2. **Verified Supabase Staff JWT** (`Authorization: Bearer <supabase_jwt>`):
   - Verified server-side via `auth.getUser(token)` and checked against `profiles.is_active` and `profiles.role_default` (`admin`, `pm`, `estimator`, `site_lead`, `lbp`), granting the role's default scope set.
   - Users with `role === 'client'` are blocked (`403 unauthorized`) from all staff tools.
3. **Emergency Bootstrap Env Key** (`MCP_API_KEY`):
   - Optional break-glass fallback only when no `mcp_api_keys` record matches and token does not use the `amcp_live_` prefix (revoked/expired DB keys fail closed immediately).
4. **Client Portal Token** (`x-portal-token: <clientPortalToken>`):
   - Strictly grants `['read_portal']` isolated to `apex_portal_summary` only.

### Admin Key Management Endpoints (Admin JWT Required)
| Endpoint | Method | Purpose |
| :--- | :--- | :--- |
| `/api/admin/mcp-keys` | `GET` | List issued keys (metadata & prefix only, never hashes). |
| `/api/admin/mcp-keys` | `POST` | Issue a scoped `amcp_live_` key; returns raw key once. |
| `/api/admin/mcp-keys/:keyId/revoke` | `POST` | Immediately revoke a key (`revoked_at`). |

### Scopes (`read_*` vs `write_*`)
| Scope | Permitted Tools |
| :--- | :--- |
| `read_jobs` | `apex_list_jobs`, `apex_get_job`, `apex_search` |
| `read_geometry` | `apex_get_roof_model`, `apex_get_flashings`, `apex_get_takeoff`, `apex_get_completeness`, `apex_generate_order_pack`, `apex_evaluate_e2_rules` |
| `read_quotes` | `apex_get_quote` |
| `read_linz` | `apex_run_linz_outline` |
| `read_portal` | `apex_portal_summary` |
| `write_jobs` | `apex_create_job`, `apex_update_job_meta` |
| `write_geometry` | `apex_pin_eave_height`, `apex_set_plane_pitch`, `apex_clear_eave_pin`, `apex_recompute_geometry`, `apex_assign_flashing`, `apex_seed_roof_from_outline` |
| `write_quotes` | `apex_create_quote_version`, `apex_set_quote_status` |

---

## 3. Write Safety, Idempotency & Auditing Contract

All `mode: "write"` tools require:
- Matching `write_*` scope on the credential (as well as staff role RBAC).
- `confirmed: true` — missing or `false` returns HTTP `400` (`not_confirmed`) with zero side effects.
- `requestId` — valid **UUID v4** string. Replays of `(tool, requestId)` with identical arguments return the cached `200` response without re-mutating state; reusing a `requestId` with different arguments returns HTTP `409` (`conflict`).
- **Optimistic Concurrency** — write tools accept `expectedUpdatedAt` (and quote tools accept `expectedVersion`), returning HTTP `409` (`conflict`) when stale.
- Every authenticated MCP read and write call (success or failure) writes a structured `mcp_read` / `mcp_write` audit entry stamped with `apiKeyId` and `keyPrefix` (never raw key material).

---

## 4. Tool Catalog (22 Tools)

### Phase 1 — Read Tools (Staff Only)
| Tool | Scope | Purpose |
| :--- | :--- | :--- |
| `apex_list_jobs` | `read_jobs` | Filter and list jobs (`status`, `stage`, `text`, `client`, `address`, `limit`). |
| `apex_get_job` | `read_jobs` | Full job metadata, stage, specification, active quote summary, and roof model flags. |
| `apex_get_roof_model` | `read_geometry` | Roof levels, planes, edges (with eave pin flags & heights), skeleton, and live solver conflicts. |
| `apex_get_flashings` | `read_geometry` | Flashing assignments, assignable roof lines, stale/orphan checks, and custom profiles. |
| `apex_get_quote` | `read_quotes` | Active or specific quote summary, commercial totals, lock state, and version lineage. |
| `apex_get_takeoff` | `read_geometry` | Live BOM summary (sheets, ordered linear metres, waste %, offcuts reused, flashings, hardware). |
| `apex_get_completeness` | `read_geometry` | Deterministic completeness checks (`evaluateTakeoffCompleteness`) + solver conflicts. |
| `apex_search` | `read_jobs` | Ranked search across jobs, site addresses, and quote numbers. |

### Phase 2 — Write Tools (Staff RBAC + `write_*` Scope + `confirmed: true` + UUID v4 `requestId`)
| Tool | Scope | Roles | Purpose |
| :--- | :--- | :--- | :--- |
| `apex_create_job` | `write_jobs` | `admin`, `pm`, `estimator` | Create a new job with NZ defaults in `enquiry_measure`. |
| `apex_update_job_meta` | `write_jobs` | Staff | Update metadata, schedule dates, visibility, or workflow stage (`evaluateStageTransition`). |
| `apex_pin_eave_height` | `write_geometry` | Staff | Set a hard eave height pin (`m`) on an edge, solve connected planes, and recompute BOM/conflicts. |
| `apex_set_plane_pitch` | `write_geometry` | Staff | Update plane pitch (`1°–65°`), check NZMRM min-pitch rules, propagate heights, and recompute BOM. |
| `apex_clear_eave_pin` | `write_geometry` | Staff | Clear an eave height pin and restore pitch/level-driven heights. |
| `apex_recompute_geometry` | `write_geometry` | Staff | Full geometry, stale-flashing, wall-plan, sheet-layout, BOM, OrderPack, and completeness refresh. |
| `apex_assign_flashing` | `write_geometry` | Staff | Assign or override a flashing profile/length on an assignable roof line and refresh BOM. |
| `apex_create_quote_version` | `write_quotes` | `admin`, `pm`, `estimator` | Create immutable next version (`v+1`) via `createNewQuoteVersion` and supersede prior open quote. |
| `apex_set_quote_status` | `write_quotes` | `admin`, `pm`, `estimator` | Transition open quote status (`draft`, `sent`, `declined`, `cancelled`). Rejects `'accepted'` and locked quotes. |

### Phase 3 — Power & Portal Tools
| Tool | Scope / Auth | Purpose |
| :--- | :--- | :--- |
| `apex_run_linz_outline` | `read_linz` / Staff | Geocode NZ address, fetch LINZ Layer 101290 outlines, rank candidates, classify shapes, calibrate confidence. |
| `apex_seed_roof_from_outline` | `write_geometry` / `admin`, `pm`, `estimator` | Build full 3D model, planes, layout, flashings, and BOM via `buildAerialEnvelopeIntent` → `importEnvelopeIntent` → `runTakeoffPlaybook`. |
| `apex_generate_order_pack` | `read_geometry` / Staff | Generate strictly commercial-neutral factory/site `OrderPack` (zero dollar figures). |
| `apex_evaluate_e2_rules` | `read_geometry` / Staff | Evaluate NZBC E2/AS1 & NZMRM minimum pitch, coastal durability, and gauge rules. |
| `apex_portal_summary` | `read_portal` / Staff or `x-portal-token` | Return sanitized homeowner/architect portal view (strips costs, markups, tokens, and hidden dates). |

---

## 5. Example Requests & Responses

### Invocation (`POST /api/mcp/invoke`)
```json
{
  "tool": "apex_pin_eave_height",
  "confirmed": true,
  "requestId": "6f7b0b2d-9b36-4f96-9e77-2d4c8b123456",
  "arguments": {
    "jobId": "proj-1",
    "edgeId": "edge-0",
    "heightM": 3.2
  }
}
```

### Response Envelope
```json
{
  "ok": true,
  "tool": "apex_pin_eave_height",
  "requestId": "6f7b0b2d-9b36-4f96-9e77-2d4c8b123456",
  "data": {
    "jobId": "proj-1",
    "updatedAt": "2026-12-04T08:15:00.000Z",
    "pinnedHeightM": 3.2,
    "conflicts": []
  },
  "warnings": [],
  "conflicts": []
}
```

### Guardrail Rejection (`confirmed: false`)
```json
{
  "ok": false,
  "tool": "apex_create_job",
  "requestId": "6f7b0b2d-9b36-4f96-9e77-2d4c8b123456",
  "error": {
    "code": "not_confirmed",
    "message": "Write tool \"apex_create_job\" requires confirmed: true to mutate state."
  }
}
```

---

## 6. Quote Persistence Boundary

The Supabase Postgres schema (`001_operational_foundation.sql`) defines `quotes_meta` (summary columns only: `id`, `project_id`, `quote_number`, `status`, `version`, `total`) and `projects.metadata` (JSONB) without a dedicated SQL `quotes` line-items table. Accordingly, the server MCP store persists full `Quote` objects (line items, audit trail, superseded lineage) inside `projects.metadata.quotes` while synchronizing summary rows into `quotes_meta`.

---

## 7. Authoritative Geometry Recompute & Invalidation Order

Both interactive UI edits (`ExactRoofingHub`) and MCP write tools (`apex_pin_eave_height`, `apex_set_plane_pitch`, `apex_clear_eave_pin`, `apex_recompute_geometry`, `apex_assign_flashing`, `apex_seed_roof_from_outline`) share a single browser-safe recompute engine (`src/utils/recomputeGeometry.ts`, re-exported via `src/mcp/recompute.ts`).

Every mutation executes the same deterministic cascade in one pass:
1. **Mutation** (`pin / clear eave height`, `set plane pitch`, `seed / import`, `rebuild faces / levels / edges`).
2. **Eave Constraint Solve** (`eaveHeightSolver`) → updates connected plane heights & shared vertex heights and records `EaveHeightConstraintConflict[]`.
3. **Current Edge Extraction** (`getAssignableRoofLinesMultiLevel`) → computes 3D sloped runs and pitches from current solved geometry.
4. **Flashing Rebuild & Conflict Detection** (`detectStaleFlashingAssignments`) → updates lengths, pitches, eave heights, and stick quantities on active edges; re-resolves rule-owned assignments (`source === 'rule'`) when edge `flashingKind` changes; surfaces `FlashingRebuildConflict[]` (`flashing_conflict` completeness blocker) instead of silently dropping manual overrides (`source === 'user'`) or ordering mismatched profiles.
5. **Wall Plan Sync** (`syncWallPlanWithRoof`) when present.
6. **NZMRM Pitch Compliance & Area Sanity** (`evaluatePlanesPitchCompliance` + `checkRoofAreaSanity`).
7. **Layout, BOM & OrderPack Rebuild** (`ensureLayout` → `ensureBom` → `buildOrderPack`).
8. **Completeness Evaluation** (`evaluateTakeoffCompleteness`) surfacing eave, flashing, pitch, and dirty-face issues.

