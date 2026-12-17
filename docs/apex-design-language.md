# ApexMap Design Language — Site Office Light v2 (Paper & Ink)

**Status:** approved by the owner, 17 December 2026

**Baseline:** `main` at `89bf140`

**Scope:** one visual and layout language for every screen in ApexMap.

This document builds on `docs/DESIGN_SPEC.md` (Site Office Light). Where this document and `DESIGN_SPEC.md` differ, this document wins. It also aligns with `docs/APEX_FEEL.md` (Roofmap flow) and replaces the rejected dark direction in `docs/GOLD_STANDARD_DASHBOARD_REFERENCE.md`.

## Owner decisions (settled)

| # | Question | Decision |
|---|---|---|
| 1 | Light or dark? | Whole app light. Dark only inside the 3D viewport. |
| 2 | Density and shape? | Calm Capsule and Fergus spacing: roomier rows, 8px cards, comfortable inputs, depth one tap down. |
| 3 | Action colour? | Deep cobalt `#0369A1` is the one action colour. |
| 4 | Phone start and tabs? | Phone opens on Field. Tab order stays Jobs, Field, Measure, Quote, More. |
| 5 | Wall cladding 3D? | Read-only “Check walls” view. Wall Plan and elevations stay the edit home. If the wall mesh still fails area checks, hide the Walls layer behind a flag. |

The goal is **Capsule CRM and Fergus at high fidelity, with the roofing feel of Roofmap and Flashit**. The build rule is **a Boeing 737 cockpit inside and an RC car on the surface**: the normal screen is calm, obvious and one tap from the next action; the deep checks, tables, rules and controls sit one tap below it.

## Principles

1. **One job in focus.** The job is the unit of work, not the tool.
2. **Light shell, calm surface.** Paper and white surfaces everywhere. Graphite is only a technical viewport behind glass.
3. **One cobalt action.** Primary buttons, active navigation and links use cobalt. Nothing else competes.
4. **Colour means state.** Stage is text. Only blocked, due, done and auto get colour.
5. **Cockpit depth, RC-car surface.** Show the next action and the key facts first. Put checklists, line items, tables and advanced controls in one drawer, sheet or detail view.
6. **One next action per job.** The app names it, gives the reason, and offers one button.
7. **Dense, not cramped.** More facts per screen, never smaller than the text floor.
8. **Capsule calm, Fergus job card.** Clean records and lists, one job card, honest money, clear actions.
9. **Automation shows its work.** Auto marks are visible and reversible.
10. **No new engines.** This language changes layout, style and components, not geometry, pricing, versioning, print or data.

## 1. Current layout map and conflicts

The app grew through separate pieces. The live site is partly behind `main`: the live Business page is the old light KPI view, while `main` has a new phone-first Home dashboard. The live build also ignores some old `?tab=` links and falls back to Field.

### 1.1 Screen map

