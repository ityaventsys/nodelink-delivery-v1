# Demo rider: cash debt is now recorded, and the demo rider is never suspended

Portal → mobile, 2026-10-09. Migration `0109_demo_rider_cash_debt_recorded_never_suspended.sql`.
**Status: applied to production 2026-10-09.**

This changes one line of `PORTAL_REPLY_play_store_readiness.md`: demo activity used
to leave no cash-commission debt. It now does.

## What changed

| | Before | Now |
| --- | --- | --- |
| Demo cash trip delivered | No debt recorded; `cash_debt_kobo` always 0 | Commission is added to the demo rider's debt, like any rider |
| `cash_suspended_at` for the demo rider | Never set (debt was always 0) | Never set, whatever the debt. The server forces it to null |
| Discipline cash hold (overdue remittance) | Off for the demo rider | Still off |

Why: the founder delivered a ₦10,300 demo cash order and the earnings screen showed
the rider's ₦8,240 but "COD Cash Debt ₦0". That order's ₦2,060 has been added, so the
demo rider's `cash_debt_kobo` is 206000 as of this note.

The demo debt only goes down when staff settle it in the portal. It will pass ₦10,000
after a few demo cash jobs, and demo orders are cash only, so the demo rider must
never be stopped from taking cash trips.

## Rider app — two places decide from the debt figure, not from the server

The server will not suspend the demo rider, but the app has its own copy of the
limit (`MAX_DEBT_KOBO`, `WARNING_DEBT_KOBO` in `lib/payments.js`):

| Where | What it does today | Effect on the demo rider |
| --- | --- | --- |
| `getDebtCapStatus()` in `lib/payments.js` | `isBlocked = cash_suspended_at set OR debt >= ₦10,000` | Reports "blocked" once demo debt reaches ₦10,000, although the server has not suspended anyone |
| `app/trips.js` warning card | Shows "Approaching ₦10,000 limit … remaining until cash trips pause" from ₦7,000 | The reviewer sees a warning that will never come true |

The "Cash Trips Paused" card in `app/trips.js` reads `cash_suspended_at` only, so it
is already correct.

Asked for:

1. Block on `cash_suspended_at` alone. The server sets it when the limit is reached
   and clears it only on a full payment, so the `debt >= MAX_DEBT_KOBO` half adds
   nothing for a real rider and is wrong for the demo rider.
2. Use `cash_debt_limit_kobo` from `rider_earnings_summary()` instead of the
   constant where a limit is shown. It is a portal setting and can change.

The warning card will still show for the demo rider above ₦7,000. If that should be
hidden, say so: the app cannot tell a demo rider apart today, and the portal can add
a flag to `rider_earnings_summary()` for it.

## Nothing to do

- Real riders: no change at all.
- Customer app: no change.
