---
name: apex-design-excellence
description: Judge an Apex screen, panel, modal, or flow for design excellence and earn-its-place fitness. Use when designing, reviewing, or building any Apex UI so it stays calm outside, deep inside, roofing-native, and free of dead weight.
---

# The Earn-Its-Place Test

Use this playbook to judge one Apex screen or flow before and after a change. It works with `docs/apex-design-language.md` (the visual language) and `.agents/skills/apex-best-in-class/SKILL.md` (the trusted-job delivery rules). If they conflict, the design language wins on look and the trusted-job rules win on state and money.

The owner's rule: **as deep and well engineered as a Boeing 737 cockpit inside, as easy to use as an RC car outside.**

## When to use

- Reviewing any Apex screen, panel, modal, sheet, table, empty state, or job flow.
- Planning a UI phase.
- Checking a UI PR before merge.
- Deciding whether an element should be kept, merged, demoted, or cut.

Do not use this playbook to change geometry, take-off maths, pricing, quote versioning, accepted locks, order guards, server numbering, schema, routes, or A4 print/PDF. Design work changes layout, CSS, components, labels, states, and presentation only.

## The one-sentence test

> A user should know which job they are on, what to do next, why it matters, and what it costs in five seconds. Everything else should be one clear tap away, never in the way.

## Ten pass/fail checks

Score each check **pass** or **fail**. One fail means the screen is not done.

1. **One job.** The screen answers one question. Field: what needs me now? Measure: is this roof right and ready? Order: is this order correct from current counts? Quote: what does the customer pay and what do we make? Site: what is today's work and what changed? If it answers two unrelated questions, fail.
2. **One next action that matches its reason.** The reason names the block. The button fixes that block. Two filled primary buttons, or "3 blockers open" with "Assign flashings", fail.
3. **Five-second read.** At 390px and at 1024px, the job, next action, and key number are visible without opening a tab, drawer, or panel. If the first screen is mostly filters or navigation, fail.
4. **Phone and gloves.** Phone targets are at least 44px. The single phone primary is 48px. No horizontal page scroll at 360, 390, or 430px. No table as the main phone surface. A 24px dock button or a 36px Accept fails.
5. **Light and quiet.** Light shell, paper background, white cards, ink text, hairline borders. Cobalt `#0369A1` is the only filled action colour. Colour means state. No gradients, glow, glass blur, card-in-card, `rounded-2xl`, or `text-white-2` / white-on-light hover. Dark lives only inside a technical viewport. Type is at least 11px desktop and 12px phone.
6. **Trust on the surface.** Numbers show source and time where they can change. The order shows the model revision. Auto work is marked `AUTO` with a reason and Undo. User work is `USER`. A test is called a test. A status says what proves it. No generated compliance sign-off, fake sender status, or unproven "LBP ready" label.
7. **Plain words.** Labels use the trade's words: sheet, pitch, cut length, rake, flashing, profile, girth, stick, quote, variation, margin. Jargon such as "area sanity", "specificity + priority", "Rule ID", or "Override conflict" stays in the inspector or is rewritten. Error copy says what happened and what to do next.
8. **Empty, error, and blocked states earn their place.** An empty state has one heading, one sentence, and one primary action. A blocker summary lists each issue once, with a link to the fix and a message at the field. No duplicate "Open Measure" buttons. No raw dismiss that hides a job with no restore.
9. **Fast hands.** Desktop has a keyboard path and a command menu that shows shortcuts. Phone work is thumb-first. A repeat user can do the common action without a mouse, a settings hunt, or re-entering a number already in the model.
10. **Earn its place.** Every element helps the user decide, act, or trust. Remove it in your head: if nothing is lost, cut it. No decorative charts, promo cards, second charts, duplicate tabs, or chat panels with no proof.

## Give each element a verdict

For every element on the screen, choose one:

- **Keep and elevate** — it has a job and needs better hierarchy, wording, state, or touch size.
- **Merge** — it repeats another action, filter, summary, or screen. Combine it.
- **Demote** — useful but not for the calm surface. Move it to a drawer, sheet, More, overflow, or detail view.
- **Cut** — dead weight, duplicate surface, fake state, or a second way to do the same task.

Name the element, the verdict, and one sentence why. "Cut the top Open Measure because the empty state already owns that action" is a verdict. "Simplify the header" is not.

## Review method

1. **Read the screen's job in one line.** If the code does not make one job obvious, that is the first finding.
2. **List every element in order of visual weight.** Header, bars, tabs, counts, cards, tables, buttons, badges, empty states, overlays.
3. **Apply the ten checks.** Mark pass or fail with the evidence: file and line, screenshot, or measured width.
4. **Give every element K/M/D/C.** Look for duplicates and mismatches first.
5. **Check the four states.** Default, empty, blocked or error, and read-only or stale. Check 390px and 1440px where the screen is responsive. Check 360px for client-facing pages.
6. **Check the source of truth.** Does the screen show which model revision, quote version, or accepted version it comes from? Does a status claim more than the stored record proves?
7. **Write the smallest next change.** One chat should own one coherent screen or set. Name the risk and what to leave alone.
8. **Verify with evidence.** Lint, tests, build, and screenshot at 390px and 1440px for changed screens. A static test alone does not prove touch size or layout.

