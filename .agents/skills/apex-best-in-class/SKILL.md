---
name: apex-best-in-class
description: Build or review an Apex quote, job, order, variation, schedule, invoice or client-link flow so the quote wins, the job cannot be lost, the price is trusted and the order is right.
---

# The Trusted Job

Use this playbook when you design, build or review any Apex flow that measures, prices, quotes, orders, schedules, invoices or hands over a roofing or cladding job. It is a delivery test: if a flow fails a check, do not ship it. Write the trigger, visible action, stored data and result. Avoid vague words. Keep pricing, geometry and tax maths as they are unless the owner asks to change them.

## Rules of a great roofing business system

1. **A job is one linked record.** Model revision, quote versions, accepted scope, variations, orders, schedule, invoices, photos and warranty records point to one job. Every agreed total traces to a saved line and its source; draft or out-of-date values are labelled, never mixed with the agreed total. **Pass/fail:** open the job on phone and desktop; agreed totals match the accepted version and trace to line, quantity source and rate. An untraceable total fails.

2. **A live link is an issued, immutable version.** A customer sees only an issued version. Editing it forks a new numbered version and link; issuing v2 stops v1 accepting and marks it replaced. Draft edits never reach a live token. **Pass/fail:** issue v1, change a rate or quantity, issue v2; open v1 on another device and try to accept. If v1 shows the new price or accepts, fail.

3. **Acceptance records the exact version agreed.** The server stores version id, options, scope and totals shown, signer name and email, time and IP. Repeat submit returns the same acceptance, not a second one. Accepted versions cannot be edited. **Pass/fail:** accept on a phone and compare the stored record with the page (version, total, options, signer, time). A mismatch, missing receipt or duplicate acceptance fails.

4. **A price never moves after acceptance without a signed variation.** A change becomes a numbered variation with scope, amount, tax, reason and the accepted quote it references. The customer approves or declines; only approval changes the contract total and payment schedule, once. Staff cannot approve a client-pending variation. **Pass/fail:** add three variations, decline one and approve two; accepted contract plus approved variation totals match the job and customer view to the cent. An unapproved price change fails.

5. **A quote can be finished on a phone.** On a 360px screen, total, validity and primary action show without horizontal scroll. Tap targets are at least 44px. Payment split totals 100%. Accepting or requesting a change needs no account. **Pass/fail:** open a fresh link on a 360px phone and accept or request a change in one pass. A hidden action, 36px control, broken layout or login wall fails. One submit creates one result.

6. **Every open quote, lead and job has a next action and a clock.** Store owner, next action and due date. Flag a sent quote quiet when its follow-up passes unanswered. A stale flag clears only when real contact is logged, not when a page is opened. Save every client reply — question, change request, decline, photo — on the server and show it to staff. **Pass/fail:** submit a change request from a phone, refresh and reopen; staff sees the message and version. Leave a sent quote past its follow-up date: it appears in Next moves or the due list. A browser-only reply, a page view that clears the clock, or an unflagged quiet quote fails.

7. **One order writer uses current counts.** It reads the saved model, checks no dirty faces, no completeness blockers and any required roll-form date, then stores the model/BOM revision and exact lines. If the model changes, show the quantity delta and block dispatch until regenerated or acknowledged. Manual or express lines need a reason and never overwrite model counts. **Pass/fail:** raise an order, change one dimension or flashing, reopen it; the exact sheet and flashing delta appears and the stale order cannot be ready. Any bypass from an incomplete model fails.

8. **Ready and sent mean what they say.** Ready to send is saved and reviewed. Sent needs a dispatch record: channel, recipient, time, person. Received needs a receipt with cost or a visible cost-pending note. A template test or local outbox is not sent. A status-board column total says which money it measures: quoted, accepted contract, work logged or unpaid. **Pass/fail:** highlight every sent, delivered, paid or ordered badge and point to stored evidence. No evidence, no label. Each column total names its basis; a mixed or unlabeled total fails.

