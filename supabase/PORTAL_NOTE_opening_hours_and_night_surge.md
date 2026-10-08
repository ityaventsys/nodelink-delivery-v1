# Opening hours, the 8pm rule on Scheduled, and the Instant night surge

Portal → mobile, 2026-10-08. Migration `0105_night_closure_scheduled_day_end_instant_night_surge.sql`.
**Status: LIVE on the production database since 2026-10-08.**

All times are Lagos time and are settings the owner can change, so read them
from the server's answers; do not hard-code 7pm / 8pm / 10pm / 4am.

## Rules

| Rule | Detail |
| --- | --- |
| Closed at night | From 10:00pm until 4:00am no Instant, Scheduled or Same-day order can be placed |
| Instant | **Changed by 0106:** must ARRIVE before 10:00pm (order time + drive time). See `2026-10-08_instant_arrival_and_night_acceptance_for_mobile.md` |
| Scheduled | **New:** the promised "arrives by" must be before 10:00pm. A 2h promise can be ordered until 8:00pm, a 3h promise until 7:00pm |
| Same-day | Must arrive before 8:00pm: order time + drive time (unchanged) |
| Standard | Not restricted, any hour |
| Night surge | An Instant quote from 7:00pm to 10:00pm adds ₦100 per km, bike or Nodesend, on top of the minimum fare |

The demo accounts are exempt from all the clock rules (a store reviewer abroad
works during the Lagos night). The surge still applies to them.

## What the app sees

- `quote_delivery_options(...)`: no change to the call. At night Instant,
  Scheduled and Same-day come back `available = false` with the same `reason`;
  Standard stays available. Show `reason` as it is:
  - `NodeLink does not deliver between 10:00pm and 4:00am. Please order from 4:00am`
  - `Scheduled delivery can't be promised before we close at 10:00pm (it allows 2h 00m). Choose Instant or Standard`
  - `Same-day delivery can't arrive before 08:00pm today (about 30 min drive). Choose Instant or Standard` (as before)
- `create_order` raises the same text, prefixed `create_order: `, if an order
  is sent anyway. Call `quote_delivery_options` when the order screen opens AND
  again just before submitting: an option can close while the screen is open.
- `quote_price` returns the total including the surge, nothing to change.
  `quote_price_details` has one more column, `night_surge_kobo` (0 outside the
  surge hours). When it is above 0, tell the customer the price includes a
  night charge. The surge is decided at quote time, so re-quote before
  submitting an order that sat on screen across 7:00pm.

Example, Ajah node → Computer Village (45.9 km), bike, 1 kg: ₦7,000 by day,
₦11,600 between 7pm and 10pm. A 5 km trip: ₦2,200 by day (the minimum fare),
₦2,700 in the surge — the surge is added after the minimum fare.

## Rider app

Changed by 0106: in the closed hours a rider cannot accept an Instant,
Scheduled or Same-day job. See
`2026-10-08_instant_arrival_and_night_acceptance_for_mobile.md`. A job accepted
before 10:00pm is not stopped, however late it arrives.