| Area | Main files | Layout today | Main conflict |
|---|---|---|---|
| Global shell | `src/App.tsx`, `AppTopBar.tsx`, `ToolRail.tsx`, `JobRail.tsx`, `JobBar.tsx`, `JobFlowStrip.tsx`, `JobShell.tsx`, `Sidebar.tsx` | 56px white top bar, 216px light flat rail, light `JobBar`, dark phone bottom bar | Two shells in one product: light desktop, dark phone `JobRail` and dark More sheet. `JobBar` is three rows (job row, flow strip, assign row). Phone opens Jobs, not Field. Rail says “Home” on `main`, “Business” on live. |
| Field and plan wall | `src/components/ops/OpsField.tsx`, `ops/JobEntity.tsx`, `ops/SignalNodeRow.tsx`, `ops/HeroSpecimenCard.tsx` | Light paper page; count line, filter pills, Next moves, roof-plan job cards | Pill filters, `rounded-2xl` cards, many accent colours. Good plan-wall idea to keep. |
| Jobs list and boards | `src/components/JobStatusBoard.tsx`, `LeadPipeline.tsx`, `ScheduleCalendar.tsx`, `ScheduleSiteHub.tsx`, `MobileSiteVisit.tsx` | Dark navy pages inside the light shell | A second app. Dark cards, amber follow-ups, sky buttons, coloured board columns. Schedule has extra sub-tabs. |
| Business / Home | `src/components/business/BusinessDashboard.tsx` and the legacy KPI view | Light legacy KPI tiles with empty space; `main` has phone-first Home with 9–11px helper text | Two names (Home and Business), two dashboards, tiny text. |
| Measure and 3D | `src/components/exactroofing/ExactRoofingHub.tsx`, `ExactRoofingCanvas.tsx`, `MeasureToolbar.tsx`, `ExactRoofingInspectorDrawer.tsx`, `ExactRoofing3DViewer.tsx`, `WallPlanWorkspace.tsx`, `WallElevationWorkbench.tsx`, `SiteMeasureCheckView.tsx` | Light job bar over dark workspace; white canvas; vivid roof planes; floating dark palette; right Check panel; 3D overlay | Job bar + flow strip + dark frame + Plan/Check/3D/Tools + palette + panel. At 1024px the canvas is squeezed and the 3D control panel hides the model. Canvas was supposed to be first. |
| Flashings | `src/components/FlashingDesigner.tsx`, `FlashingWorkshop.tsx`, `src/components/flashing/FlashingsStreamShell.tsx` | Full dark page; repeated Assign/Design/Workshop tabs; cyan outlines; orange bends; green CTA | Dark page, neon accents, three primaries, extra tab layers. |
| Quote | `src/components/QuoteBuilder.tsx`, `ProposalPreview.tsx`, `SystemKitModal.tsx` | Light page; job bar + flow strip + quote strip + GP band; white quote card with beige inset and right column | Four stacked bars; sticky GP band overlaps the summary on scroll. Print and proposal layout are separate and must stay. |
| Order | `src/components/TakeoffOrderStage.tsx`, `exactroofing/ExactRoofingOrderModal.tsx` | Dark navy cards, sky buttons, dark empty state | Dark page inside a light job. Empty state has no clear way back to Measure. |
| Site and Field Sheet | `src/components/OnsiteJobHub.tsx`, `SiteContextStage.tsx`, `ProjectProgress.tsx`, `ProjectDrivePanel.tsx`, `VariationsPanel.tsx`, `JobCostingPanel.tsx` | Dark outer wrapper and control bar; white job card; dark Next Action card; sticky tabs | Card-in-card and four equal metric cells that wrap at 1024. Field Sheet adds another white card with four tool tabs above Measure. |
| Library | `src/components/LibraryHub.tsx`, `PricingCatalogueManager.tsx` | Light page with dark promo card, yellow CTA, horizontal tabs clipped at 1024, dense table with long raw decimals | Dark block and yellow fill in a light page; table formatting and overflow. |
| Company and Settings | `src/components/SettingsPage.tsx`, `src/components/settings/*`, `TeamPage.tsx` | Light Settings home with grouped cards and search; nested settings cards; two-column forms | Closest to the target. Uses its own card and input styles, not shared primitives. |
| Account and auth | `src/components/AccountPage.tsx`, `AuthPage.tsx` | Light Account page; navy Save Profile button; green permission marks | Save button is navy, not cobalt. Permission marks use raw green instead of a status rule. |
| Back office and routed views | `src/components/ApprovalQueueView.tsx`, `JobCostReportView.tsx`, `SalesOrdersList.tsx`, `PurchaseOrdersPanel.tsx`, `InventoryManager.tsx`, `EmailAutomations.tsx`, `AdminMcpKeysPage.tsx`, `AdminLearningPage.tsx` | Newer pieces are light content with dark job bars or bottom nav; older approvals and admin views use dark slate panels | Several are not in the current rail. Phone PO uses a dark sheet head over a light body. Sales orders and job cost are light but use dark selected filters and 10px helper text. |
| Client-facing | `src/components/ClientPortal.tsx`, `ClientVariationPage.tsx`, `Portal*` | Light portal and A4 proposal preview | Shares the light family, but phone primary actions are hidden or 36px in places. Print/PDF layout is frozen. |
| Overlays and forms | `NewJobModal.tsx`, `ApprovalGateModal.tsx`, `SystemKitModal.tsx`, `CrewManagerSheet.tsx`, `SupplierOrderInvoiceModal.tsx`, `JobShell.tsx` | Live New Enquiry is a white `rounded-2xl` dialog with a black primary button; many legacy modals are dark glass | Mixed light and dark overlays, inconsistent radii, primary colours and form labels. |

### 1.2 Cross-cutting conflicts

| Element | Variants seen | Files / screens |
|---|---|---|
| Surfaces | Paper, white, beige, navy `#070b14`, slate `#0f172a`, gradients, glass blur | Light Field/Quote/Settings vs dark Jobs/Leads/Schedule/Measure/Flashings/Order |
| Cards | `rounded-md`, `rounded-lg`, `rounded-xl`, `rounded-2xl`; bordered and shadowed; card-in-card | Field tiles, Site job card, Library promo, Order empty state, Settings |
| Buttons | Cobalt, sky, black, navy, amber, green, yellow; 28–48px heights; pill and rounded | Field cobalt, Jobs sky, New Enquiry black, Account navy, Site/Flashings green, Library yellow |
| Type | 9–11px helper text, 13px body, 20–32px headings, weight 800 in places | Business Home, job cost report, Library decimals, older dark panels |
| Spacing and density | Spacious KPI tiles with empty space next to cramped tables and overlays | Legacy Business, Library, Measure at 1024 |
| Navigation | One rail, then extra job bars, quote strips, sub-tabs and nested tabs | Measure, Quote, Site, Field Sheet, Schedule, Flashings |
| Status and colour | Blocked/Attention in red, orange, amber and yellow; decorative cyan/green/pink; full-card colour | Jobs, Leads, Schedule, Field, Measure, Flashings |
| Empty states | Dark card, blank area, one line of text, or no route back | Order, Business, Library tables, Field filters |
| Phone | Dark bottom bar under light pages; dark Measure/Flashings; tiny tab labels; top bar crowded | All phone screens, `JobRail.tsx`, phone Home, phone Job cost, phone PO |

## 2. One proposed design language: Site Office Light v2

**Paper & Ink.** White cards on warm paper, ink text, hairline rules, one deep cobalt action. Roof plans and 3D are the hero. The surface is quiet; the technical depth is one tap away.

### 2.1 Colour tokens

