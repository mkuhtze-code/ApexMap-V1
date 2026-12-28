# ApexMap — Dokkit Design Port Plan

**Status:** approved by the owner, 28 December 2026

**Apex baseline:** `main` at `422b46225440a7814a8c074790fa23be7fee6174`

**Dokkit reference:** `mkuhtze-code/task-manager` on `main` at `a32d6a0bd7cdeced8490f61cec1747220dddc950`

**Scope:** bring ApexMap's navigation, layout, CSS and shared controls up to Dokkit's standard, using Apex's approved Site Office Light v2 language ("Paper & Ink").

This plan does not change engines or trade output. It changes navigation, layout, CSS, components, labels, states and presentation only.

## 1. Owner goal

> "I want the same style of nav and feel and simplicity etc. different app, same feel."

Dokkit is the reference for navigation and feel. Apex keeps its own trade screens and words.

## 2. Settled design decisions

These decisions are closed. Do not reopen them in any phase.

1. The whole app is light. Dark graphite lives only inside the 3D viewport.
2. Deep cobalt `#0369A1` is the one action colour. Focus rings may use `#0284C7`, as already approved.
3. Phone opens on Field. The Apex tab order stays **Jobs, Field, Measure, Quote, More**.
4. Apex uses calm Capsule/Fergus spacing and records, with the Roofmap/Flashit feel.
5. The product target is "a Boeing 737 cockpit inside, an RC car on the surface".
6. Every element earns its place. Remove anything that does not help the user decide, act or trust.
7. No new colours outside the token layer.
8. Phone tap targets are at least 44px. The single phone primary action is 48px high.

## 3. Navigation and feel target

### 3.1 What Dokkit gives us

Dokkit's shell is one continuous navigation frame. It is not a stack of page bars.

Reference files in `mkuhtze-code/task-manager`:

- `app/shell.css`
- `app/tokens.css`
- `app/reset/base.css`
- `app/motion.css`
- `app/layout.tsx`
- `components/instrument/AppShell.tsx`
- `components/instrument/SystemDock.tsx`
- `components/DesktopSidebar.tsx`
- `components/AppChrome.tsx`
- `docs/INSTRUMENT_NAV_CONTRACT.md`

The shape to copy:

- **One navigation owner.** The shell owns navigation. Pages do not build their own rail, tabs or dock.
- **Desktop:** one full-height left sidebar. Brand and search sit at the top. Destinations scroll in the middle. Account and settings are pinned at the foot. The default rail is 248px and the collapsed rail is 68px. Nav items are at least 44px high, with 18px line icons in a 20px icon box.
- **Phone:** one fixed bottom dock. It has a hairline top border, paper background and safe-area padding. It reserves an action column outside the main tabs. It stays on detail pages; Dokkit's peer screens keep the dock visible.
- **Settings:** one shared settings entry point, owned by the shell. It sits in the same fixed place on every screen. Pages do not add their own settings buttons or duplicate menus.
- **Active state:** one clear selected item. The icon tone, label tone and indicator change together. There is a cost to the shape, so the active item is never colour-only.
- **Motion:** short, quiet and consistent. Navigation uses short opacity and colour changes, not page slides or bouncing icons. Reduced motion disables movement.
- **Other surfaces:** sheets, dialogs and pages do not add a second navigation system.

### 3.2 How Apex uses it

Apex copies Dokkit's shape, not its destinations or its colours.

