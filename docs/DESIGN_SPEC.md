# ApexMap / Archtech — Design Spec

Status: v1, from the interview on 13 Dec 2026.
Supersedes the dark direction in `docs/GOLD_STANDARD_DASHBOARD_REFERENCE.md` and the three images in `docs/gold-standard/`. Those files describe the look that the owner rejected. Do not copy them.

## 1. What was wrong

Seen in the running app:

- Quote has five navigation layers: job list, two "Ops Field" bars, status strip, tool tabs, document tabs. The quote starts 190px down.
- Measure gives the canvas 34% of the width at 1440px. The job list, workspace and checklist take the rest.
- Meta text is 9–10px. Many labels are blue-grey on near-black.
- Home has four large summary tiles. Each holds one number and a lot of empty space.
- The white quote document floats inside a dark shell. Two themes fight on one screen.
- The dark glass, glow and bento tiles are a generic AI dashboard look. It does not say roofing, steel or New Zealand.

## 2. Decisions from the interview

| Question | Decision |
| --- | --- |
| Most used screens | Measure / CAD, Quote builder |
| Look | Site office light |
| Navigation | Keep a tool rail. One flat rail, no groups. |
| Automation | Pick the next job, the next step, and the quote lines and price |
| When unsure | One suggestion, with the reason and a Fix button |
| Job board | Plan wall: roof-outline tiles grouped by stage. Not columns. |
| Measure layout | Figma style: canvas first, tools on a thin bar, panels on demand |
| Quote first view | Summary: price, margin, what changed, one action |
| Phone | Everything must work: progress, photos, checks, measure, quote |
| References | Figma, Fergus |

## 3. Principles

1. One job in focus. The job is the unit of work, not the tool.
2. Canvas first. The frame stays quiet and gives space to the work.
3. One next action per job. The app names it. The user does not hunt.
4. Dense, not cramped. Dense means many facts on one screen, not small text.
5. Paper, not neon. Light surfaces, ink lines, one cobalt accent.
6. Automation shows its work. Every auto-filled value is marked and can be undone.
7. Color means state. Color is not decoration. Stage is text. Only blocked, due and done get color.
8. No new features. This is a redesign of the shell, the CSS and the three main screens.

## 4. Look: Site office light

### 4.1 Color tokens

| Token | Value | Use |
| --- | --- | --- |
| `--paper` | `#F5F2EC` | App background |
| `--surface` | `#FFFFFF` | Cards, tables, documents |
| `--raised` | `#FAF8F4` | Toolbars, panels |
| `--sunken` | `#EDE9E1` | Wells, canvas frame, table headers |
| `--ink` | `#16181B` | Main text |
| `--ink-2` | `#3D434A` | Secondary text |
| `--muted` | `#5A6270` | Meta text, labels |
| `--line` | `#DED9CF` | 1px borders |
| `--line-strong` | `#BDB6A8` | Inputs, selected borders |
| `--cobalt` | `#0369A1` | Primary action, active nav, links |
| `--cobalt-hover` | `#075985` | Hover and pressed |
| `--cobalt-tint` | `#E8F1F9` | Active nav background, selection |
| `--danger` | `#B42318` | Blocked text |
| `--danger-tint` | `#FEF3F2` | Blocked background |
| `--warning` | `#B54708` | Due text |
| `--warning-tint` | `#FFFAEB` | Due background |
| `--success` | `#067647` | Done text |
| `--success-tint` | `#ECFDF3` | Done background |

Rules:

- No gradients. No glow. No glass blur. No pure black. No purple.
- White text only on cobalt fills. Cobalt `#0369A1` with white passes contrast.
- Use `--muted` for meta text, never lighter.
- Keep the Archtech logo and the cobalt family. The brand blue `#0284C7` stays as the focus ring and chart accent only.
- The old `--bench-*` dark tokens stay in the code until the last screen moves. Then delete them.

### 4.2 Type

- UI face: Plus Jakarta Sans. Keep it. No new font.
- Numbers: JetBrains Mono, `font-variant-numeric: tabular-nums`. Money, area, pitch, counts, quote numbers.
- Addresses stay in the UI face.