| Token | Value | Use |
|---|---|---|
| `--color-paper` | `#F5F2EC` | App background |
| `--color-surface` | `#FFFFFF` | Cards, tables, sheets, inputs |
| `--color-raised` | `#FAF8F4` | Toolbars, table heads, quiet buttons |
| `--color-sunken` | `#EDE9E1` | Wells, canvas frame, disabled fields |
| `--color-ink` | `#16181B` | Main text |
| `--color-ink-2` | `#3D434A` | Secondary text, labels |
| `--color-muted` | `#5A6270` | Meta text, placeholder, helper |
| `--color-line` | `#DED9CF` | 1px borders and dividers |
| `--color-line-strong` | `#BDB6A8` | Input borders, hover borders |
| `--color-cobalt` | `#0369A1` | Primary buttons, active nav, links |
| `--color-cobalt-hover` | `#075985` | Hover and pressed |
| `--color-cobalt-tint` | `#E8F1F9` | Active nav, selected rows, info tint |
| `--color-brand` | `#0284C7` | Focus ring and chart accent only |
| `--color-danger` / `--color-danger-tint` | `#B42318` / `#FEF3F2` | Blocked, overdue, destructive |
| `--color-warning` / `--color-warning-tint` | `#B54708` / `#FFFAEB` | Attention, due, draft needing detail |
| `--color-success` / `--color-success-tint` | `#067647` / `#ECFDF3` | Accepted, complete, paid |
| `--color-graphite` | `#16181B` | Inside the 3D viewport only |
| `--color-scrim` | `rgba(22,24,27,0.40)` | Modal and sheet backdrop |
| Canvas plane fills | cobalt, teal, amber, violet at 14% | 2D roof planes; edges ink; selection cobalt 2px |

Rules:
- No gradients, glow, glass blur, pure black or purple decoration on app surfaces.
- Cobalt is the only filled action colour. Amber, green and yellow are not button fills.
- Use `--muted` for meta text. Never go lighter on a light surface.
- Colour is state, not decoration. A whole card is never amber, red, green or navy.
- Graphite is confined to the 3D viewport. The 2D CAD canvas is paper with a light grid.
- Keep the Archtech logo and cobalt family.

### 2.2 Type

UI face: Plus Jakarta Sans. Numbers: JetBrains Mono with `tabular-nums` for money, area, pitch, counts and document numbers. Addresses stay in the UI face. No text below 11px desktop or 12px phone. No weight 800. Maximum two type sizes in one row.

| Role | Size / line | Weight | Use |
|---|---|---|---|
| Micro | 11 / 14, caps, +0.06em | 600 | Table heads and badges only |
| Meta | 12 / 16 | 400 | Specs, dates, reasons, helper text |
| Body small | 13 / 18 | 400 | Secondary rows, field text |
| Body | 14 / 20 | 400 | Default UI text |
| Control | 14 / 20 | 600 | Buttons, tabs, labels |
| Card title | 14 / 20 | 600 | Card and panel headers |
| Section | 20 / 26 | 600 | Section titles |
| Page | 24 / 30 | 700 | Page titles (phone 22 / 28) |
| Job | 32 / 38 | 700 | Job address on job home (phone 24 / 30) |
| Figure | 32 / 36 | 500 mono | Quote total, hero metric |
| Stat | 24 / 28 | 500 mono | KPI card value |

### 2.3 Spacing, size and line

- Base 4px, rhythm 8px. Use 4, 8, 12, 16, 24, 32, 48.
- Page padding: 24px desktop, 16px tablet, 12px phone.
- Card padding: 16px desktop, 12px phone. Panel padding: 16px. Section gap: 24–32px.
- Rows: 40px table, 44px list on desktop, 48px minimum on phone; roomy rows are the default.
- Controls: 36px standard desktop button, 40px form input, 44px minimum touch target. Primary phone action is 48px high. Compact 32px controls are allowed only inside a canvas toolbar, with a 40px hit area.
- Borders: 1px hairline. Selected state: 2px cobalt. No 2px decoration.
- Radii: 4px chips and badges, 6px inputs and buttons, 8px cards and table frames, 12px panels, modals and sheets. Bottom sheets use 12px top corners. No `rounded-2xl` on app surfaces and no pill buttons; pills are only count badges and avatars.
- Elevation: cards use a border, not a shadow. Overlay only: `0 8px 24px rgba(20,23,26,0.10)`. One shadow layer in the whole app.
- Focus: 2px `#0284C7` ring with 2px offset. Always visible for keyboard focus.
- Motion: 120ms hover, 180ms panel, ease-out. No spring or bounce. Respect `prefers-reduced-motion`.

### 2.4 Cards

One base card: white, 1px `--line`, 8px radius, no shadow, 16px padding (12px phone). Card types:

| Card | Content | Rule |
|---|---|---|
| Job card | Roof-plan hero (96px, light paper), stage chip, urgency chip, address 14/600, client 12 muted, facts 11 mono, value mono, reason 12 muted, one next-action button | No full-card colour. No lift on hover; border becomes `--line-strong`. |
| Record card | Title, meta, actions in the header; body sections split by 1px lines | One card per record area. No card inside a card; use a sunken well or a divider. |
| Stat card | 11px caps label, 24px mono value, one 12px meta line | Max four across desktop. No giant empty tiles. Phone uses two columns only when both values stay readable. |
| Table card | Header row plus data rows | Rows are not separate cards. See tables below. |
| Callout | Title, one sentence, optional action | Only for risk, change or missing data. These replace coloured promo cards and blue info boxes. |
| Empty state | One heading, one sentence, one action | Same component everywhere, light surface. |