- **Desktop:** one Apex rail owns navigation. It holds the Apex logo, search, active job, Apex destinations, and the fixed settings/account area at the foot. Keep the 248px / 68px shape and 44px rows. Do not keep a second global bar that repeats navigation.
- **Apex destinations stay Apex:** Field, Business, Jobs, Measure, Flashings, Quote, Order, Site, Library and Company as approved in `docs/apex-design-language.md`. The active route and tool get one clear mark.
- **Phone:** one fixed bottom tab bar with **Jobs, Field, Measure, Quote, More**. It follows Dokkit's dock placement, 76px minimum height, icon style, item spacing and safe-area handling. The rail shape is five equal tabs plus one fixed settings action. The five Apex tabs stay in their agreed order and words.
- **Settings on phone:** one gear control in the dock's fixed action slot on every signed-in staff screen. It is not repeated inside individual pages. More can still list Settings as a destination.
- **The phone nav never leaves:** it is fixed and visible inside every signed-in staff screen, including a job, Measure, Flashings, Order and Site. It does not scroll away. Sheets stop above the dock so the dock stays present. No staff page hides the nav. Signed-out auth and the client portal stay standalone by design and do not expose the staff nav.
- **No extra bars:** remove the extra Quote strip and any page-owned tool-tab row that repeats the navigator. One job header may carry the job, step and next action. It is not a second navigation.
- **Simplicity:** one primary action on each screen. Key facts come first. Deep controls sit one tap down in a sheet, panel or detail view. A page must not stack headers, filter bars, summary strips and tabs above its first useful content.
- **Feel:** copy Dokkit's calm spacing, button shapes, transition lengths and easing. Apex maps this to the approved motion scale: 120ms hover, 180ms panel, ease-out, no spring or bounce. Use one focus ring and one overlay shadow. Screen changes are quiet and do not slide the page.
- **Contrast and colour:** keep Apex's ink on paper. Do not import Dokkit's blue, dark mode or 18px/24px panel radii. Apex radii stay 4px chips, 6px controls, 8px cards, 12px panels and sheets.
- **Phase 3 carries the nav rebuild.** Phases 1 and 2 below only build proof and the token/CSS foundation. They do not change the current navigation.

## 4. Hard limits

Every phase must obey these limits.

- Do not change roof geometry, roof plane maths, offcut maths, pricing, quote versions, accepted locks, order guards or quote totals.
- Do not change PDFs, crew packs, supplier documents, print CSS or proposal/A4 layout.
- Do not change the data model, Supabase tables, migrations, API routes, server logic or numbering.
- Do not touch offcut mother-colour blocks or 3D Sheets shading.
- Do not deploy. The owner deploys Apex to Vercel by hand. `git.deploymentEnabled` stays false.
- Keep existing tests green. Add tests for changed controls. Do not weaken an assertion to make a check pass.
- One phase is one pull request. Merge only when CI is green.
- Take before and after screenshots at 360x800, 360x640, 800x360, 640x360 and 1440x900 for every screen the phase touches.
- Open the built app in a browser and check the changed screens before calling the phase done.
- If a print or proposal rule is touched by mistake, the frozen CSS snapshot must fail.

## 5. Gap map

Gaps confirmed from the current source and the approved design studies. "Rule" refers to the 11 control rules in the Dokkit standard: button shape, link versus action, danger confirm, toggles, 44px targets, overflow, labels and borders, menus and sheets, focus and disabled, no gesture-only action, and selected state not by colour only.

### 5.1 Foundation and shell

| # | Gap | File(s) | Screen(s) | Rule / impact |
|---|---|---|---|---|
| G1 | Two token systems live side by side: Site Office Light v2 in `@theme` and old brand, stage and bench variables in `:root`. | `src/index.css`, `src/ui/tokens.ts` | Every screen | New colours can enter through the old names. |
| G2 | Old TypeScript tokens export both `BENCH_*` and `UI_*`. Many dark values still exist only for unconverted screens. | `src/ui/tokens.ts` | Every screen | Duplicate vocabulary and drift. |
| G3 | One stylesheet mixes app base, shell motion, old dark helpers, scrollbar and frozen proposal/print CSS. | `src/index.css`, `src/main.tsx` | Every screen and print | No layer boundary, no cascade audit, no safe place to change app CSS. |
| G4 | No motion tokens in CSS. Sidebar motion uses 240ms and a custom curve. An infinite conflict pulse exists. | `src/index.css`, `src/ui/motion.ts` | Legacy shell, tool screens | Motion lengths drift. Infinite motion is not allowed on app chrome. |
| G5 | No static design check and no real browser check. UI tests are source-string checks. | `src/ui/__tests__/*.test.ts`, `package.json`, `.github/workflows/ci.yml` | All | Touch size, focus, overflow, labels and screenshots are unproven. |
| G6 | No frozen snapshot protects proposal/print CSS. | `src/index.css` | Quote, proposal, print/PDF | A layout pass can change print output without a guard. |
| G7 | Desktop shell has a top bar plus rail, not one navigation unit. Phone top bar has 36px job, search, settings and account controls. | `src/components/AppTopBar.tsx`, `src/components/JobBar.tsx`, `src/App.tsx` | Every signed-in screen | Nav shape differs from Dokkit. Phone targets fail 44px. |
| G8 | Phone settings is inside the More sheet, not one fixed action on every screen. | `src/components/JobRail.tsx`, `src/App.tsx` | Every phone screen | Settings hunt and inconsistent entry point. |
| G9 | Old dark accordion/flyout sidebar still exists and opens as a mobile Measure nav. | `src/components/Sidebar.tsx`, `src/App.tsx` | Measure on phone, legacy paths | Dark panel inside the light shell. No phone bottom nav. |
| G10 | `ToolRail` misses `wall_profiles`, so Library loses its active mark there. | `src/components/ToolRail.tsx` | Library / Wall profiles | Active state can disappear. |
| G11 | Measure on the standalone route renders its own dark frame and hides the bottom nav. | `src/App.tsx`, `src/components/exactroofing/ExactRoofingHub.tsx` | Measure | Nav disappears. Phone cannot switch tools. |
| G12 | Page widths and gutters vary: Field stretches wide while job tools use narrower frames. | `src/App.tsx`, `src/components/JobShell.tsx`, `src/components/ops/OpsField.tsx` | Desktop pages | The page edge jumps between screens. |

