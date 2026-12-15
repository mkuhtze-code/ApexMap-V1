# Apex Back Office plan

**For:** the owner, Archtech Architectural Roofing  
**Date:** 15 December 2026  
**Code read at:** `817507d` on `main` (after Pieces 1 to 3: issued quote versions, guarded order writer, stored client replies and follow-up clock)  
**Status:** plan only. This turn changes no app code, schema or tests. Waiting for approval before building.

This plan adds the back office to Apex: one settings home, business details, purchase orders, sales orders, back costing and a real business dashboard. It follows `.agents/skills/apex-best-in-class/SKILL.md` (The Trusted Job) and the Site office light rules in `docs/DESIGN_SPEC.md`.

The build rule is the owner's rule: **a Boeing 737 cockpit inside, an RC car outside.** Every powerful thing is one tap from where he is. The normal phone path stays quiet. Advanced choices wait behind "More" until asked for.

---

## 0. What exists today and what is missing

| Area | What exists now (read in code) | What is missing |
|---|---|---|
| Settings | `SettingsPage.tsx` has 8 sections: Personal, Company profile, Jobs & pipeline, Schedule, Roll forming, Delivery, Catalogue & commercial, Geometry & site, plus a Users & Roles link. Saved in `company_settings` JSON. | Legal name, NZBN, GST number, address, phone, email, logo, bank account, payment terms. Separate tool settings. Every setting does not say what it changes or who can edit it. |
| Numbering | Quote prefix and next number live in `commercial` settings. Quotes use a hash-based helper (`buildStableQuoteNumber`) instead of an issued sequence. Orders use random `BOM-`, `TRS-` and `ORD-` numbers. Jobs use a random `ARCH-YYYY-NNN`. | Server-issued numbers for quote, job, PO, SO and invoice. Duplicate-safe across phone and desktop. |
| Purchase orders | `OnsiteMaterialOrder` is stored inside `Project.materialOrders`. One guarded writer (`orderWriter.ts`) creates orders from current take-off counts and blocks dirty faces, blockers, stale counts and a missing roll-form date. `SupplierOrderInvoiceModal.tsx` records invoice line costs on receipt. Legacy stored status "Sent to The Roofing Store" displays as "Ready to send". | A real PO record and number, supplier details, send evidence, receipt with partial lines, PO PDF, payment status, and one place for open supplier money. |
| Sales orders | Accepted quotes are locked; variations sit on `Project.variations` with only `pending_client`, `approved`, `declined`. Staff can approve a pending variation. No sales order exists. `ProjectInvoice` is display-only. | Numbered sales order from the accepted quote, customer PDF, and client-approved numbered variations that change the total once. |
| Back costing | Quote stores quoted sell (`subtotalNZD`, `totalNZD`) and quoted cost (`costTotalNZD` and category costs). Received orders store line invoice costs (`invoiceUnitCostNZD`, `invoiceCostNZD`). `TimeEntry` stores hours and task but no cost rate. | One job cost ledger for real material, labour, subcontractor and plant costs. Comparison with quoted sell and cost. Job cost report before invoicing. |
| Dashboard | Desktop home is `OpsField` (operational counts, blockers, next moves, quote bucket). Phone home is the Jobs list. `signals.ts` builds the field pulse. | A money reporting area on the main dashboard: pipeline, quotes waiting, wins, GP, jobs in progress, supplier money, follow-ups, days to accept, win rate. |
| Data store | `company_settings` is one JSON row. `projects.metadata` holds almost all project data (models, orders, variations, time entries, invoices). `quotes_meta` holds quote number, status, version and total. `client_quotes` holds the client-safe issued snapshot with cost and margin stripped. | Server tables for POs, receipts, variations, sales orders and job costs. Staff-only quote reporting fields. Server number counters. |

### Non-negotiable guardrails

1. **Do not change pricing, GST, geometry or take-off maths.** `pricingMatrix.ts`, `pricingSource.ts`, `exactRoofingEngine.ts`, `exactRoofingBomBridge.ts`, `longRunRoofEngine.ts`, `wallTakeoff.ts`, `commercial.ts` GST/rounding helpers and all existing tests stay as they are. New settings are inputs or warnings only. They never rewrite a saved model, BOM, quote total or accepted version.
2. **No fake "sent" state.** Sent needs a dispatch record: channel, recipient, time and person. Received needs a receipt with cost, or a visible cost-pending note.
3. **No price change after acceptance without a client-approved variation.** Staff cannot approve a client-pending variation.
4. **One total, one source.** Quoted totals trace to the accepted quote version. Actual totals trace to a receipt, time entry or cost record. Do not mix quoted and actual numbers without a label.
5. **Client-safe data stays client-safe.** Cost, margin, GP and internal notes never enter `client_quotes` or a client document. Business bank details print only on the intended customer document when configured.
6. **Each piece ships on its own.** Every piece has its own branch and PR, `npm run lint` (`tsc --noEmit`), focused new tests plus the existing test list, `npm run build`, and phone screenshots at 360px and 390px under `docs/apex-back-office/piece-N/`. Vercel does not auto-deploy on push; pieces land on `main` for the owner's manual deploy. Nothing waits on a live deploy.

### Playbook label

The playbook ranks **Sharpening** before **New** while the freeze holds. This plan is the owner's explicit back-office request, so new back-office capability is included. Each piece still carries a Sharpening or New label. The truth fixes inside this brief (server numbering, PO sent/received evidence, client-approved variations, one order writer) stay ahead of or inside the new features they support. Running cost is NZ$0 per month incremental on the existing Vercel, Supabase and GitHub plans. No email or SMS provider is added: "Sent" records what the owner did in his own email or by sharing the PDF.

---

## 1. Settings and business details

### What it is

One Settings home that opens from the top bar on desktop and from More on phone. It has plain grouped cards, a search box ("GST", "waste", "PO number"), and a gear on each tool that jumps straight to that tool's settings. Each setting shows three plain facts: **what it changes**, **the default**, and **who can edit it**. Advanced values sit behind "Advanced" on the same page.

One small settings registry in code holds each field's label, helper text, default, validation and edit capability. The screen, validation, tests and this document read the same definitions. A setting therefore cannot exist on screen with a different default from the one in code.

Where a value already exists, it is surfaced once and not copied: GST rate stays `commercial.gstPercent`; quote validity stays `commercial.quoteValidityDays`; quote terms stay `proposal.terms`; supplier branches stay `supplierRegister`. This avoids two sources of truth.

### Business details

These details print on quotes, proposals, purchase orders, sales orders and invoices (invoice printing stays as it is; the same header is used when an invoice PDF is added later).