Job cards on the Field wall: white, 8px radius, 264px minimum width, columns 4 at 1440, 3 at 1200, 2 at 900, 1 on phone. Order: blocked, overdue, due, value. Grouping lives in the stage strip, not in separate card sections.

### 2.5 Buttons and links

| Variant | Look | Use |
|---|---|---|
| Primary | Cobalt fill, white text, hover `--cobalt-hover` | The one main action on a screen or card |
| Secondary | White fill, 1px `--line-strong`, ink text | Cancel, Preview, Export, quiet actions |
| Ghost | Transparent, ink-2 text, hover raised | Toolbar icons, row actions |
| Danger | White fill, danger border and text; filled red only in a confirm dialog | Delete, revoke, decline |
| Link | Cobalt text, underline on hover | Inline navigation only |

- Sizes: 36px desktop, 44px phone, 48px for the single phone primary. Toolbar icon buttons are 32px with 40px hit area.
- Leading icon 16px. Labels are sentence case and start with a verb.
- One primary per screen; one primary per card. If two actions compete, one becomes secondary.
- Full-width primary on phone. Sticky next action sits above the bottom tab bar.
- Disabled controls show reduced opacity and keep a reason nearby. No coloured section-specific buttons.

### 2.6 Inputs and forms

- Label above the field: 12/600, `--ink-2`; optional hint in 12px muted. Required fields show `*`.
- Input height 40px, white, 1px `--line-strong`, 6px radius, 14px text, 12px horizontal padding.
- Focus adds a cobalt border and the brand focus ring. Error adds a danger border and a 12px message under the field. Disabled uses `--sunken`.
- Money, area and length inputs use mono and tabular figures. Dates and names use the UI face.
- Layout: two columns on desktop (max 720px form width), one column at 768px and below. Label-to-field gap 6px, field-to-field gap 16px.
- Group fields in one card with a section title. Do not nest cards. Callouts are for warnings only. Buttons sit at the bottom right on desktop and full-width in order Cancel then Primary on phone.

### 2.7 Tables

- White frame, 1px line, 8px radius. Header row in `--raised`, 11px caps muted. Rows 44px desktop (roomy), 1px dividers. Row hover `--raised`; selected `--cobalt-tint`.
- Numbers, money, areas and lengths are right-aligned in mono with tabular figures. Text is left-aligned and truncates with a title attribute, not clipped mid-word.
- Number formats: money `$1,234` (use cents only where amounts need them), area `123.6 m²`, pitch `22.5°`, length `7.37 m`, percentage `17.2%`, counts as integers. Null is `—`. Units follow with a non-breaking space. No raw floating-point tails.
- Sticky header inside tall tables. Inline actions stay at the right and remain visible on touch.
- On phone, tables become stacked label/value rows or compact record cards. Horizontal scroll is only for a true data table, inside its own frame.
- Empty state replaces the rows and includes the action that fixes it.

### 2.8 Status marks

One `StatusChip` component: 6px dot, sentence-case label, 11px/600, 4px radius, tinted background. Height 22px.

| Tone | Colour | Meaning |
|---|---|---|
| Neutral | raised/sunken, ink-2 text | Normal stage, draft, unassigned |
| Blocked | danger tint and text | Blocked, overdue, rejected, cancelled |
| Due | warning tint and text | Attention, due soon, missing detail |
| Done | success tint and text | Accepted, complete, paid, healthy |
| Info | cobalt tint, cobalt text | Auto-filled, current step, linked |

- A stage chip is neutral. Only risk gets a coloured chip. Never put one colour on a whole card for status.
- “Blocked” and “overdue” always use danger. “Attention” and “due” always use warning. They do not swap between pages.
- An urgency mark always sits next to the reason and the next action. No colour without words.
- Done work shows done styling only where the state matters; do not paint a whole table green.
- Auto marks use the small info badge (`AUTO`) and a tooltip or helper that says where the value came from and how to undo it.

### 2.9 Headers

- **Global top bar:** 56px, white, one line. Logo, active job chip, search, settings, account. Nothing else.
- **Page header:** title 24/30, one line of counts or description (13px muted), page actions right. No second page title or redundant breadcrumb buttons.
- **Job header (`JobBar`):** one 48px desktop row. Back, job address and number, four-step flow line, value (when space allows), primary next action, overflow menu. On phone it is one 56px row: back, street name, primary next action, overflow. The four-step line collapses to one label (`Step 2 of 4 · Price`). There is no second flow strip and no assign row; assignment lives in the overflow menu.
- **Section header:** title 20/26 with optional meta and one action.
- **Card header:** title 14/600, optional meta 12 muted, one action right. Divider under the header when the card has a body.
- Caps only for 11px labels. Never use all-caps sentences or page titles.

### 2.10 Navigation