### 5.2 Shared controls and overlays

| # | Gap | File(s) | Screen(s) | Rule / impact |
|---|---|---|---|---|
| G13 | `ActionMenu` is absolutely anchored and can clip at 360px. It has no portal/collision handling, arrow keys or focus return. Menu items lose a visible focus ring. | `src/ui/primitives.tsx` | Order, Cut pack, job bar and any screen with a menu | 6, 8, 9 |
| G14 | `Modal` and `BottomSheet` have no focus trap, scroll lock or focus return. An untitled `BottomSheet` has no close button. | `src/ui/primitives.tsx` | Every sheet and dialog | 8, 9 |
| G15 | No shared segmented/toggle primitive. Pages build their own switches. | `src/ui/primitives.tsx`, `src/components/JobShell.tsx` | Site, Flashings, filters | 4, 11 |
| G16 | Legacy overlays are still dark glass with `rounded-3xl`, tiny text, multiple filled primaries and small closes. Assignment search has no visible label. | `src/components/exactroofing/FlashingAssignmentModal.tsx`, `FlashingRulesModal.tsx`, `RoofingAiCopilotModal.tsx` | Flashings, Measure | 1, 5, 7, 8, 9 |
| G17 | Other old modals and sheets still use one-off styles instead of the shared primitives. | `NewJobModal`, `ApprovalGateModal`, `SystemKitModal`, `CrewManagerSheet`, `JobFilesSheet`, `LogTimeModal`, `OneDriveSyncModal`, `SiteApprovalQueueModal`, `SupplierOrderInvoiceModal`, section modals | Jobs, Quote, Site, back office | Mixed look and behaviour. |
| G18 | Field active-filter chips, Clear all and search clear are 36px high on phone. | `src/components/ops/OpsField.tsx` | Field | 5 |
| G19 | JobShell quote stage adds a second summary strip above the Quote page. Site has a stage switch row. | `src/components/JobShell.tsx` | Quote, Site | Extra bars; one primary action can compete. |
| G20 | Some segmented controls expose no selected/pressed state to assistive tech. | `src/components/JobShell.tsx`, legacy overlays | Site, Flashings | 4, 11 |

### 5.3 Screens by area