| Role | Size / line | Weight | Use |
| --- | --- | --- | --- |
| Micro | 11 / 14 | 600, caps, +0.06em | Table heads, badges only |
| Meta | 12 / 16 | 400 | Specs, dates, reasons |
| Body small | 13 / 18 | 400 | Secondary rows, fields |
| Body | 14 / 20 | 400 | Default UI text |
| Control | 14 / 20 | 600 | Buttons, tabs |
| Section | 20 / 26 | 600 | Section titles |
| Page | 24 / 30 | 700 | Page titles |
| Job | 32 / 38 | 700 | Job address on job home |
| Figure | 32 / 36 | 500, mono | Quote total, big metric |

- No text below 11px, on any screen.
- On phone, no text below 12px.
- No weight 800. No all-caps sentences. Caps only for 11px labels.
- Maximum two type sizes in one row.

### 4.3 Space, size, line

- Base 4px. Rhythm 8px. Use 4, 8, 12, 16, 24, 32, 48.
- Page padding: 24 desktop, 16 tablet, 12 phone.
- Card padding: 16. Panel padding: 16. Section gap: 32.
- Row height: 40 table, 44 list, 48 phone.
- Controls: 36 high desktop, 44 phone. Minimum hit area 44 on touch.
- Radius: 4 inputs and chips, 6 cards and tiles, 8 panels and modals. No `rounded-2xl` on app surfaces. No pill buttons.
- Borders: 1px. Selected state: 2px cobalt. No 2px decoration.
- Shadow: overlay only, `0 8px 24px rgba(20,23,26,0.08)`. Cards use borders, not shadows.
- Focus: 2px `#0284C7` ring, 2px offset. Always visible on keyboard focus.
- Motion: 120ms hover, 180ms panel, ease-out. No spring, no bounce. Respect `prefers-reduced-motion`.

## 5. Shell and navigation

```
┌──────────────────────────────────────────────────────────────┐
│ Logo   [ 88 Matakana Valley Rd ▾ ]     Search ⌘K   Help  MK │ 56
├───────────────┬──────────────────────────────────────────────┤
│ Field         │                                              │
│ Jobs          │                                              │
│ Measure       │   page                                       │
│ Flashings     │                                              │
│ Order         │                                              │
│ Quote         │                                              │
│ Site          │                                              │
│ Library       │                                              │
│ Company       │                                              │
└───────────────┴──────────────────────────────────────────────┘
```

- One top bar, 56px. Logo, job chip, search, help, account. Nothing else.
- One left rail, 216px. Flat list, icon + label. No groups, no accordions, no hover flyouts.
- Rail order: Field, Jobs, Measure, Flashings, Order, Quote, Site, Library, Company.
- Tools act on the active job. If there is no active job, the tool asks for one with the job picker.
- Active item: cobalt text, 2px cobalt bar on the left, `--cobalt-tint` background.
- Rail collapse control at the bottom. Collapsed width 64px, icons with tooltips.
- Inside a job: one job bar, 48px: back, job name, stage chip, next action, overflow. No second bar.
- No tool tabs inside a job. The rail switches tools. No document tabs. No status strip in the header.
- Remove the duplicate "Ops Field" bar and the small stage dots from the header.
- Cmd/Ctrl+K command palette stays. It is the power path, not the main path.
- Phone: bottom tab bar with Field, Jobs, Measure, Quote, More. Job bar becomes one row with a sticky next action.
- Breadcrumbs only where needed: Field / Jobs / Job. No fake breadcrumb buttons.

## 6. Field: the plan wall

```
Field                                    7 jobs · 0 blocked · 1 due
[All 7] [Blocked 0] [Due 1] [Quotes 3]        Search      + New job
STAGES  All 7  Measure 1  Quoting 1  Quote Sent 1  Pre-Start 1  On-Site 1  QA 1
NEXT MOVES
1  88 Matakana Valley Rd — roof model not saved     [Model roof →]
2  14 Buchanan Rise — delivery date empty           [Set delivery →]
ALL JOBS 7 · $859k
┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐
│ roof outline │ │ roof outline │ │ roof outline │ │ roof outline │
│ On-Site $95k │ │ QA      $82k │ │ Pre-Start …  │ │ Measure …    │
│ 88 Matakana… │ │ …            │ │ …            │ │ …            │
│ [Next action]│ │ [Next action]│ │ [Next action]│ │ [Next action]│
└──────────────┘ └──────────────┘ └──────────────┘ └──────────────┘
```