- **Desktop:** one white top bar (56px), one flat white rail (216px; collapsed 64px, icons with tooltips). No groups, accordions or flyouts.
- Rail order: **Field, Business, Jobs, Measure, Flashings, Quote, Order, Site, Library, Company**. Tools act on the active job; if no job is selected, open the job picker.
- Active rail item: cobalt text, cobalt icon, `--cobalt-tint` background, 2px cobalt bar at the left.
- **Phone:** light bottom tab bar, 56px plus safe area, icons and labels. Order stays **Jobs, Field, Measure, Quote, More**. Phone opens on **Field**. Active item is cobalt with a tint pill and a 2px cobalt mark. No dark bottom bar.
- **More sheet:** light bottom sheet with 12px top corners, drag handle in `--line-strong`, grouped buttons for Job tools (Flashings, Order, Site), quick actions (Job Brief, New Job, Client Portal, Aerial, Plan Triage) and Business/Company views. Job Brief, New Job and Client Portal use cobalt, neutral or secondary styles only. Settings, Library, Leads, Schedule, Approvals, Admin and Account appear here when allowed by role.
- **Inside a job:** the rail switches tools on desktop; on phone the tab bar or More sheet switches tools. No tool-tab rows inside a job page. No duplicate tool bars.
- **Record sections:** one underline tab row at most, with 2–4 sections (for example Site: Overview, QA & Schedule, Commercials, Files). No nested tab rows. The Quote page is the summary; proposal preview opens as an overlay. Flashings uses one mode switch inside the tool, not repeated at every level.
- Command palette (Cmd/Ctrl+K) stays as the power path.
- Breadcrumbs only where needed. No fake back buttons.
- Empty nav states tell the user what to do and why the button is disabled.

### 2.11 Page templates

| Template | Structure | Screens |
|---|---|---|
| A. List | Page header, filter row, stage strip where useful, one list/table/card wall | Field, Jobs list, Leads, Schedule, Library, Sales orders, Purchase orders, Inventory, Approvals |
| B. Record | Record header with name, meta, status and one primary action; summary facts (3–5, not four equal giant tiles); optional underline sections; content columns | Job card/Site, Quote, Client record, Settings section, Sales/PO detail |
| C. Workspace | One toolbar above a hero canvas; one collapsible right panel or bottom sheet; status bar | Measure, Flashings, 3D viewer |
| D. Form | One card, grouped fields, clear labels and helper text, one primary and one secondary action | New Enquiry, Settings forms, Add cost, PO/SO forms, Log time, Assign |
| E. Settings | Directory of grouped cards with search, then a section with local nav and cards | Company, Settings, Account, Team, Admin |
| F. Client | Same light tokens, no staff rail, one primary accept action, print preview stays A4 | Client portal, variation page, Proposal preview |
| G. Dashboard | One headline fact row (2–4 facts), then a short list of work with one next action | Business / Home |

Phone rules for every template: page padding 12px, full-width cards, single-column forms, stacked tables, sticky primary action above the tabs, 44px minimum targets, no horizontal page scroll at 360/390/430px. Test with 12px minimum text.

### 2.12 Fit with Capsule, Fergus, Roofmap and Flashit

- **Capsule CRM gives the calm.** White record surfaces, quiet left navigation, clear record header, chronological history, clean lists, generous space, colour reserved for stale or urgent states. Copy the calm and the record-first view. Do not add a second CRM or a shared inbox.
- **Fergus gives the job card and honest money.** One job card holds scope, directions, photos, notes, history, supplier documents, costs and time. Status boards label what money means. Copy the job-centric record, the clear status chips, the clean data tables and back-costing clarity. Do not replace Apex's roof engine.
- **Roofmap gives the flow and plan-first feel.** One straight line Map → Price → Quote → Order, the plan as hero, one next action, live GP beside pricing, a crew pack from the same counts.
- **Flashit gives the technical roof feel.** Exact dimensions, pitch, sheet lengths, flashing profiles, clean technical facts in mono, and a direct path from drawing to fabrication. Keep this depth inside panels and sheets, not on the calm surface.
- **Cockpit inside, RC car outside.** The normal screen answers: which job, what is late, what is the next action, what is the price and margin. Everything deep is one tap down: Check, Takeoff, Full tables, Line items, Cost report, Rules, History.

## 3. Page-by-page plan, in order of impact

Each phase is a separate PR with lint, tests and build green. Do not mix engines, pricing, quote versioning, print/PDF or the data model into layout work. The owner deploys to Vercel by hand, so merged code is not live until he deploys.

### Phase 1 — Tokens, shared primitives and shell (foundation)

**Build:**

- Add the v2 tokens in `src/index.css` and `src/ui/tokens.ts`: surfaces, text, state, graphite, scrim, radii 4/6/8/12, spacing, type roles, touch sizes, overlay shadow, safe areas and the graphite viewport token. Keep `BENCH_*` for unconverted pages until Phase 5.
- Create `src/ui/primitives.tsx`: `Button`, `Card`, `CardHeader`, `PageHeader`, `StatusChip`, `Field`, `Input`, `Select`, `Textarea`, `TableFrame`, `Table`, `Th`, `Td`, `Modal`, `BottomSheet` and `EmptyState`.
- Repair the shell: one light 56px top bar, one flat 216px light rail (field, business, jobs, tools, library, company; label “Business”), one light phone bottom bar in the required order, light More sheet, one job bar with the four-step line inside it, no assign row. Phone opens on Field. Job shell root and Logistics sheet move to light primitives.
- Fix PWA metadata: `index.html` theme colour and status-bar style, and `theme_color`/`background_color` in the three public manifests all use paper and a light status bar. No page redesign in this phase.

