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
| 10 | More sheet has Job tools | Pass | `shots/phone-more-sheet-390.png`; Flashings, Order and Site show; Site and Order switch the active stage (`shots/phone-more-site-390.png`, `shots/phone-more-order-390.png`) |
| 11 | Client portal light theme | Pass | `shots/client-portal-light-full.png`, `shots/client-portal-light-phone-2.png` |
| 12 | Auto marks on kit lines | Pass | `shots/quote-v3-kit-expanded.png` |
| 13 | "What changed" banner | Not triggered | Logic added; the model was older than the kit apply |
| 14 | Print/PDF layout | Pass | `shots/proposal-real-final.pdf`; real 7-page A4 PDF; staff shell hidden; total $73,927 matches the quote; no clipped text; empty acceptance box and beige page tail removed |
| 15 | No horizontal overflow at 390 | Pass | Phone screenshot; `scrollWidth` = 390 |
| 16 | Phone nav bar height | Pass | Nav bar is 56 px high in the 390 screenshot |
| 17 | Optional extras list | Pass | `shots/quote-extras-static.png`; static "quoted on request" list, no checkboxes, no total impact |

## Design notes

- The client portal uses light tokens. Internal screens stay dark.
- Kit rows use the same AUTO badge as takeoff rows.
- The print view hides the preview chrome and lets the proposal flow across pages.

## Findings

- The printed proposal totals now come from the saved quote: subtotal $64,284, GST $9,643, total $73,927. The earlier $80,819 included optional enhancements that were not quote lines.
- Payment milestones now use the same saved quote total.
- Optional enhancements are now a static list. Each one shows an indicative price and "Not included". Ticking no longer exists, so the list cannot change the quote or the printed total.
- The print view hides the empty acceptance form until the quote is accepted, and print uses a white page background. This removes the empty box and the beige tail on the last page.
- The real PDF has 7 A4 pages. The final totals block is on page 7. Text on every page is inside the page bounds. The terms block splits across pages 6 and 7.

## Limits

- The Supabase service-role path was not runtime-tested: `SUPABASE_SERVICE_ROLE_KEY` is not set in the VM.
- The PDF was made with the browser print-to-PDF engine, not a physical printer.
- The "what changed" banner was not triggered in the browser.