| Setting | What it changes | Default | Who can edit |
|---|---|---|---|
| Company legal name | Legal name in document footer and tax lines. Falls back to trading name if blank. | Blank; falls back to trading name (`Archtech Roofing` today) | Admin |
| Trading name | Name in document headers, proposal cover and PDF titles. | Existing `tradeName`: `Archtech Roofing` | Admin |
| NZBN | Printed NZBN line on quotes, POs, SOs and invoices. | Blank; line hidden when blank | Admin |
| GST number | Printed next to the GST line on tax documents. | Blank; line hidden when blank | Admin |
| GST rate | The rate used by existing GST helpers and shown on every quote and document. Stored once in `commercial.gstPercent`. | `15%` | Admin |
| Address | Business address printed in the document header and footer. | Blank | Admin |
| Phone | Contact phone printed on customer and supplier documents. | Blank | Admin |
| Email | Contact email printed on customer and supplier documents. | Blank | Admin |
| Logo | Header logo on PDFs and proposals. Upload PNG/SVG/JPG, compressed to a small data URL (target under 150 KB) or a URL. | Existing Archtech logo asset | Admin |
| Bank account for payment details | Account name, bank/branch, account number, suffix and payment reference. Prints on quote acceptance and payment instructions, sales orders and invoices. Hidden when blank. | Blank | Admin |
| Default quote terms | Terms printed on new proposals and quotes. Stored once in `proposal.terms`. | Existing terms of trade text | Admin |
| Default payment terms | Payment terms printed on payment schedules, sales orders and invoices. | "Payment due on the dates shown in the payment schedule." | Admin |
| Default quote validity | Sets the default `validUntil` on new quotes. Stored once in `commercial.quoteValidityDays`. | `30 days` | Admin |

Nothing prints as an empty field. If business details are missing, the document uses the current safe fallback so an existing workflow never breaks. A small "Preview header" link lets the owner check the document header and payment lines before saving.

### Each tool's own settings

#### Quoting and pricing

| Setting | What it changes | Default | Who can edit |
|---|---|---|---|
| Default markup | Starting markup on a new quote. Existing quote maths is unchanged. | `20%` | Admin, Estimator |
| Default margin | Starting gross margin on a new quote. Existing quote maths is unchanged. | `17%` | Admin, Estimator |
| Minimum GP | Shows a clear warning on a quote when gross margin is below this figure. Issuing below it needs a typed reason. It never changes the price or recalculates the quote. | `15%` | Admin, Estimator |
| Price rounding | Rounds money through existing `roundMoney`. | Exact cents | Admin, Estimator |
| Show cents | Shows cents on quote totals. | Off | Admin, Estimator |
| Deposit | Default deposit percentage shown on payment setup. | `20%` | Admin, Estimator |
| Default internal labour cost rate | The $/hour ex GST used to cost labour in back costing. A time entry stores its own snapshot. It does not change quote labour sell rates. | `NZ$65/hr ex GST` (new default) | Admin, Estimator |
| Quote labour sell rates | Link to the existing Price Book. Sell rates stay in `pricingCatalogue` and `pricingSource`; they are not duplicated here. | Existing Price Book | Admin, Estimator |

#### Take-off and catalogue

These are **defaults for new entries only**. They do not change saved models, sheet layout, offcut logic, BOM waste or any test-covered maths.

| Setting | What it changes | Default | Who can edit |
|---|---|---|---|
| Default roof profile | Starting profile on a new job or quote. | `Archtech Super Seam 38mm` | Admin, Estimator |
| Default coil material | Starting material on a new job or quote. | `Kiwicolour® Vitor+ PVDF (The Roofing Store)` | Admin, Estimator |
| Default supplier branch | Starting supplier branch and its lead time/freight. | `The Roofing Store (Albany)` | Admin, Estimator |
| Colour list | Colours offered in job and quote pickers. | Existing 10 colours | Admin, Estimator |
| Manual flashing waste allowance | Waste added by default to a new manual/express flashing line only. Existing calculated flashing waste (`smartRoofingEngine.ts` 1.08 factor and layout results) is untouched. | `8%` | Admin, Estimator |
| Wall profile waste allowance | Default waste allowance for a newly added wall profile. Each existing profile keeps its own saved value. | `5%` (existing profile values 3 to 7% stay) | Admin, Estimator |
| Geometry defaults | Default pitch, pitch unit, profile family, E2 pitch warning. | Existing: `22.5°`, degrees, Standing Seam, warning on | Admin |
| Site defaults | Edge protection default and weather-tight sequence note. | Existing values | Admin |
| Roll forming defaults | Lead days, max run, workshop location, coil handling note, booking offset, require roll-form date before order lock. | Existing values | Admin |

#### Ordering

| Setting | What it changes | Default | Who can edit |
|---|---|---|---|
| Supplier register | Supplier names and branches, with region, lead days, freight, free-freight threshold and pickup. Branch names feed order and PO supplier pickers. | Existing The Roofing Store branches plus Archtech Workshop | Admin |
| Supplier contact details | Optional contact name, email, phone and account reference per supplier. Used on the PO PDF and prefilled recipient for send evidence. | Blank | Admin |
| Purchase order numbering | Prefix, next number and reset rule for POs. | `PO-`, next `1000`, never reset | Admin |
| Default PO terms | Terms printed at the foot of a supplier PO. | "Supply as per this purchase order. Quote the PO number on your invoice. Deliver to the site address shown. Confirmed lead time and freight apply." | Admin |
| Delivery methods and lead days | Existing methods, carrier hint, default lead and crane/access flags. Also sets ETA text on POs. | Existing Standard Truck default, 2 days | Admin |
| Require roll-form date before order lock | Blocks "Ready to send" on a PO when no Rollforming Start event or delivery date exists. | Off (existing) | Admin |
| Purchase order receipt tolerance | Optional warning when received quantity differs from ordered quantity. Does not block receipt. | `10%` | Admin |

Sales order settings sit in the same grouped home, under Ordering (see Part 2).

#### CRM

Stored stage keys do not change (`new_inquiry`, `site_measure`, `quoting`, `quote_sent`, `contract_signed`, `in_production`, `won`, `lost`; job stages stay as they are). Only labels, order, visibility and defaults are editable, so reports and saved records stay valid.

| Setting | What it changes | Default | Who can edit |
|---|---|---|---|
| Pipeline stage labels and visibility | Display label and show/hide for each lead stage. Stored stage key is unchanged. Won and Lost cannot be hidden. | Existing New Enquiry, Site Measure, Quoting, Quote Sent, Signed, In Production, Won, Lost | Admin |
| Default lead follow-up days | Days from lead creation to first follow-up date. | `3 days` (existing hardcoded value) | Admin |
| Default quote follow-up days | Default follow-up delay on a new sent quote. Existing `evaluateQuoteFollowUp` logic is reused. | `3 days` (`DEFAULT_FOLLOW_UP_DAYS`) | Admin |
| Default follow-up owner | Owner name shown on a quote follow-up when none is typed. | `Archtech team` | Admin |
| Lead sources | Active source list on a new lead and in reporting. | Referral, Architect, Repeat client, Builder / main contractor, The Roofing Store, Website / Google, Social media, Signage / walk-in, Other | Admin |
| Default lead source | Source selected on a new lead. | Unspecified (not set; do not invent data) | Admin |
| Job types, categories and visible board columns | Existing job type labels/categories and visible jobs-board stages. | Existing values | Admin |

