# Instant must arrive before closing, and no accepting in the closed hours

Portal → mobile, 2026-10-08. Migration `0106_instant_arrives_before_closing_no_accept_at_night.sql`.
**Status: LIVE on the production database since 2026-10-08.** The reason texts and the manual-matching case are
revised by 0107: see `2026-10-08_reply_opening_hours_status_and_reasons.md`.

This changes two lines of the 0105 note (`2026-10-08_opening_hours_and_night_surge_for_mobile.md`):
Instant no longer "only has to be placed before 10:00pm", and the rider app does
have something to do. Both rules are enforced by the server; the apps only have
to show what it answers. The times are settings, do not hard-code them.

## Rules

| Rule | Detail |
| --- | --- |
| Instant must arrive before closing | Order time + drive time must be before 10:00pm. A 40-minute trip can be ordered until 9:20pm |
| No accepting in the closed hours | From 10:00pm until 4:00am a rider cannot accept an Instant, Scheduled or Same-day job |
| Re-offer at opening | A job still waiting at 4:00am, and not cancelled, is offered to the riders checked in at its node |
| Standard | Not restricted: can be placed and accepted at any hour |
| A job accepted before 10:00pm | Not stopped. Arrived, pickup and delivery work as usual after 10:00pm |
| Demo accounts | Exempt from both rules |

## Customer app

- `quote_delivery_options(...)`: no change to the call. Instant can now come
  back `available = false` before 10:00pm, with
  `reason = Instant delivery can't arrive before we close at 10:00pm (about 40 min drive). Choose Standard`.
  Show `reason` as it is. Send `p_duration_seconds` so the server uses the real
  drive time (without it, it estimates from the straight line).
- `create_order` raises the same text, prefixed `create_order: `. As before,
  call `quote_delivery_options` again just before submitting.
- `quote_price` does not check the clock. Do not offer Instant on the price
  alone.

## Rider app

- `rider_accept_order` in the closed hours raises
  `rider_accept_order: NodeLink is closed between 10:00pm and 4:00am. You can accept this job from 4:00am`
  with hint `night_closed` (error code `P0001`, the same shape as the
  `rider_blocked:*` hints). Show the message; do not treat it as a decline.
- No new offers for Instant, Scheduled or Same-day jobs are sent in the closed
  hours. An offer still on screen at 10:00pm cannot be accepted; when it runs
  out it does not count as ignored.
- `rider_available_orders()` is unchanged: a job left unaccepted at closing is
  still listed. Accepting it gives the error above until 4:00am.
- A customer-picked rider (manual matching) is refused in the same way.
- At 4:00am the jobs that waited through the night are offered as normal
  offers (same push, same 2-minute timeout). Nothing new to handle. A rider
  must be checked in at the node to get one. Manual-matching orders are not
  re-offered; the customer picks again.

## Customer app, order placed shortly before closing

If no rider accepts before 10:00pm the order stays "looking for a rider" until
4:00am, then it is offered again. The customer can cancel it in the meantime as
usual. Consider telling them so on the waiting screen in the closed hours.
