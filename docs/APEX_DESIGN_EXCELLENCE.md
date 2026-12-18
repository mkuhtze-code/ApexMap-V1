# Apex Design Excellence Study

**Date:** 18 December 2026  
**Baseline:** `main` at `94e4c5b`, after Phase 1–3 merged  
**Scope:** design study only. This changes no app code, engine, schema, price, or PDF.  
**Evidence:** the current source, the Phase 2 and Phase 3 captures in `docs/`, and earlier back-office captures where later phases have not yet replaced the screen. The live site was not opened for this study.

## 1. The short answer

Apex can be the best daily roofing job system in New Zealand for the work it already does. It does not need a new engine, a new dashboard, or more AI. It needs the calm surface and the deep cockpit to become one product on every screen.

**Current design score: 7/10. Reachable with design work only: 9/10.**

- The job graph is strong: roof model, take-off, quote, order, flashing detail, cut list, site record, and cost sit on one job. That is a 9/10 foundation.
- The new shell, Field, Jobs, Measure, Flashings, and Order show the right direction. They can feel fast and calm. That is an 8/10 surface.
- The whole app is not yet at that level. More than 60 component files still use old palette classes or dark surfaces. Long-run tables, Flashing rules, the AI modals, wall profile management, Quote, Site, Library, and back office still feel like earlier products. That pulls consistency to 6/10.
- There are concrete Phase 3 defects. The light Measure toolbar, 3D dock, and inspector still contain the undefined class `text-white-2` and `hover:text-white` on light surfaces. In the 3D dock, the selected “Cloud” control is `bg-raised text-white`. The “Check walls” button uses `text-white-2` and `hover:text-white`. These are not taste issues. They are usability bugs.
- The deep tools are real. They earn their place. They do not earn a place on the first screen of a job. A fitter on a roof and an estimator at a desk should both get a calm first screen, then one tap into the depth they need.

**10/10 is not the goal.** That would mean matching Capsule on CRM breadth, Fergus on accounting and scheduling breadth, or Linear on software-team workflows. Apex should not chase those. The goal is to be unmistakably the best at one roofing job, from first measure to final cost. On that goal, 9/10 is realistic without changing the engines.

The one-sentence standard:

> **A user should know which job they are on, what to do next, why it matters, and what it costs in five seconds. Everything else should be one clear tap away, never in the way.**

## 2. The standard of excellence we hold Apex to

These are the tests every Apex screen must pass. They turn the owner’s rule — “a Boeing 737 cockpit inside, an RC car outside” — into checks a designer or future chat can apply.

1. **One job in focus.** Every screen answers one question. Field: what needs me now? Measure: is this roof right and ready? Order: is this order correct from current counts? Quote: what will the customer pay, and what do we make? Site: what is today’s work and what changed? If a screen answers two unrelated questions, it fails.
2. **One next action, with its reason.** The action and the reason must agree. “3 blockers open” with “Assign structural flashings” is not one next action. It is a guess. The reason names the block. The button fixes that block.
3. **The five-second test.** On a phone at arm’s length, a user can read the job, the next action, and the key number in five seconds. On desktop, the same facts are visible without opening a tab, drawer, or panel.
4. **Cockpit inside, RC car outside.** The normal screen shows the next action and the few facts needed for it. Checks, line items, rules, full cut lists, cost detail, and history sit one tap down in a drawer, sheet, or detail view. Depth must not be deleted. It must be moved out of the way.
5. **Fast hands.** A repeat user pays no daily tax. Desktop has a keyboard path for every common action, a command palette that teaches shortcuts, and 36–40px controls. Phone has 44px minimum targets, 48px primary actions, and no horizontal scroll at 360–430px. A table is never the main phone surface.
6. **Trust on the surface.** Numbers show their source and time. An order says which model revision it came from. A recommendation says why and whether it is auto or user-set. A test email is called a test. A status says what evidence proves it. No label claims more than the stored record can prove.
7. **Calm by default.** Light shell, paper background, white cards, ink text, hairline borders, deep cobalt `#0369A1` as the only filled action colour. Colour means state, not decoration. Dark lives only inside a technical viewport. Type is never smaller than 11px on desktop or 12px on phone. No gradients, glow, glass blur, or card-in-card.
8. **Roofing native.** The plan is the hero. The cut list speaks in sheet marks, cut lengths, rake angles, and offcut destination. A flashing speaks in profile, girth, fold, colour, and stick length. A quote speaks in scope, inclusions, exclusions, validity, and payment. Generic SaaS patterns are rejected unless they make this trade faster or more accurate.
9. **Earn its place.** Every element must help a user decide, act, or trust. If removing it loses none of those, cut it. A second chart, a second primary button, a decorative badge, a duplicate filter row, or a chat panel with no proof is dead weight.
10. **One product.** The same card, button, table, chip, modal, error, and empty state work on every screen. A screen is not “done” because one happy path looks right. Its empty state, loading, error, stale, read-only, and phone states must also use the language.

### What not to copy

- Not Capsule’s CRM breadth, shared inbox, or marketing features.
- Not Fergus’s accounting suite, scheduling depth, or every job field.
- Not Linear’s dark default or developer density.
- Not chatty AI, generated compliance sign-off, or “prompt to roof” as a primary path.
- Not enterprise admin controls on the site screen.

## 3. Fifteen craft lessons from the best, and where each lands in Apex

Each lesson names a real, checkable source. Each one lands on a specific Apex screen. Each one also says what to reject, so the lesson does not turn into copying.