| Area | Gap | Main file(s) | Rule / impact |
|---|---|---|---|
| Field | Strong plan wall and Next moves. Fix 36px chips and audit all targets, labels and landscape fit. | `src/components/ops/OpsField.tsx`, `ops/JobEntity.tsx` | 5, 7 |
| Jobs, Leads, Schedule | Light conversion is done in part. No real browser proof for targets, focus, overflow, selected state or landscape. | `JobStatusBoard.tsx`, `LeadPipeline.tsx`, `ScheduleCalendar.tsx`, `ScheduleSiteHub.tsx`, `MobileSiteVisit.tsx` | 1–11 audit |
| Measure / 3D / walls | Light toolbar and 3D dock exist. Broken white-on-light classes remain in several Measure files. Mobile nav is hidden behind a legacy sidebar. Landscape and toolbar targets need proof. Do not touch geometry or Sheets shading. | `ExactRoofingHub`, `ExactRoofingCanvas`, `MeasureToolbar`, `ExactRoofingInspectorDrawer`, `ExactRoofing3DViewer`, `WallPlanWorkspace`, `WallElevationWorkbench`, `SiteMeasureCheckView` | 1, 5, 6, 9, 11 |
| Flashings | Legacy Assignment and Rules overlays and the AI modal break the light language. Repeated switches and multiple primaries. | `FlashingDesigner`, `FlashingWorkshop`, `FlashingsStreamShell`, `FlashingAssignmentModal`, `FlashingRulesModal`, `RoofingAiCopilotModal` | 1, 4, 5, 8, 11 |
| Order / Production / Cut pack | Order and Cut pack are on the light path. Long-run panels, production/section modals, landscape fit and row targets still need proof. No maths or PDF changes. | `TakeoffOrderStage`, `longrun/CutPack`, `longrun/SectionCutListDrawer`, `ExactRoofingOrderModal`, production panels | 5, 6, 7 |
| Quote / Proposal / Client portal | JobShell adds an extra quote strip. Proposal overlay needs shared modal treatment. Phone primary action and target size need proof. Print and proposal layout stay frozen. | `JobShell`, `QuoteBuilder`, `ProposalPreview`, `SystemKitModal`, `ClientPortal`, `ClientVariationPage` | 1, 5, 6, 8 |
| Site / Field Sheet | Mixed surfaces and nested rows remain in places. Site tools repeat the rail. Files and crew sheets need shared primitives. | `OnsiteJobHub`, `ProjectProgress`, `SiteContextStage`, `JobCostingPanel`, `VariationsPanel`, `JobFilesSheet`, `CrewManagerSheet` | 1, 5, 8, 11 |
| Library / Settings / Account / Team / Auth | Card, form, table, chip and primary-action use varies. Some screens use one-off controls and legacy palette values. | `LibraryHub`, `PricingCatalogueManager`, `WallProfileLibraryManager`, `SettingsPage`, `settings/*`, `AccountPage`, `TeamPage`, `AuthPage` | 1, 4, 5, 7, 9, 11 |
| Back office / Admin / remaining overlays | Older screens use dark sheets, low-contrast helper text, multi-colour chips and mixed primary styles. | `ApprovalQueueView`, `JobCostReportView`, `SalesOrders*`, `PurchaseOrdersPanel`, `InventoryManager`, `EmailAutomations`, `AdminMcpKeysPage`, `AdminLearningPage`, `SupplierOrderInvoiceModal`, `LogTimeModal`, `OneDriveSyncModal` | 1, 4, 5, 7, 8 |
| Phone landscape | Not covered by current tests. Short landscape (640x360 and 800x360) can squeeze sheets, toolbars and fixed nav. | Shell and all phone screens | 6 |
| Motion | `motion.ts` press scale and 140ms press timing do not match the approved calm scale. Legacy CSS uses 240ms and infinite pulse. Reduced-motion coverage is partial. | `src/ui/motion.ts`, `src/index.css` | Feel |

### 5.4 Keep

- PWA theme and background are already paper (`#f5f2ec`).
- JobRail is light and keeps the Apex order Jobs, Field, Measure, Quote, More.
- Field keeps Next moves, snooze and undo.
- Measure 3D has one dock and a read-only Check walls mode.
- Order and Cut pack use one source stamp, one blocker summary and one export menu.
- Proposal/print CSS, offcut mother-colour blocks and 3D Sheets shading are protected.

## 6. Phased build plan

Each phase is one PR. Screenshot sizes for every touched screen are **360x800, 360x640, 800x360, 640x360 and 1440x900**. The short landscape size (640x360) is included because it exposes the harshest vertical squeeze.

### Phase 1 — Proof and guardrails

**Goal:** make every later visual claim testable.

- Add a fixed local JSON fixture from the known demo job, quote, lead and team data. Seed it before the app reads storage. Silence the one-time sample cleanup in the test browser only.
- Add Playwright with one production build preview server.
- Add a visual and control audit:
  - screenshots at all five viewports;
  - 44x44 minimum targets on touch viewports;
  - visible focus ring on keyboard focus;
  - no horizontal page overflow;
  - labels on form controls;
  - dialogs and sheets stay inside the viewport and have a visible close route;
  - no dark page surface inside the staff shell.
