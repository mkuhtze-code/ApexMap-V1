# Ops Field Working Specification (Archtech)

> **Superseded on 13 Dec 2026.** The owner rejected this dark direction in the UI interview. See `docs/DESIGN_SPEC.md`. Keep this file for history only. Do not use it as a reference for new work.

## 1. Visual & Operational Principles
- **Restrained Dark Instrument Palette**: Deep slate-obsidian canvas (`#05080f`), dark structural cards (`#0d1322`), recessed metric wells (`#060a14`), crisp `1px` hairline borders, and restrained steel-sky primary action accents (`#0284c7`). Semantic rose/amber/emerald colors are reserved strictly for real conflict, schedule, and ready states paired with text labels.
- **Zero Placeholder Telemetry**: Every tile, lane, count, and card on Ops Field is computed deterministically from `OperationPulse`, `JobSignal`, `LeadSignal`, `Project`, `Quote`, and `CompanySettings`.
- **NZ Metal Roofing Language Only**: Operational labels use trade terminology (`Blocked`, `Active`, `Due this week`, `Roll-form`, `HIAB Crane`, `Quote sent`, `Conflicts`, `Measure`, `Flashings`, `Order`, `Site`).

---

## 2. Ops Field Structure (Single Surface)
1. **Thin Command Strip**:
   - `Ops Field` header with real counts (`jobs · blocked · leads`)
   - Segmented filter strip (`All | Blocked | Due | Logistics | Quotes | Leads`) with live counts
   - Search input + `⌘K` command palette
   - `Lists` secondary dropdown (`Jobs list`, `Leads board`, `Schedule`, `Site visits`)
   - `Resume [job]` (when an active job exists) + `New job`
2. **Top Metrics Strip (Max 4, Real Formulas Only)**:
   - **Blocked jobs**: `pulse.totals.blocked` (with overdue schedule count) → filters to `Blocked`
   - **Conflicts**: sum of `geometryConflictCount + flashingConflictCount` across all jobs (plus takeoff blockers when present) → filters to `Blocked`
   - **Quotes awaiting**: `pulse.buckets.commercial.length` (with contract NZD total) → filters to `Quotes`
   - **Due this week**: unique active jobs across `siteThisWeek` and `rollFormDue` → filters to `Due`
3. **Main Field (One Surface, Operational Lanes)**:
   - Jobs are deterministically partitioned into non-overlapping operational lanes: `Blocked` → `Due & logistics` → `Quotes` → `Active` (plus open enquiries/leads when viewing `All` or `Leads`).
   - Clicking a job card focuses `JobShell` with real streams (`onFocusJob`).
   - Clicking a job's `nextAction` button jumps directly to the target tool/mode (`onQuickJobAction`).
4. **Context Rail (Real Data Only)**:
   - **Selected Job / Lead Spotlight**: Real CAD roof polygon or deterministic pitch wireframe (`RoofSpecimenSvg`), roof area (`m²`), pitch (`°`), stage, contract value, delivery/schedule, active conflict messages, `nextAction` button, and `Open job` button.
   - **Blocked & Overdue Queue**: Direct list of blocked/overdue jobs with conflict/schedule reasons and one-click `nextAction` launch.
5. **Focus Mode (`JobShell`)**:
   - Retains the collapsed `FieldContextRail` on wide viewports so navigating into `Measure`, `Flashings`, `Order`, `Quote`, or `Site` keeps operational context visible.