## Output template

Use this order. Keep it short.

```
Screen:
One job:
Current score (1–10):
Target score:

Checks: 1 pass/fail ... 10 pass/fail

Elements:
- [element] — Keep and elevate / Merge / Demote / Cut — why
- ...

One next action:
What to cut:
Smallest change for one chat:
Risk:
Leave alone:
Evidence needed:
```

## Screen-specific prompts

- **Field:** Is the first Next move visible before filters? Does each action match its reason? Is New Job quieter than urgent work? Does a dismissed job come back?
- **Measure:** Is the plan or model the hero? Is there one toolbar and one dock? Is Check one summary or repeated banners? Does Check walls show size, area, profile, colour in one click without studio controls?
- **Order:** Is there one filled primary? One source stamp? One empty-state action? Does a stale or blocked order block with a reason and a linked fix?
- **Cut list:** Can a cutter print, copy, or export one pack? Is the 9-column table kept off phone? Is text at least 12px on phone? Is the duplicate dark drawer gone?
- **Flashings:** Does Assignment start with the recommended profile and reason? Are quantity and stick length inline? Is the repeated Assign/Design/Workshop switch gone from the modal? Are Rules in Settings, not the job flow?
- **Quote:** Is there one summary band with total, GST, GP $/%, validity, version? Is there one issue action? Does anything overlap on scroll? Is the phone Accept 48px and visible?
- **Site / Field Sheet:** Can a user find Today, capture a photo or note, and see the next action at once? Does Files contain files? Are Production tools in named sections rather than stacked open?
- **Client portal:** Can a client accept on a 360px phone without hunting or logging in? Is print unchanged?
- **Library / Settings / Team:** One card system, one form pattern, one save per form, one primary. Are test states labelled test?

## Apex-specific rules

- Light shell only. Dark only inside a technical viewport.
- Cobalt `#0369A1` is the one filled action colour. Primary buttons, active nav, and links. Amber, green, yellow, red, and sky are not filled action colours.
- Phone tabs stay **Jobs, Field, Measure, Quote, More**. Phone opens on **Field**.
- One job bar. No second flow strip, quote strip, or assign row.
- No nested tabs. Record-level tabs are one underline row of 2–4 sections. No repeated suite switch inside a modal.
- No card-in-card. Use a sunken well or a divider.
- Never write `text-white-2` or `hover:text-white` on a light surface. Use `text-ink`, `text-ink-2`, or `text-muted`.
- Do not add a new engine, a new dashboard, or more AI to solve a design problem.
- The five human decisions stay human: price, flashing detail, buildability, sending, locking. Automation may suggest or block. It never sends, approves, prices, or orders for the owner.
- Leave A4 proposal, print, and PDF layout unchanged.

## Failure patterns

- **Filter wall:** three rows of pills and chips above the first job on the phone home.
- **Two loud buttons:** "Crew Pack PDF" and "Ready to send" both filled cobalt.
- **Phantom action:** "3 blockers open" with a button that goes to an unrelated tool.
- **Invisible control:** undefined `text-white-2`, white hover on a white button, or a 24px dock control on a phone.
- **Double empty state:** the same "Open Measure" in the header and the body.
- **Fake authority:** an AI label that claims sign-off, supervision, or a model version the record cannot prove.
- **Dark admin in a job:** a rules or settings modal with its own palette and three filled primaries inside the work flow.
- **Table on a phone:** nine columns that force horizontal scroll or 9px text.
- **Hidden studio:** a "Files" tab that opens a full engineering workspace.
- **Dismiss and lose:** a raw `×` that hides a job with no snooze, count, or undo.
- **Old test blind spot:** checking only dark hex and palette names while undefined light classes remain. Add the class and hover checks.
- **Scope creep:** changing geometry, pricing, versioning, guards, schema, or print in a layout PR. Stop and split the change.

## Scores and priority

- **9–10:** calm, obvious, fast, and trusted. Every element earns its place. Can become the reference screen.
- **7–8:** right direction, a few duplicate actions or hierarchy gaps.
- **5–6:** usable engine, loud surface. Too many bars, tabs, panels, colours, or old styles.
- **1–4:** the screen fights the user. Do not polish it. Rebuild its layout.

Rank work by daily pain first, money trust second, visual proof third, admin last. A fix to Field or the 3D dock is seen every day. A fix to an admin table can wait.

## Closing rule

If a screen is calm, obvious, and fast, and the deep proof is one tap away, it passes. If the user has to think about the app instead of the roof, it fails.