- Add a static design contract check for protected core files and PWA metadata.
- Snapshot the frozen proposal CSS with SHA-256.
- Wire the contract and browser audit into CI. Keep the existing lint, test, build and Vercel API checks.
- No app UI code changes.

**Screens:** no screen is redesigned. Capture the baseline for Field, Jobs, Measure, Quote, More sheet, job home and one dialog.

**Exit:** baseline screenshots exist, the audit runs in CI and the proposal hash matches.

### Phase 2 — Token and CSS layer foundation

**Goal:** one token source and a safe stylesheet order, with no intended visual change.

- Add `src/styles/tokens.css`: canonical Paper & Ink values, legacy aliases, motion, focus ring, safe-area and z-index tokens.
- Add `src/styles/base.css`, `shell.css`, `components.css`, `surfaces.css`.
- Move the proposal and print block byte-for-byte into `src/styles/proposal.css`. Keep its hash.
- `src/index.css` becomes a small import entry: Tailwind, tokens, base, shell, components, surfaces, proposal.
- Keep old CSS names as aliases during migration. Do not delete `BENCH_*` yet.
- Add a cascade audit: import order, no nested imports, no style rules in the entry file, all `var()` names defined, `!important` budget, and no raw colour literals outside tokens/proposal.
- Compare before/after screenshots. Any pixel change must be zero except font antialiasing noise. If a change appears, fix the cascade so the foundation stays visual-neutral.
- No component redesign.

**Screens:** pixel-parity check on Field, Jobs, Measure, Quote, More sheet and a dialog at all five sizes.

**Exit:** build, lint, tests, design contract, cascade audit and visual parity pass.

### Phase 3 — Shared controls and Dokkit-shaped shell

**Goal:** apply the Dokkit navigation shape and harden shared controls.

- Rebuild the shell as one navigation owner:
  - desktop rail with brand/search top, Apex destinations in the middle, settings/account at the foot;
  - phone fixed dock with Jobs, Field, Measure, Quote, More and a fixed settings action;
  - phone nav visible inside jobs, Measure and sheets; sheets stop above the dock;
  - remove the old dark `Sidebar` and duplicate top-bar navigation;
  - fix the Library `wall_profiles` mark.
- Finish `Button`, `IconButton`, `ActionMenu`, `Modal`, `BottomSheet` and one shared segmented/toggle control:
  - 44px touch targets, approved desktop sizes;
  - menu collision handling, arrow keys, Escape and focus return;
  - dialog focus trap, scroll lock, focus return and a close route for every sheet.
- Fix the legibility bugs from the design study (`text-white-2`, white-on-light hovers) in core shell controls only.
- No screen content redesign beyond shell removal and control fixes.

**Screens:** Field, Jobs, job home, Measure inside job, Quote inside job, More sheet, overflow menu and one shared dialog at all five sizes.

**Exit:** no phone screen hides the nav. Keyboard and touch audits pass. Screenshots show one consistent shell.

### Phase 4 — Daily list screens

- Field: fix 36px chips, Clear all and search clear. Keep Next moves.
- Jobs list, Leads and Schedule/Site visits: align page headers, filters, lists and selected states.
- Remove one-off pill buttons and colour-only selection.
- Check landscape. Keep board filters and stored stages unchanged.

**Screens:** Field, Jobs list, Leads, Schedule and Site visits at all five sizes.

### Phase 5 — Measure, 3D and walls

- Fix the remaining broken light classes across Measure files.
- Use one toolbar, one collapsible Check panel and one 3D dock.
- Check touch targets, focus and zero horizontal overflow in landscape.
- Keep geometry, take-off and 3D Sheets shading untouched.
- Keep the read-only Check walls mode.

**Screens:** Measure Plan, Check, 3D, Check walls, Wall Plan, Wall Elevation and Site Measure Check at all five sizes.

### Phase 6 — Flashings and Rules

- Move Flashings Assignment, Rules and the AI Copilot modal to the shared light `Modal`/`BottomSheet`.
- Remove dark glass, oversized radii, tiny text, multiple filled primaries and small closes.
- Keep one mode switch for the tool. Keep assignment, rules and drawing logic unchanged.
- Add a visible label to search fields. Add a confirm for destructive rule changes where missing.

**Screens:** Flashings Assign, Design, Workshop, Assignment modal, Rules modal and AI overlay at all five sizes.

### Phase 7 — Order, Production and Cut pack