**Stays:** all page content, Measure/Flashings/Order dark pages, Jobs/Leads/Schedule dark pages, client portal, proposal preview, PDF/print layout.

### Phase 2 — High-traffic light pages (next)

| Order | Screen and files | Change | Stays |
|---|---|---|---|
| 1 | **Jobs / status board** (`JobStatusBoard.tsx`, `JobFlowStrip.tsx`) | Move dark canvas, list rows, board columns and cards to light templates. Replace amber blocks and sky buttons with white cards, neutral stage chips and cobalt primary action. Keep plan/roof outline and one next action. | Stored stages, job maths, board filters and actions |
| 2 | **Field** (`ops/OpsField.tsx`, `ops/JobEntity.tsx`) | Remove pill filters and `rounded-2xl`; use the shared job card with 8px radius, single status chip, roof-plan hero, mono facts and one next action. Keep Next moves. | Signals, pulse counts, filter logic and action routing |
| 3 | **Business / Home** (`business/BusinessDashboard.tsx`, legacy KPI view) | One page named Business: 3–4 headline facts in stat cards, then a work list with next actions. Remove the 9–11px helper text, empty KPI space and duplicate Home view. Phone links to Business from More, not as the default. | Report calculations and drill-downs |
| 4 | **Leads board** (`LeadPipeline.tsx`) | Dark board becomes light Kanban/list inside template A. Neutral stage columns; blocked/attention as small chips; sky actions become cobalt; white lead cards with clear next action. | Lead stages, filters, stale logic, conversion actions |
| 5 | **Schedule and site visits** (`ScheduleCalendar.tsx`, `ScheduleSiteHub.tsx`, `MobileSiteVisit.tsx`) | Light template A; one view switch (Week, Crew, List), one filter row, white day columns, cobalt Add event, compact chips instead of yellow/red headings. Site visits uses the same light shell as Field Sheet. | Event dates, assignment rules and filters |
| 6 | **Site visits / Field Sheet** (`OnsiteJobHub.tsx`, `ProjectProgress.tsx`, `SiteContextStage.tsx`) | Remove the dark wrapper and nested tool-tab card. Site uses one underline tab row (Overview, QA & Schedule, Commercials, Files) and one light job card; keep Today’s Plan as a light card. | QA steps, photos, time, notes, variations, Drive files |

### Phase 3 — Measure, Flashings, Order and wall 3D

| Order | Screen and files | Change | Stays |
|---|---|---|---|
| 7 | **Measure** (`ExactRoofingHub.tsx`, `ExactRoofingCanvas.tsx`, `MeasureToolbar.tsx`, `ExactRoofingInspectorDrawer.tsx`) | Light toolbars around a paper canvas; one 48px toolbar; tools in a floating left strip or panel on demand; one collapsible right Check panel; Check first, then Completeness, then Totals. Remove neon planes; canvas takes at least 65% at 1440. Use the shared workspace template. | Geometry engine, shortcuts, trace tools, take-off maths, BOM, 3D roof studio controls |
| 8 | **Flashings** (`FlashingDesigner.tsx`, `FlashingWorkshop.tsx`, `flashing/FlashingsStreamShell.tsx`) | Light shell; one mode switch inside the tool; cyan/orange/green replaced by cobalt plus semantic state. The designer drawing may keep its own ink/steel linework. Put profile and bend detail in one inspector. | Flashing geometry, library, workshop cut list, PDF output |
| 9 | **Order** (`TakeoffOrderStage.tsx`, `ExactRoofingOrderModal.tsx`) | Light template B/A; shared order cards and tables; empty state says “No roof model saved yet” with a cobalt “Open Measure” action; one primary Ready to send / Export action. | Order guards, counts, supplier data, PDFs |
| 10 | **Wall cladding 3D** (`ExactRoofing3DViewer.tsx`, `WallPlanWorkspace.tsx`, `WallElevationWorkbench.tsx`) | Read-only “Check walls” view inside the 3D viewport. See section 5. | Wall Plan and elevation editing, wall take-off maths, wall mesh geometry engine (bug fixes only) |

### Phase 4 — Quote, Library and Site polish

| Order | Screen and files | Change | Stays |
|---|---|---|---|
| 11 | **Quote** (`QuoteBuilder.tsx`, `SystemKitModal.tsx`) | Remove the quote strip and duplicate flow; one job bar, summary band (total, margin, validity), What changed, scope with AUTO marks, line items collapsed, one primary action. Fix sticky GP overlap. Proposal preview opens as an overlay. | Pricing matrix, quote versioning, accepted lock, system kit maths, PDF and print layout |
| 12 | **Library** (`LibraryHub.tsx`, `PricingCatalogueManager.tsx`, stock and automations views) | Light template A. Dark promo card becomes a callout with a cobalt action. Tabs fit or scroll without clipping. Shared table with mono formats, 44px rows, sticky header; phone stacks rows. | Catalogue data, price sync, inventory and automation logic |
| 13 | **Account, settings and team** (`AccountPage.tsx`, `SettingsPage.tsx`, `settings/*`, `TeamPage.tsx`) | Adopt shared cards, inputs and buttons. Save buttons cobalt; permission states use status chips; consistent section headers. | Settings registry, defaults, validation, permissions |

