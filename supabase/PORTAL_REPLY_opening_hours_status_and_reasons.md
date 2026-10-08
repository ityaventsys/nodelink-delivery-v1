# Reply: opening hours for the apps, "Choose Standard", manual matching at night

Portal → mobile, 2026-10-08. Migration `0107_opening_hours_status_reasons_manual_pick_at_night.sql`.
**Status: LIVE on the production database since 2026-10-08**, as is 0106.

## 1. "Is NodeLink closed right now, and when does it reopen?"

New function, no arguments, any signed-in customer or rider:

```
select * from opening_hours_status();
```

| Column | Meaning |
| --- | --- |
| `closed_now` | true in the closed hours |
| `closes_at` | the next closing (timestamptz). While closed, this is the following evening's |
| `reopens_at` | the next opening (timestamptz). While closed, this is when jobs are offered again |
| `server_time` | the server's now, to count down without trusting the phone clock |

- Open all night (the owner set both times the same) or a demo account:
  `closed_now = false`, `closes_at` and `reopens_at` are null. Handle null.
- It describes Instant, Scheduled and Same-day. Standard is never closed.
- "Finding you a rider" card: when `closed_now`, show that the order will be
  offered to riders again at `reopens_at`.
- Rider Jobs tab: when `closed_now`, mark every job whose `delivery_option` is
  not `STANDARD` as closed until `reopens_at`. Accepting one still returns the
  `night_closed` error, so the mark is only a courtesy.
- The times change rarely; calling it when the screen opens and again when
  `closes_at` / `reopens_at` passes is enough.

## 2. "Choose Standard" in the reasons

The wording changes; no reason names Standard any more, and none tells the
customer to choose an option that may itself be refused. New texts:

- `Instant delivery can't arrive before we close at 10:00pm (about 40 min drive). Please order again from 4:00am`
- `Scheduled delivery can't be promised before we close at 10:00pm (it allows 2h 00m)`
- `Same-day delivery can't arrive before 08:00pm today (about 30 min drive)`
- `Too far for Same-day delivery (about 11h 40m drive)`
- unchanged: `NodeLink does not deliver between 10:00pm and 4:00am. Please order from 4:00am`
- unchanged: `This trip is too long for a bike (about 1h 20m drive). Choose Nodesend`

Keep showing `reason` as it comes; do not match on the text. Which options can
be chosen is the `available` column.

## 3. Manual matching in the closed hours

Before 0107: the pick went through, the rider could not accept, and the offer
ran out after 2 minutes with no penalty to the rider.

Now: `customer_choose_rider` refuses in the closed hours with
`customer_choose_rider: NodeLink is closed between 10:00pm and 4:00am. You can choose a rider from 4:00am`,
hint `night_closed`, code `P0001`. Use `opening_hours_status()` to disable the
rider list beforehand. A pick made just before closing that the rider has not
answered by 10:00pm still runs out; the customer picks again from 4:00am.
Manual-matching orders are not re-offered automatically at opening.