- Audit Order, Cut pack, production orders and section modals.
- Fix phone rows, target sizes, focus, labels and landscape overflow.
- Keep one source stamp, one blocker summary, one export menu and one primary.
- Do not change order maths, cut lists, offcuts or PDFs.

**Screens:** Order, Cut pack, full table, production order and section modal at all five sizes.

### Phase 8 — Quote, Proposal overlay and Client portal

- Remove the extra quote summary strip. One job header, one summary band, one primary.
- Move proposal preview to a shared overlay without touching the proposal page or print rules.
- Fix Client portal phone primary action and target sizes.
- Do not change pricing, versions, acceptance records or proposal layout.

**Screens:** Quote, Quote phone, Proposal overlay, Client portal and variation page at all five sizes.

### Phase 9 — Site and Field Sheet

- Align Site Overview, QA and Schedule, Commercials and Files with one light job card and one underline section row.
- Remove nested tool tabs that repeat the nav.
- Move Job Files and Crew sheets to shared primitives.
- Keep time, notes, photos, QA, variations and Drive data unchanged.

**Screens:** Site Overview, QA and Schedule, Commercials, Files, Job Files sheet, Crew sheet and Site capture at all five sizes.

### Phase 10 — Library, Settings, Account, Team and Auth

- Apply shared cards, tables, forms, chips and one primary action.
- Remove legacy palette, tiny helper text and one-off input styles.
- Keep catalogue data, permissions, settings registry and validation unchanged.

**Screens:** Library, Price Book, Stock, Wall profiles, Settings home, one settings section, Account, Team and Auth at all five sizes.

### Phase 11 — Back office, admin and remaining overlays

- Convert remaining old dark bars, sheets, selected chips and tiny helper text.
- Move remaining modals to shared Modal/BottomSheet.
- Keep sales, purchase, invoice, cost, stock, numbering and admin logic unchanged.

**Screens:** Approvals, Sales orders, Purchase orders, Job cost, Inventory, Email automations, Admin keys, Admin learning, Log time, OneDrive and Supplier invoice at all five sizes.

### Phase 12 — Cleanup and final audit

- Delete `BENCH_*`, old dark CSS, unused legacy shell components and dead helpers only after no screen imports them.
- Remove unused font weight 800 from the font request when no screen uses it.
- Run every screen through the 11 rules and all five viewport sizes.
- Run the full contract, cascade, raw-colour, proposal-hash and visual suites.
- Confirm one cobalt action, light shell and no dark page outside the 3D viewport.

**Exit:** final screenshots and a clean CI run on main. No deploy.

### Phase 4b — Flatten navigation and fix the plan viewer (owner phone feedback)

**Owner words:** "looks like the scale is off. I also don't like the overall navigation. its a bit of a rabbit warren."

#### Route tree before

```
Phone dock: Jobs | Field | Measure | Quote | More | Settings (gear)
More sheet
  Job tools: Flashings, Order, Site
  Quick actions: Job Brief, New Job, Portal
  Start a measure: Aerial, Plan Triage
  Company views: Jobs, Field, Business, Leads, Schedule, Site approvals,
    Price Book, Coil & Stock, Flashing Library, Flashing Orders,
    Email Automations, Aerial Learning (admin), Team (admin), MCP API Keys (admin),
    Settings, Account
Settings entry points: dock gear, More tile, JobBar menu, Order gear, Quote gear
Desktop rail: Field, Business, Jobs, Measure, Flashings, Quote, Order, Site,
  Library, Company + Settings, Account, Collapse
Job shell: JobBar (Back, identity, step line, primary next step, search, overflow:
  Client portal, Site approvals, Logistics, Assign, Log site hours, OneDrive,
  Jobs list, Settings, Preview client view). Stage switching via desktop rail
  or phone More sheet. Stages: Job Brief, Measure, Flashings, Order, Quote, Site.
Jobs: List | Board | Leads (Leads embedded a second time)
Leads: Leads screen plus lead drawer, also reachable inside Jobs
Sheets: More, New Enquiry, Job Files, Assign Job, Logistics, Plan Triage,
  Aerial, Log Time, OneDrive, Site Approvals, lead drawer, command palette
```

#### Route tree after