### Phase 5 — Back office, client portal and cleanup

| Order | Screen and files | Change | Stays |
|---|---|---|---|
| 14 | **Back office** (`ApprovalQueueView.tsx`, `JobCostReportView.tsx`, `JobCostingPanel.tsx`, `SalesOrdersList.tsx`, `SalesOrdersPanel.tsx`, `PurchaseOrdersPanel.tsx`, `SupplierOrderInvoiceModal.tsx`, `InventoryManager.tsx`, `EmailAutomations.tsx`, `AdminMcpKeysPage.tsx`, `AdminLearningPage.tsx`) | Light template A/B/D; remove dark sheets and bars, dark selected chips, 10px helper text and multi-colour tag sets. Phone cards stack cleanly and use cobalt primary buttons. | Server numbering, order guards, cost maths, PO/SO records, PDFs |
| 15 | **Client portal and variation pages** (`ClientPortal.tsx`, `ClientVariationPage.tsx`, portal components) | Same light tokens and status chips. Make the primary Accept action visible on phone at 48px, sticky above safe area; secondary Request change / Decline below. | Token security, quote stripping, acceptance record, A4 print/proposal layout |
| 16 | **Overlays and modals** (`NewJobModal.tsx`, `ApprovalGateModal.tsx`, `SystemKitModal.tsx`, `CrewManagerSheet.tsx`, `JobFilesSheet.tsx`, `LogTimeModal.tsx`, `OneDriveSyncModal.tsx`, `SiteApprovalQueueModal.tsx`, `JobShell.tsx`) | All use the shared Modal/BottomSheet and form primitives: white, 12px radius, overlay shadow, one cobalt primary, clear labels. Remove dark glass. | Form logic and validation |
| 17 | **Cleanup** (`index.css`, `ui/tokens.ts`, legacy `Sidebar.tsx`, `TopBar.tsx`, `JobRail.tsx`, `JobShell.tsx`) | Delete `BENCH_*` and dark CSS once no screen uses them; remove `gradient`, glow and glass helpers; delete unused legacy shell components. Run the contrast and text-floor audit. Keep print CSS untouched. | All engines, data, routing and print output |

## 4. Owner taste questions — closed

The five questions from the review are answered. No design question blocks Phase 1 or Phase 2.

| Question | Answer | What it settles in the build |
|---|---|---|
| Light or dark work surfaces? | Whole app light. Dark only inside the 3D viewport. | No dark pages for Jobs, Leads, Schedule, Measure, Flashings or Order. Graphite is a viewport colour, not a page theme. The 2D CAD canvas stays light paper. |
| Spacious or compact? | Calm Capsule and Fergus spacing: roomier rows, 8px cards, comfortable inputs, depth one tap down. | 44px list rows, 40px inputs, 44–48px phone targets, 8px card radius, 12px panels, card padding 16px, no card-in-card. Advanced controls sit in sheets, panels or detail views. |
| Which action colour? | Deep cobalt `#0369A1` as the one action colour. | Primary buttons, active nav and links are cobalt. Sky blue is limited to the focus ring and charts. Amber, green, yellow and red are never filled action colours. |
| Phone start and tab order? | Phone opens on Field. Tab order stays Jobs, Field, Measure, Quote, More. | `App.tsx` defaults to `operation` on phone and on back/sign-in returns. `JobRail` keeps the order Jobs, Field, Measure, Quote, More; More holds Business, tools and company views. |
| Wall cladding 3D? | Read-only “Check walls” view. Wall Plan and elevations stay the edit home. Hide Walls behind a flag if area checks fail. | Section 5. |

## 5. Wall cladding 3D — simplify

**Decision:** simplify. Do not park wall take-off, and do not keep expanding the 3D wall editor.

### What is wrong today

- In the live 3D view at 1024px, the control panel covers most of the model. The 3D surface competes with the job bar, flow strip, 3D toolbar and right Check panel.
- `ExactRoofing3DViewer.tsx` carries lighting (Day/Cloud/Studio), shading (Shaded/Faces/CAD), environment (Studio/On-Site), weathering (New/Weathered), wall visibility, six wall filters (All Walls, Needs Detail, Returns, Parapets, Secondary, Wings), profile selection, colour swatches and material dock controls.
- `WallPlanWorkspace.tsx` and `WallElevationWorkbench.tsx` are two more large editors inside Measure. The owner calls the 3D wall view very buggy; adding more settings increases the bug surface without improving the common job.
- The wall geometry is still valuable. The after-fix captures in `docs/wall-3d-render-fix/` show walls rendering correctly, and wall take-off feeds cladding quotes and orders. The answer is a smaller, honest view, not removal of the whole feature.

### Target behaviour

