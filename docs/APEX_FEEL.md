# Apex Feel Plan

Goal: keep Apex's backbone (data, jobs, Measure roof planes, 3D roof and wall model, take-off maths, quote pricing, CRM, Supabase schema and routes) and close the feel and flow gap with Roofmap.co.nz.

This list comes from the Roofmap homepage and playground (`https://roofmap.co.nz`, `https://roofmap.co.nz/app?try=1`), the live Apex app and Apex's `main` source. No data model, calculation or pricing rules change.

## Gap list

1. **One visible line: Map -> Price -> Quote -> Order**
   - Roofmap: one straight line. Each job shows where it is and the next step.
   - Apex today: `src/utils/jobStages.ts` stores `Brief, Measure, Flashings, Order, Quote, Site` (Order before Quote) and a second 7-stage `JobWorkflowStage`. `ToolRail.tsx` repeats the old order. `JobBar.tsx` hides its stage chip below `sm`. The live home opens on the Field dashboard, not the job list.
   - Smallest change: derive one display-only four-step status and one next-step action from existing fields. Use them in the job list, job bar and rail. Show Quote before Order. Keep stored stages and maths unchanged.

2. **Phone first, one hand**
   - Roofmap: large tap areas for gloves, few controls per screen.
   - Apex today: the mobile bottom nav is 48px (`JobRail.tsx`), but the job bar buttons are 32px inside an `h-12` bar (`JobBar.tsx`) and the quote-bar Measure/Order buttons are 36px (`JobShell.tsx`). Some phone screens have several equal actions.
   - Smallest change: make phone job actions at least 44-48px, keep one primary action per screen, and tuck rare tools under More. Desktop stays as it is.

3. **It works without signal**
   - Roofmap: draw, measure and price offline, then sync later and say what will sync.
   - Apex today: the PWA precaches only the static shell (`vite.config.ts`). Signed-in writes go straight to Supabase (`src/lib/projectsRepository.ts`). `OfflineIndicator.tsx` is a small amber pill that does not say what will sync.
   - Smallest change: one plain banner with offline state, pending change count and what will sync. Queue signed-in changes locally and replay them on reconnect. Do not promise sync before the queue exists.

4. **Customer picks options; owner gets told**
   - Roofmap: live quote link where the customer changes options and sees the total move. Owner is told when the quote is opened and accepted.
   - Apex today: `ClientPortal.tsx` has accept, decline and request-change, with colour confirmation only after acceptance. Extras are "quoted on request" (`ProposalPreview.tsx`) and upgrades are hard-coded in staff preview only (`QuoteBuilder.tsx`). "Send quote" copies a link but sends no email. `quoteStore.ts` saves `viewedAt` and `acceptedAt`; Apex shows an in-app notice only.
   - Smallest change: a customer picker for owner-approved options, with the total from existing quote pricing, saved in the existing quote payload if no schema change is needed.
   - Decision needed: which options are allowed, how they price, and whether new stored fields are allowed.
   - Secret needed for alerts: email/SMS sender. Leave alerts out of the first pieces.

5. **Crew job pack PDF from the same counts**
   - Roofmap: one crew PDF with roof plan, sheet layout, cut list and flashings.
   - Apex today: shared BOM and counts exist (`src/utils/exactRoofingBomBridge.ts`), with CSV export. The PDF in `src/utils/flashingShopPackPdf.ts` is the flashing shop pack only.
   - Smallest change: one Crew job pack PDF from existing roof-plane, take-off and BOM data using current PDF tooling.

6. **One button sends the material order**
   - Roofmap: orders material from the same counts.
   - Apex today: `TakeoffOrderStage.tsx` and `OnsiteJobHub.tsx` keep order actions local. "Lock Order" saves `"Sent to The Roofing Store"` without sending. `SupplierOrderInvoiceModal.tsx` records a supplier invoice, not an order.
   - Smallest change now: label unsent orders "Ready to send" and offer share/export. One-button send stays later.
   - Decision needed: supplier/merchant account, destination and transmission method. Leave out of the first pieces.

7. **Gross profit on screen while pricing**
   - Roofmap: gross profit is visible during pricing.
   - Apex today: `QuoteBuilder.tsx` shows live Gross margin % and per-section margin when cost columns are shown. Dollar GP is not always on screen.
   - Smallest change: sticky GP $ beside GP % from existing sell and cost totals. Display only.

8. **Job list is home; each job keeps its files**
   - Roofmap: home is the job list; each job has its files.
   - Apex today: `src/App.tsx` defaults to `operation` (Ops Field). The job list is `status_board`. Google Drive files live in `ProjectDrivePanel.tsx`, but the list does not offer them. `OneDriveSyncModal.tsx` uses demo data.
   - Smallest change: make Jobs the default phone home, with one Next step and a Files entry on every job. Use Google Drive as the one real job-files place.

## Ordered PR pieces (phone first)

1. **Jobs as the phone home** - default phone landing to Jobs; each job gets one Next step and a Files entry.
2. **One four-step line and one Next Step** - display-only Map -> Price -> Quote -> Order status used by the list, job bar and rail; Quote before Order; unsent order says "Ready to send".
3. **Glove-first phone controls** - 44-48px targets on phone job screens, one primary action per screen, fewer controls.
4. **GP dollars while pricing** - sticky GP $ and % from existing totals.
5. **Honest offline banner and sync queue** - pending-change count and replay on reconnect.
6. **Crew job pack PDF** - roof plan, sheet/cut list and flashings from existing data.

## Later, owner-gated

- Live customer quote options and owner notifications: needs option/pricing decisions, a data-shape decision if new fields are needed, and an email/SMS sender secret.
- One-button supplier ordering: needs the supplier/merchant account, destination and transmission method.

No new dependencies are planned for the first six pieces.
