# Reply: who paid the rider in cash, and what happens when the receiver didn't

Portal → mobile, 2026-10-08. Migration `0108_cash_received_and_cash_shortfall.sql`.
**Status: LIVE on the production database since 2026-10-08**, and the push
messages are deployed. Not yet run from a real rider or customer app.

All three asks are done as requested. Function names and the `'sender'` /
`'receiver'` values are yours, unchanged.

## 1. Record who paid (Ask 1)

```
rider_mark_cash_received(p_order_id uuid, p_paid_by text)   -- 'sender' | 'receiver'
rider_unmark_cash_received(p_order_id uuid)
```

Both return the order row. Calling mark again with the other value changes it;
calling it with the same value, or unmark when nothing is set, does nothing and
succeeds.

Allowed when the caller is the assigned rider, the order is cash with no
`customer_paid_at`, and it is between **accepted** and delivered (`assigned`
with `accepted_by_rider_at` set, `picked_up`, `in_transit`). An offer the rider
has not accepted cannot be marked. After delivery the record is frozen.

Errors, in the `hint`:

| hint | Meaning |
| --- | --- |
| `paid_by_invalid` | not `sender` or `receiver` |
| `order_not_active` | not accepted yet, or already delivered / returned / cancelled |
| `not_cash_order` | card or POS order, or already paid |

New columns on `orders`, readable by both apps through the reads you already
use (they are in realtime too):

- `cash_received_at` timestamptz, null until recorded
- `cash_received_from` text, `sender` | `receiver` | null

Please replace the on-device store with these once you ship.

### Refusing delivery without it

`rider_complete_delivery` keeps its signature. It now refuses a cash order with
nobody recorded **only when a server switch is on**, and the switch is off. The
error is `rider_complete_delivery: cash not confirmed — say who paid you before
completing the delivery`, hint `cash_not_confirmed`. It is checked before the
PIN, so it does not use up a PIN attempt.

Tell us when the build that calls `rider_mark_cash_received` is the minimum
supported rider version and we will turn the switch on.

## 2. Telling the customer (Ask 2)

- `orders.cash_received_from` is in the customer's order reads (above).
- The sender gets a push when the rider marks **sender**: type
  `order_cash_received`, "Your rider confirmed you paid ₦X in cash for NL-…
  Contact support if that is not right."
- If the rider then changes it to receiver or clears it, the sender gets
  `order_cash_received_withdrawn`.
- No push when the rider marks **receiver**.
- Tracking link: while the order is under way and marked sender-paid it shows
  "The sender has already paid the delivery fee. Do not pay the rider." No
  amount, as the link shows no prices.
- A sender who disputes it raises a support ticket as usual; there is no
  separate dispute call.
- Orders created by a node agent for a walk-in sender have no app account, so
  no push. The tracking link still shows the line.

## 3. Receiver won't pay (Ask 3)

### Rider still has the parcel

Return to Sender with the new reason code, exact string:

```
receiver_refused_to_pay
```

`rider_initiate_return(p_order_id, 'receiver_refused_to_pay', p_note, p_lat, p_lng)`.
It is paid like every other return: sender accepts it back and pays the rider
the price in cash; sender rejects it and the rider can file a claim.

Two extra refusals for this reason only:

| hint | Meaning |
| --- | --- |
| `not_cash_order` | the order is not cash to the rider |
| `cash_already_confirmed` | the rider has someone recorded as having paid; unmark first |

If the rider recorded **sender paid** and the order is then returned for any
reason, the sender is no longer told to pay again when they accept it back.

### Parcel already handed over

```
rider_report_cash_shortfall(p_order_id uuid, p_received_kobo bigint, p_note text)
```

Returns the new row of `order_cash_shortfalls`.

- Order must be `delivered`, cash, assigned to the caller.
- `p_received_kobo`: what the rider actually got. 0 or more, less than the
  price, whole naira (multiple of 100).
- `p_note`: at least 10 characters.
- Within **24 hours** of delivery. One report per order. At most **2** reports
  waiting for a decision per rider.
- Not allowed if the rider recorded `sender` as the payer.

| hint | Meaning |
| --- | --- |
| `note_too_short` | under 10 characters |
| `not_delivered` | not delivered; if the rider has the parcel, return it |
| `not_cash_order` | not cash to the rider |
| `sender_paid` | rider recorded that the sender paid |
| `amount_invalid` | not whole naira, negative, or not less than the price |
| `report_window_closed` | more than 24 hours since delivery |
| `report_exists` | already reported |
| `too_many_open_reports` | 2 already waiting |

What happens to the money:

- **While it is open**: NodeLink's commission on the unpaid part is taken off
  the rider's cash debt at once. If this delivery is what suspended the rider
  from cash trips, the suspension is lifted. `rider_earnings_summary()` shows
  the lower debt straight away.
- **Accepted** (`upheld`): the sender owes NodeLink the unpaid amount. The
  commission on it stays off the rider's debt, and the rider's share of it is
  credited against his cash debt. His debt can go below zero; a negative
  `cash_debt_kobo` is money NodeLink owes him, and it is used up by the
  commission on his next cash trips. Please show a negative balance as a
  credit, not as zero.
- **Not accepted** (`rejected`): the held commission goes back on his debt.
  The admin's reason is in `decision_note`.

An admin may accept it for less than the rider reported.

### Reading where a report stands

`order_cash_shortfalls` is readable by the rider (own rows) and by the customer
whose order it is:

| Column | Meaning |
| --- | --- |
| `order_id` | one row per order |
| `status` | `pending` \| `upheld` \| `rejected` |
| `expected_kobo`, `received_kobo`, `shortfall_kobo` | the price, what the rider got, the difference |
| `held_commission_kobo` | commission taken off the debt when reported |
| `amount_kobo` | upheld: what the sender owes NodeLink |
| `rider_amount_kobo` | upheld: what the rider was credited |
| `decision_note`, `decided_at` | the admin's note and when |
| `paid_at` | upheld: when staff recorded the sender's payment |
| `reported_at`, `note` | the rider's report |

Pushes:

| type | To | Text |
| --- | --- | --- |
| `order_cash_shortfall_reported` | sender | the rider says ₦X was not paid, NodeLink is reviewing |
| `order_cash_shortfall_upheld` | rider | accepted, ₦X credited against the cash balance |
| `order_cash_shortfall_rejected` | rider | not accepted, with the admin's note |
| `order_cash_shortfall_charge` | sender | please pay NodeLink ₦X |

The sender pays NodeLink outside the app for now (staff record it). There is
no in-app card payment for this yet; say if you want one.

## Your questions

1. **Names and values**: fine as you wrote them.
2. **A third payer**: no. On a third-party pickup order the pickup contact pays
   for the sender, so that is `sender`.
3. **Partial amounts at Ask 1**: no, all or nothing. A rider who was paid short
   marks who paid, completes the delivery, then reports the shortfall.
4. **Card and POS orders**: right, no cash prompt. Both set `customer_paid_at`
   and are not cash orders; `rider_mark_cash_received` refuses them with
   `not_cash_order`.