#### Numbering

All five document types have one prefix, one next number and one reset rule. Numbers are issued by the server in blocks so two devices cannot get the same number and offline creation still gets a unique number. Existing issued numbers are never reused or renamed. An Admin can move the next number forward, never below the highest number already issued or reserved.

| Document | Example | Default prefix | Default next | Reset | Notes |
|---|---|---|---|---|---|
| Quote | `QT-1042` | `QT-` | `1000` | Never | Replaces hash-derived quote numbering; old numbers stay valid. |
| Job | `ARCH-2026-001` | `ARCH-` | `1` | Yearly (year token kept) | Existing jobs keep their `ARCH-YYYY-NNN` numbers. |
| Purchase order | `PO-1000` | `PO-` | `1000` | Never | Replaces random `BOM-`, `TRS-`, `ORD-` for new POs. Old numbers stay. |
| Sales order | `SO-1000` | `SO-` | `1000` | Never | New document type. |
| Invoice | `INV-1000` | `INV-` | `1000` | Never | Reserved and used when an invoice number is assigned. Existing `ProjectInvoice` rows are untouched. |
| Variation (supporting setting) | `VO-1000` | `VO-` | `1000` | Never | Needed for numbered client-approved variations in Part 2. |

#### Users and permissions

The existing Users & Roles page stays the user list. It moves into the Settings home as its own section. New actions get explicit permissions under existing roles. Defaults below are the starting values; Admin can change them, and every button and server policy checks the same capability.

| Action | What it controls | Default allowed roles | Who can edit |
|---|---|---|---|
| Edit business details | Business details, bank account, quote/payment terms | Admin | Admin |
| Edit numbering | Prefix, next number and reset rules | Admin | Admin |
| Edit pricing and take-off defaults | Margins, minimum GP, rounding, labour cost rate, take-off defaults | Admin, Estimator | Admin |
| Edit CRM and ordering settings | Stages, follow-up days, sources, supplier register, PO/SO terms | Admin | Admin |
| Issue purchase order | Create, mark ready and record send for a PO | Admin, PM, Estimator | Admin |
| Receive purchase order | Record received quantities and supplier invoice details | Admin, PM, Estimator, Site Lead | Admin |
| Edit supplier invoice cost | Enter or change cost on a received PO | Admin, PM, Estimator | Admin |
| Record job costs | Add labour, subcontractor, plant or direct material costs | Admin, PM, Estimator (Site Lead: own labour hours only) | Admin |
| Issue sales order | Create and send an SO from an accepted quote | Admin, PM, Estimator | Admin |
| View business reports | Dashboard, job cost report, GP and margin | Admin, PM, Estimator | Admin |
| Edit users and roles | Add user, change role, activate/deactivate | Admin | Admin |

### Gain for him

- All company documents become correct: legal name, NZBN, GST number, bank account, contact details and logo in one setup.
- He can find any setting in seconds and knows what it changes before touching it.
- No more hunting through "Catalogue & commercial" for a GST rate, quote term or supplier lead time.
- **Gain: 4/5.** It saves time and removes document and compliance mistakes.

### Effort

- Settings home shell + Business details + document header use: **M** (Piece 1).
- Tool settings registry + all tool sections: **M** (Piece 3).
- Numbering service and settings: **M** (Piece 4).
- Users and permissions matrix: included in Piece 3, small.

### Risk

- **Low for business details.** All fields are additive JSON inside `company_settings.settings`; missing fields fall back to existing defaults. No existing maths is touched.
- **Medium for settings scope.** `SettingsPage.tsx` is already 2,589 lines. The piece splits each section into its own component file and keeps the current save/validation behaviour. A field with the wrong default could confuse quoting, so tests cover defaults, clamping and validation, and the settings registry is the only definition.
- **Medium for numbering.** A client-only counter can duplicate numbers. The server sequence with reserved offline blocks removes that risk. Existing numbers are not rewritten.

### Build order in this part

1. Piece 1: Settings home shell, Business details, gear links, document header printing.
2. Piece 3: Tool settings for quoting/pricing, take-off, ordering and CRM, plus permissions.
3. Piece 4: Server-issued numbering for all document types.

---

## 2. Purchase orders and sales orders

### What it is

#### Purchase orders (to suppliers)

A PO is the real order record behind today's take-off order. It is created from the job's current take-off counts by the **one guarded order writer** (`orderWriter.ts`). That writer already refuses dirty faces, completeness blockers, a failed area sanity check, stale counts and a missing required roll-form date, and stores `sourceKind`, `sourceFingerprint`, `sourceRevision`, `sourceLines` and `sourceCapturedAt`. All three current order paths (Takeoff & Order, ExactRoofing order modal, Onsite Job Hub express order) must go through this one writer and create the same PO record. No screen keeps a private bypass.

**Flow and statuses:**

| Status | Meaning | Proof stored | Primary next action |
|---|---|---|---|
| Draft | Saved lines, not confirmed ready. | Writer snapshot and lines | Review / edit before ready |
| Ready to send | Counts are current, guards passed, not sent. | Guard result and current snapshot | Record send or print PDF |
| Sent | Sent to supplier. | Dispatch record: channel (email, supplier portal, phone), recipient, time, person, optional note | Record receipt when goods arrive |
| Part received | Some lines or quantities received. | One or more receipt records with quantities, date and person | Receive remaining lines |
| Received | All lines received. | Receipt with invoice number/date and line costs, or a visible "Cost pending" note | Add missing costs or mark paid |
| Cancelled | Order cancelled before completion. | Who, when, reason | None |

- A sent PO cannot be edited in place. If the model changes after sending, Apex shows the line delta and blocks a silent redraft. The owner regenerates with a reason, raises a new PO revision or cancels and replaces it, and the old PDF snapshot stays linked.
- Legacy stored status "Sent to The Roofing Store" continues to display as "Ready to send". It is never shown as Sent until the owner records a dispatch record. Legacy records keep their old IDs and numbers.
- Partial receipt records ordered vs received quantity and flags a short delivery or backorder. A PO can have more than one receipt (for example, sheets first, flashings later).
- Cost flows to the job from receipts: each receipt line keeps `invoiceUnitCostNZD` and the receipt keeps invoice number, invoice date, cost ex GST, GST and total. A line without a cost keeps the PO marked "Cost pending". That cost is the material cost source for back costing and the dashboard owed-to-suppliers card.
- Payment status is recorded lightly on the PO: Unpaid, Part paid or Paid, with date and reference. This enables "money owed to suppliers" without pretending Apex is the accounting ledger.

**Links to job, quote and take-off counts:**

- **Job:** every PO has `job_id` and the job number, site address and client reference. It appears on the job home under Orders, and in the job cost report.
- **Quote:** the PO has an optional quote reference for context, but never copies sell prices, margin or GP. A supplier PO shows buy-side details only.
- **Take-off counts:** PO lines come from the saved take-off snapshot (`sourceLines`). The stored fingerprint and revision make a later model change visible as a line-by-line delta. Existing order guards and tests in `orderWriter.test.ts` stay green; PO creation extends the same writer rather than replacing it.

