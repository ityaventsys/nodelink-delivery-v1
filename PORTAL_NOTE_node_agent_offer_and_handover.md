# Node agent offers and handovers (portal migration 0124)

From the portal team, 2026-10-19. Rider app only. **The current build keeps working; nothing here is required for it.**

## What the node agent can now do

1. **Offer an unmatched order to a rider** checked in at the node. It is an ordinary offer (`status = 'assigned'`,
   `accepted_by_rider_at` null), the same as a customer's own pick: the offer popup rings and the rider accepts as
   usual. If it runs out, it is not counted against the rider.
2. **Hand a picked-up or in-transit order to another rider.** `orders.assigned_rider_id` changes; the status does not
   (so the delivery PIN is not re-sent). The agreed money is settled through NodeLink's POS, outside the app.

## What the app sees on a handover

- **New rider:** within one poll the order is in `rider_available_orders` as a job they carry (`picked_up` or
  `in_transit`). Push `type: "order_handover_received"`, body says whether to collect cash
  ("Collect N2,200 from the receiver." or "Already paid: collect nothing from the receiver."). They deliver with the
  receiver's PIN as normal. Tapping falls through to `onOrderTap(orderId)`.
- **First rider:** the order disappears from their list. Push with the existing `type: "order_cancelled"`, title
  "Order handed to another rider", so the app goes back to Home.
- `orders.rider_earning_kobo` is set at handover to what the new rider really ends up with, so earnings history is
  right after delivery. The job card's `estimated_rider_earning_kobo` is still the usual estimate.

## Worth improving in a later release

1. If the first rider is on the active-job screen when the order is handed over, the screen keeps showing it until
   they leave it, and any action fails with "not assigned to you". Close the screen when the selected job leaves
   `activeJobs`.
2. Show a clear "handed to you by the node agent" banner on the new rider's job, and select that job in the chips.
3. Phase 2 (planned): the hub as a stop on the route, in-app handover confirmation, and offers while in transit.
