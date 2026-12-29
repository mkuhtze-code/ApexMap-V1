# The best roofing business system Apex can become

**For the owner. 15 December 2026. Baseline code `c089e08`; current code after merged Pieces 1–3 at `a2245dc`.**

This study reads the Apex repository, then compares named CRM, quoting, scheduling, invoicing, field-service, e-sign and take-off systems. The question: what should change so a quote wins, a job cannot be lost, a price is trusted and an order is right? It changes no app code, schema or tests.

**Update after Pieces 1–3.** PRs #19–#21 are merged at `a2245dc`: issued quotes are immutable server versions with one live link; every order path uses one guarded writer; client replies are stored on the server and open quotes have a follow-up clock and one-tap reminder on the Jobs list. Sections 1–2 and the Move 1–3 write-ups keep the baseline at `c089e08`. Section 4 compares Apex today after those merges. Capsule CRM and Fergus were named by the owner; both are in the comparison tables and in 3.8.

- Sharpening before new features; new features are marked and ranked lower during the freeze.
- The owner stays in control: automation may suggest or block, never send, approve, price or order for him.
- Pricing, geometry, take-off and tax maths stay untouched.
- Evidence over opinion. A pass needs an observed result, not a vendor claim.

Costs are NZD per month excl. GST; Xero and Stripe publish NZD prices. Prices checked 15 December 2026 at linked pages; incremental cost excludes existing Vercel, Supabase and GitHub plans. RBNZ on 15 December 2026: 1 NZD = 0.53445 USD, 0.82930 AUD; no USD move cost. The playbook is **The Trusted Job** at [`.agents/skills/apex-best-in-class/SKILL.md`](../.agents/skills/apex-best-in-class/SKILL.md): thirteen rules, each with a pass/fail check.

## 1. What Apex already does well

Apex is strongest where model, take-off and quote meet; weaker where another screen keeps a second copy or forgets the customer's answer.

**Jobs list and Ops Field.** Jobs List is the phone home (`src/App.tsx:198-200`). Ops Field (`src/components/ops/OpsField.tsx`) and `src/ops/signals.ts` rank jobs by blockers, overdue dates and missing details, and name a next action. `src/utils/jobFlow.ts:44-118` derives one display-only line — Map → Price → Quote → Order — without rewriting stored stages.

**Measure and ExactRoofing Studio.** Aerial and plan trace, 2D and 3D roof and layered walls live under `src/components/exactroofing/` (`ExactRoofingHub.tsx`, `ExactRoofingCanvas.tsx`, `ExactRoofing3DViewer.tsx`, `WallPlanWorkspace.tsx`, `three/wallMeshBuilder.ts`). `src/utils/roofPipeline.ts:1258-1275` refuses to compute a layout from dirty faces; `src/utils/envelopeSnapshot.ts` keeps measured revisions. The offcut engine, wall sheet layout, profile library, 3D walls and wall profile CSV import are present.

**Take-off, Order and Crew Pack.** `src/components/TakeoffOrderStage.tsx` builds the BOM and order pack from the saved model through `src/utils/exactRoofingBomBridge.ts` and shows sheets, flashings, hardware, waste and offcuts. `src/utils/crewJobPackPdf.ts` produces one crew PDF from the same counts. The visible label is truthful: stored `Sent to The Roofing Store` displays as `Ready to send` (`src/utils/jobFlow.ts:49-54`), and the save notice says “It has not been sent” (`TakeoffOrderStage.tsx:310`). Supplier invoice cost is recorded when goods arrive (`SupplierOrderInvoiceModal.tsx`).

**Quote builder and Proposal.** `src/components/QuoteBuilder.tsx` owns line items, markup, GST and margin; the sticky bar shows gross-profit dollars and percent from existing totals (lines 2544-2569). Price-book rates (`src/utils/pricingMatrix.ts`), company defaults (`companySettings.ts`, `commercial.ts`), NZ profile compliance (`nzRoofingProfiles.ts`), payment milestones that must total 100% (`proposalPreferences.ts:198`), inclusions and terms flow into `src/components/ProposalPreview.tsx`. `src/utils/quoteVersioning.ts` adds versions, expiry and an accepted lock; `pricingMatrix.ts:628-630` refuses to reprice accepted or locked quotes.

**Client portal and secure links.** `src/components/ClientPortal.tsx` shows scope, 3D roof view, payment milestones, invoices, documents and acceptance. The shared copy is stripped of cost, markup and margin fields (`src/utils/clientQuotePayload.ts:76-110`). Tokens are hashed and compared in constant time (`src/server/quoteStore.ts:122-127`). Links expire, can be revoked, and acceptance is written server-side with signer, time and IP (`quoteStore.ts:418-427`, `481-536`). Routes live in `server.ts` and `clientQuoteApi.ts`; versioning and client store tests exist (`quoteVersioning.test.ts`, `quoteStore.test.ts`). Apex has stronger version history than Jobber and Better Proposals, and more published view tracking than Xero.

**Site records and schedule.** `OnsiteJobHub.tsx` captures photos, measures, time, snags and site notes. `ScheduleCalendar.tsx` has week, crew and list views over `project.fieldSchedule`. `ProjectDrivePanel` holds job files. `ProjectProgress.tsx` has QA milestones, daily logs, variations and documents. The Site visits route uses `ScheduleSiteHub.tsx` and `OnsiteJobHub.tsx` on phone (the old `MobileSiteVisit.tsx` duplicate is retired).

**Offline and roles.** `OfflineIndicator.tsx` shows pending and failed changes. `offlineQueue.ts` queues project create/update and quote metadata locally and replays them. Roles sit in `authority.ts` and `projectsRepository.ts`.