**Printable PO PDF:** A4 PDF built with existing `pdf-lib` (same approach as `crewJobPackPdf.ts`). Header uses business details and logo; supplier name/branch/contact; PO number and revision; order date and required date; job number, site address and delivery/access notes; line table of description, quantity and unit; freight/terms; buyer contact. No sell price, margin, GP or quote price appears. Buy rates can be added later as an optional switch, default off.

**PO settings:** supplier details and contacts, PO numbering, default PO terms, lead times, delivery defaults, roll-form date lock and receipt tolerance (Part 1).

#### Sales orders (to customers)

A sales order is created from an **accepted, immutable quote version**. One button on the accepted job says "Create sales order". It copies the accepted quote version ID, quote number/version, customer, site, lines, totals and payment schedule. It never edits or reopens the accepted quote.

**Flow and statuses:**

| Status | Meaning | Proof stored | Primary next action |
|---|---|---|---|
| Draft | Created from an accepted quote; optional default. | Accepted quote version ID and totals | Review / mark ready |
| Ready to send | Reviewed, waiting to issue to the customer or office team. | Accepted quote reference | Record send or share PDF |
| Sent | Delivered to the customer or their builder. | Dispatch record: channel, recipient, time, person | Confirm / start job |
| Confirmed | Customer or job has acknowledged the order. Quote acceptance already proves agreement to the accepted scope. | Acknowledgement record or linked accepted quote acceptance | Start work / track variations |
| In progress | Work has started on site. | Linked job stage or explicit mark | Track completion |
| Complete | Work complete and no open approved variation pending. | Completion record | View job cost report |
| Cancelled | Cancelled before completion. | Who, when, reason | None |

**Variations on a sales order:** only numbered, client-approved variations count. Each variation stores:
- variation number (`VO-1000` default), scope/description, reason, amount ex GST, GST and total incl GST;
- the accepted quote ID and version it changes;
- status: Draft, Pending client, Approved, Declined, Cancelled;
- client approval record: name, email, time, IP or link reference, and the exact version/total shown to the client.

The customer approves through the existing quote link / server route. Staff cannot approve a client-pending variation. Approval changes the sales order contract total and payment schedule once. Declined or cancelled variations show greyed out and never change totals. Existing staff-approved `Project.variations` are shown as **legacy: approval not recorded** and are not counted as client-approved contract changes until the client confirms them. Nothing is silently upgraded.

**Links to job, quote and take-off counts:**

- **Job:** every SO has `job_id` and shows on the job home under Sales orders.
- **Quote:** SO references the exact accepted quote version and its snapshot. It prints the quote number/version on the PDF.
- **Take-off counts:** SO lines trace through the accepted quote rows to the take-off that built them (`lastTakeoffAppliedAt`, row quantities and sources). The SO does not track live take-off counts; once accepted, a count change only comes through an approved variation. This keeps the accepted price stable.