| # | Craft lesson | Source and what it says | Where it lands in Apex | Reject |
|---|---|---|---|---|
| 1 | **Do not compete for attention you have not earned.** Work content leads. Navigation and chrome recede. | Linear, [“A calmer interface for a product in motion”](https://linear.app/now/behind-the-latest-design-refresh): “not every element of the interface should carry equal visual weight”; navigation and tabs were made dimmer and more compact so the work takes precedence. | Field (one filter row, not three), Measure 3D (one dock, not two rows plus a studio panel), Quote (one summary band, not four stacked bars), Order (one primary). | Linear’s dark default and very small type. Apex is a light, outdoor trade tool. |
| 2 | **A command palette is a front door and a teacher.** It finds any action and shows the shortcut next to it. | Superhuman, [“Speed Up With Shortcuts”](https://help.superhuman.com/hc/en-us/articles/45191759067411-Speed-Up-With-Shortcuts): Cmd/Ctrl+K opens Command, and “watch the letter that appears on the right — that’s the shortcut.” | `SmartCommandPalette`: add “next move for this job”, “open Measure”, “open Order”, “copy cut pack”, “issue quote”, and show the shortcut on each row. | Email triage language, inbox-zero metaphors, and shortcut overload on phone. |
| 3 | **Every common desktop action has a keyboard path, and the mouse is never required.** | Linear, [“Invisible details — Building contextual menus”](https://linear.app/blog/invisible-details): “You can take almost every action in Linear without lifting your fingers off of the keyboard.” Context menus also teach shortcuts. | Jobs list, Field, Measure tools, 3D camera, cut pack, quote lines, flashing assignment. Keep Cmd/Ctrl+K and add visible shortcut hints in menus. | Hiding the mouse path. Every action must still work by click or tap. |
| 4 | **Touch targets are at least 44×44 points.** A small icon needs a big hit area. | Apple Human Interface Guidelines, [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons): “a button needs a hit region of at least 44x44 pt.” | 3D dock buttons, Measure toolbar, Flashings leg controls, wall profile editor, quote accept, old modals, cut-list status controls. The 3D dock still uses `px-2 py-1 text-[11px]` controls, roughly 24px high. | Making every desktop control huge. Desktop can use 36–40px controls; phone and gloved use needs 44–48px. |
| 5 | **One thing per page for decisions, not for records.** Split a hard choice into small steps; do not split a job record into fragments. | GOV.UK Design System, [“One thing per page”](https://designnotes.blog.gov.uk/2015/07/03/one-thing-per-page): one question per page works better on mobile and for errors, branches, and saving progress. | Use it for the measure blocker flow, quote issue steps, supplier order, and wall-profile add/edit. Do not use it to break the job card, client history, or quote summary into a wizard. | Turning a job record into eight wizard pages. Estimators need the whole record in view. |
| 6 | **Show an error summary with links, and put the fix beside the field.** | GOV.UK Design System, [Error summary](https://design-system.service.gov.uk/components/error-summary): show all errors at the top, link each one to the answer, and show an inline message at the field. Shopify Polaris, [Error messages](https://polaris.shopify.com/content/error-messages): be specific and “place the error close to what needs fixed.” | Measure Check: one blocker summary. Each item jumps to the face, edge, flashing, or wall. Order: one guard summary with the reason and a link to the fix. Quote: field-level and summary errors. | Red banners that only say “failed”. Repeated top and inline lists that say the same thing twice. |
| 7 | **An empty state is the first action, and it has one primary call to action.** | Shopify Polaris, [Empty state](https://polaris.shopify.com/components/structure/empty-state): explain the feature, show the steps to activate it, and “use only one primary call-to-action button.” | Order: “No roof model saved yet” with one “Open Measure”. Jobs follow-up, Leads, Sales orders, Purchase orders, and Flashings orders get the same component. | Illustrations with no job. Two “Open Measure” buttons on one empty screen. |
| 8 | **Cut words first. Be specific, plain, and useful.** | Shopify Polaris, [Content fundamentals](https://polaris.shopify.com/content/fundamentals): “Approach content like Jenga. What’s the most you can take away before things fall apart?” [Error messages](https://polaris.shopify.com/content/error-messages) says avoid jargon like “invalid” and give the next step. | Replace “area sanity check”, “specificity + priority”, “Rule ID”, “stage assistant”, “Override conflict”, “Model roof geometry”, and “TRS Plumbdeck Trapezoidal 0.55mm” on the calm surface with plain trade words. Keep exact technical detail in the inspector. | Dumbing down real engineering facts. The numbers and profile names stay exact where they matter. |
| 9 | **Guide input on a phone, validate at the right time, and never wipe what was typed.** | Stripe, [Mobile checkout UI](https://stripe.com/resources/more/mobile-checkout-ui): use the right keyboard, format as the user types, validate mistakes early, and keep the user’s input when there is an error. | Wall profile editor, flashing assignment (stick length, quantity), supplier invoice cost, site capture, quote line edits. Numeric keyboards for lengths and money. Preserve drafts on error. | Checkout conversion tricks, countdown timers, or urgency pressure. A roofer is not a shopping cart. |
| 10 | **Show every part of the money, up front.** | Wise, [Fees & Pricing](https://wise.com/pr/pricing): “Always know what you’re paying upfront”; its calculator shows the fee and rate before the user commits. | Order: supplier branch, freight, free-freight threshold, freight added or included, ex-GST, GST, total. Quote: total, GST, GP $ and %, validity, deposit. Job cost: quoted, approved variations, actual cost, margin before invoice. | Wise’s marketing copy or currency switcher. Apex shows NZD and the GST basis without decoration. |
| 11 | **A suggestion stays a suggestion. Show the match, let the user review, and keep it reversible.** | Xero Central, [Reconcile your bank account](https://central.xero.com/s/article/Reconcile-your-bank-account?userregion=true): Xero suggests matches from bank rules and similar transactions; the user accepts or creates. Xero’s [Auto Bank Reconciliation update](https://blog.xero.com/product-updates/auto-bank-rec-updates) keeps “every decision visible and reversible.” | Flashing recommendations, “Assign standard flashings”, order guards, AI roof suggestions, wall profile defaults. Show source, reason, confidence, and an `AUTO` mark with undo. A user override is labelled `USER`. | Silent automation. Auto-created lines that look user-set. Any auto rule that cannot be undone. |
| 12 | **The job card is the home for the whole job.** Scope, directions, notes, history, photos, costs, and time live on one record. | Fergus, [Job tracking](https://fergus.com/features/track-manage-jobs): “Everything related to a job in one place”; [The Job Card help](https://help.fergus.com/en/articles/1895381-how-to-create-a-job-and-maintain-its-job-card) calls it the main workspace and “a central hub for all job details, documents, and updates.” | Job Brief, Field Sheet, Site, and Job Cost should feel like parts of one job card. Today’s Plan, next action, quick capture, scope, cost, and history are one story. | Fergus’s full accounting and scheduling suite. Apex keeps its own roof engine and job line. |
| 13 | **One record, one history, one next task.** | Capsule CRM, [Contact management](https://capsulecrm.com/features/contact-management-software/): every interaction is stored against the contact record. [Navigating Capsule](https://capsulecrm.com/support/setup-and-configuration/navigating-capsule) sets a record as facts on the left, history in the centre, and tasks on the right. | Client and job record: one timeline for quotes, replies, variations, orders, notes, and site events. “Next moves” reads the real last contact and due date, not just a count. | Capsule’s sales pipeline and marketing tools. Apex is a job system, not a CRM replacement. |
| 14 | **One drawing becomes the job pack, the order, and the quote. Do not ask for the same number twice.** | RoofMap, [homepage](https://roofmap.co.nz/): “One real job, from the aerial to the order”; the drawing becomes sheet layout, cut lists, flashing schedule, order, and customer quote. [Roof measuring](https://roofmap.co.nz/features/roof-measuring): calibrate one known length, then the rest follows. | Measure → Flashings → Order → Cut pack → Quote. Every downstream screen shows the source revision and a “from current model” mark. Quote, order, and cut list never ask for the same count again. | Per-roof measuring fees, merchant-only ordering, and consumer quote options that Apex does not price yet. |
| 15 | **Trade speed beats drawing ceremony.** Tap the shape, edit the numbers, save it once, and send a clean order. | Flash.It, [Features](https://flashit.app/features): “Draw it once. Never redraw it again”, “Tap. Adjust. Done.”, and the same view for crew and office. [Flash.It home](https://www.flashit.com/): “Simply tap on the grid to enter your shape, then edit the numbers that need editing.” | Flashing Assignment and Designer: start with the recommended profile and last-used colour, let the user change stick length and quantity by number, and draw only when the library has no match. Wall profiles: one add/edit flow with preview. | A full CAD editor as the first step for every ridge flashing. Most flashings should be picked, not drawn from scratch. |

## 4. What the code and screens show today

Five findings shape the audit below.

1. **The light conversion missed some classes, and the test misses them too.** `text-white-2` is not a token. `hover:text-white` puts white text on a white or paper surface. The pattern appears in `MeasureToolbar.tsx`, `ExactRoofingInspectorDrawer.tsx` (21 matches), `ExactRoofing3DViewer.tsx` (8), `ExactRoofingCanvas.tsx` (34), `WallPlanWorkspace.tsx` (5), `SiteMeasureCheckView.tsx` (6), and other files. In the 3D dock, the selected “Cloud” control is `bg-raised text-white` (line 1662). The Phase 3 contract test checks for old palette names, dark hex, and tiny text, but it does not catch this. The fix belongs in the next UI phase, not this study.
2. **The Phase 3 surface is calmer, but the cockpit is still loud.** The Measure desktop screenshot still has a full toolbar, a right Check panel, a top-left title badge, a compass, and a two-row 3D control dock. The 3D dock’s controls are about 24px high. The plan Check panel repeats a large blocker banner and a list of the same blockers. “Check walls” sits inside a crowded dock among lighting, shading, spin, and Studio controls, and uses the broken light classes.
3. **Old screens still look like a second app.** `FlashingRulesModal.tsx` is dark glass with three filled primaries. `RoofingAiCopilotModal.tsx` is a dark modal with a gradient icon, `rounded-3xl`, and labels like “Gemini 3.8 Logic”. `SectionCutListDrawer.tsx` is dark glass with a green export button. `LongRunCutLists.tsx` is a light table with `rounded-2xl`, a dark header, 9–10px text, purple, amber, indigo, sky, and emerald pills. More than 60 component files still contain legacy palette or dark-surface classes.
4. **Duplicate actions and empty states still exist.** `TakeoffOrderStage.tsx` shows “Open Measure” in the header (`~line 638`) and again in the empty state (`~line 651`). With a BOM it shows two filled cobalt actions (“Crew Pack PDF” and “Ready to send”), plus “CSV”, “Flashing PDF”, and “Build Quote” in one row. The screen has no single answer to “what do I press next?”
5. **The site screen carries too many jobs.** In `OnsiteJobHub.tsx`, the “Files” tab renders the full `RoofMapOffcutVisualizer` studio and the plan markup tool. The “Commercials” tab renders sheet order, flashing order, the embedded flashing workshop, the cut list, and the purchase-order log in one scroll. The tab names do not tell the truth about what is inside.

### How to read the audit

- **One job** is the single question the screen should answer.
- **K** = keep and elevate. **M** = merge. **D** = demote. **C** = cut or move out.
- “Elevate” means keep the element and make it clearer, faster, or more trustworthy. It does not mean add decoration.
- Scores are for design fitness, not code quality. A low score on an old screen does not mean its engine is weak.

### 4.1 Shell, daily lists, and measure

| Screen or panel | One job | Earn its place: keep, merge, demote, cut |
|---|---|---|
| **Global top bar** (`AppTopBar`) | Orient, switch job, search, account. | **K:** logo, job chip, search with `⌘K`, account. **M:** job chip and search into one compact left cluster. **D:** settings icon on phone (it is in More). **C:** no second breadcrumb or page title. |
| **Desktop tool rail** (`ToolRail`) | Move between company views and the active job’s tools. | **K:** flat rail, cobalt active state, 10 items. **M:** no-job tool click opens the job picker. **D:** admin and learning items stay in Company. **C:** `wall_profiles` missing from `LIBRARY_TABS`; add it or the rail loses its active mark. |
| **Job bar** (`JobBar`) | Which job, where it is, one next move. | **K:** street, step, value when it fits, one cobalt primary, overflow. **M:** value into overflow below `xl`. **D:** assign and logistics stay in overflow. **C:** any second flow strip. Fix: the primary must match the job reason, not a generic target tool. |
| **Phone tabs and More** (`JobRail`) | Thumb navigation. | **K:** order Jobs, Field, Measure, Quote, More; Field default; 56px light bar. **M:** More into “Job”, “Business”, “Setup”. **D:** admin keys and learning behind an Admin group. **C:** the old `Sidebar` slide-over that still opens from Measure (`App.tsx:1486`). |
| **Command palette** (`SmartCommandPalette`) | Find any job or action without the mouse. | **K:** Cmd/Ctrl+K, search, recent jobs and tools. **M:** “next move” actions with the job name. **D:** settings pages rank below jobs and job actions. **C:** any help article that is not an action. |
| **Field** (`OpsField`) | What needs me now, and what is the next move? | **K:** Next moves, plan hero, street, stage, value, reason, one action. **M:** status pills, stage chips, search, Lists, and New Job into one filter row plus a Filters sheet. **D:** New Job to the top bar or More; progress percent; “Business” toggle (it duplicates the rail and phone More). **C:** the raw `×` that hides a job with no restore; the “3 quotes · 7 leads” count line; stage chips from the calm surface. |
| **Business** (`BusinessDashboard`) | Am I okay today, and where is the money? | **K:** 2–4 headline facts, work list, drill-down sheet. **M:** home and business into one page named Business. **D:** secondary charts and historic KPIs. **C:** the old KPI tile page and 9–11px helper text. |
| **Jobs list** (`JobStatusBoard`) | Track every job, especially open quotes that need a follow-up. | **K:** list/board switch, quote follow-up list, stage grouping, one follow-up action. **M:** the Enquiries view into Leads; duplicate status and stage filters into one filter row. **D:** board view on phone; keep list first. **C:** a column total that does not name its money basis. |
| **Leads** (`LeadPipeline`) | Turn an enquiry into a measured job. | **K:** board/list, stale flag, New Enquiry, next follow-up. **M:** duplicate enquiry views with Jobs. **D:** lead score or decorative stage colour. **C:** a fixed follow-up date the user cannot edit or close. |
| **Schedule and site visits** (`ScheduleCalendar`, `ScheduleSiteHub`, `MobileSiteVisit`) | Know who is where and what happens next. | **K:** Week/Crew/List, crew filter, day columns. **M:** Site visits into Schedule as a view or filter. **D:** month grid on phone. **C:** extra sub-tabs and yellow or red headings. |
| **New Enquiry** (`NewJobModal`) | Create a lead in under a minute. | **K:** name, phone, address, source, one cobalt create action. **M:** contact and site fields into one card. **D:** optional CRM fields behind “More”. **C:** dark dialog, black primary, two equal actions. |
| **Measure: Plan** (`ExactRoofingHub`, `ExactRoofingCanvas`) | Trace and correct the roof with proof. | **K:** plan canvas as hero, Trace roof, Undo, Save, Plan/Check/3D, Tools, selected-face inspector. **M:** the blocker count on Check into one summary. **D:** output tools and presets into Tools. **C:** Flashing rules and “Stage assistant” from the job tools; duplicate group tabs; `text-white-2` and white hover in the toolbar. |
| **Measure: Check panel** (`ExactRoofingInspectorDrawer`) | Clear every blocker and prove the take-off is ready. | **K:** “Needs Review”, grouped counts, `Fix →` jumps, totals. **M:** the top blocker banner and the issue list into one summary with one link per issue. **D:** totals below the blockers; details on expand. **C:** the AI compliance audit as a second opinion; repeated “5 blockers” banners. |
| **Measure: 3D roof studio** (`ExactRoofing3DViewer`) | See the roof in 3D and check the model. | **K:** orbit, pan, zoom, Iso/Top, reset, click-to-read badge. **M:** lighting, shading, spin, environment, weathering, seams, and swatches into one “Studio” sheet. **D:** Check walls as a first-class button, not inside Studio. **C:** the second dock row from the default view; six wall filters; 24px buttons. Fix `text-white-2`, `hover:text-white`, and `bg-raised text-white`. |
| **Measure: Check walls** (same viewer) | Read each wall’s size, net area, profile, and colour. | **K:** Walls on/off, All walls/Needs detail, one click badge, summary line, read-only note. **M:** two summary lines into one. **D:** “Edit in Wall Plan or Elevation” as a link. **C:** profile, colour, lighting, weathering, spin, six filters, and the expanded Studio from this mode. |
| **Measure: Wall Plan and Elevation** (`WallPlanWorkspace`, `WallElevationWorkbench`, `SiteMeasureCheckView`) | Edit openings, heights, zones, and cladding. | **K:** 2D plan as the edit home, elevation workbench, opening schedule, take-off summary. **M:** duplicate wall summaries into one shared summary. **D:** batch edit only after multi-select. **C:** second 3D editing controls; old fixed-height dark panels; invisible light text. |
| **Measure: Wall Profile manager** (`WallProfileLibraryManager`, in Library) | Maintain cladding profiles once, with no duplicate entry. | **K:** profile list, add/edit, CSV template and preview, NZ starters. **M:** edit form into a right drawer with live profile preview and used-by count. **D:** supplier and finish fields behind “More”. **C:** 10px helper text, sky primary, unfiltered wall of fields, `New Wall Profile` with no starting guidance. |
| **Measure: AI Copilot and AI Coach** (`RoofingAiCopilotModal`, `ExactRoofingAiDrawer`) | Explain a check and suggest a fix, with proof. | **K:** deterministic “explain this check” and “show me where” only. **M:** into a single “Explain” button inside Check, not a separate chat product. **D:** draft suggestions behind “Suggest fix” and human review. **C:** “AI Engineering Copilot”, prompt-to-CAD, generated compliance sign-off, “Gemini 3.8 Logic”, unverified “Supervised by” or “LBP Signoff Ready”, the separate chat drawer, gradient icon, dark glass. |

### 4.2 Flashings, Order, Quote, and money

| Screen or panel | One job | Earn its place: keep, merge, demote, cut |
|---|---|---|
| **Flashing Assignment modal** (`FlashingAssignmentModal`) | Choose the right flashing for one roof line. | **K:** line label, plan and true-slope length, pitch, recommended profile, reason, quantity, stick length, one save. **M:** the green recommendation box and the profile grid into one ordered list with the recommendation first. **D:** colour, notes, and full library grid behind “More options”; “Draw new” as a secondary path. **C:** the repeated Assign/Design/Workshop switch inside the modal; dark styling; three filled buttons; `text-white-2` and white hovers. When the user accepts the recommendation, mark it `AUTO`; keep `USER` for a manual pick. |
| **Flashing Rules modal** (`FlashingRulesModal`) | Admin changes the default rules for future jobs. | **K:** rule list, on/off, editor fields, reset confirmation, one save. **M:** “Save” and “Save & Re-apply” into one “Save and preview effect” flow. **D:** move it to Settings → Flashings, not the job Tools menu. **C:** dark glass; `Rule ID` and engine jargon on the surface; three filled primaries; dense single-screen form. Group fields as Cover, Sticks, Allowances, Notes. |
| **Flashings shell, Designer, Workshop** (`FlashingsStreamShell`, `FlashingDesigner`, `FlashingWorkshop`) | Turn measured roof lines into clean flashing orders. | **K:** one Assign/Design/Workshop switch, profile drawing, leg list, live girth and blank, Save, Add to order. **M:** Library and Orders into one Workshop view switch. **D:** library management to Library → Flashing Library; order history behind a tab. **C:** repeated suite nav in child tools; dark page; neon outlines; tiny toolbar controls; “Order” as a second primary. |
| **Order** (`TakeoffOrderStage`) | Turn the current model into a correct order. | **K:** model source facts, supplier and branch, delivery method, net area, sheet count, ordered length, BOM, blockers, stale warning, one “Ready to send”. **M:** Crew Pack PDF, CSV, Flashing PDF, and “Build quote” into one Export menu plus a secondary “Build quote”. **D:** the four big facts to one strip; advanced delivery notes behind More. **C:** the duplicate “Open Measure” in header and empty state; the second filled cobalt primary; “area sanity check” jargon; multiple stacked warning boxes. Add one source stamp: “From roof model rev 4 · 23 Nov, 10:42”. |
| **Supplier PO form** (`PurchaseOrdersPanel`, `SupplierOrderInvoiceModal`) | Record a supplier commitment traced to counts or a manual reason. | **K:** supplier and branch, job-site delivery, read-only takeoff counts, line qty/unit/rate, line total, server number. **M:** Date and Required-by into one row; PO detail and invoice cost into one record view. **D:** manual or express lines behind “Add line” with a required reason. **C:** dark sheet head; navy “Save draft” button; two-column phone squeeze; hidden line totals. |
| **Takeoff Order modal** (`ExactRoofingOrderModal`) | Same job as Order. | **M:** one order path only. This modal duplicates Order. **C:** the second order writer from the screen. Keep any useful preview as a read-only panel in Order. |
| **Quote** (`QuoteBuilder`) | Set the price, see the margin, issue a version. | **K:** quote number and version, total and GST, validity, GP $ and %, scope, AUTO marks, line items, one issue/send action, link status, what changed. **M:** Measure/Order buttons into the job bar; GP $ and % into the summary band; line items into collapsible groups. **D:** supplier branch and cost columns behind “Cost detail”. **C:** stacked job flow, quote strip, breadcrumb card, and sticky GP band that overlaps; “NZBC audit 70%” as a headline; dark or navy buttons. Do not touch pricing, versioning, lock, or print. |
| **Proposal preview and client portal** (`ProposalPreview`, `ClientPortal`, `ClientVariationPage`) | Show a clear offer and let the client accept safely. | **K:** scope, 3D roof, profile facts, payment schedule, validity, documents, acceptance record. **M:** duplicate totals into one contract summary. **D:** request-change and decline below Accept. **C:** the hidden phone Accept action; 36px targets; green non-token fill. Keep A4 print and `.proposal-*` CSS unchanged. |
| **System kit modal** (`SystemKitModal`) | Apply a standard kit with honest assumptions and exceptions. | **K:** facts, questions, exceptions, assumptions, bill table, AUTO marks, one Apply. **M:** the bill and exceptions into one review sheet before Apply. **D:** long assumptions behind expand. **C:** duplicate apply actions; small helper text. Keep kit maths unchanged. |
| **AI quote aids** (`SmartProposalAIPolisherModal`, `SmartComplianceAuditorDrawer`, `SmartTakeoffModal`) | Optional drafting help with review. | **K:** only a source-linked suggestion the user can accept line by line. **M:** into a small “Draft with AI” action inside the field it edits. **D:** behind a flag or More. **C:** chatty polish, confidence badges, generated compliance claims, and dark glass. Nothing applies or sends without review. |
| **Job cost and cost report** (`JobCostingPanel`, `JobCostReportView`) | Know the real margin before invoice. | **K:** quoted, approved variations, actual cost, GP, cost lines, cost-pending flag, export. **M:** the panel and report into one summary plus detail; cost categories into one filter row. **D:** PDF export into overflow. **C:** duplicate cost panels; 10px helper text; dark selected chips; two different tables for the same lines. |
| **Sales orders and purchase orders** (`SalesOrdersList`, `SalesOrdersPanel`, `PurchaseOrdersPanel`) | Track customer and supplier commitments. | **K:** list, status, detail, linked quote/PO, one create action. **M:** shared list, detail, form, and status components across SO and PO. **D:** cancelled records behind a filter. **C:** dark sheet heads; old form controls; colour-coded statuses that repeat words. |

### 4.3 Site, Field Sheet, production, and long-run

| Screen or panel | One job | Earn its place: keep, merge, demote, cut |
|---|---|---|
| **Site: Overview / Field Sheet** (`OnsiteJobHub`) | Run today’s work on site. | **K:** Today’s Plan, next action, quick capture (photo, note, time, snag), site facts, crew. **M:** job and crew selector into the job bar; quick capture into one bar; four sections into three: Today, Records, Production & Money. **D:** long history below the fold. **C:** nested cards, duplicate job header, and any studio or order tool on Overview. |
| **Site: QA & Schedule** (`ProjectProgress`) | Know the next QA step, snag, or visit. | **K:** milestones, daily logs, snags, photos, schedule events, signed-off state. **M:** schedule event creation with Schedule; QA milestones and logs into one timeline. **D:** completed history behind expand. **C:** duplicate “Today’s Plan” content; four equal metric tiles; card-in-card. |
| **Site: Commercials** (order, variations, cost, POs) | See what is ordered, changed, and owed. | **K:** variation status and total, purchase-order log, cost summary, one next commercial action. **M:** long-run sheet order, flashing order, cut pack, and PO log into clear named sections with one summary band. **D:** each deep tool behind a row, not open on scroll. **C:** embedded Flashing Workshop inside Commercials; four large tools stacked in one tab; duplicate Order entry points. |
| **Site: Files** (`RoofMapOffcutVisualizer` embedded, `PlanMarkupTool`, Drive files) | Find documents and mark up a plan. | **K:** real job files, plan list, markup, upload, open in Drive. **M:** plan markup into one file detail. **D:** folders and sync status. **C:** the full roof/offcut studio inside a tab named “Files”. Move it to Measure → Offcuts or Production. |
| **Long-run offcut planner** (`OffcutPlannerHub`, `ApexMapSectionLayout`, `CadAerialRoofPlan`) | Plan coil use and section lengths with the least waste. | **K:** section plan, coil blanks, offcut reuse, utilisation, metres saved, one order action. **M:** into Production as the editing home; summary facts shared with Order. **D:** colour legend and detailed notes behind expand. **C:** old dark cards, separate settings modal if the same value is already inline, duplicate cut-list drawer. |
| **Long-run sheet and flashing orders** (`LongRunSheetOrder`, `LongRunFlashingOrder`) | Order sheets and flashings from the current sections. | **K:** quantities from current facets, profile/colour/gauge, offcut reuse, order action. **M:** both into one Production order screen with Sheets and Flashings sections. **D:** supplier and delivery fields into a shared order header. **C:** the old “Order” entry points and dark styling that compete with the main Order screen. |
| **Long-run cut list** (`LongRunCutLists`) | Give the cutter one exact list. | **K:** sheet mark, profile, cut length, order blank, top and bottom cut, offcut destination, status, Copy / Print / CSV. **M:** filters and status into one “Cut pack” view, with a “Needs attention” list first. **D:** the 9-column table to desktop “Full table”; phone shows the pack and exceptions. **C:** 9–10px text; dark table header; purple, amber, indigo, sky, and emerald pills; inline status cycling; “Bulk set”; the second flashing table (Flashings owns that list). |
| **Grouped cut-list drawer** (`SectionCutListDrawer`) | Print or export the grouped roll-former schedule. | **K:** grouped sections, blanks, reused offcuts, print/export. **M:** into the same Cut pack as `LongRunCutLists`. **D:** savings and utilisation into the pack header. **C:** the dark drawer; duplicate cut list; green Export and blue Done; 10px labels. |
| **Section edit and settings modals** (`SectionEditModal`, `SectionSettingsModal`) | Change one section without leaving the plan. | **K:** section name, length, pitch, colour, and apply. **M:** edit and settings into one drawer if they change the same fields. **D:** advanced fields behind More. **C:** dark overlays, rounded-2xl, and a separate save for each small change. |
| **Approval queue and site approvals** (`ApprovalQueueView`, `SiteApprovalQueueModal`, `ApprovalGateModal`) | Review a site submission and approve or reject it. | **K:** queue, submission detail, photos, diff, approve/reject, who and when. **M:** queue and modal into one list plus detail. **D:** history behind expand. **C:** dark panels, tiny helper text, and multiple nested approval dialogs. |

### 4.4 Library, company, client, and shared overlays

| Screen or panel | One job | Earn its place: keep, merge, demote, cut |
|---|---|---|
| **Library home** (`LibraryHub`) | Keep company standards in one place. | **K:** six sections, search or clear tabs, current section. **M:** Flashing Workshop and Flashing Orders into one section; Wall Profiles under Price Book or a “Materials” group. **D:** Inventory and Automations below the two daily sections. **C:** dark promo card, yellow button, clipped tab row, `Back to Job` as a second navigation path. |
| **Price Book** (`PricingCatalogueManager`) | Keep prices and margins trustworthy. | **K:** search, table, inline or drawer edit, source and last-updated stamp, one save. **M:** edit modal and inline edit into one pattern. **D:** cost and margin columns behind a toggle. **C:** long raw decimals, 9px text, horizontal phone scroll, two save buttons. |
| **Inventory and coils** (`InventoryManager`) | Know stock and receive material. | **K:** coil and accessory list, stock level, adjust, link to PO receipt. **M:** receipt from PO into the same stock record. **D:** low-stock notes and history behind row detail. **C:** old dark cards, 10px helper text, multi-colour stock chips. |
| **Email automations** (`EmailAutomations`) | Draft and test follow-up messages. | **K:** rules, templates, test preview, outbox. **M:** into Settings → Follow-ups, not Library. **D:** templates behind expand. **C:** fake “delivered” or “sent” states. Mark test output as test until a real sender exists. |
| **Settings and tool settings** (`SettingsPage`, `SettingsHome`, `ToolSettingsPages`, `BusinessDetailsSection`) | Set company defaults once. | **K:** grouped directory, search, business details, default rates, GST, delivery, numbering. **M:** Business Details and Company Settings duplicates into one page; tool settings into one list of sections. **D:** rarely changed defaults behind expand. **C:** per-card save buttons, nested cards, mixed input styles. |
| **Team and permissions** (`TeamPage`, `CrewManagerSheet`, `AssignJobSheet`) | Who can do what, and who is on this job. | **K:** people list, role, invite state, crew, job assignment, one save. **M:** crew manager and assign sheet into one people drawer. **D:** audit history behind expand. **C:** raw green permission marks, dark sheets, role controls mixed with profile fields. |
| **Account and sign-in** (`AccountPage`, `AuthPage`, `GoogleSignInButton`) | Sign in safely and manage your own details. | **K:** email/password, Google sign-in, profile, sign out, clear error. **M:** role summary into a read-only line; role changes stay in Team. **D:** session and password help behind expand. **C:** navy Save button, green permission marks, duplicate sign-in paths. |
| **Admin: MCP keys and Aerial Learning** (`AdminMcpKeysPage`, `AdminLearningPage`) | Issue and revoke machine keys; review aerial learning. | **K:** key list, scope, last used, revoke; learning list and status. **M:** into Company → Admin with Team. **D:** documentation links behind help. **C:** placement in the daily nav; dark panels; key creation without a clear one-time reveal warning. |
| **Shared overlays and forms** (`LogTimeModal`, `OneDriveSyncModal`, `JobFilesSheet`, `JobPickerPopover`, `CrewManagerSheet`, and other job modals) | Complete one short task without losing context. | **K:** one shared `Modal`/`BottomSheet`, labelled fields, one cobalt primary, clear cancel, 44px phone controls. **M:** duplicate job pickers and crew pickers into one component. **D:** advanced options behind More. **C:** dark glass, `rounded-2xl`, black/navy buttons, unlabeled icon-only submit, background scroll. |

### 4.5 The one-screen summary

| Area | Current | Target | Main gap |
|---|---|---|---|
| Field and daily lists | 7.5/10 | 9/10 | Filter wall above Next moves; New Job louder than the urgent action; Field/Business duplicate. |
| Measure and 3D | 7/10 | 9/10 | Two-row 3D dock; small targets; invisible text classes; duplicate blocker summaries; AI and rules in the job flow. |
| Flashings | 7.5/10 | 9/10 | Good one-mode shell and drawing; Assignment still dark and repeats the mode switch; Rules is a dark admin page inside a job. |
| Order and Production | 6.5/10 | 9/10 | Two cobalt primaries, two empty-state actions, embedded 9-column cut table, duplicate dark cut-list drawer, “Files” hiding a studio. |
| Quote and client | 6.5/10 | 9/10 | Stacked strips, overlapping GP band, quote action weight, hidden phone Accept. Do not touch maths or print. |
| Site and Field Sheet | 6.5/10 | 9/10 | Four tabs that hide too many tools; nested cards; duplicated job context; studio inside Files. |
| Library, Settings, admin, back office | 6/10 | 8.5/10 | Old palette, tiny text, mixed buttons and cards, duplicate save actions. |
| **Overall** | **7/10** | **9/10** | Consistency and hierarchy, not engine capability. |

## 5. What to cut

Cut or move these out of the daily surface. Cutting here means removing from the calm screen or deleting a duplicate. It does not mean removing a tested engine.

1. **Cut the second navigation and the second shell.** The old `Sidebar` slide-over in Measure, the Measure toolbar plus floating palette where they duplicate each other, and any repeated Assign/Design/Workshop switch inside a modal. One rail, one job bar, one mode switch.
2. **Cut chatty AI and fake authority from the job flow.** Remove the separate “AI Engineering Copilot” modal and chat drawer from normal work. Keep deterministic checks. If an AI draft stays, put it behind “Suggest fix”, with a source, a `DRAFT` mark, and a human Apply. Delete “Gemini 3.8 Logic”, “Supervised by”, and “LBP Signoff Ready” unless a real record proves them.
3. **Cut Flashing rules from the job Tools menu.** It is an admin settings page. Move it to Settings → Flashings in the light language, with a preview of which current and future jobs change.
4. **Cut the 9-column cut table from phone and from the calm screen.** Replace it with one Cut pack: Print, Copy for ground crew, CSV, plus a short “Needs attention” list. The full table can stay as a desktop “Full table” view behind a button.
5. **Cut one of the two cut-list screens.** `SectionCutListDrawer` and `LongRunCutLists` show the same job in two styles. Keep one light Cut pack. Delete the dark drawer after the data is in the pack.
6. **Cut the duplicate “Open Measure” in Order.** One empty state, one action. Move CSV, Flashing PDF, and Crew Pack PDF into one Export menu. Leave one filled primary: Ready to send.
7. **Cut the second order writer from the screen.** Duplicate order paths (Order page, Order modal, and long-run order panels) create different entry points and different status words. The design can show one Order home and one Production order section, both from the same current counts.
8. **Cut decorative colour and tiny text.** Purple offcut pills, indigo “Measured”, amber “Cut ground”, emerald “Fixed”, sky “Lifted”, green rules buttons, yellow library buttons, and 9–10px table text. Use neutral text with one status chip. Colour only for blocked, due, done, and auto.
9. **Cut raw data and jargon from the calm surface.** “Rule ID”, “specificity + priority”, “area sanity check”, “Model roof geometry”, “Override conflict”, “Repairing structural geometry” become plain reasons. Keep exact values in the inspector.
10. **Cut the raw `×` on Next moves.** If a user needs to defer a job, offer “Snooze until tomorrow” with a visible count and undo. Do not let a job disappear with one stray tap.
11. **Cut the “Files” tab’s hidden studio.** Move the roof/offcut studio to Measure or Production. Files should hold files and plan markup.
12. **Cut dead shell components and old helpers.** `OperationSurface`, `HeroSpecimenCard`, `VisionKpiStrip`, `FieldContextRail`, old `Sidebar` and `TopBar` once no route uses them. Then delete `BENCH_*` tokens and dark CSS.
13. **Cut fake sent or delivered states.** Automations that only test must say “Test”. Orders say “Ready to send” until a real send record exists.

**Leave alone:** geometry and take-off engines; wall mesh maths except agreed bug fixes; pricing matrix; quote maths; accepted lock; quote versioning; server numbering; order guards; Supabase schema and routes; A4 proposal, print, and PDF layout.

## 6. What to rebuild or add

### Rebuild in the light language

| Screen or panel | Rebuild as | Why it is worth a chat |
|---|---|---|
| **Field** | A next-move home: one compact filter row, three ranked moves, one plan-led job wall. New Job is secondary. | It is the phone home. Every daily user sees it first. |
| **Measure 3D and Check walls** | One quiet dock. Orbit, Iso/Top, reset, Check walls. Studio opens as a sheet. In wall mode: Walls on/off, All/Needs detail, one summary, one click badge. | The 3D view is the visual proof of the roof. It must feel reliable and readable. |
| **Measure Check** | One blocker summary with linked fixes, then totals, then detail. No AI second opinion in the primary panel. | It decides whether the take-off is ready to price. |
| **Order** | One primary “Ready to send”. One blocker summary. One Export menu. One source stamp. One empty state. | It protects material cost and trust. |
| **Cut pack** | One light panel at the bottom of the order flow: Print, Copy for ground crew, CSV, needs-attention list, full table on desktop. | A cutter needs one list, not a dashboard. It removes the worst legacy table and the duplicate drawer. |
| **Flashing Assignment** | Light modal, recommendation first, quantity and stick length inline, Draw new as secondary. No repeated suite tabs. | It is the weak chain in every roof quote and order. |
| **Flashing Rules** | Light Settings page with grouped fields, preview of affected jobs, one save. | It removes a dark admin screen from the job flow. |
| **Quote** | One job bar, one summary band (total, GST, GP $/%, validity, version), collapsible scope and line items, one issue action, link status. | It is where the customer says yes. |
| **Site / Field Sheet** | Overview with Today’s Plan and one capture bar; named sections for QA, Production, Money, Files. Studio moved out. | Site is used with gloves in bad weather. It must be simple. |
| **Library, Settings, Team, back office** | Shared cards, tables, forms, chips, one save. Keep the directory calm. | These screens set the rules everyone else uses. |
| **Client portal** | One sticky 48px Accept on phone, contract summary, documents, request change and decline below. | A customer must not hunt for the button. |
| **Wall Profile manager** | List plus drawer editor with live profile preview and used-by count. | It controls wall take-off, 3D, quote, and order. |

### Add only these shared pieces

1. **One `CheckSummary` component.** A heading, one sentence, and a list of linked fixes. It replaces every large warning box and repeated list. It works in Measure, Order, Quote, and supplier forms.
2. **One `SourceStamp` line.** “From roof model rev 4 · 23 Nov, 10:42” or “From accepted quote v2 · 15 Dec”. It sits on Order, Quote, Flashings, Cut pack, and Production orders. It changes when the source changes and can open the source.
3. **One `AutoMark` with a reason and an undo.** `AUTO` means the app chose it. `USER` means the person chose it. Tapping shows why and offers Undo or Edit. This is the design part of the trusted-job rule, not a new engine.
4. **One `CutPack` block.** Print, Copy, CSV, and “Needs attention”. No new calculation. It reads the existing cut list.
5. **One `NextMove` control with Snooze and Undo.** Replace the raw `×`. The job returns when the snooze ends. The count stays visible.
6. **One phone sticky primary.** Used on Order, Quote, Client Portal, and Supplier PO. It sits above the tab bar and is 48px high.
7. **One design contract check per UI phase.** Static checks catch undefined classes such as `text-white-2`, white hover on light surfaces, old dark hex, legacy palette names, `BENCH_*`, `rounded-2xl`, and text below the floor. Manual or screenshot checks cover touch size, focus, overflow, and the real phone width.
8. **One job timeline, later.** A single client and job history, as Capsule does, would make “Next moves” and the 20 questions on a phone call much easier. This is new product work. It comes after the design phases above.

## 7. Ranked build plan

Each phase fits one chat. Each phase has one owner, one risk level, and one clear “leave alone” list. Run `bun run lint`, `bun run test`, and `bun run build` for every code phase. Take phone and desktop screenshots for every changed screen. The owner deploys by hand.

### Phase 1 — Field becomes the next-move home

**Rebuild:** `OpsField`, the Field header, and the related rows in `JobRail`/`App`.

- Remove the Field/Business toggle from inside Field. Business is one tap in the rail or More.
- Collapse status pills, stage chips, search, Lists, and New Job into one top row: search, Filters, New Job (secondary). Keep active filter chips only when a filter is on.
- Put Next moves first. Show three jobs. Each row has one reason and one action that matches it.
- Replace the raw `×` with Snooze. Keep a visible snoozed count and Undo.
- Make the next move button the strongest action on each card. New Job is not the loudest button on the screen.

**Risk:** medium. The action label must match the job reason. This uses existing signals and actions but can change routing if done carelessly.
**Leave alone:** `signals.ts` scoring, job stage data, pulse calculations, project records.
**Pass:** at 390px, the first Next move is visible without scrolling past filters. Each action matches its reason. A snoozed job returns when the snooze ends. No dead `×`.

### Phase 2 — Measure 3D and Check walls

**Rebuild:** `ExactRoofing3DViewer`, the relevant parts of `MeasureToolbar`, and the light classes in `ExactRoofingInspectorDrawer`.

- Fix every `text-white-2`, `hover:text-white` on light surfaces, and `bg-raised text-white`.
- Default dock: camera presets (Iso, Top, N, E, S, W can fold into a camera menu), reset, Check walls. One row.
- Move lighting, shading, spin, environment, weathering, seams, profile, and swatches into a “Studio” sheet.
- Check walls is read-only: Walls on/off, All walls/Needs detail, one summary, click a wall for one badge. No studio controls.
- Make every dock button at least 40px desktop and 44px phone, with a visible focus ring.
- Make one viewport look intentional: choose a neutral graphite or a daylight studio. Do not leave a graphite frame hidden behind a bright sky.

**Risk:** medium. Three.js interactions and camera controls can regress. Keep the mesh engine unchanged except agreed bug fixes.
**Leave alone:** wall mesh geometry, roof mesh geometry, take-off maths, wall take-off results.
**Pass:** Check walls opens in one tap. A wall badge shows code, size, net area, profile, and colour. No dock label turns white on white. Controls are readable at 1024px and usable at 390px.

### Phase 3 — Order, Production, and the Cut pack

**Rebuild:** `TakeoffOrderStage`, `LongRunCutLists`, `LongRunSheetOrder`, `LongRunFlashingOrder`, `SectionCutListDrawer` (delete after merge), and the old long-run cards.

- One primary on Order: Ready to send. Move Crew Pack, CSV, and Flashing PDF into Export. Keep Build quote secondary or in the flow. Remove the duplicate Open Measure from the header.
- Add one `CheckSummary` for blockers and one source stamp. Delete stacked duplicate warnings.
- Replace the 9-column phone table and the dark cut-list drawer with one light Cut pack: Print, Copy, CSV, Needs attention. Keep the full desktop table behind “Full table”.
- Move long-run sheet and flashing ordering into named Production sections. Remove duplicate order entry points.

**Risk:** medium-high. The order guards, stale checks, source revision, and server numbering are sensitive. Change layout and entry points, not the guard logic.
**Leave alone:** `orderWriter`, `orderSource`, quote order guards, server numbering, take-off calculations, PDF contents. PDF layout stays the same.
**Pass:** one cobalt filled primary on Order. One empty state. One source stamp. No text below 12px in the cut list. Cut pack prints the same numbers as the current full table.

### Phase 4 — Flashings: Assignment and Rules

**Rebuild:** `FlashingAssignmentModal`, `FlashingRulesModal`, and the mode switch in `FlashingDesigner`/`FlashingsStreamShell`.

- Make Assignment a light modal. Show the line facts, recommendation and reason, quantity, stick length, and one “Use this flashing” primary. Move colour, notes, and the full library behind “More options”.
- Remove the repeated Assign/Design/Workshop switch inside the modal. Draw new is a secondary path.
- When a recommendation is applied, mark it `AUTO` and allow Undo. A manual pick is `USER`.
- Move Rules out of the job Tools menu into Settings → Flashings. Light styling. One “Save and preview effect”. Group fields. Replace three filled primaries and engine jargon.

**Risk:** medium. Assignment feeds take-off and shop packs. Do not change profile matching, quantities, or recommendation maths.
**Leave alone:** `flashingRules`, `exactRoofingFlashingBridge`, profile library data, stick calculations, workshop PDF.
**Pass:** a user can assign the recommended flashing in one pass without opening the library grid. No modal repeats the top-level mode switch. Rules is reachable from Settings, not from a job.

### Phase 5 — Quote and Client Portal

**Rebuild:** `QuoteBuilder`, quote strips in `JobShell`, `SystemKitModal` presentation, and the phone action in `ClientPortal`.

- One job bar. One summary band: total, GST, GP $, GP %, validity, version. Remove the extra quote strip and overlapping sticky GP band.
- Put Measure and Order navigation in the job bar, not a second row. Keep one issue/send primary. Put link status next to it.
- Collapse scope and line items by default; keep AUTO marks and What changed.
- Move the “NZBC audit” indicator into the Check section, not the quote headline.
- In the client portal, make Accept a 48px sticky primary on phone; put request change and decline below.
- Open proposal preview as an overlay. Keep A4 print untouched.

**Risk:** high. Pricing, versioning, accepted lock, and print are sensitive. This is presentation only.
**Leave alone:** `pricingMatrix`, `quoteVersioning`, `quoteImmutability`, accepted lock, server quote API, proposal A4 CSS, PDF output, tax maths.
**Pass:** one primary. No overlap on scroll at 390px or 1024px. The client can accept on a 360px phone without scrolling to find the button. Print and PDF are unchanged.

### Phase 6 — Site and Field Sheet

**Rebuild:** `OnsiteJobHub`, `ProjectProgress`, `JobCostingPanel`, `VariationsPanel`, and the embedded production panels.

- Overview: Today’s Plan, one next action, one capture bar, site facts, crew. No studio.
- Replace the four tabs with three: Today, Records, Production & Money. Or keep four only if Files is truly files. Each tab has one clear job.
- Move the embedded `RoofMapOffcutVisualizer` out of Files. Files holds files and plan markup.
- Put sheet order, flashing order, cut pack, PO log, variations, and cost in named sections. Use one summary band and collapsed rows. No nested cards.
- Make phone controls 44px. Use one save per form.

**Risk:** medium-high. Many flows share this page: variations, cost, files, site capture, long-run orders. Do not move logic.
**Leave alone:** variation approval rules, cost maths, QA step rules, Drive integration, long-run engines.
**Pass:** a site user can find Today, capture a photo or note, and see the next action in one screen. Files contains files. Production sections do not duplicate the main Order screen without a clear label.

### Phase 7 — Library, Settings, Team, and back office

**Rebuild:** `LibraryHub`, `PricingCatalogueManager`, `WallProfileLibraryManager`, `InventoryManager`, `EmailAutomations`, `SettingsPage`, `TeamPage`, `ApprovalQueueView`, `SalesOrdersList`, `JobCostReportView`, and PO/SO modals.

- Use shared cards, tables, forms, chips, and one primary per screen.
- Turn the wall profile editor into a list plus drawer with live preview and used-by count.
- Merge Company and Business Details. Put automations under Settings. Keep test output labelled as test.
- Make phone tables stack or become record cards. Fix raw decimals and row density.
- Use one status vocabulary: Ready to send is not Sent; Test is not Delivered; Pending cost is not Costed.

**Risk:** medium. Admin screens touch many stored settings and permissions. Change layout, not stored keys or defaults.
**Leave alone:** settings registry and defaults, permissions, pricing sync, inventory data, email rule data, approval rules, PO/SO calculations.
**Pass:** no old palette class or text below the floor in the touched files. One primary per screen. Tables are readable at 390px.

### Phase 8 — Cleanup and the design contract

**Rebuild:** `index.css`, `ui/tokens.ts`, legacy shell files, and the contract tests.

- Delete unused `OperationSurface`, `HeroSpecimenCard`, `VisionKpiStrip`, `FieldContextRail`, old `Sidebar`, `TopBar`, and old `JobRail` variants once nothing imports them.
- Delete `BENCH_*` and dark CSS when no route uses it. Keep print CSS untouched.
- Add checks for undefined colour classes, white hover on light surfaces, old palette names, dark hex, `BENCH_*`, `rounded-2xl`, and text below 11px desktop / 12px phone in touched screens.
- Add a short screenshot checklist to each UI PR: 390px and 1440px, default, empty, blocked, and error.

**Risk:** low. Do it last so cleanup cannot hide a live dependency.
**Leave alone:** all product engines, data, routing, and print.
**Pass:** a grep for the old tokens finds only print CSS and explicit viewport colours. Every touched screen is in the contract check.

## 8. The top five changes, and the order I recommend

### Top five changes that would make Apex feel world-class

1. **Field becomes a true next-move home.** No filter wall. Three ranked jobs. Each reason and action match. A fast user can start work in two taps from unlock.
2. **Order becomes a one-decision screen from current counts.** One source stamp, one blocker summary, one Export menu, one cobalt “Ready to send”, one empty state. The user trusts what they are about to send.
3. **3D Check walls becomes a calm, readable proof view.** One dock. Working light text. Read-only wall checks with one badge and one summary. No studio controls in check mode.
4. **One Cut pack replaces the table and the duplicate drawer.** Print, Copy, CSV, and a short exception list. The same numbers as the roof model. No 9-column phone table.
5. **Flashing Assignment becomes one decision.** Recommended profile first with a plain reason, quantity and stick length inline, Draw new only when needed. Rules leaves the job flow and becomes a light admin page.

### Build order I recommend

1. **Phase 1 — Field** (daily home, visible win, low code risk).
2. **Phase 2 — Measure 3D and Check walls** (fix real light-class bugs and the cockpit noise).
3. **Phase 3 — Order and Cut pack** (protects money and output).
4. **Phase 4 — Flashings** (closes the weak chain and removes a dark admin modal).
5. **Phase 5 — Quote and Client Portal** (revenue surface; high care).
6. **Phase 6 — Site and Field Sheet** (the largest mixed screen; do it after the tools are clean).
7. **Phase 7 — Library, Settings, Team, back office** (finish the product language).
8. **Phase 8 — Cleanup and design contract** (last, so nothing is deleted early).

This order gives the owner a visible improvement in the first two chats, protects the money path next, and leaves the high-risk quote and the messy site page for a time when the components are already stable. It adds no engine. It makes the deep system feel simple, which is the whole point of the cockpit inside and the RC car outside.

## 9. Review method and limits

This study read the design language in `docs/apex-design-language.md`, the business study in `docs/APEX_BEST_IN_CLASS.md`, the delivery playbook in `.agents/skills/apex-best-in-class/SKILL.md`, and the ExactRoofing direction in `docs/EXACTROOFING_DIRECTION.md`. It read the current source for the shell, Field, Jobs, Leads, Schedule, Measure, 3D viewer, Flashings, Order, Site, long-run tools, Quote, client portal, Library, Settings, Team, and back office. It checked the Phase 2 and Phase 3 captures and earlier captures for unconverted screens.

Limits: the live app was not opened. Some older screens have only earlier screenshots, so their visual notes come from source and those captures. No runtime measurement of touch targets, contrast, or screen reader flow was done for this study. Those checks belong in each build phase.

Sources checked on 18 December 2026. Vendor pages can change. The design lesson, not the vendor’s current wording, is the thing to keep.