9. **Offline work is normal and replays once.** Save on the device before the network call, show Saved, Queued or Failed, queue with a stable id and replay without duplicates. Conflicts surface to the owner; a new local copy does not silently overwrite the server. **Pass/fail:** make the same edit in airplane mode, kill and reopen the app, reconnect; exactly one change appears. A simultaneous second-device edit shows a conflict or is rejected, not lost.

10. **A finished job stays connected.** Closeout needs the handover pack, photos, PS3 and warranty details. A warranty call or return visit creates a linked service record under the original job with site, model revision, material order or coil batch, photos, issue, action and outcome. It is not an unrelated new job. **Pass/fail:** try to complete a job with missing handover items; it blocks or lists as incomplete. Create a return visit; it opens from the original job with the original address, contacts and evidence.

11. **One contact record carries the whole history.** A client is one Person or Organization record reused by leads, quotes, jobs, replies and tasks; do not copy name, email and phone into separate silos. The contact timeline shows quotes, jobs, messages, notes and tasks in one place. **Pass/fail:** open the same client from phone and desktop; the lead, quote, job, replies and tasks show one contact record and one history. A duplicate contact, unmatched reply or contact detail that exists on only one record fails.

12. **The accepted quote opens a live job card, and costs are reconciled before invoice.** Acceptance records the exact version and immediately creates or activates one job card holding scope, directions, photos, notes, history, supplier documents, costs and time. Approved variations stay linked to the parent job. Labour, supplier invoices, stock and actual costs reconcile to the accepted quote and approved variations before the job can be marked ready to invoice; the cost report shows margin before billing. **Pass/fail:** accept a quote; the job card opens with the same scope and totals. Try to mark ready to invoice with a missing labour entry or unreconciled supplier invoice; it blocks or shows a visible cost-pending note. The cost report matches the accepted quote plus approved variations, and any invoice line traces to a job cost.

13. **Repeat work starts from a saved track and runs one task at a time.** Save a reusable sequence for repeat work and apply it to a lead, quote or job. Only the next task is active; completing it activates the next step, and closing the opportunity or job deactivates remaining tasks. **Pass/fail:** apply a saved track; only the first task is active. Complete it; the next task activates. Close the job; open tasks stop. Tasks that all open at once, skip order or stay active after close fail.

## Review a screen or flow

Run a static read, then a one-week test on a copy of the owner's demo job.

- List every write, status, total and token. Name who sets it, what proves it, and what happens on refresh, failure and a second device.
- Check the customer path on a 360px phone and the staff path on desktop using the same quote version and model revision.
- Make one controlled change each day: rate, quantity, model, variation, reply, follow-up. Record before and after values, timestamps and stored records.
- A pass needs observed evidence. A comment, happy click or mock is not evidence. If a check cannot run, write "not checked".

## Scores

Score moves 1-5 for Gain; Effort S/M/L; incremental NZD per month; Risk; Fit. A score of 1 on Trust or Keep fails. State price source, check date and FX for every cost. Label Sharpening or New; while the freeze holds, rank New below Sharpening. Do not change pricing, geometry, GST or tested maths in a flow fix.

## Failure patterns

- **Live link edit:** an issued quote changes in place; one URL shows two prices. Fail.
- **Old version accepts:** v2 exists, but the v1 link still opens and accepts. Fail.
- **Phantom approval:** a staff click approves a client-pending variation. Fail.
- **Browser-only reply:** a change request vanishes on refresh and never reaches staff. Fail.
- **Stale order:** the model changes, but the saved order exports with no delta or block. Fail.
- **Fake sent:** a template test or local "delivered" record counts as a send. Fail.
- **Local-only quote:** phone and desktop hold different quote objects and both publish. Fail.
- **Small target:** the only accept button is below the fold and 36px on a phone. Fail.
- **Quiet job:** a sent quote sits unanswered with no follow-up date or flag. Fail.
- **Split contact:** the same client is copied across lead, quote and job with no single history. Fail.
- **Uncosted invoice:** a job is marked ready to invoice while labour, supplier invoices or stock are unreconciled. Fail.
- **Dead track:** all template tasks open at once, skip order, or remain active after the job closes. Fail.
- **Unlabeled column money:** a status-board total mixes quoted, accepted, logged and unpaid money without saying what it is. Fail.