**Printable SO PDF:** A4 PDF with business details/logo, SO number and revision, accepted quote number/version, customer, site, line detail (default from the accepted quote's detail level), subtotal ex GST, GST, total, payment schedule, approved variation table, bank account/payment instructions when set, and terms. No cost, margin or GP ever appears. An issued snapshot is kept so a reprint matches what the customer received. When a new variation is approved, the SO shows an amendment and can print a revised copy with the same SO number and new revision.

**SO settings:** sales order numbering (Part 1), default SO terms, payment terms inherited from Business details, line detail default, and "auto-create draft SO when a quote is accepted" (default off; one tap is safer and does not add clutter). Enabled roles: Admin, PM, Estimator issue; Site Lead sees read-only summary.

### Gain for him

- Supplier orders are tracked from ready to paid, with real numbers, a supplier-ready PDF and no fake "sent" badge.
- Receipt invoice costs land on the job automatically, so he stops re-typing supplier costs.
- Sales orders give one clear customer document from the accepted quote, with signed variations that cannot move the price by accident.
- Dashboard can show supplier money and contract totals with confidence.
- **Gain: 5/5 for POs; 4/5 for sales orders.**

### Effort

- Piece 5: Purchase orders and receipts: **L** (one guarded writer wiring across screens, PO PDF, receipts, migration, legacy mapping).
- Piece 6: Numbered client-approved variations: **M** (server approval route, variation records, quote link integration, totals once).
- Piece 7: Sales orders from accepted quote: **M** (SO record, PDF, statuses/evidence, links, variation display).

### Risk

- **PO risk: Medium.** Main risks are duplicate order records, old order screens bypassing the writer, and fake sent labels. Guardrails: one writer for every order path, server-issued PO numbers, dispatch evidence required for Sent, receipt records are idempotent (same receipt ID cannot double-count), legacy records keep their IDs and display honestly.
- **SO risk: Medium-high.** Main risk is an unapproved variation changing the total. Guardrails: client approval only through the server route on the quote link, contract total derived from accepted quote plus approved variations only, approved once, issued snapshot for every PDF revision, no cost/margin fields in any SO payload.
- **Delivery risk** comes from the existing local/supabase split for projects and quotes. Each piece keeps local fallback and read compatibility; server tables are additive and RLS-protected. Each piece tells the user when it is in local-only mode and never pretends a server send or number is synced.

### Build order in this part

1. Piece 4: Numbering service (needed before PO/SO numbers are trustworthy).
2. Piece 5: Purchase orders and receipts.
3. Piece 6: Numbered client-approved variations.
4. Piece 7: Sales orders from accepted quote.

---

## 3. Back costing

### What it is

One real cost ledger per job, compared with the accepted quote. It answers one question before invoicing: **did this job make the gross profit we quoted, and where did the cost go?**

**Cost sources and how the owner enters them:**

| Cost type | Where the numbers come from | Owner entry on phone | Guardrail |
|---|---|---|---|
| Materials from suppliers | Received PO receipts: invoice line costs (`invoiceUnitCostNZD`, `invoiceCostNZD`) already captured in `SupplierOrderInvoiceModal` today. | On receipt, enter invoice number/date and unit costs (or total) and tap Save. Prefilled from PO lines. | A receipt is recorded once. A received PO with no cost shows "Cost pending"; the report says cost is incomplete. |
| Direct materials and credits | Supplier invoice not raised as a PO (branch pickup, consumables, fasteners) or a credit/return. | "Add cost" → Materials chip → supplier chip, amount, date (default today). Optional invoice number and qty × unit cost behind More. | Duplicate warning when supplier + invoice number already exist on the job. Credits enter as a negative amount. |
| Labour | `TimeEntry` hours from the existing time log. Each entry stores the cost rate snapshot at logging time (`costRateNZD`) so later rate changes do not rewrite history. | Existing `LogTimeModal` upgraded: job preselected, crew chips, task chips, big hour stepper (+0.5, +1, +2, full day), Save. Rate hidden behind More unless changed. | Hours with no rate show "No cost rate"; they are not silently costed at $0. An explicit "Use default rate" action fills blank legacy entries. |
| Subcontractors | Quick-add entries with name, description, amount ex GST and optional invoice ref/date. | Same "Add cost" sheet, Subcontractor chip. Name chips from supplier register and a small subcontractor list. | Category is explicit. Do not merge with labour. |
| Plant and equipment | Quick-add entries for HIAB crane, scaffolding, skip, roll-former, travel/other equipment. | Same sheet, Plant chip. Presets for common items; amount keypad; date today. | Category is explicit. |
| Other | Sundry cost not in the above categories. | Same sheet, Other chip. | Labelled Other, not hidden in materials. |

**Phone-first cost entry, least typing:**

- One **Add cost** button on the job home. Job and date default. Four big chips: Materials, Labour, Subcontractor, Plant.
- Amount field uses the phone number keypad. Entry can be ex GST or incl GST (toggle remembers the last choice); Apex splits GST at the configured rate and stores both. No guessing when GST rate is unset: default 15% from settings.
- Supplier/crew names are chips from existing records, not free typing first.
- Existing PO receipts are the default path for materials. The owner only records costs that did not come through a PO.
- Advanced fields (invoice number, qty, unit cost, note, photo reference) stay behind a "More" line. Defaults are enough for the common case.
- Editing or deleting a cost keeps an audit row (who, when, old value, new value). Costs linked to a received PO are edited through the PO receipt, not through a duplicate manual entry.

**Comparison and job cost report before invoicing:**

The job cost report is a plain one-page view and A4 PDF opened from the job home:

| Line | Source |
|---|---|
| Accepted sell ex GST | Accepted quote `subtotalNZD` plus approved variation amounts ex GST (Piece 6). Unapproved variations are excluded. |
| Quoted cost ex GST | Accepted quote `costTotalNZD` and category costs from the accepted quote version. |
| Quoted GP and GP % | Accepted sell ex GST − quoted cost ex GST; divided by accepted sell ex GST. |
| Actual cost ex GST | Materials from PO receipt costs + direct materials + labour from time entries + subcontractors + plant + other. |
| Actual GP and GP % | Accepted sell ex GST − actual cost ex GST; divided by accepted sell ex GST. |
| Variance | Actual vs quoted cost by category in dollars and percent. |
| Coverage | e.g. "2 of 3 received POs costed · 2 labour entries without a rate · report as at 15 Dec 2026." |

- If any received PO is cost-pending, or labour exists without a cost rate, the report shows a clear **"Cost incomplete"** label and keeps GP provisional. It never hides missing costs as a good margin.
- The report runs **before invoicing**. It does not create, edit or send client invoices. Existing `ProjectInvoice` display data stays untouched.
- The accepted quote version is the baseline. A new accepted version or approved variation updates the sell baseline; actual costs stay attached to the job.

### Gain for him

- He sees real job GP before he invoices, not after the accounting year ends.
- Supplier invoice costs already captured at receipt feed the job without re-typing.
- Materials, labour, subcontractors and plant sit in one simple cost view he can use from the ute.
- He can spot the job that is losing money while there is still time to act.
- **Gain: 5/5.**

### Effort

- Piece 8: Cost capture and live job GP card: **L** (ledger, PO receipt flow, labor rate snapshot, quick-add sheet, phone UX).
- Piece 9: Job cost report before invoicing: **M** (calculations, PDF, coverage labels, report tests).
- Split so capture can ship and be used before the full report lands.

### Risk

- **Medium.** The main danger is a report that looks final when costs are missing. Guardrails: coverage labels, cost-pending flags, uncosted labour label, duplicate source prevention (a PO cost cannot be entered again as a manual material cost without a warning), cost rate snapshot, and correction audit rows.
- It touches `project.metadata` time entries additively only (`costRateNZD`, `costNZD`, `costedAt` optional fields). Existing entries without a rate stay valid and show as uncosted.
- No pricing, GST or take-off maths change.

### Build order in this part

1. Piece 8: Job cost capture and live job GP.
2. Piece 9: Job cost report before invoicing.
3. Dashboard slice 2 then reads actual GP from this ledger.

---

## 4. A powerful dashboard on the main dashboard

### What it is

A new **Business** reporting area joined to the main dashboard, built from real quote, job and (later) order and cost data. It is not a second app and not a spreadsheet. It uses one pure calculation module (for example `src/utils/dashboardReport.ts`) over loaded records, with no stored summary table to go stale.

**Where it lives:**

- **Desktop:** one more item in the flat rail next to Field: **Business**. Field stays the operational home; Business is the money view. No extra widgets clutter Ops Field.
- **Phone:** reachable from **More** and from a small "Business" link in the Field header. The normal phone home (Jobs) stays exactly as it is. Business opens with one headline row, then cards. Every card opens a detail list.
- **One surface, two levels:** headline + cards on the surface; detail lists and filters inside a card. Advanced reports sit behind a "More reports" link inside a card, never on the surface.

**Layout:**

```
Business                                  This month ▾    as at 10:42
┌──────────────┐ ┌──────────────┐ ┌──────────────┐
│ Pipeline     │ │ Won this mo. │ │ GP booked    │      one headline row
│ $482k        │ │ $126k · 3    │ │ $34.2k       │      (no scroll on 360px)
└──────────────┘ └──────────────┘ └──────────────┘
Quotes out & waiting   6 out · $318k · 2 need follow-up   >
Jobs in progress       4 jobs · $412k                     >
GP forecast            $58k in hand · pipeline weighted  >
Follow-ups due         3 quotes · 1 job                   >
Suppliers              $8.4k owed · $12.1k on order        >
Win rate · Avg days    38% (5/13) · 9 days                 >
```

- On phone, cards are one column. Each row is at least 48px high with a chevron and opens the underlying list. Desktop shows the same cards in two or three columns, still simple, not a wall of tables.
- The first view shows the period pill ("This month", "Last 30 days", "This quarter", "This year") and an "as at" time. Money is shown ex GST unless a label says incl GST. A small note says what GST basis is used.

**Metrics, formulas and sources:**

| Metric | Formula | Source | Empty / edge state |
|---|---|---|---|
| Pipeline value | Ex-GST value of open quotes (sent, viewed, viewed_by_client) not decided, plus estimated value of open leads not yet quoted and not linked to a quote/job. Linked leads are never double-counted. | Quotes, leads (where present), `quotes_meta` projection, `projects.metadata`. | "$0 · no open quotes" with a plain "Nothing open yet" line. |
| Quotes out and waiting | Count and ex-GST value of open quotes. Waiting = no client reply recorded and follow-up date reached or quote is past its follow-up age. Uses existing `evaluateQuoteFollowUp`. | Quote objects, `clientReplies`, follow-up fields, server reply sync. | "No quotes out" or "All answered". Each row has next action. |
| Won this month | Accepted quotes/jobs converted in the current calendar month. Value = accepted quote subtotal ex GST plus approved variations, one per job/base quote. | Accepted quote version `acceptedBy.timestamp` / `acceptedAt`; fallback job stage `completed`/contract value only if accepted quote is absent and labelled. | "No wins yet this month". |
| GP booked | Quoted GP on won jobs in the period: accepted sell ex GST − accepted quote `costTotalNZD`. Quoted GP, not actual. Actual GP is in the job cost report. | Accepted quote version (staff-only projection in `quotes_meta` + local quote data), approved variations for sell. | "No booked GP yet". Detail lists jobs and quoted GP. |
| GP forecast | Quoted GP on active accepted jobs not completed, plus open quote quoted GP weighted by current win rate. If win rate has no decisions, show the unweighted pipeline GP separately with a plain note, not a made-up weighting. | Active jobs/accepted quotes, open quotes, win rate. | "No forecast yet" with explanation of the two parts. |
| Jobs in progress | Count and contract value ex GST of jobs in `active_onsite`, `qa_snagging` or status `in_progress`/`snagging` (using existing `resolveJobWorkflowStage`). | `projects`. | "No jobs on site". |
| Money owed to suppliers (open POs) | Owed = ex-GST cost of received POs and receipts with unpaid balance. On order = sent/ready POs not fully received, showing count and dollar value only where cost is known; "cost pending" count otherwise. | `purchase_orders`, `purchase_order_receipts` (Piece 5). | "No supplier money outstanding". Detail lists owed and on-order POs separately. |
| Follow-ups due | Open quotes needing follow-up (existing `evaluateQuoteFollowUp.needsFollowUp`) plus active jobs with overdue next action from `buildJobSignal`, plus overdue open leads where present. Won/lost/completed excluded. | Quotes, jobs/signals, leads. | "Nothing due". Detail list has open job/quote action. |
| Average days to accept | Mean of acceptedAt − sentAt for quotes accepted in the period. Fallback base is issueDate when sentAt is missing, labelled. Shows quote count and missing-date count. | Accepted quotes, server sync/issue timestamps. | "Not enough data yet" if no accepted quotes with dates. |
| Win rate | Accepted ÷ (accepted + declined) for quotes with a decision in the period by decision date. Expired, cancelled, superseded and still-open quotes are excluded. Shows fraction. | Accepted/declined timestamps or audit trail. | "No decisions yet" instead of 0%. |

**Detail views on tap:**

- Each card opens a plain list of the records behind the number: job/quote number, address, client, amount, status and one next action button. This is the RC car surface. Advanced breakdowns (by month, source, stage, category) live under "More reports" inside the card.
- No dense grid, no tiny text, no horizontal scrolling. Money numbers use tabular mono figures. Text is at least 12px on phone. Tap targets are at least 44px. WCAG contrast from `DESIGN_SPEC.md`.
- Data is computed immediately from cached/available data, then refreshed when the server responds. If offline, the page shows "Offline: numbers from this device, as at …" so it is honest. Client role cannot open Business.

### Gain for him

- One screen answers the questions he asks every week: what is out there, what did we win, what GP is booked, what is coming, who do we owe, who needs a call.
- He can tap any number to see the jobs and quotes behind it, then act.
- It feels fast and light instead of like a spreadsheet.
- **Gain: 5/5.**

### Effort

- Piece 2: Dashboard core with quote and job data (pipeline, quotes out/waiting, won this month, GP booked, GP forecast, jobs in progress, follow-ups due, average days to accept, win rate): **M**.
- Piece 10: Dashboard slice 2 adds supplier money (open POs) and actual GP versus quoted, plus extra drill-down: **S/M**.
- Splitting lets the powerful quote/job dashboard ship early, while supplier money waits for real PO data.

### Risk

- **Medium.** Reporting risks are wrong totals, stale or mixed GST bases, and double counting. Guardrails: one pure calculation module with fixture tests for every formula; one rule per metric written beside the code; quote-source projection additive to `quotes_meta` (cost stays out of `client_quotes`); period filter and "as at" time always visible; empty and partial-data labels; no stored report totals. Owner role restrictions apply: only Admin, PM and Estimator see GP and margin.
- **Data coverage risk:** leads are device-local today, and some old quotes lack send/accept timestamps. The dashboard labels coverage rather than guessing. A later additive leads sync is optional and outside this plan.
- **Performance risk:** calculations are memoized and read only loaded records plus small server queries; no N+1 queries per card. Detail lists fetch only when opened.

### Build order in this part

1. Piece 2: Dashboard core from existing quotes and jobs (after Piece 1, before the heavy order/cost pieces, so value is visible early).
2. Piece 10: Supplier money and actual GP card once POs and back costing exist.

---

## 5. Data model changes

All new tables and columns are additive. None rename, drop or rewrite existing data. Existing tables keep their RLS policies; new tables get their own RLS before use. Each piece carries its own idempotent SQL migration, run by the owner in Supabase SQL Editor. If a migration is not run, the piece stays in local/read-only mode with an honest banner; it never crashes or pretends to be synced.

### A. Company settings: additive JSON, no migration needed

Stored in the existing single `company_settings.settings` JSON row. `normalizeCompanySettings` already merges missing sections with defaults. Older clients ignore unknown keys. **Safe for the live database.**

| Change | Type | Why |
|---|---|---|
| `businessDetails` section | New optional JSON object | Legal name, NZBN, GST number, address, phone, email, logo, bank account, payment terms. Missing values fall back to current defaults. |
| `commercial.minimumGpPercent` | New key in existing section | Minimum GP warning; default 15. |
| `commercial.labourCostRateNZD` | New key in existing section | Default internal labour cost rate for back costing; default 65. |
| `takeoffDefaults` | New optional JSON object | Manual flashing waste and new wall-profile waste defaults only; existing values stay. |
| `crmSettings` | New optional JSON object | Stage labels/visibility, follow-up days/owner, lead sources. Stage keys unchanged. |
| `supplierRegister[].contact` | New optional fields | Contact name, email, phone and account ref. Existing suppliers load with blanks. |
| `numbering` | New optional JSON object | Quote, job, PO, SO, invoice and variation prefix/next/reset. Mirrors existing `commercial.quoteNumberPrefix` and `quoteNumberNext` so old code keeps working. |
| `salesOrder` | New optional JSON object | SO terms, line detail default, auto-draft flag. |
| `proposal.terms`, `commercial.quoteValidityDays`, `commercial.gstPercent` | Already exist | Surfaced in Business details and not duplicated. |

### B. Existing tables: additive nullable columns only

| Table | Additive change | Safe for live DB? | Purpose |
|---|---|---|---|
| `quotes_meta` | Nullable columns: `subtotal_ex_gst`, `cost_ex_gst`, `gp_ex_gst`, `sent_at`, `decided_at`, `valid_until`, `follow_up_due_date`, `follow_up_owner`, `next_action`, `last_contact_at`. Indexes on `(project_id, status)` and `(decided_at)`. | **Yes.** `ADD COLUMN IF NOT EXISTS`, no defaults required, no existing policy changes. Old rows stay null and are labelled "no data" in reports. | Staff-only quote reporting for dashboard GP, pipeline, win rate and follow-ups across devices. Cost never enters `client_quotes`. |
| `roles.permissions` | New optional JSON keys: `manage_back_office_settings`, `edit_pricing_settings`, `edit_crm_ordering_settings`, `issue_po`, `receive_po`, `edit_po_costs`, `edit_job_costs`, `issue_so`, `view_reports`. Defaults applied in code and by an idempotent seed that only adds missing keys. | **Yes.** JSONB additive, no table change. | One permission check used by UI buttons and RLS helpers. |
| `client_quotes` | No schema change | — | Accepted versions and client replies stay as they are. Never add cost or margin. |

### C. New tables: additive, RLS enabled before use

| Table | Key fields (plain) | Safe for live DB? | Used by |
|---|---|---|---|
| `number_sequences` | `type` (quote, job, po, so, invoice, variation), `scope` (global or annual year), `prefix`, `next_value`, `reset_rule`, `updated_at`. Server function issues the next number in one atomic update. | **Yes.** New table, no existing object touched. Unique `(type, scope)`. | Piece 4 |
| `number_blocks` | `type`, `scope`, `device_id`, `start_value`, `end_value`, `used_up_to`, `created_at`, `expires_at`. Lets an offline device reserve a small block while online. Unused numbers can expire, never be reused by another block. | **Yes.** New table. | Piece 4 |
| `purchase_orders` | `id uuid`, `job_id uuid` → `projects(id)`, `po_number text unique`, `revision int`, `supplier_name`, `supplier_branch`, `status`, `order_date`, `required_date`, `delivery_address`, `urgency`, `freight_ex_gst`, `terms`, `source_kind`, `source_fingerprint`, `source_revision`, `source_lines jsonb`, `lines jsonb`, `cost_status` (`costed`/`cost_pending`), `subtotal_ex_gst`, `gst`, `total_inc_gst`, `payment_status` (`unpaid`/`part_paid`/`paid`), `paid_at`, `payment_reference`, `sent_at`, `sent_by`, `sent_channel`, `sent_to`, `created_by`, `created_at`, `updated_at`, `legacy boolean`. | **Yes.** New table, indexed on `(job_id, status)` and `(payment_status)`. | Piece 5 |
| `purchase_order_receipts` | `id`, `po_id` → `purchase_orders(id)`, `received_at`, `received_by`, `invoice_number`, `invoice_date`, `lines jsonb` (received qty and invoice unit cost per line), `subtotal_ex_gst`, `gst`, `total_inc_gst`, `cost_pending boolean`, `created_at`. Unique receipt ID makes receipt replay idempotent. | **Yes.** New table. | Piece 5 |
| `quote_variations` | `id uuid`, `job_id uuid` → `projects(id)`, `variation_number text`, `accepted_quote_id text`, `accepted_quote_version int`, `title`, `description`, `reason`, `amount_ex_gst`, `gst`, `total_inc_gst`, `status` (`draft`/`pending_client`/`approved`/`declined`/`cancelled`), `requested_at`, `decided_at`, `client_name`, `client_email`, `client_ip`, `decided_via`, `legacy boolean`, `created_by`, `created_at`, `updated_at`. | **Yes.** New table, unique `variation_number`. Client approval only through server route; staff cannot set `approved`. | Piece 6 |
| `sales_orders` | `id uuid`, `job_id uuid` → `projects(id)`, `so_number text unique`, `revision int`, `accepted_quote_id text`, `accepted_quote_version int`, `status`, `lines jsonb`, `payment_schedule jsonb`, `subtotal_ex_gst`, `gst`, `total_inc_gst`, `issued_snapshot jsonb` (exact PDF content of the last issue), `sent_at`, `sent_by`, `sent_channel`, `sent_to`, `confirmed_at`, `created_by`, `created_at`, `updated_at`. Contract total is read as accepted quote + approved variations; snapshot keeps what the customer received. | **Yes.** New table, indexed on `(job_id, status)`. | Piece 7 |
| `job_costs` | `id uuid`, `job_id uuid` → `projects(id)`, `kind` (`material`/`subcontractor`/`plant`/`other`), `date`, `description`, `supplier_or_person`, `invoice_ref`, `qty`, `unit`, `unit_cost_ex_gst`, `amount_ex_gst`, `gst`, `total_inc_gst`, `source` (`manual`/`po`/`time_entry`), `source_id text`, `note`, `created_by`, `created_at`, `updated_at`. Unique `(source, source_id)` prevents double counting. | **Yes.** New table, indexed on `(job_id, kind, date)`. | Piece 8 |

**Where costs live so nothing is counted twice:**

- **PO materials:** `purchase_orders` and `purchase_order_receipts` are the source. The job cost report reads receipt costs directly and does not copy them into `job_costs`.
- **Labour:** existing `Project.timeEntries` (inside `projects.metadata`) stays the source of hours. Additive optional fields on each `TimeEntry`: `costRateNZD`, `costNZD`, `costedAt`. Old entries with no rate show as uncosted until the owner applies a rate. The report reads hours × stored rate snapshot.
- **Direct materials, subcontractors, plant and other:** `job_costs` rows with `source = manual`. Negative rows are credits.
- **One report, four readers:** the report module combines PO receipts + direct `job_costs` + time entries under clearly labelled categories. No category is copied into a second place.

**Existing embedded records and local cache:**

- `Project.materialOrders`, `Project.variations`, `Project.invoices` and `Project.timeEntries` remain valid in `projects.metadata` for existing records and offline caches.
- New POs and SOs write to the server tables when a session is available and keep a read-only local cache for offline viewing. The cache is never a second writable source of truth.
- Old embedded material orders and variations stay readable through a compatibility reader. Existing records display truthfully (old "Sent to The Roofing Store" shows Ready to send; staff-approved variations show as legacy not client-approved). A one-time Admin-controlled backfill can copy legacy orders into `purchase_orders` with `legacy = true`, keeping their original IDs and numbers. Nothing is deleted.

### D. RLS and visibility

- New tables: active staff can read; client role has no access. Write policies use the capability checks from Part 1 (`issue_po`, `receive_po`, `edit_po_costs`, `edit_job_costs`, `issue_so`, `view_reports`). Admin always has access through existing `is_admin()`.
- Cost, margin and GP fields are visible only to Admin, PM and Estimator in the UI. Server policies for `job_costs` and `purchase_orders` deny Site Lead and Client by default for cost columns; Site Lead can write receipt quantities through the `receive_po` route without seeing margin.
- `client_quotes` and any client link never receive cost, margin, GP or internal notes. `buildClientQuote` stripping stays as the last guard.
- Anonymous and `client` roles get no new table access.

### Migrations by piece

Each file is standalone, idempotent and safe to run in the Supabase SQL Editor in any order after the existing 001 to 008:

| Piece | Migration (proposed name) | Adds |
|---|---|---|
| 2 | `009_quote_reporting.sql` | Nullable `quotes_meta` reporting columns and indexes. |
| 4 | `010_numbering.sql` | `number_sequences`, `number_blocks` and issue function. |
| 5 | `011_purchase_orders.sql` | `purchase_orders`, `purchase_order_receipts`. |
| 6 | `012_quote_variations.sql` | `quote_variations` and server client-approval route policy. |
| 7 | `013_sales_orders.sql` | `sales_orders`. |
| 8 | `014_job_costs.sql` | `job_costs`. |

Settings and permissions need **no SQL migration** (JSON only); roles seed is optional and additive in the piece 3 PR if server RLS keys are needed.

### What stays untouched

- All quote pricing and margin maths: `pricingMatrix.ts`, `pricingSource.ts`, `systemKitQuote.ts`, `commercial.ts` GST/rounding calculations.
- All take-off, geometry, offcut, wall layout and order count maths: `exactRoofingEngine.ts`, `exactRoofingBomBridge.ts`, `longRunRoofEngine.ts`, `sectionLayoutEngine.ts`, `wallCladdingEngine.ts`, `wallTakeoff.ts`, `orderWriter.ts` guards.
- Existing accepted-quote lock and versioning (`quoteImmutability.ts`, `quoteVersioning.ts`, `pricingMatrix.ts` accepted guard).
- Existing `ProjectInvoice` data and client portal invoice display. Back costing is a report before invoicing; it does not create client invoices.
- Existing customer quote links, tokens and stripping (`clientQuotePayload.ts`, `server/quoteStore.ts`).

### Gain, effort, risk and order for the data model

- **Gain:** one plain place per record, safe additive changes, no downtime and no lost live data. Reports become possible without touching pricing or take-off maths.
- **Effort:** included inside the pieces. Settings JSON is small. Server tables and policies are medium work across Pieces 4 to 8.
- **Risk:** low to medium. All changes are additive and each piece has local fallback. Main risk is accidental double counting between embedded JSON and new tables; the source map above and unique `(source, source_id)` stop that.
- **Order:** Piece 2 quote reporting columns, Piece 4 numbering tables, Piece 5 PO tables, Piece 6 variations table, Piece 7 SO table, Piece 8 job cost table. Settings JSON lands with Piece 1 and Piece 3.

---

## 6. Proposed build order

| Order | Piece | What ships | Label | Gain (1-5) | Effort | Risk |
|---|---|---|---|---|---|---|
| 1 | Settings home and business details | Grouped Settings home with search and tool gear links; business details, logo, bank account and document defaults; prints on quotes/proposals/PDFs; no schema change. | New | 4 | M | Low |
| 2 | Business dashboard core | Business reporting area on the main dashboard using real quotes and jobs: pipeline, quotes out/waiting, won this month, GP booked, GP forecast, jobs in progress, follow-ups due, average days to accept, win rate. One headline row, cards opening details. | New | 5 | M | Medium |
| 3 | Tool settings and permissions | Quoting/pricing settings (minimum GP warning, internal labour cost, margins, rounding), take-off defaults, ordering settings (supplier contacts, PO terms), CRM settings (stage labels, follow-up days, sources), users and permissions section. | New | 4 | M | Low-Medium |
| 4 | Numbering service | Server-issued unique numbers for quote, job, PO, SO, invoice and variation; Admin prefix/next/reset settings; offline number blocks; existing numbers stay valid. | Sharpening | 4 | M | Medium |
| 5 | Purchase orders and receipts | Supplier POs from the one guarded take-off writer; statuses with evidence; A4 PDF; partial receipts and invoice line costs; cost pending; payment status; legacy mapping. | Sharpening + New | 5 | L | Medium |
| 6 | Client-approved variations | Numbered variations linked to the accepted quote; client approves on the quote link, staff cannot approve; total and payment schedule change once; legacy variations labelled. | Sharpening | 5 | M | Medium-High |
| 7 | Sales orders | Numbered SO from the accepted quote; statuses with evidence; A4 PDF with business details, payment terms and bank details; approved variations; issued snapshot; links to job and quote. | New | 4 | M | Medium |
| 8 | Back costing capture and live GP | Job cost ledger: PO receipt costs, direct material quick-add, labour from time entries with rate snapshot, subcontractor and plant quick-add; job home live quoted vs actual GP with coverage labels. | New | 5 | L | Medium |
| 9 | Job cost report before invoicing | One-page view and A4 PDF: accepted sell, quoted cost, actual cost by category, variance, GP $/%, coverage and "cost incomplete" label. No invoice engine. | New | 5 | M | Low-Medium |
| 10 | Dashboard slice 2 | Money owed to suppliers (open POs), on-order value, actual vs quoted GP, links from cards to job cost report, extra detail filters. | New | 4 | S/M | Low |

### First piece recommended

**Piece 1: Settings home and business details.**

Why first:
- It is the smallest useful slice. The owner gets real company details, NZBN, GST number, bank account and terms on his quotes straight away, with no dependency on orders, costs or new tables.
- It sets the one Settings home and the settings-registry pattern that every later piece plugs into. Each later tool can add its section without growing one 2,600-line screen.
- It is additive JSON with safe fallbacks, so risk is low and it needs no SQL migration.

### Build order in one line each

1. **Settings home and business details** — one settings home and correct company details on every document.
2. **Business dashboard core** — pipeline, quotes, wins, GP, jobs, follow-ups, win rate and days to accept from real quote and job data.
3. **Tool settings and permissions** — clear settings for quoting, take-off, ordering, CRM and users, with defaults and who can edit shown.
4. **Numbering service** — server-issued unique numbers for quotes, jobs, POs, SOs and invoices, with offline blocks.
5. **Purchase orders and receipts** — numbered supplier POs from current take-off counts, sent evidence, PO PDF, receipts and invoice costs flowing to the job.
6. **Client-approved variations** — numbered variations the customer approves on the quote link, changing the contract total once.
7. **Sales orders** — numbered customer SOs from the accepted quote, with approved variations and a printable PDF.
8. **Back costing capture and live GP** — real material, labour, subcontractor and plant costs on the job, with quoted vs actual GP.
9. **Job cost report before invoicing** — a one-page cost and margin report with variance and incomplete-cost labels.
10. **Dashboard slice 2** — supplier money owed, on-order POs, actual GP and deeper drill-downs.

---

## 7. Review

- **Plan only.** No app code, schema or tests changed in this turn.
- **Every piece has the same delivery checklist:** `npm run lint`, new focused tests plus existing tests, `npm run build`, phone screenshots at 360px and 390px under `docs/apex-back-office/piece-N/`, and a PR open for review. No live deploy is awaited because Vercel deploys are manual.
- **Waiting for owner approval** before building Piece 1.

**Review PR:** [#23](https://github.com/mkuhtze-code/ApexMap-V1/pull/23)