- No four summary tiles. One line of counts under the title: jobs, blocked, due, quotes.
- Filter chips with live counts. Search. New job.
- One quiet stage strip under the filters. It shows a count per stage and filters the wall. The active stage is a cobalt tint, not a section.
- One wall of tiles. Do not split it into stage sections. With one job per stage the page goes empty. Grouping lives in the stage strip. The tile carries the stage chip.
- "Next moves": up to three jobs that need a move. The reason explains why the job is on the list. The button is the next step. If nothing needs a move, say so.
- Tile: 264px minimum width, white, 1px border, radius 6. The job's roof plan is the hero: 96px tall. Draw the saved model planes with thin ink strokes, 20% plane fills and A–D codes. If there is no saved model, draw the same starter preset the Measure screen opens. No icons, no glow.
- Tile content: stage chip, urgency flag, address (14/600), client (12 muted), specs (11 mono), value (13 mono), reason (11), next action (11 button).
- Order in the wall: blocked, then overdue, then due, then value. Deterministic.
- Click the tile to open the job. The action button runs the next step. A completed job shows "Open job".
- Hover: border becomes `--line-strong`. No lift, no scale.
- Empty stage: the chip hides. Empty wall: one line and a reset button.
- Columns: 4 at 1440, 3 at 1200, 2 at 900, 1 at phone.
- If a job has no roof model: draw a top-down schematic. Say "Roof model not saved" when the next action is Measure.
- Use the existing roof polygons when present. Do not build new geometry.

## 7. Measure: canvas first

```
┌────────────────────────────────────────────────────────────┐
│ ← 88 Matakana…   Measure   ↶ ↷   100%   Check 5  3D  Save │ 48
├──┬───────────────────────────────────────────────┬─────────┤
│▐ │                                               │ CHECK   │
│▐ │            canvas, paper grid                 │ 5 open  │
│▐ │                                               │ Fix     │
│▐ │                                               │ TOTALS  │
├──┴───────────────────────────────────────────────┴─────────┤
│ 365 m² · 6° · 4 faces · 3.2 m eave        25.4 m selected  │ 28
└────────────────────────────────────────────────────────────┘
```

- The canvas takes all space. Target: at least 65% of the width at 1440.
- No job list inside Measure. The rail and job bar hold the job.
- Top bar, 48px: back, job name, tool, undo, redo, zoom, Check chip, 3D, Tables, Save, overflow. One row.
- Left tool strip, 44px, floating on the canvas: select, draw, split, move, measure, delete. Icon + tooltip + shortcut.
- Right panel, 320px, collapsible. One panel, no tabs. Sections: Blockers (max 3, each with Fix), Completeness, Totals.
- Bottom status bar, 28px: area, pitch, faces, eave height, selection. Mono 11–12px.
- Canvas: `--paper` with a 24px grid, major line every 120px. Roof fills are muted (cobalt, teal, amber, violet at 12–16%). Edges are ink 1.5px. Selection is cobalt 2px. Ridge solid, hip dashed, valley dotted. Show the legend in the panel, not on the canvas.
- No neon colors. No glow on selected faces.
- The checklist becomes "Check": open blockers first, then completeness. Each item has one Fix.
- Takeoff opens as a sheet over the canvas. It does not squeeze the canvas.
- Mobile: canvas fills the screen. A bottom sheet switches Tools, Check, Takeoff. 44px controls. Pan with one finger, zoom with two.
- Keep the engine and the geometry logic. Change only layout, styles and panel order.

## 8. Quote: summary first

```
Quote Q-2026-092 v2   [Accepted]              [Preview] [New version]
Julian & Sarah Vance · 88 Matakana Valley Road
┌────────────────┬────────────────┬─────────────────────────────┐
│ $82,642        │ 17.2%          │ Sent 21 Sep · valid 30 days │
│ incl GST       │ margin         │ Locked                      │
└────────────────┴────────────────┴─────────────────────────────┘
MODEL CHANGED — 2 lines are out of date                    [Update]
SCOPE
1  Architectural Standing Seam Roofing      $21,849   auto
2  Architectural Wall Cladding               $9,735   auto
LINE ITEMS  (expand)
                                            CLIENT & DELIVERY
                                            files, validity, actions
```

