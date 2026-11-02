# Rider push: time left to deliver (portal migration 0122)

From the portal team, 2026-10-18. Rider app only; nothing changes for the customer app.

## What the rider receives

Once a **Scheduled** or **Same-day** package is picked up, the server pushes the rider holding it:
the first push within a minute of pickup, then one every hour until it is delivered.

| When | Title | Body |
|---|---|---|
| Time left | `NL-3CFF58AA6A: 3 h 20 min left` | `Deliver to Lekki Phase 1 by 8:00pm.` |
| Late | `NL-3CFF58AA6A is 40 min late` | `It was due at 8:00pm. Deliver to Lekki Phase 1 as soon as you can.` |

- Deadline: the late-delivery report limit, counted from when the order was placed: Scheduled 6 hours, Same-day 9 hours.
- Stops when the order is delivered, cancelled or being returned, and 12 hours after the deadline. Instant, Standard and the demo job get none.
- A rider holding 3 jobs gets one push per Scheduled/Same-day job each hour.

## Payload

Sent by `order-notify` like every other order push:

```json
{ "type": "order_delivery_time_left", "order_id": "<uuid>", "orderId": "<uuid>", "reference": "NL-3CFF58AA6A" }
```

Android: same `tag` per order (`order-deadline-<order id>`), so each hour's push replaces the last one instead of stacking.
Default channel, no custom sound.

## What the app needs to change

1. **Foreground sound.** `setupNotificationListeners` plays `playOrderAlertSound()` (the urgent new-order alarm) for any
   type it does not recognise. For `order_delivery_time_left`, play the message chime (or nothing) instead. This is a
   reminder, not a new job.
2. **Tap.** Already works: it falls through to `onOrderTap(orderId)` and opens that job. With several jobs held, it
   should select that job in the switcher (`selectJob(orderId)`) so the card shows the right one.
3. Optional: show the same "time left" on the job card, from the same deadline rule above.