| State | What exists today |
|---|---|
| **Exists** | Hashed client tokens, expiry, revoke, server accept with IP; accepted quote lock and immutable server versions with one live link; server-stored client replies and quote follow-up clock with one-tap reminder; guarded order writer with stale diffs and blockers; stripped cost and margin; roof/wall model, 3D, BOM, crew PDF; NZ compliance and GST; live GP $/%; one job line; phone home; offline queue; files; site capture. |
| **Half built** | The working staff quote and drafts are still device-local, though issued versions are on the server. Variations are staff-approved and absent from portal totals and milestones. Schedule events have no time or conflict check. Lead follow-up is fixed and not editable or closable. Ops Field Next moves does not see quiet quotes. Email rules simulate delivery. Board column totals do not say what money they measure. The client quote action is still hidden or 36px on a phone. |
| **Missing** | Signed variations tied to accepted version and invoice; a job cost report or back costing before invoice; invoice creation and payment links or Tap to Pay; one linked contact record and task tracks; saved quote line-item templates and customer pricing tiers; real email or SMS dispatch; warranty and return-visit records; crew and travel conflict checks. |

## 2. Where Apex fell short of the best at `c089e08`

The faults below were read at the baseline. PRs #19–#21 closed the client-reply, issued-version, version-replacement, order-writer and quote follow-up faults. Section 4 lists what still lacks today.

### 2.1 A customer opens a quote on a phone

The shared link hides cost and margin, and acceptance is real and server-side. Four things fail around it.

**The primary action is hidden on a phone.** The top action is `hidden sm:inline-flex` and `h-9` (`ClientPortal.tsx:671-684`). Accept, Request Change and Decline sit at the end of the quote, after Scope and Weather-Tight Sequence (`790-948`), and are 36px high (`h-9`, lines 925-946) — below the 44px glove target in `DESIGN_SPEC.md`.

**Only acceptance is saved.** Decline, Request Change, Request Pricing, colour confirmation and messages call `onUpdateQuote` or `onUpdateProject` (`ClientPortal.tsx:297-375`, `376-435`). On a shared link those handlers write only local `sharedQuote` and `sharedProject` state (`App.tsx:1401-1407`); `clientQuoteApi.ts` has fetch, publish, accept and revoke, but no reply route. Refresh, close the tab or move device and the request is gone. Staff never sees it, though the button says “sent”.

**Editing a sent quote changes the same live link.** `syncQuoteSpreadsheet` recalculates totals and calls `persistQuoteUpdate` (`QuoteBuilder.tsx:2016-2034`). That function blocks edits only when previous and updated quotes are both accepted (`320-331`), then republishes any non-draft quote with a client token to the same server record (`357-369`). A mark-up or quantity edit is not a new version and writes no audit event; the customer can see a different price on the same URL.

**New versions do not retire old links.** `handleCreateNewVersion`, matrix refresh and spec regeneration write new and superseded local quotes directly (`QuoteBuilder.tsx:499-565`). They do not publish the new version or call `revokeClientQuote`. Revoke is wired only to the explicit Revoke action (`1141-1225`). Each quote id has its own record, so the old token stays usable until expiry or manual revoke; the customer can still accept the old version.

### 2.2 A job with three variations

Job Home Add Variation takes a title, description and one amount and creates a `ProjectVariation` with status `pending_client` (`src/types/crm.ts:113-121`, `ProjectProgress.tsx:281-299`). The same staff screen has role-gated Approve and Decline buttons (`266-279`, `1157-1192`). The portal renders variations read-only (`ClientPortal.tsx:1025-1042`).

With three variations, all three appear as rows; staff clicks approve them; approved amounts sum into `adjustedContract = contractValueNZD + variationsTotal` (`ProjectProgress.tsx:326-333`). There is no variation number, client approval record, scope document, tax split, link to the accepted quote version, schedule effect or invoice update. `canApproveItem` lets staff approve the `pending_client` row. Portal totals and milestones still use `project.contractValueNZD` and `activeQuote.totalNZD` (`ClientPortal.tsx:219-226`, `895-919`), so approved variations do not move them.

No `.tsx` component creates an invoice. `ProjectInvoice` is display-only types and demo data. Apex can approve a variation and never invoice it.

### 2.3 A price change after the order

Accepted quotes are locked (`quoteVersioning.ts:102-105`, `pricingMatrix.ts:628-630`; `persistQuoteUpdate` blocks edits). Four gaps remain.

**The staff quote is not a server object.** Quotes start from local storage (`App.tsx:161-164`) and are written back there on change (`761-763`). When signed in, save sends only metadata to Supabase: project, quote number, status, version and total (`App.tsx:1028-1040`; `quotes_meta` in `001_operational_foundation.sql:119-129`). Phone and desktop can hold different line items, rates and versions. The 30-second client sync only merges viewed, accepted and declined status and signer details (`App.tsx:486-535`); it never replaces quote content. A stale device with the same staff token can republish its older copy.

**Sent quote edits go live in place** (2.1), and **post-acceptance changes are not signed** (2.2). **Invoices are display data only:** no Xero or Stripe connection exists. Price can change without him knowing through publish drift: what the customer sees or what gets billed can move.

### 2.4 A job that goes quiet

A lead gets `nextFollowUpDate` as creation date plus 3 days (`LeadPipeline.tsx:290`). The Leads Board shows it and flags overdue in `buildLeadSignal` (`src/ops/signals.ts:960-984`). No edit, complete or snooze control exists in `LeadPipeline.tsx`; `followUpTasks` is unused.

A quote has no follow-up field. `EmailAutomationRule` has `quote_sent_48h` and `quote_expiring_7d` templates, but Test Dispatch builds an email locally, marks it `delivered` and adds it to a local outbox (`EmailAutomations.tsx:66-110`). No mail provider, scheduler or send call exists. “Send quote” copies a link, not an email (`QuoteBuilder.tsx:1057-1092`).

So an unanswered quote has no follow-up date and no quiet flag. With the reply loss in 2.1, a job can go quiet while the customer thinks they replied.

### 2.5 A return visit