- One page, max width 1100. White on paper. No dark shell.
- Header: quote number, version, status, client, address. Primary action: Send or New version. Secondary: Preview.
- Summary band: total, margin, status/validity. Three facts, not four equal tiles.
- Then "What changed" when the model or revision moved. One action: Update quote.
- Scope packages with "auto" labels. Line items in a collapsed section. Inline edit, 40px rows, sticky head and total.
- Right column 300px: client, delivery, validity, files, actions. Stacks below on narrow screens.
- No tabs for Summary / Full Editor / Proposal. The page is the summary. Proposal opens a print preview overlay.
- The quote PDF and print layout do not change.
- Auto-filled lines get an "auto" mark and a "From takeoff" tooltip. Edit is allowed. Recalc is instant.
- Locked or accepted quotes never change without a confirmation dialog.

## 9. Automation

- One component: Next move. Title, reason, confidence, primary action, "Not now".
- It appears in the Field "Next moves" strip, in the job bar, and on plan tiles. One per job.
- Reasons use trade words: "Completion overdue 23 days", "Delivery date is empty", "3 ridge caps unassigned", "Quote 15% built".
- If the app is unsure: show one suggestion with a reason. Never a blocking modal. Never a silent change.
- Auto changes are visible: "Auto-filled 12 lines from takeoff — Review", with Undo.
- Rules: read the existing signals. Do not change pricing or geometry logic. Do not send, lock or delete without a click.

## 10. Phone

- Bottom tab bar: Field, Jobs, Measure, Quote, More. 56px + safe area.
- Page padding 12. Cards full width. Tables become stacked label/value rows.
- Sticky action bar above the tabs: the job's next action.
- Measure: full canvas. Bottom sheet with Tools / Check / Takeoff. 44px targets. Photo capture from the sheet.
- Quote: summary and actions first. Line items in a sheet. Approve is sticky.
- Offline: one clear banner, the send button disabled with a reason, queued count.
- No hover-only actions. No swipe-only actions. Every action has a label.
- Test at 360, 390 and 430px. No horizontal scroll.

## 11. Code plan

- `src/index.css`: add `@theme` tokens for paper, surface, ink, line, cobalt, state colors. Add the grid and print styles. Remove gradient and glow helpers when the last screen moves.
- `src/ui/tokens.ts`: replace `BENCH_*` with `UI_*` tokens for spacing, control sizes, surfaces, text, focus.
- `src/App.tsx`: one shell. Remove the second header and the duplicate "Ops Field" bar. Keep routing and state.
- `src/components/Sidebar.tsx`: flat rail. Remove accordions, flyouts and groups.
- `src/components/StageRail.tsx`: reduce to the job bar and next action. Remove the stage dots and the second row.
- `src/components/JobShell.tsx`: one job bar, one content area. Remove the tool tab row.
- `src/components/ops/*`: rebuild Field as the plan wall. Keep `ops/signals.ts` and `ops/fieldModel.ts`.
- `src/components/exactroofing/ExactRoofingHub.tsx` and `ExactRoofingCanvas.tsx`: move to the Figma layout. Keep the engine, geometry and shortcuts.
- `src/components/QuoteBuilder.tsx`: summary first. Remove document tabs. Keep totals and version logic.
- Do not touch: geometry engines, pricing matrix, quote math, Supabase, MCP, PDF generation.

## 12. Order of work

1. Tokens and shell: top bar, rail, job bar. Remove duplicate bars.
2. Field: plan wall, next moves, filters.
3. Measure: canvas layout, tool strip, check panel, status bar.
4. Quote: summary, scope, line items, preview.
5. Phone pass for these four screens.
6. Remaining screens: Library, Company, Settings, Admin, Schedule, Site, Client portal, Flashings workshop.
7. Cleanup: delete dark tokens, remove gradients and glows, check print, run the contrast audit.

## 13. Acceptance checks

- No text below 11px. No grade below 4.5:1 for body text.
- One top bar, one rail, one job bar. No nested tabs.
- Measure canvas at least 65% of width at 1440.
- Every job shows one next action and one reason.
- A job is reachable from Field in two clicks or fewer.
- Phone: 44px targets, no horizontal scroll at 360px.
- No dark surfaces, gradients, glows or glass left in the app.
- Quote PDF and print output unchanged.
- Keyboard focus visible on every control. Reduced motion respected.

## 14. Assumptions

- Keep Plus Jakarta Sans and JetBrains Mono.
- Keep the logo and cobalt brand family.
- Light theme only. No dark mode.
- The client portal follows the same light system.
- English only.
- The CAD sheet is light paper. Roof colors are muted.
- No new backend or AI features. The automation uses existing signals.