1. **Edit in 2D.** `WallPlanWorkspace` (plan) and `WallElevationWorkbench` (elevations) stay the edit home for wall layout, openings, heights, zones and profiles. Take-off numbers come from the same wall engine.
2. **Check in 3D.** The 3D viewer gets one read-only wall mode, “Check walls”, opened from the 3D toolbar:
   - Toggles: Walls on/off, All walls / Needs detail.
   - Click a wall facet to show one badge: wall code, length × height, net cladding area, profile and colour.
   - One small summary line: wall count, net area, undetailed count.
   - Camera: orbit, pan, zoom, reset. No editing of profile, colour, lighting, weathering, environment or shading in wall mode.
   - No wall library controls, no wall elevation controls and no second toolbar. The roof studio controls remain for roof proposals.
3. **One data path.** The badge and summary read the same `wallCladdingEngine` and `wallTakeoff` results as the 2D plan, quote and order. No second calculation path in the 3D file.
4. **Fix only correctness bugs.** Limit 3D work to defects that change geometry or readout: opening holes, corner closures, roof and wall skin overlap, wall colour/profile mismatch, badge length or area errors, and first-render errors. Do not add new visual settings.
5. **Fallback flag.** If the wall mesh still fails area checks (facet area does not match the 2D wall result within the agreed tolerance, or corners and openings fail), hide the Walls layer behind a feature flag. The 3D view then shows roof only, with a plain note: “Wall 3D preview is hidden. Use Wall Plan or Elevation.” Wall Plan, elevation, wall take-off, quote and order keep working. The flag must never block a quote or order.

### Acceptance for the 3D change

- At 1024px and 1440px, the 3D viewport shows the model without a control panel covering it.
- A user can read a wall’s code, size, net area, profile and colour in one click.
- Wall mode has no profile/colour/lighting/weathering editing controls.
- Wall facet areas match the 2D wall result within tolerance; failures trigger the flag path.
- Roof-only 3D proposals and client portal 3D views are unchanged.
- Geometry and take-off engines used by quote and order are not changed in this design work; any shared-engine bug fix is a separate change with its own tests.

## 6. Scope guardrails

**Never change in this design work:**

- Geometry, roof, wall, flashing, offcut and section engines; the wall mesh geometry except bug fixes agreed for the 3D phase.
- Pricing matrix, quote maths, accepted-quote lock, quote versioning, server numbering and order guards.
- PDF and print layout, including `.proposal-*` print CSS and A4 proposal pages.
- Supabase schema, data model, routes and stored records.

**Design work may change:** layout, CSS tokens, component primitives, shell navigation, responsive classes, labels, empty states and presentation-only derived values.

## 7. Acceptance checks for the language

- No text below 11px on desktop or 12px on phone. Body text contrast at least 4.5:1.
- One light shell: one 56px top bar, one flat rail, one 48px job bar. No dark page backgrounds; graphite only inside the 3D viewport.
- One cobalt primary action per screen or card. No amber, green, yellow or sky filled buttons.
- One card, button, input, table, status chip, modal, sheet and empty-state component set.
- Phone opens Field (when signed in and no deep link applies). Tab order is Jobs, Field, Measure, Quote, More. Bottom bar is light, 56px plus safe area, with 44px or larger targets.
- No nested tabs. Record-level tabs are one underline row of 2–4 sections.
- No card-in-card. No `rounded-2xl` app surfaces or pill buttons.
- No raw floating-point tails in tables. Money, area, pitch and length use the formats in section 2.7.
- No text or control clipped at 360px, 390px, 430px, 1024px or 1440px.
- Keyboard focus visible on every control. Reduced motion respected.
- Every job shows one next action and one reason. A job is reachable from Field in two clicks or fewer.
- Print, PDF and proposal output unchanged.

## 8. Review evidence and limits

This language comes from a review of the live site at `https://apex-map-v1.vercel.app` and the `main` source at `89bf140`.

**Checked live at 1024×659:** Field, Next moves, New Enquiry, Lists menu (Job list, Leads board, Schedule, Site visits/Field Sheet), Business, Jobs, Measure (Plan, Check, 3D), Flashings, Quote, Order, Site, Library, Company Settings, Business details and Account.

**Checked from committed 390px captures:** Home, live job card, accepted quote, job cost report, purchase order detail and sales orders.

**Checked from source and docs:** shell and navigation (`App.tsx`, `AppTopBar`, `ToolRail`, `JobBar`, `JobFlowStrip`, `JobShell`, `JobRail`, `Sidebar`), design tokens and CSS, 3D viewer and wall builder files, `DESIGN_SPEC.md`, `DESIGN_ACCEPTANCE.md`, `APEX_FEEL.md`, `APEX_BEST_IN_CLASS.md`, `APEX_BACK_OFFICE.md`, `EXACTROOFING_DIRECTION.md` and `GOLD_STANDARD_DASHBOARD_REFERENCE.md`.

**Limits:** the preview width was fixed at 1024×659, so phone evidence came from committed 390px images. Some older `?tab=` views fall back to Field on the live build and were reviewed from source and captured screens. The client portal was not opened live. The app has no dark-mode switch and is light-only.

## 9. Build status

- **Phase 1** is the tokens, shared primitives, shell/bottom bar and PWA theme change that follows this document.
- **Phase 2** starts with Jobs and Field, then Business, Leads, Schedule and Site. Do not start Phase 2 in the Phase 1 PR.
- The owner deploys to Vercel by hand. Merged code is not live until he deploys.