Apex has `SnaggingItem` punchlists during the job, captured from `OnsiteJobHub.tsx` and `ScheduleSiteHub.tsx` (`src/types/crm.ts`). Handover documents have a Warranty category, and the portal prints warranty text (`ClientPortal.tsx:430-490`).

There is no warranty claim, service request or return-visit record. Nothing links a future leak or damaged flashing to the original job, roof model, material order or coil batch, photos and installer. The natural home is a new record on the original job — a new feature, so it sits below sharpening moves during the freeze.

### 2.6 A material order after the model changes

Takeoff & Order's “Ready to send” checks only for a roll-form date when the company rule requires one (`TakeoffOrderStage.tsx:245-256`). It ignores completeness blockers and writes `areaSanity: { ok: true }` into the envelope snapshot regardless (`285-292`). Stored status is `Sent to The Roofing Store`; display shows “Ready to send” (`271-274`, `jobFlow.ts:49-54`). The saved register lists old orders from stored items (lines 786-813) with no comparison to the current model.

The ExactRoofing modal computes completeness blockers and uses them to block Push to Quote (`ExactRoofingOrderModal.tsx:460-466`), but its dispatch guard checks only `isInstalling` and area sanity (`727`), not `hasCompletenessBlockers`. Onsite Job Hub writes express and long-run orders from field input (`OnsiteJobHub.tsx:674-720`): three order writers. Job signals know blockers, but the buttons do not enforce them. After a model change, an old order still exports from the register with no stale warning.

## 3. What the best systems teach

Each system was checked against its public help or product page. The question is what Apex should copy, and whether it should buy it. Verdicts: **Proven**, **Overhyped** or **Wrong for Apex**. Capsule CRM and Fergus are marked owner-rated and covered in more detail in 3.8.

### 3.1 CRM

