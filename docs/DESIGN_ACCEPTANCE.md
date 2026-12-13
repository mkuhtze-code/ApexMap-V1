# Design acceptance — quote follow-up items 4–10

Date: 13 Dec 2026
Branch: `quote-link-safety` (PR #5)
Scope: system kits, client-link life cycle, phone navigation, light client portal, auto marks, print/PDF.

## Checks

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | System kit opens from the quote header | Pass | `shots/quote-kit-header.png` |
| 2 | Kit facts, questions, exceptions, assumptions and bill table render | Pass | `shots/system-kit-modal.png`, `shots/system-kit-filled-2.png` |
| 3 | Apply kit to a sent quote keeps v3.0 active | Pass | `shots/quote-v3-kit-applied.png` |
| 4 | Kit rows carry AUTO marks and totals update | Pass | `shots/quote-v3-kit-expanded.png`; total $73,927, cost $49,172, margin 23.5% |
| 5 | Apply kit is idempotent and blocked on accepted/locked quotes | Pass (unit) | `src/utils/__tests__/systemKitQuote.test.ts` |
| 6 | Link status line shows active state and expiry | Pass | `shots/quote-actions-link.png` |
| 7 | Reissue and revoke actions are visible | Pass (UI) | `shots/quote-actions-link.png`; live revoke not clicked |
| 8 | Expiry, revoke, reissue, 410 and rate limit | Pass (unit) | `src/server/__tests__/quoteStore.test.ts` |
| 9 | Phone nav order Field, Jobs, Measure, Quote, More | Pass | `shots/phone-nav-390.png`; no horizontal overflow at 390 |
| 10 | More sheet has Job tools | Not visually verified | Code in `JobRail.tsx`; Playwright click timed out |
| 11 | Client portal light theme | Pass | `shots/client-portal-light-full.png`, `shots/client-portal-light-phone-2.png` |
| 12 | Auto marks on kit lines | Pass | `shots/quote-v3-kit-expanded.png` |
| 13 | "What changed" banner | Not triggered | Logic added; the model was older than the kit apply |
| 14 | Print/PDF layout | Pass (layout) | `shots/quote-print-3.png`; staff shell and preview chrome hidden; proposal flows across pages; PDF not generated |
| 15 | No horizontal overflow at 390 | Pass | Phone screenshot; `scrollWidth` = 390 |
| 16 | Phone nav bar height | Pass | Nav bar is 56 px high in the 390 screenshot |

## Design notes

- The client portal uses light tokens. Internal screens stay dark.
- Kit rows use the same AUTO badge as takeoff rows.
- The print view hides the preview chrome and lets the proposal flow across pages.

## Findings

- The printed proposal total is $80,819. It includes $5,903 of selected architectural enhancements. The quote summary total is $73,927 and does not include them. This is pre-existing proposal total behavior; this pass did not change it.

## Limits

- The Supabase service-role path was not runtime-tested: `SUPABASE_SERVICE_ROLE_KEY` is not set in the VM.
- The More sheet was not opened in the browser. The code is present and typechecked.
- The print check used print-media emulation, not a physical printer or a PDF file.
- The "what changed" banner was not triggered in the browser.
