# Apex World Class Study

**For:** Archtech Architectural Roofing
**Date:** 21 December 2026
**Baseline:** `main` at `f409fba` (PR #63, the performance pass)
**Scope:** research study only. No app code, engine, schema, price, or PDF was changed.

**How I read this repo.** I read `src/App.tsx` and the route map, every named screen, `src/utils/exactRoofingEngine.ts`, `src/utils/offcutPlan/*`, `src/utils/roofCompute.worker.ts` and `roofComputeClient.ts`, `src/utils/wallSheetLayout.ts`, `src/utils/exactRoofingBomBridge.ts`, `server.ts`, `api/*`, `vercel.json`, `supabase/migrations/001` to `018`, the screen tests and engine tests, and the earlier studies in `docs/`.

**What I did not check.** I did not open the live site. I did not run a build. I did not query the live Supabase database. `docs/APEX_OFFCUT_NESTING.md` does not exist on `main`, on any other branch, in any PR, or in the history. Its rules come from PRs #54 to #62 and from `docs/studies/ROOF_LAY_LOGISTICS.md`. The reported ~5.96 MB bundle is consistent with the config, but I did not measure it.

---

## Short summary

**Apex is not world class today. It is an excellent roofing engine inside a product that is not finished, and on Vercel the product is not actually live.**

My score as a working roofing business system: **6/10**. The roof model and offcut engine foundation is **8/10**. The screens are **6/10**. The deployed server is **3/10**.

**What is genuinely ahead of the market, and must be protected:**

- One job graph from measured roof to flashing schedule, order, cut pack, quote, portal accept, site record, and cost.
- The Trusted Job server core: immutable issued quote versions, hashed client tokens, server-side accept with signer, time and IP, supersede chain, cost stripping, serialised numbering, and migration 018 authority.
- The offcut engine core: polygon fit, rib and lap rules, 180 turn only for symmetric profiles, hip chain pairing, keep decisions, mother-colour blocks.
- Field as a next-move home. Order as a one-decision screen with a source stamp. The 3D check view. The client portal.

**What must break and be rebuilt:**

1. The deployed runtime for `/api/*`. `server.ts` is not in the Vercel artifact. Quote links, portal sync, variations, numbering, and the dashboard 404 live.
2. The job ledger. Roof model, quote lines, cut pack, orders, and cost live in one `projects.metadata` JSON blob, and full quotes live only on the device. There is no roof model revision anywhere.
3. The second roof model. `longRunFacets` invents a four-facet hip and valley roof on Site when no real roof exists, and shows a synthetic cut pack from it.
4. The roof lay screen and the lay promise. `OffcutLayoutVisualizer` is a dark studio whose settings modal changes local state the engine never receives.
5. The double layout engine. Two packers and six owners of cover width, max length, lap, kerf, and stock lengths.

**The single biggest finding.** The owner's core trade rule, "start with a full sheet", is a saved sentence, not engine behaviour. 88 Matakana starts on 2A because of a constant in `src/data/initialData.ts`, and on the test roof the first sheets opened on 2A serve 875 mm to 4999 mm hip pieces; the first full-length sheet on that face is sheet 7. On top of that, the Vercel deploy cannot run its own API.

**Do first:** make the API deploy. **Do next:** make the lay order true and show it on one rebuilt light Roof lay screen. **Do not do yet:** restyle the rest of the screens, add AI, add billing or email, or normalise the whole job blob in one step.

---

## 1. What Apex is today

Apex is best in class at one narrow thing: turning a measured NZ long-run roof into a sheet list, an offcut plan, a flashing list, an order, and a quote on the same job. Very few trade tools do that chain at all. Capsule and Fergus do not. RoofMap and Flash.It do parts of it. Apex's geometry, offcut, and quote-version design is stronger than most of what a NZ roofer can buy.

It is not yet a finished product. The honest position, part by part:

| Area | Standing today | Evidence |
|---|---|---|
| Roof geometry and take-off | Strong design, real correctness gaps | `RoofPlane`, developed polygons, sheet metal fold maths, BOM bridge. But runs over 6.0 m are clipped with no end lap, and hips and valleys are plan-only angle bisectors. |
| Offcut plan | The best part of the product, not yet true to the owner's rules | Mother-colour sections, hip chain, keep decisions, area balance. Full-sheet-first is not implemented. Hidden fixing is a label. |
| Quote and client link | Server core is better than the market | `quoteStore.ts`, `clientQuoteApi.ts`, `clientQuotePayload.ts`, `quoteVersioning.ts`, migrations 006, 007, 014. But none of it runs on the live Vercel deploy. |
| Order and cut pack | One good screen, one bad path | `TakeoffOrderStage` is calm and guarded. The Cut pack only appears in Site Commercials, fed by synthetic data when no facets are saved. |
| Field and site | Field is best in class; Site is the weakest screen | `OpsField` is fast and honest. `OnsiteJobHub` has four tabs, hides the old studio in Files, and seeds `longRunFacets` from `generateInitialLongRunData`. |
| Design | Half converted | Phases 1 to 3 merged. Phases 4 to 8 not started. 34 broken `text-white-2` classes remain in `ExactRoofingCanvas.tsx`. |
| Back office | Real, functional, not consistent | Quotes, jobs, POs, SOs, variations, numbering, costing, cost report, team invites, authority. Mixed old palette, duplicated save patterns. |
| Deployment and data | The real blocker | `server.ts` never deploys. Whole-job `metadata` blob. Quote lines device-only. No model revision stamp. |

**The uncomfortable part.** Parts of the live app are demo scaffolding. `App.tsx:175-184` always re-injects `proj-wall-demo`. `RoofMapOffcutVisualizer.tsx:104-116` invents "14 Karaka Street, Auckland". `generateInitialLongRunData` produces a plausible fake roof and sheet list. `aiRoofAnalyzer.ts:55-68` returns canned claims for any roof. `EmailAutomations.tsx:102` writes status `delivered` into a local outbox. A tool a roofer prices and orders from cannot show invented numbers. That alone disqualifies "world class".

**How the claims were tested.** The engine has a large test suite, including golden sheet counts for six roof shapes. But the flagship 88 Matakana test (`roofProfileLayRule.test.ts`) has no real roof model in the fixture. It builds a `rectangle_14x10` preset, relabels the faces 1D, 4C, 3B, 2A, and applies `MATAKANA_SITE_OVERRIDE`. So the start on 2A and the order 2A, 1D, 4C, 3B are proven for a saved constant on a rectangle, not for the real Matakana roof. No test covers a run longer than `maxLength`. No test checks the first sheet laid on a face is a full sheet.

**Compared with the owner's references.** Capsule and Fergus win on whole-product finish, consistency, contact history, real email, invoicing and payments, and schedule times. Apex should not copy that breadth. The 737 cockpit exists here. The RC car outside does not, because some screens are still heavy, some are dark, and one screen the owner depends on, Roof lay, controls nothing.

---

## 2. What is already good and must be protected

These are not soft praise. Each is a real asset that a rebuild would be tempted to throw away. Keep them.

1. **The job graph and the Trusted Job server core.**
   Files: `src/server/quoteStore.ts`, `variationStore.ts`, `numberingStore.ts`, `staffAuth.ts`, `src/utils/clientQuotePayload.ts`, `quoteVersioning.ts`, `quoteImmutability.ts`, `pricingMatrix.ts` (accepted lock), migrations `006`, `007`, `012`, `014`, `018`.
   Why: issued quote versions are immutable, one live link, hashed token, constant-time compare, server accept with signer, time and IP, supersede chain, cost and margin stripped before writing, transactional numbering, and an authority model enforced in SQL triggers and a cost-safe view `staff_jobs_safe`. Most trade tools allow a sent quote to be edited in place. This design is better than the market. Fix the deployment, not the design.

2. **The guarded order writer and the Order screen.**
   Files: `src/utils/orderWriter.ts`, `src/utils/roofPipeline.ts:1363-1390`, `TakeoffOrderStage.tsx`.
   Why: one order path, a stale diff, blockers, a source stamp, one Export menu, one cobalt "Ready to send". `roofPipeline` refuses to order more sheets than the previous layout and falls back with a plain reason. That fallback is the right safety pattern.

3. **Field as a next-move home.**
   Files: `src/components/ops/OpsField.tsx`, `src/ops/signals.ts`, `JobBar.tsx`.
   Why: three ranked jobs, a reason and an action that match, Snooze with Undo, one filter sheet. It is the fastest screen in the app and the daily entry point.

4. **The offcut geometry core.**
   Files: `src/utils/offcutPlan/engine.ts` (`fitPiece`, `cutPiece`, `polygonFitsInside`, `shortestNestLength`, `findPairSheet`, `planOffcuts`), `offcutPlan/config.ts`, `offcutSections.ts`.
   Why: it is trade-shaped, not generic bin packing. It checks rib edges, width, polygon containment, turns 180 only when the profile is symmetric, pre-pairs each face exit hip with the next face entry hip and reserves the piece, keeps an area balance that closes per sheet and overall, and uses plain labels like "2A hip offcut to 1D opposite hip". The keep model (`next_face`, `same_day`, `spare`, `scrap` with a plain reason and `heldAt`) is the right shape.

5. **The 3D roof view and Check walls.**
   Files: `ExactRoofing3DViewer.tsx`, `three/roofMeshBuilder.ts`, `three/wallMeshBuilder.ts`.
   Why: one quiet dock, camera reset, Check walls, a Studio sheet, 44 px phone controls, read-only wall badges. Keep the mesh maths. The performance pass reduced the wall mesh count. This is the visual proof of the model.

6. **The roof data model.**
   Files: `src/types/exactRoofing.ts` (`RoofPlane`, `PlanEdge`, `SkeletonLine`, `CutPiece`, `SheetSpec`), `computeDevelopedGeometry`, `sheetMetalGeometry.ts`, `flashingRules.ts`, `exactRoofingFlashingBridge.ts`.
   Why: `RoofPlane` keeps face, edge, pitch and lay direction together, with a plan polygon and a developed polygon. Units are clear: metres in the roof model, mm inside `offcutPlan`. The sheet metal bend allowance, K factor, blank width and manufacturability maths are genuine. Flashing lines carry plan length, true slope length, lap allowance and stick quantity. This is a better core than a rival could copy quickly.

7. **The BOM bridge and the orders it feeds.**
   Files: `src/utils/exactRoofingBomBridge.ts`, `crewJobPackPdf.ts`, `materialOrderCost.ts`, `suppliers.ts`.
   Why: one projection from layout to sheets, flashings, hardware, waste and offcuts, then to order and crew PDF. The visible label is truthful: stored "Sent to The Roofing Store" displays as "Ready to send".

8. **The light shell and shared primitives.**
   Files: `src/index.css`, `src/ui/primitives.tsx`, `docs/apex-design-language.md`.
   Why: `Button`, `Card`, `Table`, `CheckSummary`, `SourceStamp`. Light paper, cobalt `#0369A1`, dark only inside the viewport. Where these are used, the app already feels like one product.

9. **Honesty built into the engine.**
   Files: `offcutPlan/config.ts:9` (says practical nested plan, not optimum), `roofPipeline.ts:1258-1275` (refuses to compute from dirty faces), `markOffcutFallback`, Check blockers.
   Why: it admits it is not optimal and refuses to guess. Keep that. It is rarer than it sounds.

---

## 3. What should break and be remade from scratch

Five things are wrong at the root: the data model, the runtime, the engine ownership, or the screen's information model. Patching any of them leaves the same defect with a nicer coat of paint. Each entry below says what is wrong at the root, why a patch will not get there, what the rebuilt version is, and what it costs.

### 3.1 The deployed server for `/api/*`

**Root.** There are two runtimes. `server.ts` is a 2,777 line Express app. It holds `/api/ai/*`, LINZ ingest and visual verify, admin, MCP, numbering, `/api/client-quotes/*`, `/api/client-variations/*`, and `/api/dashboard/*`. Vercel only receives the five files under `api/`: `google/geocode.ts`, `linz/geocode.ts`, `linz/outlines.ts`, `linz/status.ts`, `linz/tiles/[z]/[x]/[y].ts`. `vercel.json` contains only `{"git": {"deploymentEnabled": false}}`. It has no rewrites, functions or build command. `server.ts` is never invoked by a Vercel build. So every route except those five returns 404 on the live site. That explains the reported live 404 on `/api/client-quotes/sync` (`server.ts:2439`). Every client call in `src/lib` matches a registered route in `server.ts`. There is no route name bug. The whole server is missing from the deploy.

Two more faults sit next to it. `numberingStore.ts`, `quoteStore.ts` and `variationStore.ts` fall back to JSON files in `.data/` when `SUPABASE_SERVICE_ROLE_KEY` is absent. On a serverless host those files do not persist, so numbers could repeat and links vanish. The rate limiter is an in-memory `Map` (`server.ts:2392-2406`) that resets per cold start. And `/api/ai/*` and LINZ ingest routes have no auth check.

**Why patching fails.** No route rename, no client change, and no design phase puts `server.ts` into the deployed artifact. A rewrite in `vercel.json` alone still has no handler that runs the Express app. The answer is to make each route family deployable as a function, then remove the local fallbacks.

**Rebuilt version.** The right pattern already exists: `src/server/intakeApi.ts` exports shared handlers, and both `server.ts` and the `api/linz/*` functions call them. Do the same for every family: quote store, variation store, numbering, dashboard, admin, MCP, AI. Each family becomes one handler module. Each gets a thin `api/<family>/index.ts` or `api/<family>/[...path].ts` function, and `server.ts` keeps calling the same handler in dev. Add `vercel.json` rewrites or function config so the paths resolve. In production, require the Supabase service key and fail closed, never write `.data/`. Move the rate limit to a table or the edge. Put auth on `/api/ai/*` and ingest, or remove the AI routes from the public app.

**Cost.** L, about 5 to 8 days. **Risk.** Medium-high. It touches quote links, numbering, and the portal.

### 3.2 The job ledger: the project blob and device-only masters

**Root.** The data model has one `projects.metadata jsonb` column (`supabase/migrations/001`) that holds the roof model (`roofPlanModel`), full quote lines, cut pack, invoices, variations, purchase orders, sales orders, schedule, photos, costing, and time. `projectToMetadata` in `projectsRepository.ts:86-102` strips only 14 keys. Full quotes also live only in `localStorage` as `archtech_quotes` (`App.tsx:198`). `quotes_meta` stores only number, status, version, total and summary facts. The `purchase_orders` (013) and `sales_orders` (015) tables exist and no code reads or writes them. There is no roof model revision field anywhere in `projects` or the model. Any two devices that save different parts of a job overwrite each other, because the update writes the whole `metadata` value.

**Why patching fails.** An order, cut pack or quote cannot prove which model revision it came from when there is no revision number and no row. Adding fields to the same blob keeps the lost updates. This is the gap behind "trust on the surface".

**Rebuilt version.** Do not normalise the whole job at once. Split out the four records money and trust depend on, in this order:

1. `roof_model_revisions`: immutable rows with `project_id`, `rev`, model hash, author, time. Every layout, order, quote and cut pack points to a `rev`.
2. `order_snapshots`: source `rev`, sheet and flashing lines, supplier and branch, totals, status, author, time. One row per issued order. `orderWriter` writes it.
3. `quote_masters`: quote header and line items on the server, with the existing version chain. The device keeps a cache only.
4. Cost ledger, POs and SOs onto the tables that already exist (`013`, `015`), instead of inside `metadata`.

Leave schedule, photos, UI preferences and other light data in `metadata` for now. Old jobs stay readable: if no revision exists, show "source revision unknown" and do not claim one.

**Cost.** L, about 6 to 10 days in stages. **Risk.** High. It changes read and write paths across quotes, orders, costing and the dashboard. Do it behind a flag and migrate one record type at a time.

### 3.3 The second roof model: `longRunFacets`, `RoofMapOffcutVisualizer`, `lib/offcutEngine.ts`

**Root.** The app has two answers for the same roof. One is `roofPlanModel` (planes, layout, `offcutPlan`) built by `exactRoofingEngine` and `offcutPlan`. The other is `roofMapFacets` and `longRunFacets`, built for the long-run screens. In `OnsiteJobHub.tsx:265-325`, `longRunFacets` is seeded from `localStorage` key `archtech_lr_facets_<project>`, or, when nothing is saved, from `generateInitialLongRunData(project)`. That function (`src/utils/longRunRoofEngine.ts:16-80`) invents a four-facet hip and valley roof with sheet ids `sh-g-01` and so on. The Commercials tab renders `LongRunSheetOrder`, `LongRunFlashingOrder` and `CutPack` from those facets. The Files tab renders `RoofMapOffcutVisualizer`, which wraps the full `ExactRoofingHub`. A second engine, `src/lib/offcutEngine.ts` (404 lines, metres, its own defaults, no kerf, no stock lengths), runs in its own worker through `useOffcutPlanner` for `OffcutPlannerHub`. `RoofMapOffcutVisualizer.tsx:104-116` invents a project called "14 Karaka Street, Auckland" when none is passed.

**Why patching fails.** Adding "if empty, show an empty state" hides the fake seed but leaves two order systems, two cut packs, and two engines that can disagree. The Site Cut pack will still not match the office Order. Removing only the demo text still leaves `lib/offcutEngine.ts` with different rules.

**Rebuilt version.** Delete the second model and the second engine. Site Commercials and Files read the order snapshot, `CutPack`, and plan files from the one job record. Keep long-run as a profile rule inside `offcutPlan` (`symmetric`, `backLayAllowed`, stock lengths), not as a separate app. Delete `longRunRoofEngine.ts`'s synthetic path, `offcutEngine.ts`, `OffcutPlannerHub.tsx`, `LongRunCutLists.tsx`, `ApexMapSectionLayout.tsx`, `CadAerialRoofPlan.tsx`, `SectionCutListDrawer.tsx`, and `RoofMapOffcutVisualizer.tsx` from Site. If a real roof model exists, use it. If not, say "No roof model saved yet" with one "Open Measure" action.

**Cost.** M, 3 to 4 days. **Risk.** Low-medium. It removes code, which is safer than adding it. Check the one place `CutPack` is used (`OnsiteJobHub.tsx`, Commercials) and move it into Order.

### 3.4 The roof lay screen and the lay promise

**Root.** Two faults together: a screen pattern and an engine rule that was never built.

The screen. `src/components/exactroofing/OffcutLayoutVisualizer.tsx` is 3,188 lines. It is still a dark studio: `text-white`, `bg-[#101726]`, `rounded-3xl`, 11.5 px text, a dark cut-list drawer with a green Export button. Its "Roofing Layout Settings" modal (`~2995-3085`) edits local state: `coverWidthMm` defaults to 762, plus `maxBlankLengthM`, `symmetricProfile`, `eaveOverhangMm`. Its apply button calls `onRegenerateLayout?.()` with no arguments. The engine never receives those values. The light shared `OffcutPlanPanel` only appears at the very bottom of the same screen. So the owner has two roof lay experiences: the dark one he sees first, which controls nothing, and the light one underneath, which shows the real plan.

The engine. `buildRoofOffcutLayout` (`offcutPlan/roofAdapter.ts:226-251`) sets `installOrder` as face sequence, then column index in the face's lay direction. It does not look at piece length. On a face, column 0 is the entry hip taper. A run of the adapter on the Matakana-like test roof with the saved 2A override starts on 2A and opens sheets 1 to 6 for hip pieces of 875, 1700, 2524, 3349, 4174 and 4999 mm. The first full body sheet is sheet 7. The owner's sentence in `MATAKANA_SITE_OVERRIDE` (`initialData.ts:18-23`) says "You always want to start with a full sheet ... starting square". The 2A start is real and persists. It is a constant attached to `proj-1`, not a result of the Matakana roof geometry. The default with no override is the longest eave face (`findLongestFacePlane`, `exactRoofingEngine.ts:4950`).

The hidden fixing rule is also text only. `roofAdapter.ts:566` sets `startAtFirstSheet: layRule === 'hidden_fixing'` and `backLayAllowed: layRule === 'long_run'`. `validateLayAttempt` (`offcutPlan/config.ts:189`) returns a warning. No screen passes `layAttempt`. One code comment in the engine admits the two lay modes are not applied.

**Why patching fails.** Restyling this file leaves a settings modal that does nothing, a second cut list, and a label that claims a rule the packer does not follow. The screen owns state the engine cannot see. The fix is a new screen contract and a packer that orders by sheet, not by column.

**Rebuilt version.** One light Roof lay screen, opened at `layout_results` from the job shell and from the rail:

- Header facts: start face, the reason, the access side, the start style (full sheet mid-face, or at a hip corner), and an override control that writes `scheduleOverride` with a reason.
- Install sequence: numbered steps in the order sheets are actually opened and fixed. The first step on the start face is a full-length sheet and says so. Hip chain carries show "2A hip offcut to 1D opposite hip" next to the step that uses them.
- Blocks: mother-colour sections from `offcutSections.ts` and `OffcutPlanPanel`, with next-face, same-day, spare and scrap counts, and scrap reported as length and area, not sliver count.
- Per-face cut list from the same `offcutPlan`. One list, not a drawer plus a table.
- Settings: read and write the company offcut config and the profile rule (cover width, max transport length, stock lengths, kerf, lay rule). No local copy in the screen.

Engine side: `installOrder` starts at the longest full-length column on the start face and lays away from it. For `hidden_fixing`, it lays from one end only, and the start end is the one that lets the first sheet be full. For `long_run` with a symmetric profile, it may back-lay both ways from the full sheet. The choice of start style is the owner's call (question 1). The old cut drawer and the local settings modal are deleted.

**Cost.** M-L, 4 to 6 days with tests. **Risk.** Medium. The offcut plan shapes and golden counts will change. Re-baseline them with the owner looking at 88 Matakana.

### 3.5 One layout engine, one owner for the sheet facts

**Root.** `generateCuttingLayout` in `exactRoofingEngine.ts` (about `5050-6945`, roughly 1,895 lines) slices faces, sets sheet lengths, and packs. Then `roofAdapter.ts` throws that packing away and re-packs the same pieces in `offcutPlan`. So two packers decide different things about one roof. Around them, sheet facts are copied constants:

- `SheetSpec { coverWidth: 0.762, maxLength: 6.0, endLap: 0.15, overhang: 0.05 }` is written out again in `ExactRoofingHub.tsx:707-712`, `QuoteBuilder.tsx:1774` and `recomputeGeometry.ts:84`.
- Kerf is 3 mm in `offcutPlan/config.ts:31`, 0.02 m linear and 0.015 m diagonal in the old layout (`exactRoofingEngine.ts:5540, 5947`), and forced to 0 for walls (`wallSheetLayout.ts:297`).
- `endLap` is in `SheetSpec` and is used in no length calculation.
- `maxLength` is fixed at 6.0 m. Neither the owner nor the transport can set it per profile.
- `stockLengthsMm` defaults to `[]` for every roof profile (`config.ts:35-42`). No real supplier stock length exists anywhere in `src/data`.

**Why patching fails.** Every new rule (stock lengths, lap, kerf per machine, transport max) lands in four to six constants across four files, and the tests only prove one path. The engine that the owner calls world class cannot then be trusted on a different profile.

**Rebuilt version.** Make the sheet facts data, owned once, per profile and machine: cover width, max length and transport limit, stock lengths, kerf, end lap, overhang, symmetric, lay rule. Edit them in one settings page and store them on the profile rule. `generateCuttingLayout` outputs pieces and section summaries only. `offcutPlan` owns all sheet assignment, including splitting a run that exceeds max length with a lap at the right place. Delete the old linear kerf constants and the duplicate `SheetSpec` literals.

**Cost.** M-L, 4 to 6 days. **Risk.** Medium. It changes the path that feeds order quantities. Keep the `roofPipeline` guard (never order more sheets than the previous layout) while the new path settles.

---
## 4. What should be improved, changed or corrected, not rebuilt

These are specific defects with a specific fix. The last column is the smallest change that gets the win. **Effort:** S is under a day, M is a few days, L is a week or more. **Grab now** marks work that is easy and high impact.

| # | Defect and where | Fix | Smallest change | Effort | Grab now |
|---|---|---|---|---|---|
| 1 | **Runs over max length are clipped, not split.** `exactRoofingEngine.ts:5393-5427` uses `Math.min(rawLongLen, maxLen)`. `endLap` is never added. A 7.5 m rafter becomes one 6.0 m piece. | Split the run at max length with a 150 mm lap, and show the lap position on the cut list. Keep one continuous body piece when it fits. | Add lap and split in the one length function after 3.5, plus a test for a 7.5 m run. | S-M | No |
| 2 | **Rake pieces are silently turned into rectangles.** `offcutPlan/roofAdapter.ts:62-90` falls back to `rectPiece` when the clipped polygon differs from the cut-list length by more than 60 mm or 6 percent. The cut list and the nest can then disagree. | Keep the real polygon. If it cannot fit the need, raise a Check blocker with the face and column. | Remove the silent fallback and add a plain blocker. | S | **Yes** |
| 3 | **Two flashing stick models disagree.** Line suggestions use `computeFlashingPieceBreakdown` (`exactRoofingEngine.ts:7571-7607`, hard-coded 4.0 m for ridge and hip, 0.15 m lap). Real assignments use `computeRuleStickPlan` (`flashingRules.ts:445-505`, preferred 2400, max 3000). | One owner: `flashingRules` for both the line suggestion and the assignment. | Delete the hard-coded breakdown and call the rule plan. | S | **Yes** |
| 4 | **Unequal-pitch hips and valleys are wrong.** `generateSkeletonLines` (`exactRoofingEngine.ts:1986-3010`) gives every eave edge the same wavefront speed, so hips and valleys are plan angle bisectors. Pitch is not used to build them. | Short term: block or warn when two adjoining planes differ in pitch. Long term: intersect plane equations for the true 3D valley and hip line. | Add the pitch-mismatch blocker now. | S now, L later | **Yes** (warn) |
| 5 | **Skewed sheet runs drop rise, and elevation has a silent fallback.** `computeDevelopedGeometry` (`4085-4100`) drops the rise from the `u` term when `sheetRunEdgeId` is not the eave. `getPointElevationFromPlanes` (`7447-7475`) averages nearby plane heights and falls back to z = 2.7. | Use the full 3D slope vector for developed length. Return "unknown" instead of 2.7, and make it a blocker. | Fix the vector and remove the fallback. | M | No |
| 6 | **No real stock lengths per roof profile.** `offcutPlan/config.ts:35-42` has `stockLengthsMm: []` for every profile. Sheets are formed to cut length rounded to 10 mm. | Fill real stock lengths and coil lengths per profile, from the owner's suppliers. The editor already exists (`OffcutProfileRule`). | Data entry, plus one supplier column. No engine work. | S (data) | **Yes** |
| 7 | **Walls use a different engine than the roof.** `wallSheetLayout.ts:297` forces `kerfMm: 0` and `symmetric: false`, and calls `planOffcuts` in a separate pool. `orderWriter.ts` groups wall lines by cladding code, not roof order. Line 360-368 recounts sheet order by hand, which can diverge from the engine. | First use the company kerf. Then one pool so roof offcuts can serve walls. Then place wall sheets in the roof install order. | Set kerf from config, and make the order recount read engine sheets. | S, then M | **Yes** |
| 8 | **Waste counts spares as waste, and the area line double counts.** `roofAdapter.ts:477` computes `(orderedArea - roofArea) / orderedArea`, so spare pieces that are kept are called waste. `exactRoofingBomBridge.ts:778` adds `wastePercent` to roof area for the area line while the sheet order already comes from parent sheets. | Report planned reuse, spare, and scrap separately. Make the area line read the sheet order. | Change the two calculations and the labels. No new model. | S-M | **Yes** |
| 9 | **Keep and scrap has no handling test.** Default keep is 300 mm in both width and length (`engine.ts:452-457`). On the Matakana fixture this keeps 9 spares, keeps 7 pieces from 2A to the last face 3B, and counts 27 scrap pieces, 9 of them 10 mm or less. | Apply the rules already ranked in `ROOF_LAY_LOGISTICS.md` section 6: keep only for a near partner, add access side and start reason, separate spare from plan saving, report scrap length and area, prefer 3 to 4 sheet lengths. | Implement ranked items 1, 3, 4, 5 from that study inside the rebuild in 3.4. | M | No |
| 10 | **Hidden fixing is advisory.** `config.ts:189` returns a warning only. The UI never sends `layAttempt`. | Make the start end a hard rule for `hidden_fixing` profiles. Pass the chosen start style from the screen. | Part of 3.4. The rule is small; the screen is the work. | S inside 3.4 | No |
| 11 | **No flat coil or flat sheet model for flashings.** `OFFCUT_FLASHING_NOTICE` (`offcutPlan/config.ts:9-10`) says to use flat coil, but flat coil exists only as a price formula (`pricingMatrix.ts:373-374, 416`). Nothing tracks coil width, slit, remaining metres, or flat offcut reuse. | Add a flat stock item: coil or sheet width, slit width, remaining length, which flashing it serves. Let valley tray, barge and caps consume it and keep offcuts. | Add the type and stock fields first; wire to valley and barge quantities. | M | No |
| 12 | **The offcut chain only carries hips.** `offcutPlan/engine.ts:629-650` pairs exit and entry hips. `arePlanesAdjacentAtHip` (`exactRoofingEngine.ts:4867-4911`) treats any shared non-eave edge as a hip, including a valley or ridge. Ridge and barge offcuts get no carry. | Carry by line role: hip, valley, ridge, barge. Only pair when a real partner piece exists. | Extend the chain key with the line role and add one valley test. | M | No |
| 13 | **Dormers and pitch breaks are appended at the end of the sequence.** `exactRoofingEngine.ts:5113-5125` adds `extraPlanes` after the main planes. | Insert a dormer where its junction is roofed, or label the step clearly as a separate section with its own start. | Label first; insert later. | S then M | **Yes** (label) |
| 14 | **Pricing silently falls back to the device copy.** `pricingCatalogueStore.ts:115-120` returns `source: 'local'` with an error when `pricing_catalogue` is missing (migration 005 not applied). `App.tsx:966-974` ignores `res.error`. | Show a blocking banner in Price Book and Quote. Stop saving prices from a device copy while the shared copy is missing. | Check `res.error`, show the banner. | S | **Yes** |
| 15 | **Demo and invented data reach real screens.** `proj-wall-demo` is re-injected every load (`App.tsx:175-184`). `RoofMapOffcutVisualizer.tsx:104-116` invents "14 Karaka Street". `aiRoofAnalyzer.ts:55-68` returns canned claims. `EmailAutomations.tsx:102` writes `delivered`. | Delete or gate each one. Label test email as test. | Delete the fake fallbacks; a real empty state instead. | S | **Yes** |
| 16 | **Offline queue risks data loss silently.** `offlineQueue.ts` stores the full project, including costs, in `localStorage`. A quota error is swallowed (`App.tsx:249`). Failed items have no retry cap. | Show a visible unsaved warning. Store queue items in IndexedDB or metadata only. Cap and surface failures. | Show the error first. | S then M | **Yes** (show error) |
| 17 | **One first-load bundle.** `vite.config.ts` has no `manualChunks` and no build section. `App.tsx` has 63 static imports and zero `React.lazy`. `three`, `pdfjs-dist`, `QuoteBuilder` (5,491 lines), `FlashingDesigner` (3,069 lines), `ExactRoofingHub`, `OnsiteJobHub`, `PricingCatalogueManager` all load before field use. The PWA precaches up to 16 MB. | Lazy load by route and job stage. Split vendor chunks for three, pdf, quote, measure. | Add `manualChunks` and `lazy` on the heavy stage screens. | S-M | **Yes** |
| 18 | **Broken light classes remain.** 34 matches of `text-white-2` or `hover:text-white` on light surfaces in `ExactRoofingCanvas.tsx`, plus 5 in `WallPlanWorkspace.tsx` and 6 in `SiteMeasureCheckView.tsx`. `text-white-2` is not a token. White text appears on white on hover. The contract test does not catch it. | Fix the classes and extend the design contract test to fail on undefined tokens. | Find and replace plus one test rule. | S | **Yes** |
| 19 | **Two of each home and old shell leftovers.** The old `Sidebar` slide-over still opens from Measure (`App.tsx:1486`). Measure has two homes (job stage and standalone tab). Quote has two. Field and Site have two. `LIBRARY_TABS` (`ToolRail.tsx:60-66`) omits `wall_profiles`. `SmartCommandPalette` still shows "Probe: Jobs List" and similar internal names and no shortcuts. | One entry per screen. Delete the old sidebar import. Fix the tab list. Rename palette rows and show shortcuts. | Remove the second entry points and rename. | S-M | **Yes** |
| 20 | **Quote surface is not converted.** Phase 5 is not merged. `QuoteBuilder` has stacked strips, a sticky GP band, "NZBC audit" as a headline, seven or more header actions, three Smart AI modals on the default surface, and a hard-coded NZBC / MagnaFlow / The Roofing Store letter template (`QuoteBuilder.tsx:168`). Duplicate Measure and Order links sit in `JobShell.tsx:566-590`. | One summary band (total, GST, GP dollars, GP percent, validity, version). Move NZBC into Check. Hide AI behind a flag. Boilerplate from company settings. | Presentation only. Do not touch pricing, versioning, accepted lock, or print. | M | No |
| 21 | **Site is four tabs and hides the studio.** `OnsiteJobHub.tsx:156-159` has Overview, QA, Commercials, Files. Files renders `RoofMapOffcutVisualizer`. Commercials stacks sheet order, flashing order, `CutPack` and the PO log. | Today, Records, Production and Money. Files holds files and plan markup only. | Part of 3.3; plus rename and move. | M | No |
| 22 | **Client portal finish.** Accept is still `hidden sm:inline-flex` (`ClientPortal.tsx:689`) with `h-9` targets at lines 641, 943, 950, 957. `buildClientProject` copies `source.invoices` and `portalMessages` without filtering (`clientQuotePayload.ts:54-60`), and cost hiding is a denylist. | Sticky 48 px Accept on phone. Replace the denylist with an explicit allowlist of client fields. | Allowlist plus the sticky bar. | S | **Yes** |
| 23 | **Half-built flows that look finished.** Lead follow-up is fixed at creation (`LeadPipeline.tsx:303`). Schedule events have no start or end time in `crm.ts`. Email rules simulate send. | Label honestly now: "Manual follow-up", "All day", "Test". | Text and state only. | S | **Yes** |

---
## 5. What is wrong in the core roofing logic itself

The standard is the owner's trade rules: how a roofer actually lays a roof, minimises double handling, and gets it right on site. **OK** means the code does it and I would keep it. **BUG** means the code breaks a rule or its own model. **MISSING** means the model has no place for it yet.

### 5.1 Laying order

| Rule or question | What the code does | Verdict |
|---|---|---|
| Start face | Explicit override, then `isStartEdge`, then longest eave face (`findLongestFacePlane`), then area. Then a perimeter walk by nearest eave endpoint (`orderPlanesInInstallationSequence`, `exactRoofingEngine.ts:4966-5045`). | **OK** as a default with override. The saved reason is good. |
| 88 Matakana starts on 2A West | The 2A start comes from `MATAKANA_SITE_OVERRIDE` in `initialData.ts:18-23`, attached to `proj-1`. The test rebuilds it from a 14x10 rectangle, not the real roof. | **OK** as an owner override. Not proven from the roof. The plan should record it is an override, and it does. |
| Start with a full sheet, square | Install order is face sequence, then column index. Column 0 is the entry hip taper. On the test roof the first six sheets opened on 2A served hip pieces 875 to 4999 mm; the first full sheet was sheet 7. | **BUG.** The owner's rule is stored as a sentence and not enforced. |
| Default note after an override | The engine can still print "Start face (longest eave)" after an override chose another face. | **BUG.** Wording is false. Fix the note. |
| Access, weather, staging | Not inputs. The ring walk does not know where the lift, scaffold or pack is. | **MISSING.** Needs access side and start reason as inputs (ROOF_LAY rule 2 and 7). |
| Ring order | From the start face exit corner to the nearest next corner. Keeps one open edge. Pairs 2A first-hip offcuts with 3B, the last face (7 pieces on the fixture). | **Partly.** Simple and valid. It plans double handling. Offer matched-pair order (ROOF_LAY ranked item 7). |
| One direction per face | PR #60 fixed this. `layDir: 1` for every face (`exactRoofingEngine.ts:5188`). The old index parity is gone from the lay path. `underlapSide` is still assigned by `fallbackIdx % 2` at line 3731, which is arbitrary. | **Partly.** Direction is stable now. It is not checked against the profile lap side or the safe working side. |
| Hidden fixing from one end | `startAtFirstSheet` and `backLayAllowed` are flags. `validateLayAttempt` returns a warning. No screen passes `layAttempt`. | **BUG** relative to the owner's rule. The packer ignores it. |
| Asymmetric sheets not turned | 180 turn only when the profile rule says symmetric (`engine.ts:961-1042`). | **OK.** Keep it. Never weaken it. |
| Dormers and pitch breaks | Added after the main planes (`5113-5125`). | **BUG.** A dormer is roofed last regardless of where it sits. |

### 5.2 Offcut reuse

| Rule or question | What the code does | Verdict |
|---|---|---|
| Mother colour blocks | `offcutSections.ts` groups by mother face and sheet, gives one colour per mother, `OffcutPlanPanel` shows mother, moved and spare blocks in roof order. | **OK.** This is the clearest part of the product. |
| Match rules | Same material, gauge and profile. Width, rib edges, polygon containment. | **OK.** Trade-shaped and tested. |
| Hip chain | Exit hip of a face pre-paired with entry hip of the next face, piece reserved while its partner can still use it. | **OK** for hips. **BUG** that `arePlanesAdjacentAtHip` treats a valley or ridge as a hip, and valleys, ridges and barges get no carry at all. |
| 300 mm minimum keep | `minKeepMm: 300` on both length and width, smaller goes to scrap with a reason. | **OK** as a floor. It has no handling test. 9 spares kept on the fixture. |
| Keep for next face or same day | `keepDecision` is `next_face` if used on the next face in the chain, `same_day` for any later use, `spare` if unused, `scrap` otherwise. Stored with reason and `heldAt`. | **OK** as a label. **MISSING** as a real rule: there is no calendar day, no site inventory, no record that a spare was used or left behind. The plan is recomputed from scratch on every run. |
| Spares shown | `spareCount` and `sparePieces` in the panel. | **OK.** Keep spares visible. Do not count them as savings. |
| Offcut history across jobs | None. | **MISSING.** Not needed for world class on day one. |

### 5.3 Waste and spares

| Item | What the code does | Verdict |
|---|---|---|
| Per-sheet area balance | `used + kept + scrap + kerf = ordered`, asserted in tests. | **OK.** |
| Waste percent | `(orderedArea - roofArea) / orderedArea` (`roofAdapter.ts:477`). Spares kept for later are inside the waste number. | **BUG** in meaning. It reports kept reusable steel as waste. |
| BOM area line | Adds `wastePercent` to roof area (`exactRoofingBomBridge.ts:778`) while sheet order comes from parent sheets. The two "ordered" views can disagree. | **BUG.** Make the area line read the sheet order. |
| Scrap reporting | Counts 27 scrap pieces, 9 of them 10 mm or less. | **Weak.** Report scrap length and area per sheet, not slivers. |
| Spares as saving | Spares are shown but there is no handling cost or wait limit. | **MISSING.** Apply the ROOF_LAY keep rule. |
| Sheet length count | Adapter tries three strategies and picks fewest sheets, then least bought length, then fewest lengths. Matakana fixture still has 7 lengths on 38 sheets. | **Partly.** The scoring order is right. Practical mode should win when the steel saving is small. |

### 5.4 Cut lengths, kerf, stock lengths

| Item | What the code does | Verdict |
|---|---|---|
| Per-column cut length | Envelope maximum `rawLongLen` plus overhang on eave columns, rounded to 1 mm then up to 10 mm (`exactRoofingEngine.ts:5323-5362`, `5534-5538`). | **OK** for rake pieces. |
| Runs over 6.0 m | Clipped at `maxLen`, no end lap (`5393-5427`). A 7.5 m run produces one 6.0 m piece. `endLap` in `SheetSpec` is unused. | **BUG.** Serious correctness fault on any long rafter. |
| `orderedSheetLengthM` override | Rescales every piece by one ratio (`5389-5427`). | **OK** as a tool, but it hides the clip fault above. |
| Kerf | 3 mm default per profile rule, editable 0 to 30 in company settings. Old layout has 0.02 m and 0.015 m constants. Walls force 0. | **BUG** in consistency. One value, one owner, per profile or machine. |
| Stock lengths, roof | All empty. Every roof sheet is formed to cut length. | **MISSING.** Needs real supplier data. |
| Stock lengths, wall | Present, default 4800 mm when the profile has none (`wallSheetLayout.ts:150, 292`). | **Partly.** The model exists. The default is a guess. |
| Max sheet length | Fixed 6.0 m in three screen files. | **MISSING** as a setting. It should be per profile and transport. |
| Silent rectangle fallback | Rake polygon replaced by a rectangle when it is off by more than 60 mm or 6 percent (`roofAdapter.ts:62-90`). | **BUG.** The cut list and nest can disagree. |

### 5.5 Flashings

| Item | What the code does | Verdict |
|---|---|---|
| Profiles, folds, blanks | Bend allowance, K factor, blank width, girth, manufacturability in `sheetMetalGeometry.ts`. | **OK.** Real engineering. Keep. |
| Lines and quantities | `AssignableRoofLine` has plan length, true slope length, lap allowance, recommended piece length and quantity. | **OK.** |
| Stick split | Line suggestion uses hard-coded 4.0 m and 0.15 m lap (`exactRoofingEngine.ts:7571-7607`). Assignment uses `flashingRules.ts:445-505` with 2400 / 3000 mm. | **BUG.** The list and the order can disagree. One owner. |
| Flat coil and flat sheet | Not modelled. Flat coil is a price formula only. Valley tray, barge and ridge cap have no stock item, no coil width, no remaining metres, no reuse. | **MISSING.** This is the owner's known gap. |
| Library storage | `exactRoofingFlashingBridge.ts:16-45` is localStorage first. | **Weak.** Flashing library should be company data on the server like price book. |
| Manufacturer drawings | The designer draws from profile parameters. `ArchitecturalSvgDiagram` exists. | **Partly.** Needs authentic manufacturer details and a licence answer (question 9). |

### 5.6 Valleys, ridges and gables

All ten edge kinds exist in the catalog (`PlanEdge`), in the skeleton, in `getAssignableRoofLines` (`7609-7890`) and in flashing assignment. So the owner's note "outside the hip chain" is true but narrower than it sounds.

| Item | What the code does | Verdict |
|---|---|---|
| Lines exist for valley, ridge, barge and gable | Yes, for flashing assignment. | **OK.** |
| True geometry on unequal pitch | The straight skeleton is plan-only. Hips and valleys are plan angle bisectors. | **BUG** on any roof where adjoining planes differ in pitch. Block or warn now. |
| Offcut carry | Only hip exit to hip entry. Valley, ridge and barge carry none. | **MISSING.** |
| Valley trays and barge as flat stock | No flat coil model. | **MISSING.** |
| Ridge and hip caps staged last | Staging is not modelled at all. Flashing list has quantities only. | **MISSING.** One text line per face is enough at first. |
| Section sequence across valleys | The face walk does not divide the roof at valleys into sections. | **MISSING.** Needed before Apex can claim complex roofs. |

### 5.7 Wall sheets in roof order

Walls do not share anything with the roof plan today. `wallTakeoff.ts` and `wallSheetLayout.ts` build needs per facet, group by profile and cloth width, and call `planOffcuts` per group. They force `kerfMm: 0` and `symmetric: false`, ignore roof install order, and cannot share roof offcuts, although the header of `offcutPlan/engine.ts` says one pool serves roof, walls and flat stock. `orderWriter.ts` groups wall lines by cladding code. `wallSheetLayout.ts:360-368` rebuilds the face sheet order with its own `choices.find` call. That matches today only because stock lookahead is off when stock lengths are set. It is a latent mismatch. **Verdict: BUG for kerf and recount, MISSING for one pool and roof-order sequencing.**

### 5.8 The tally

**Correctness bugs, fix in place:**

1. Runs over max length are clipped and no end lap is added.
2. Rake pieces are silently replaced by rectangles.
3. Two flashing stick models disagree.
4. Unequal-pitch hips and valleys are plan bisectors.
5. Skewed sheet run drops rise, and elevation falls back to z = 2.7.
6. Kerf is 0 for walls and duplicated in constants.
7. Waste counts kept spares as waste, and the BOM area line adds waste twice.
8. Full-sheet-first is not implemented, and the "longest eave" note can be false.
9. Hidden fixing is advisory only.
10. Wall sheet order is recounted by hand and can diverge.
11. The offcut chain treats valleys and ridges as hips.
12. Dormers and pitch breaks are appended last.

**Missing models, build:**

1. Real supplier stock lengths and coil lengths per profile.
2. Kerf per profile or machine, and max transport length as a setting.
3. Flat coil and flat sheet stock with reuse.
4. One pool and roof-order sequencing for wall sheets.
5. Section sequence across valleys and gables, with carry by line role.
6. A start style that lays a full sheet first and back-lays where the profile allows.
7. Stored offcut inventory across days (optional later).

**Sound, keep:** the polygon packer and fit rules, rib and lap matching, 180 turn only for symmetric profiles, hip pairing, area balance, keep decision labels, mother-colour sections, fold maths, true-slope line facts, the worker split, the guarded fallback.

---
## 6. What world class looks like on the actual screens

Short before and after for each screen the owner named. Before is what the code does today at `f409fba`. After is the target that fits the owner's standard: sleek, light, one shell, dark only in the 3D view, cockpit inside and RC car outside.

### Dashboard (Business)

- **Before.** Two homes. `OpsField` on the phone as a next-move list. `BusinessDashboard` on desktop, 1,290 lines, reading `/api/dashboard/home` and `/api/dashboard/quote-facts`, which 404 on the Vercel deploy. Card drill-down and GP trend bars exist. Quote-fact backfill exists. So the numbers are only live when the Express server runs, and the owner has to know which home is the truth.
- **After.** One Business home that loads from the deployed dashboard route. Four facts at most: quoted, won, work in progress, margin before invoice. Each fact names its money basis and its last update. Tapping a fact opens the work list behind it. Field stays the phone next-move home. No chart on the first screen.

### Measure

- **Before.** `ExactRoofingHub` has six tabs: plan, wall plan, 3D, layout results, flashing workshop, check. In job mode the switcher shows Plan, Aerial, Plan Triage, 3D, Check; Roof lay, Walls and Flashings are hidden in a Tools popover. `ExactRoofingCanvas.tsx` still has 34 broken light classes. Measure Check shows two blocker summaries on one screen (header at `SiteMeasureCheckView.tsx:165-211`, list at `230-257`).
- **After.** Plan canvas is the hero. One Check panel: one sentence, blockers with `Fix` links that jump to the face, edge, flashing or wall. Roof lay, Walls and Flashings are one tap in the job stage bar, not buried in a popover. No undefined class. Check walls stays the calm read-only proof view.

### Roof lay

- **Before.** `OffcutLayoutVisualizer`: dark canvas studio, own settings modal that edits local state and calls `onRegenerateLayout()` with no arguments, a second cut drawer, the light `OffcutPlanPanel` at the bottom. Install order starts at the tapered hip column, so the "start with a full sheet" reason on 2A is not what the sheet list does. Mother-colour blocks, keep decisions and spares already work in `offcutSections.ts` and `OffcutPlanPanel`.
- **After.** One light install screen. Start face, reason and access side at the top. Numbered install steps with the first full sheet marked. Mother-colour blocks in roof order, with next-face, same-day, spare and scrap counts, and scrap by length and area. One per-face cut list. One settings source, the company offcut config and the profile rule. Read-only with the revision stamp once an order is issued. No dark frame, no second list, no fake settings.

### Order and cut pack

- **Before.** `TakeoffOrderStage` is strong: source stamp, `CheckSummary`, one Export menu, one cobalt "Ready to send", one empty state, light. It has no Cut pack; only the sheet schedule table and a compact `OffcutPlanPanel` at line 1046. The `CutPack` component exists but is used only in Site Commercials (`OnsiteJobHub.tsx:1191-1243`), which falls back to `generateInitialLongRunData` when no facets are saved. So the office order and the site cut pack can come from two different roofs.
- **After.** One Order screen. Facts from the current model revision: net area, sheet count, ordered length, waste, spares. One blocker summary. One Export menu. One primary. The Cut pack sits in Order and prints the same numbers. Site Commercials opens the same order snapshot and cut pack, read-only, with the same revision stamp. If no model exists, one "Open Measure" action.

### Quote

- **Before.** `QuoteBuilder` is 5,491 lines. One job bar is duplicated by quote strips and an overlapping sticky GP band. "NZBC audit" is a clickable headline. Seven or more header actions. Three Smart AI modals on the default surface. Hard-coded NZBC, MagnaFlow and The Roofing Store wording in the letter template. Measure and Order links repeat in `JobShell.tsx:566-590`. Pricing, versioning, accepted lock and print are sound.
- **After.** One summary band: total, GST, GP dollars, GP percent, validity, version. Scope and line items collapsed, AUTO marks shown with undo. One Issue or Send primary with link status beside it. NZBC moved into Check. AI behind a flag, never in the default flow. Company wording from Business Details. Print and PDF unchanged. Accepting a quote opens one job card with the accepted scope.

### Client portal

- **Before.** Mostly converted: light layout, phone sticky primary bar, live portal stage. Accept is still `hidden sm:inline-flex` at line 689 with 36 px targets, so the most important action is the smallest and can be missing on some phone widths. The client payload is built by removing a denylist of cost keys and copies invoices and portal messages unfiltered. Accept writes signer, time and IP on the server, but on the Vercel deploy that route does not exist.
- **After.** The same layout with one 48 px sticky Accept on phone. The client payload is an explicit allowlist: scope, totals, milestones, documents, photos, 3D view. No internal field reaches a client by default. The accept route runs in the deployed server. Variations appear in the portal only after a signed client approval, with the total and milestones updated.

### Field and site

- **Before.** Field (`OpsField`) is the best screen in the app: ranked next moves, reason and action match, Snooze with Undo. `OnsiteJobHub` at `/site` and `/field` is the weakest: four tabs, nested cards, the full `ExactRoofingHub` dressed as "Files", four tools stacked in Commercials, and synthetic long-run data when no facets are saved.
- **After.** Field stays as it is. Site becomes three sections: Today (next action, Today's Plan, one capture bar), Records (QA, logs, snags, photos, files and markup), Production and Money (one order snapshot, cut pack, flashings, variations, cost, POs). No studio inside Files. No invented roof. Night work and gloves: 44 px targets, one save per form.

---

## 7. First, next, not yet, and the ranked table

### The one thing to do first

**Make the API deploy.** Until `server.ts` route families run as Vercel functions, the live product has no client quote links, no portal sync, no portal accept, no variations, no serialised numbering, no dashboard facts, no admin, no MCP. That is most of what makes Apex a trusted business system rather than a take-off tool. No design phase and no engine fix changes that. Use the `intakeApi` handler pattern that already works.

### The one thing to do next

**Make the lay order true, and show it on the rebuilt light Roof lay screen.** Implement full-sheet-first and real hidden-fixing direction in the packer, wire the screen settings to the company and profile config, and delete the second cut list. This is the owner's central trade claim. It is also the thing a roofer sees first when he checks whether Apex knows how he lays a roof.

### What to deliberately not do yet

- **Do not restyle the remaining screens (design Phases 4 to 8) before the server is live and the lay order is true.** A polished screen over a false rule or a missing server only makes the gap harder to see. Exceptions: the small trust fixes in section 4 marked **Yes**.
- **Do not add AI features.** Remove the canned analyzer and the AI modals from the default surface first.
- **Do not build email or SMS send, tax invoices, payment links, accounting links, or a merchant supplier order.** They are real gaps for later. They are not what blocks world class on the roof work.
- **Do not build one contact CRM record yet.** Useful, ranked lower, and it needs Phase 7 first.
- **Do not normalise the whole `metadata` blob in one migration.** Split the four records in 3.2 only.
- **Do not add new roof types or promise unequal-pitch, dormer or parapet roofs before the geometry is right.** Warn now, build later.
- **Do not optimise the offcut packer further for steel savings.** First make the plan follow the trade rules and stop double handling. The engine already says it is not optimal.

### The ranked table

Impact and risk are judged for a roofing business using Apex daily. **Grab now** marks work that is easy and high impact.

| Rank | Work | Impact | Cost | Risk | Grab now |
|---|---|---|---|---|---|
| 1 | Deploy the API: move every route family to shared handlers plus Vercel functions, fail closed without Supabase | High | L | Medium-high | No |
| 2 | Delete the synthetic long-run model and its screens; Site reads one order snapshot and `CutPack` (3.3) | High | M | Low-medium | **Yes** (deletions first) |
| 3 | Remove demo and fake data from real screens: wall demo, fake address, canned analyzer, delivered email, "Probe" names | High | S | Low | **Yes** |
| 4 | End lap and max-length split, and remove the silent rectangle fallback | High | S-M | Low | **Yes** |
| 5 | Fix broken light classes and extend the design contract test | Medium | S | Low | **Yes** |
| 6 | Bundle split and lazy routes for three, pdf, quote, measure, pricing | High | S-M | Low | **Yes** |
| 7 | Real stock lengths and coil lengths per profile (owner data) | High | S-M | Low | **Yes** (data) |
| 8 | Pricing catalogue fail-closed with a visible banner | Medium | S | Low | **Yes** |
| 9 | Client portal: 48 px sticky Accept and allowlist payload | Medium | S | Low | **Yes** |
| 10 | Report waste, reuse, spare and scrap separately; area line from sheet order | Medium | S-M | Low | **Yes** |
| 11 | Make the lay order true: full-sheet-first, hidden fixing from one end, real start reason | High | M | Medium | No |
| 12 | Rebuild Roof lay as one light install screen on the real config | High | M-L | Medium | No |
| 13 | Apply the ROOF_LAY keep/scrap, access and length-count rules inside 12 | High | M | Medium | No |
| 14 | One layout engine, one owner for sheet facts (3.5) | Medium-high | M-L | Medium | No |
| 15 | Split the job ledger: roof model revisions, order snapshots, quote master (3.2) | High | L | High | No |
| 16 | One flashing stick model; flat coil stock for valley, barge and caps | Medium | S then M | Low-medium | No |
| 17 | Wall kerf, shared pool, wall sheets in roof order | Medium | S then M | Low | **Yes** (kerf) |
| 18 | Unequal-pitch blocker, skewed run and elevation fallback fixes | Medium | M | Medium | No |
| 19 | Quote surface, Phase 5, presentation only | Medium | M | Medium | No |
| 20 | Site and Field Sheet rebuild, Phase 6 (after 2 and 12) | Medium | M-L | Medium | No |
| 21 | Library, Settings, Team and back office, Phase 7 | Medium | M | Low-medium | No |
| 22 | Put POs, SOs and cost lines on tables 013 and 015 | Medium | M | Medium | No |

If the owner wants visible wins this week, rows 3, 4, 5, 6, 8, 9 and 10 are all small and safe. Rows 1, 11 and 12 are the real world-class work and need real time.

---

## 8. Decisions that block the rebuild

These are things the code and the earlier studies cannot settle. The owner must answer them.

1. **Start style.** On the Matakana test roof, and in real practice, is the first laid sheet the longest full-length body sheet in the middle of the start face, with laying continuing to both hips? Or is it at a hip corner with laying across the face? The answer defines what "full sheet first" means in code. For 88 Matakana, was 2A chosen for access and weather, or because the old plan started there?
2. **Priority when they conflict.** Which comes first on a real site: the safe lift and access side, closing the roof before weather, or using an offcut on the next face? That sets the default start and order ranking.
3. **Stock lengths and kerf data.** Will the owner supply real stock or coil lengths per profile for the products he buys, and the kerf of his machines? Which suppliers and profiles come first? Without this, rows about stock lengths cannot be finished.
4. **Offcut rule.** The owner said keep for the next face or the same day, with 300 mm minimum. Does 300 mm hold for both length and width, or is the real floor higher for a piece worth carrying? Should a spare ever stay on the plan when it has no partner face, or should it always be shown as spare stock that is not a saving?
5. **Hosting.** Where should the server run now: Vercel functions, a long-running host, or another service? Who holds the keys and the domain? Is the owner willing to change from hand deploys to a deploy that includes the API, or must hand deploy stay?
6. **Price book truth.** Is migration 005 applied on the live Supabase? Who owns price updates? Is a device copy ever allowed to operate without the shared price book, or must the app block and say so?
7. **Old jobs.** Is it acceptable to move roof model revisions, orders, quote masters and cost out of `projects.metadata` in stages, on the live database, while old jobs keep reading as "revision unknown"? Or must every existing job read identically after each step?
8. **Roof types before launch.** Must unequal-pitch roofs, dormers, parapets and valley trays work before the next live release, or is a clear blocker and warning acceptable while they are built properly?
9. **Manufacturer drawings.** Which manufacturers' details should the flashing library carry, and does the owner have permission or a licence to embed them? Are vector redraws acceptable, or must they be the supplier's own drawings?
10. **What is a real job.** Is 88 Matakana a real job in Supabase, or a fixture? Should all demo and wall demo data be removed from the live app, and how should the owner's two real sample jobs be stored if he wants a reference job?
11. **Who reads the cut pack.** Does the crew read the cut pack on a phone on site, or does the office print it? This sets whether the rebuilt Roof lay screen is read-only on the roof or editable by the leading hand.