| System | What it succeeds at | One idea worth copying | Verdict for Apex | Source |
|---|---|---|---|---|
| Attio | Flexible objects; lists act as process views. | A list as a workflow over records without copying data. | **Proven** data model; wrong as a replacement for Apex's job core. | [Attio: lists](https://attio.com/help/reference/attio-101/attios-data-model/understanding-lists) |
| Capsule CRM (owner-rated) | One clean Person or Organization record with history; visual Kanban pipeline with custom stages; per-stage “Days Until Stale” orange flag; Tracks that activate tasks one after another; templates, linked tasks, built-in email and calendar. | One client record plus a Track that turns on the next task only after the previous step; a stale flag clears when real contact is logged. | **Proven** simple CRM and Tracks. **Wrong as Apex's core**: do not split customer history into a second CRM; copy the contact record, stale clock and sequential tasks. | [Capsule: contacts](https://capsulecrm.com/support/contact-management/what-are-contacts/) · [pipeline](https://capsulecrm.com/features/sales-pipeline) · [stale stages](https://capsulecrm.com/support/sales/stages-of-an-opportunity) · [Tracks](https://capsulecrm.com/support/sales/sales-workflows-tracks-explained) · [tasks and calendar](https://capsulecrm.com/features/tasks-and-calendar/) |
| Linear customer requests | Fast intake linked to an owner and state. | Client requests become owned items with a state and public reply. | **Wrong for Apex as a CRM.** Not a sales CRM; copy the inbox. | [Linear: customer requests](https://linear.app/docs/customer-requests) |
| HubSpot | Strong pipeline, automation, reporting and app ecosystem. | Stages need required exit evidence; skip the weight and seat cost. | **Overhyped for a two-person roofing business.** Too broad and costly as a core. | [HubSpot: pipelines](https://knowledge.hubspot.com/object-settings/set-up-and-customize-pipelines) |
| Pipedrive | Activity-led deal flow; a deal without a next activity goes stale. | No open quote without an owner and next activity date; “rotting” flags. | **Proven.** The closest CRM lesson; copy only the follow-up clock. | [Pipedrive: activities](https://www.pipedrive.com/en/features/activities-goals) |
| Folk | Lightweight relationship CRM with tasks and shared views. | Task and contact history in one simple view. | **Overhyped for Apex as core.** A second contact database splits truth. | [Folk: tasks](https://help.folk.app/en/articles/15869200-tasks) |
| Notion CRM | Adaptable pages and views over a client database. | Views shaped around the job, not a sales pipeline. | **Wrong for Apex as core.** Manual pages invite stale copies and add no quote/order link. | [Notion: simple CRM](https://www.notion.com/help/guides/simple-crm-for-strengthening-client-relationships-and-managing-work) |

### 3.2 Quoting and proposals

| System | What it succeeds at | One idea worth copying | Verdict for Apex | Source |
|---|---|---|---|---|
| PandaDoc | Templates, quote builder, approvals, audit trail and reminders. | Quote expiry, reminders and an audit trail; keep Apex's link and lock. | **Proven** for proposals; wrong as a paid replacement for Apex's builder. | [PandaDoc: quote builder](https://support.pandadoc.com/en/articles/9714713-add-and-set-up-quote-builder) |
| Proposify | Interactive pricing tables and tight proposals. | Show one option at a time with a visible price delta. | **Proven** concept; wrong as an expensive replacement now. | [Proposify: pricing tables](https://support.proposify.com/hc/en-us/articles/37892793603099-Interactive-Pricing-Tables) |
| Better Proposals | Short proposals, e-sign and payment after acceptance. | After acceptance, move straight to a kick-off checklist. | **Proven** for onboarding; Apex already has stronger version locking. | [Better Proposals: onboarding](https://betterproposals.io/product/client-onboarding) |
| Roofr | Measurement → proposal → order chain, upgrades and financing. | Upgrades priced as a clear “before / after / add” choice. | **Wrong for Apex as core.** US payment and supplier tools; copy the upgrade packaging. | [Roofr: proposals](https://roofr.com/proposals) |
| Sumo Quote | Quick residential quotes and e-sign. | Simple flow; Apex already covers much of it. | **Wrong for Apex.** US/Canada terms and product direction. | [Sumo Quote: e-signing](https://support.sumoquote.com/how-do-i-use-esigning) |
| Handoff | Saves the approved option and asks for a deposit at approval. | Approved scope plus deposit request in one customer step. | **Overhyped for Apex.** US pricing data; copy the approval-and-deposit row. | [Handoff: how it works](https://help.handoff.ai/en/articles/14668524-how-handoff-works-from-start-to-finish) |

### 3.3 Scheduling and calendar

| System | What it succeeds at | One idea worth copying | Verdict for Apex | Source |
|---|---|---|---|---|
| Motion | Priority-based auto-scheduling of tasks and meetings. | Reflow work when priority changes. Apex has no task durations. | **Overhyped for Apex.** Does not schedule crews, roof jobs or travel. | [Motion: auto-scheduling](https://www.usemotion.com/help/time-management/auto-scheduling) |
| Reclaim | Protects focus time and smart meetings around habits. | Flexible holding blocks; little use for roof installs. | **Wrong for Apex.** Built for meeting time, not site crews. | [Reclaim: smart meetings](https://help.reclaim.ai/en/articles/5617432-managing-smart-meetings-on-your-calendar) |
| Calendly | Frictionless booking links with routing and reminders. | A client can choose a slot without phone tag. Use for site visits later. | **Proven** for meeting intake; not a job scheduler. | [Calendly: scheduling](https://calendly.com/features/scheduling) |
| Cal.com | Open-source booking, routing and rescheduling. | Self-serve reschedule links; no crew knowledge. | **Overhyped as Apex core.** Adjacent utility only. | [Cal.com: features](https://cal.com/features) |
| ServiceTitan dispatch | Capacity, dispatch, assignment and multi-appointment rescheduling. | Show crew, time window and capacity before booking; copy the conflict check. | **Wrong for Apex.** US/Canada delivery, heavy setup, service scope. | [ServiceTitan: rescheduling](https://help.servicetitan.com/docs/reschedule-multiple-appointments-at-once) |
| Jobber schedule | Week and map views for small service crews, visit reminders and “Find a Time”. | Check crew conflict and drive time before promising a slot. | **Proven** small-crew baseline. Crew scheduling is a higher tier; NZ payments not verified. | [Jobber: schedule](https://help.getjobber.com/en/articles/schedule-overview-new-schedule/) |

### 3.4 Invoicing and payment

| System | What it succeeds at | One idea worth copying | Verdict for Apex | Source |
|---|---|---|---|---|
| Xero | NZ GST, invoice numbering, deposits, part-payments and bank reconciliation. | Accepted quote and approved variation feed a numbered tax invoice and payment schedule. | **Proven.** The right accounting destination for Apex in NZ. | [Xero NZ: plans](https://www.xero.com/nz/pricing-plans/) · [Xero: invoice](https://central.xero.com/s/article/Create-an-invoice) |
| Stripe Invoicing | Hosted invoices, payment links, cards and reconciliation. | Pay from the invoice link with one reference to the job and milestone. | **Proven** payment rail; wrong as the business ledger. | [Stripe NZ: pricing](https://stripe.com/nz/pricing) |
| Fergus Pay (owner-rated) | Tap to Pay on a phone through Stripe; card or mobile wallet on site with no terminal hardware. | Take payment on the job before leaving site; reuse the approved invoice total. | **Proven** payment rail for NZ trades; a new feature for Apex after invoices exist. | [Fergus: Tap to Pay](https://fergus.com/tap-to-pay) |
| QuickBooks | Progress invoicing from estimates and job costing in supported markets. | Bill by progress milestone rather than one lump sum. | **Wrong for Apex.** No NZ edition; US dollar pricing is not a fit. | [QuickBooks: progress invoices](https://quickbooks.intuit.com/learn-support/en-global/help-article/invoicing/set-send-progress-invoices-quickbooks-online/L0Ymm6WjR_ROW_en) |

### 3.5 Field service and construction

| System | What it succeeds at | One idea worth copying | Verdict for Apex | Source |
|---|---|---|---|---|
| ServiceTitan field | End-to-end service jobs: forms, photos, estimates, handover. | Required forms and photos before a job can move to done. | **Wrong for Apex.** US/Canada service model and weight. | [ServiceTitan: handoffs](https://help.servicetitan.com/docs/manage-job-documentation-and-handoffs) |
| Jobber field | Simple quote-to-job-to-invoice flow for small service teams. | Carry accepted quantities and scope into the job without retyping. | **Proven** for simple service work; weak on multi-variation roofing. | [Jobber: workflow](https://help.getjobber.com/en/articles/jobber-workflow-overview) |
| Fergus (owner-rated, NZ trades) | One job card holds scope, directions, photos, notes, history, supplier documents, costs and time; accepted quote opens the job; any-CSV price books and customer pricing tiers; line-item templates; linked variations; back costing before invoice; colour status board with column totals; invoices and Tap to Pay. | The accepted quote opens one live job card; reconcile labour, supplier invoices and costs before “Ready to invoice”; label each status column total for what it measures. | **Proven NZ trade benchmark.** **Wrong as Apex's replacement**: Apex has a deeper roof model and take-off; copy the job-card handoff, back costing and honest column money; payments stay with Xero/Stripe. | [Fergus: jobs](https://fergus.com/features/track-manage-jobs) · [quoting](https://fergus.com/features/quoting) · [job card](https://help.fergus.com/en/articles/1895381-how-to-create-a-job-and-maintain-its-job-card) · [accepted quote to job](https://help.fergus.com/en/articles/1993386-activating-a-quoted-estimated-job) · [back costing](https://help.fergus.com/en/articles/1895401-back-costing-explained) · [status board totals](https://help.fergus.com/en/articles/1194492-the-status-board-job-list) · [Tap to Pay](https://fergus.com/tap-to-pay) |
| Housecall Pro | Estimates on jobs, scheduling, payments and customer notifications. | Turn a job-site change into a revised estimate and collect a decision. | **Wrong for Apex.** US/Canada terms and home-service focus. | [Housecall Pro: estimates](https://help.housecallpro.com/en/articles/9196840-estimates-on-jobs) |
| Buildertrend | Change orders, budgets, schedules, selections and warranty service records. | A signed change order reprices the budget; warranty calls attach to the original job. | **Proven.** Closest field-service model; broader and costlier than Apex needs now. | [Buildertrend: change orders](https://buildertrend.com/project-management/construction-change-order-software) |
| Procore | Asset register and continuous owner handover on large projects. | Installed assets keep photos, documents and history at handover. | **Overhyped for Apex as core.** Enterprise general-contractor pricing and process. | [Procore: asset handover](https://www.procore.com/press/procore-introduces-asset-register-within-asset-management-to-simplify-handover-from-contractor-to-owner) |

### 3.6 Customer quote links and e-sign

| System | What it succeeds at | One idea worth copying | Verdict for Apex | Source |
|---|---|---|---|---|
| Roofr customer proposals | Customer-facing options, e-sign and payment in one flow. | Keep the accepted option tied to the invoice and order, not a loose PDF. | **Wrong for Apex as core.** US payment/supplier ecosystem. | [Roofr: proposals](https://roofr.com/proposals) |
| PandaDoc e-sign | Audit trail of views, signatures and document versions. | Show who viewed or signed which version; let the customer keep it. | **Overhyped as a paid suite now.** Copy the audit trail into the existing link. | [PandaDoc: audit trail](https://www.pandadoc.com/features/audit-trail) |
| DocuSign | Trusted e-signature evidence and completion certificates. | A certificate the customer can keep and Apex can retrieve. | **Overhyped for Apex now.** The gap is keeping the acceptance record, not third-party proof; NZD pricing unverified. | [DocuSign: transaction data](https://www.docusign.com/trust/security/transaction-data-use) |

### 3.7 Estimating and take-off

| System | What it succeeds at | One idea worth copying | Verdict for Apex | Source |
|---|---|---|---|---|
| Roofr measurements | Order measurements and proposal from one drawing identity. | One model revision drives quote and order; never detach the order from its drawing. | **Wrong for Apex as core.** US supplier and service mix; Apex already models and takes off. | [Roofr: measurements](https://roofr.com/measurements) |
| RoofMap | NZ roof take-off, quoting, follow-up and deposit invoices; known-length calibration. | Calibrate length against known site dimensions; keep one drawing identity from take-off to quote. | **Proven** and the closest NZ fit (NZ$79–$299 + GST). Vendor-only accuracy evidence; benchmark before switching. | [RoofMap: pricing](https://roofmap.co.nz/pricing) · [RoofMap: measuring](https://roofmap.co.nz/features/roof-measuring) |
| Xactimate | Line-by-line estimate audit and automatic waste. | Show how waste and quantities were derived so a third party can audit them. | **Wrong for Apex.** US insurance-restoration focus; copy the audit and waste visibility. | [Xactimate: reports](https://xactware.helpdocs.io/l/enUS/article/o7acb28o7r-what-information-is-in-estimate-reports) · [Xactimate: waste](https://xactware.helpdocs.io/l/enUS/article/rasph9dmn9-auto-waste-calculation-workflow) |
| PlanSwift | Plan take-off with auto-scale from known lengths and unclear-scale warnings. | If scale is unconfirmed, flag it for a person; never guess silently. Apex's dirty-face guard is similar. | **Wrong for Apex as a main tool.** Plan-first, no NZ roof price book; Apex already has 3D and BOM. | [PlanSwift: auto-scale](https://www.planswift.com/features/auto-scale) |

### 3.8 Owner-named systems: Capsule CRM and Fergus

**Capsule CRM.** [Capsule's contact help](https://capsulecrm.com/support/contact-management/what-are-contacts/) describes Person and Organization records with notes, emails, tasks, files and a chronological History tab. Its [sales pipeline](https://capsulecrm.com/features/sales-pipeline) is a Kanban board with stages you name; drag a card to change stage. A deal that sits in a stage without stored communication is marked Stale with an orange band; the administrator sets “Days Until Stale” per stage and logging contact clears it ([stages help](https://capsulecrm.com/support/sales/stages-of-an-opportunity), [setup help](https://capsulecrm.com/support/setup-and-configuration/data-enrichment/)). A [Track](https://capsulecrm.com/support/sales/sales-workflows-tracks-explained) is a saved task template; its tasks become due after a set time or after the previous task is completed, and closing an opportunity deactivates its open tasks. Tasks link to contacts, opportunities and projects; [email and calendar](https://capsulecrm.com/features/tasks-and-calendar/) can connect to Gmail or Outlook. **What it succeeds at:** a simple, clean CRM with a visible pipeline, stale deals and repeatable follow-up. **The one idea worth copying:** a stale flag and Track that advance by real contact and completed steps, not by opening a page. **Fit for Apex:** proven for the customer-facing record, wrong as a second CRM beside Apex's job core. Copy one contact record, per-stage stale timing and sequential task templates; do not build a separate sales pipeline or shared inbox now. Note: Capsule documents Stale as a visual flag and filter, not as an automatic task or email.

**Fergus.** [Fergus's job management page](https://fergus.com/features/track-manage-jobs) and [job card help](https://help.fergus.com/en/articles/1895381-how-to-create-a-job-and-maintain-its-job-card) put the job card at the centre: scheduling, labour, supplier documents, purchase orders, stock, job scope and directions, photos, notes and history, files, financial summary, cost report and invoicing. An accepted quote becomes an active job and job phase at once ([help](https://help.fergus.com/en/articles/1993386-activating-a-quoted-estimated-job)). Supplier price books accept a CSV with mapped columns ([help](https://help.fergus.com/en/articles/10172627-upload-a-custom-csv-price-book)); [templated line items](https://help.fergus.com/en/articles/13707975-templated-line-items) save groups of parts and labour and recalculate from the current price book and customer tier. [Pricing tiers](https://help.fergus.com/en/articles/655110-creating-and-assigning-pricing-tiers) are assigned to customers and can set price, markup or discount; Fergus's marketing page also mentions markups by job type, while the help documents customer assignment. [Variations](https://help.fergus.com/en/articles/4034719-creating-and-managing-variations) become linked child jobs with their own job number and roll into the parent job's financial summary. [Back costing](https://help.fergus.com/en/articles/1895401-back-costing-explained) is a pre-invoice checkpoint: all labour checked, stock checked, supplier invoices marked Received, uninvoiced costs cleared, then “Mark as Ready to Invoice”. The status board groups jobs into columns with traffic-light colours ([help](https://help.fergus.com/en/articles/1895377-keep-up-with-your-jobs-using-the-status-board)) and the [column totals mean different things](https://help.fergus.com/en/articles/1194492-the-status-board-job-list): Pricing shows quoted sell price; Scheduling, In Progress and Back Costing show work logged so far; Payments shows the unpaid balance. [Invoices](https://help.fergus.com/en/articles/1895404-creating-an-invoice-and-getting-paid) come from the job card and quote sections; [Tap to Pay](https://fergus.com/tap-to-pay) runs through Fergus Pay and Stripe on a phone. **What it succeeds at:** a complete NZ trades job record from accepted quote to reconciled cost and on-site payment. **The one idea worth copying:** the accepted quote opens a live job card, and no job is marked ready to invoice until labour, supplier documents and actual costs are reconciled against the quote. **Fit for Apex:** proven as the NZ trade benchmark; wrong as a full replacement because Apex has a deeper roof model, take-off and versioned client link. Copy the job-card handoff, back costing, honest column totals, CSV column mapping, line-item templates and customer pricing tiers; leave payments to the Xero/Stripe move unless Tap to Pay becomes its own step. Note: Fergus variations are child jobs, not line-by-line change orders against the original quote total.


## 4. What Apex still lacks, next to the best

Compared with Capsule CRM, Fergus and the rest of this study. Code checked at `a2245dc`. Gain 1-5 is for cash at risk, time saved and trust won; Effort is S/M/L. Sharpening moves come first. “New” means a new feature, held below sharpening while the freeze holds.

| Gap | Apex today (`a2245dc`) | Gain | Effort | Type |
|---|---|---|---|---|
| Numbered, client-signed variations linked to the accepted quote and payment schedule | `ProjectVariation` is title, description, one amount and status only (`crm.ts:113-121`). Staff create `pending_client` and can approve it (`ProjectProgress.tsx:266-299`). Portal variations are read-only (`ClientPortal.tsx:1020-1025`). Approved total stays in local `adjustedContract` (`ProjectProgress.tsx:330-333`); no tax, signature, accepted-version link, schedule effect or invoice line. | 5 | M | Sharpening |
| Job cost report and back costing before invoice | Supplier invoice cost is recorded on received material orders (`crm.ts:1205-1210`) and time entries exist (`crm.ts:179-189`), but no cost report combines accepted quote, actual supplier invoices, labour, variations and margin before invoicing. QuoteBuilder margin is quote-time only (`QuoteBuilder.tsx:2332-2334`). | 5 | M-L | Sharpening job cost; invoicing is New |
| Accepted quote opens the live job card | Acceptance sets `currentAcceptedQuoteId`, `contractValueNZD` and `clientAccountActivated` (`App.tsx:611-625`). It does not move `jobStage` or open one job card with the accepted scope and start checklist; staff moves the stage by hand. Project already holds photos, notes/activity, time, docs, tasks and variations (`crm.ts:332-375`). | 4 | S-M | Sharpening |
| One contact record across lead, quote, job and replies | No `Contact` record exists. Name, email and phone are copied on Lead (`crm.ts:77-101`), Quote and Project (`crm.ts:285-292`). Replies hang on a quote; there is no single contact timeline. | 4 | M | Sharpening |
| Working quote master on the server | Issued versions are immutable on the server (`quoteStore.ts:483`), but staff working quotes and drafts still live in localStorage (`App.tsx:173-176`, `834`); sync merges activity and replies, not full draft content. Two devices can hold different drafts. | 4 | M | Sharpening |
| Phone quote primary action and 44px controls | Primary client action is still `hidden sm:inline-flex h-9` (`ClientPortal.tsx:669`); request change, decline and accept controls are `h-9` (`923-937`). Rule 5 still fails on a 360px phone. | 4 | S | Sharpening |
| Lead follow-up editable and closable; quiet quotes in Ops Next moves | Lead follow-up date is fixed at creation plus 3 days (`LeadPipeline.tsx:290`) and display-only (`863`); `LeadFollowUpTask` exists (`crm.ts:68-75`) but is unused. Quote follow-up is on the Jobs list (`JobStatusBoard.tsx:557`), not yet in Ops Field `nextAction` (`signals.ts`). | 3 | S | Sharpening |
| Saved quote line-item templates and pricing tiers | CSV price-book import and one system kit exist (`PricingCatalogueManager.tsx:519-658`, `systemKitQuote.ts:67`), but no user-saved line-group templates for different job types and no named pricing tier per client or job type (`crm.ts:928-929` only has overall/category markup). | 3 | S-M | Sharpening |
| Status board labels what each column total means | Board columns exist and sum `contractValueNZD` in every column (`JobStatusBoard.tsx:849-866`) with a severity dot. Column money does not say whether it is quote pipeline, accepted contract, work logged or unpaid; Fergus labels each basis. | 3 | S | Sharpening |
| Schedule conflict check with time and buffer | `SiteScheduleEvent` is date-only (`crm.ts:1238-1246`); schedule writes no overlap check (`ScheduleCalendar.tsx`). | 3 | M | Sharpening (adds time field) |
| Real email dispatch and delivery receipt | `EmailAutomations` still writes a local outbox marked delivered (`EmailAutomations.tsx:66-110`); quote send copies a link and the reminder opens a mail draft. No provider, message id or receipt. | 3 | M | New |
| Tax invoices and payments from the job card, including Tap to Pay | `ProjectInvoice` is a type and demo display only (`crm.ts:210-226`; portal shows the empty list at `ClientPortal.tsx:996-1016`). No creator, Xero/Stripe send, payment link or Tap to Pay; this follows cost reconciliation. | 4 | L | New |
| Warranty and return-visit record under the original job | No service record exists; handover has warranty text only. | 3 | M | New |
| Tracks: reusable task sequences that activate one step at a time | `SiteTask` exists on the job (`crm.ts:1253-1265`) and leads have unused task fields; no reusable sequence template, activation order or auto-close with the job. | 3 | M | New |

Apex already has CSV price-book upload, one system kit, category markup, supplier invoice cost and time entries. Those are inputs for the gaps above, not things to rebuild. Pieces 1–3 also closed the baseline faults for issued quote versions, one live link, client reply storage, quote follow-up and guarded order writing.

**Highest-rated gaps now:** signed variations (Gain 5), back costing or a job cost report (Gain 5), accepted quote opening the live job card (Gain 4), one contact record (Gain 4), the working quote master on the server (Gain 4), the phone quote action (Gain 4), and tax invoices with payment links as the main new feature (Gain 4). Start with the two Gain 5 items; they protect cash and trust.

## 5. Ranked moves scored against The Trusted Job

Gain scores 1-5 for cash at risk, time saved and trust won. Effort is S/M/L; risk is delivery risk, not price. Moves 1–3 in this table are merged in PRs #19–#21; the table keeps the original baseline scoring, and Section 4 lists the next gaps after those merges. Moves are scored on what existed at `c089e08`.

| Rank | Move | Gain | Effort | Running cost NZD/month | Risk | Data needed | Fit |
|---|---|---|---|---|---|---|---|
| 1 | Make issued quotes immutable server versions with one live link | 5 | M | NZ$0 | Medium-high | Staff quote snapshot, version id, token owner, issue/revoke event | **Sharpening** |
| 2 | One guarded order writer with a stale-count check and visible diff | 5 | M | NZ$0 | Medium | Model/BOM revision and fingerprint, lines, blockers, stored order | **Sharpening** |
| 3 | Persist client replies and put a follow-up clock on every open quote | 5 | M | NZ$0 | Medium | Reply record, follow-up date, last contact, staff Next moves | **Sharpening** |
| 4 | Numbered, client-signed variations linked to the payment schedule | 4 | M | NZ$0 | Medium | Server variation record, scope, amount and tax, client approval, link to accepted version and milestones | **Sharpening** |
| 5 | Make the schedule refuse crew and owner conflicts | 3 | M | NZ$0 | Medium | Event start/end, buffer, crew assignment, existing `fieldSchedule` | **Sharpening** (needs a time field) |
| 6 | Raise and collect tax invoices through Xero and Stripe | 4 | L | Xero NZ$37–$135 + Stripe fees (below) | Medium-high | Customer/job mapping, approved variations, invoice lines, payment status, GST treatment | **New feature — on hold** |
| 7 | Add a warranty and return-visit record under the original job | 3 | M | NZ$0 incremental | Medium | Claim, site, original job, model revision, material order or coil batch, photos, outcome | **New feature — on hold** |

**Running costs.** Sharpening moves 1-5 use the existing Vercel, Supabase and GitHub plans: NZ$0 incremental. Usage may rise, but no new plan is needed at one roofing company's scale. Xero NZ list prices: NZ$37 (Ignite), NZ$89 (Grow), NZ$117 (Comprehensive) and NZ$135 (Ultimate) per month excl. GST. Ignite can show a first-three-month promotion; plan on the regular price. Stripe Invoicing has no monthly fee and charges 0.4% per paid one-time invoice; a domestic NZ card costs 2.65% + NZ$0.30. On a NZ$10,000 invoice paid by domestic card that is NZ$40 invoicing plus NZ$265.30 card fee: NZ$305.30 before tax, if both rates apply. Sources: linked Xero and Stripe pages, 15 December 2026.

**What each move is.**

1. **Issued quote snapshot.** Move issued quotes to the server. Issue is a versioned act; v2 revokes v1. `pricingMatrix.ts` and `quoteVersioning.ts` maths stays.
2. **One order writer.** Every order save reads the saved model, enforces blockers and roll-form date, and stores revision and lines. A model change marks the order stale with a diff.
3. **Replies and follow-up.** Add server write endpoints for client actions on the existing link, show replies on the job, and give each open quote an owner, due date and quiet flag.
4. **Signed variations.** Add number, scope, tax, reason, accepted-version link and client approval to `ProjectVariation`. Only approval updates contract and schedule, once.
5. **Schedule conflicts.** Add start/end, duration and buffer to date-only `SiteScheduleEvent` (`src/types/crm.ts:1189-1197`) and block or flag crew and owner overlaps with a reason.
6. **Xero and Stripe.** Create a numbered NZ tax invoice from the accepted quote and approved variations; send a Stripe payment link for the milestone. Apex stays the job record, Xero the ledger.
7. **Warranty record.** Link a return visit to the original job, model revision, material order or coil batch, photos and outcome. Handover pack and warranty text are inputs.

## 6. The first three moves and one-week experiments

All three are sharpening, cost NZ$0 per month and leave pricing maths untouched. Run each on a copy of his own demo job, not a live customer quote.

### Move 1 — One issued version, one live link

**Build.** The server stores the issued snapshot. Issue makes an immutable version with its own link and revokes the previous link. Sent quotes cannot be edited in place; an edit forks a new version. Draft edits never touch a live link.

**One-week experiment.** Day 1: issue v1; open it on a phone and desktop without signing in. Day 2: edit a quantity in a draft; v1 must not change. Day 3: issue v2 with one changed line. Day 4: open the v1 link on the other device and try to accept; it must show “replaced” and reject. Day 5: accept v2 on the phone, repeat-submit, confirm one acceptance. Day 7: compare server record and page.

**Proves it when:** v1 never shows a different price, cannot accept after v2, v2 accepts once, and the acceptance record matches the page. Any failure stops client use.

### Move 2 — One order from current counts

**Build.** One order writer enforces model readiness, blockers and roll-form date, stores model/BOM revision and exact lines, and marks a saved order stale with a line-by-line diff after a model change. Dispatch blocks until regenerated or acknowledged with a reason. Takeoff & Order, the ExactRoofing modal and Onsite Job Hub call it.

**One-week experiment.** Day 1: save a correct order on the demo job. Day 2: change one roof dimension so the sheet count moves; reopen the order and record the diff. Day 3: try to dispatch the stale order; it must block. Day 4: add a flashing that creates a blocker; try each order path; all must block. Day 5: remove the roll-form date; save must block when the rule requires it. Day 6: regenerate and compare new lines to the model and crew pack.

**Proves it when:** a stale or incomplete order cannot be marked ready from any screen, the diff matches the model change, and the regenerated order matches the crew pack. Any bypass fails.

### Move 3 — Every reply kept, every open quote timed

**Build.** Add server write endpoints for client replies on the existing link, store them on the quote, and show them on the job. Add next action, due date and last contact to open quotes; flag overdue quotes in Next moves. Lead follow-up becomes editable and closable. No automatic sending.

**One-week experiment.** Day 1: send the demo link to a second phone, submit a change request, then refresh, close the tab and reopen. Day 2: staff job must show the exact words and version. Day 3: submit a decline and a photo; both must persist and appear. Day 4: set tomorrow's follow-up with no reply; confirm it appears as due or quiet on the staff phone. Day 5: record a follow-up call and move the date; confirm the clock resets. Day 6: edit an old lead's follow-up date and close it.

**Proves it when:** every client action survives a refresh and reaches staff, and a quiet quote appears on time with an owner and next action. A browser-only reply fails.

## 7. What must never happen

These are release blockers, not preferences.

### A quote the customer sees that is wrong

**Guardrail:** The customer sees only an issued, immutable version. Editing forks a new version; issuing v2 revokes v1. Acceptance records version, totals and signer; staff job and client link read the same snapshot. Rules 2-3.

**Test:** Edit a rate before send, issue, then reopen both links on two devices. The old link must show “replaced” or be unviewable; the new must match the issued version to the dollar.

### A price that changes without him knowing

**Guardrail:** Draft edits stay drafts. Issued edits become versions. Accepted quotes lock. Every post-acceptance change is a numbered variation with recorded client approval; only approval changes contract total and payment schedule — once. One server quote truth stops phone and desktop publishing different copies. Rules 2-4.

**Test:** On the demo job, accept a quote, add three variations (decline one, approve two), check the accepted total, approved total and payment schedule to the cent, then confirm a second-device price change cannot reach the accepted record.

### An order that goes out from stale counts

**Guardrail:** One order writer refuses a dirty model, any completeness blocker and a missing required roll-form date. It stores the model/BOM revision and exact lines. Any later model change marks the order stale, shows the line delta and blocks dispatch until regenerated or acknowledged. Rule 7.

**Test:** Save an order, change a dimension or flashing, then try every order and export path. The stale order must block; the diff must show what changed.

### A job that goes quiet unnoticed

**Guardrail:** Every open quote, lead and job has an owner, next action and due date. Every client reply is stored on the server and appears on staff screens. A quote with no answer after its follow-up date appears in Next moves or a due list. “Sent” requires delivery evidence, not a simulated test. Rules 6 and 8.

**Test:** Submit a change request from a phone, refresh and close the browser; staff must still see it. Set a short follow-up date on an unanswered quote; it must appear on time. Check that no sent, delivered or paid badge exists without a stored event.

## What I checked and what I could not

**Checked:** read the code at `c089e08` (App shell, QuoteBuilder, ClientPortal, ProposalPreview, ProjectProgress, TakeoffOrderStage, ExactRoofing order modal, OnsiteJobHub, ScheduleCalendar, LeadPipeline, EmailAutomations, ops signals, offline queue, repositories, quote store, quote API, versioning, pricing matrix, client payload, migrations, job flow and types), then re-read the current code at `a2245dc` after PRs #19–#21 (quoteStore, quoteFollowUp, orderWriter, App, QuoteBuilder, ClientPortal, JobStatusBoard, ops signals, ProjectProgress, PricingCatalogueManager, systemKitQuote, schedule and types). Checked the named systems' public help and product pages, including Capsule CRM and Fergus pages and help articles cited in 3.1, 3.5 and 3.8, current Xero and Stripe NZ prices, RoofMap pricing, PlanSwift auto-scale, and the RBNZ page on 15 December 2026. PRs #19–#21 were checked at 390px on the demo job. The baseline study merged in PR #18; this docs update adds Capsule CRM, Fergus and Section 4.

**Could not check:** I did not rerun every older experiment in this docs pass or inspect owner production Supabase data. Xactimate, Proposify and PandaDoc restricted automated access; those rows rely on linked search results, not a page fetch. Jobber NZ payments and plan limits were not verified. Capsule documents Stale as a visual flag and filter, not as an automatic task or email. Fergus marketing mentions job-type markups while its help documents customer-assigned pricing tiers; Fergus variations are linked child jobs, not line-item change orders against the original quote total. Vendor features and plan limits are as documented on 15 December 2026 and can change. The experiments are designs, not results.