```
Phone dock: Jobs | Field | Measure | Quote | More | Settings (fixed gear)
  Jobs       1 tap   Jobs list/board -> job row (2 taps) -> job shell
  Field      1 tap   Next moves / job card -> job shell (2 taps)
  Measure    1 tap   standalone Measure, or the active job's Measure stage
  Quote      1 tap   standalone Quotes, or the active job's Quote stage
  More       1 tap   opens one flat Company views sheet; any destination is 2 taps:
                     Business, Leads, Schedule, Site approvals, Price Book,
                     Coil & Stock, Flashing Library, Flashing Orders,
                     Email Automations, Aerial Learning (admin), Team (admin),
                     MCP API Keys (admin). Dock screens (Jobs, Field), Settings
                     and Account (top-bar avatar) are not repeated.
  Settings   1 tap   one fixed gear, opens Settings
Desktop rail: Field, Business, Jobs, Measure, Quote, Library, Company
  + Settings, Account, Collapse. Inside a job the rail does not repeat stages.
Job shell
  JobBar: Back, identity, step line, primary next step, ActionMenu
    (Client portal, Site approvals, Logistics, Assign [permission],
     Log site hours, OneDrive, Preview client view)
  Permanent stage row (all sizes, one marked): Brief | Measure | Flashings |
    Order | Quote | Site. Switching a stage never pushes history.
  Stages
    Brief    -> SiteContextStage
    Measure  -> ExactRoofingHub; Trace roof opens the Plan trace sheet
    Flashings-> FlashingsStreamShell (Assign | Design | Workshop inside the stage)
    Order    -> TakeoffOrderStage; purchase orders inside the stage
    Quote    -> QuoteBuilder; follow-up settings stay inline in the stage
    Site     -> Progress & QA | Field Sheet (inside the stage)
Top bar: one quiet location line on inner screens, for example
  "Field / ARCH-2026-041 / Measure" or "Leads" or "Settings".
Sheets and modals (never more than one deep; a second choice happens inside the
same sheet): More, New Enquiry, Job Files, Assign Job, Logistics, Plan trace,
Aerial, Log Time, OneDrive, Site Approvals, lead drawer, command palette.
```

**Rules now enforced**

1. Every top-level screen is one tap from the dock; every More destination is two taps. Every inner screen has one Back control or the dock.
2. The job shell owns one flat, permanent six-stage row with the current stage marked. Stage switching replaces the stage in place; it adds no history level.
3. Back from a stage opened directly from a list goes to the job first; back from the job returns to the screen it was opened from (Field, Jobs, Leads, Schedule, Business and so on).
4. One place per thing:
   - Settings is only the shell gear on phone and the rail foot on desktop. Account is only the top-bar avatar. Removed the More Settings, Jobs, Field and Account tiles, the JobBar Settings item, the Order settings gear and the Quote settings gear.
   - Leads is only the Leads screen. Removed the embedded Leads view from Jobs.
   - Job stages are only the job shell stage row. Removed the More Job tools / Quick actions / Start a measure blocks, the desktop rail Flashings/Order/Site items, and the JobBar Jobs list item (Back owns that path).
   - Command search is only the top-bar search control. Removed the duplicate JobBar search icon.
5. Sheets and modals do not open another sheet or modal. Where a choice is needed, it is drawn inside the same sheet.
6. The Plan trace viewer (Measure -> Trace roof) is light, fills the usable width, fits the roof to usable width by default, and shows the PDF sheet scale, the fitted screen scale, visible width in metres, and a read-only Scale check for a known eave dimension. Eave/ridge/hip/valley labels are screen-size constant, readable and collision-aware. Actions are one primary (Create model & run takeoff), one secondary (Create roof model), with Print check sheet / Import best-effort / Cancel in the action menu and the header close control.

## 7. Proposal and print protection

The proposal/print CSS is frozen. Phase 1 records its SHA-256. The static design contract recomputes the hash on every CI run. Phase 2 moves the exact block to `src/styles/proposal.css` without editing it. Any hash difference fails CI. No later phase may change that file unless the owner approves a separate print/proposal change.

## 8. Definition of done for every phase

- One PR, one phase.
- CI green: lint, tests, build, Vercel API bundle check, design contract, cascade audit and browser audit.
- Before and after screenshots at 360x800, 360x640, 800x360, 640x360 and 1440x900 for every touched screen.
- The built app is opened in a browser and checked. "Not checked" is written where a check could not run.
- No hard limit was crossed.
- No deploy was run.
