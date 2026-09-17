# Rider app task — handle the receiver-phone-updated push

For the rider team, not the portal — `apps/rider` in this monorepo is a
UI-only skeleton, so this can't be built here. See
`supabase/PORTAL_REQUEST_customer_update_receiver_phone.md` for full
context; this is the rider-facing half of that feature.

Status: **backend live** — the customer can now edit `receiver_phone` on
an active order (`customer_update_receiver_phone`), and when a rider is
assigned, that triggers a push to the rider's device.

## What arrives

A regular FCM/APNs notification, same delivery mechanism as the
Delivered/Failed pushes already documented for the client app — visible,
not a CallKit/PushKit wake. The `data` payload:

```json
{ "type": "order_receiver_phone_updated", "order_id": "<uuid>", "reference": "NL-XXXXXXXXXX" }
```

**That's it — no phone number in the payload.** The new number isn't sent
in the push itself; it lives on the order row. The push is just a signal
to go re-fetch.

## What to do with it

Per the portal's own suggestion: "probably just refresh this order's
details" — when this push arrives (foreground: your FCM `onMessage`
equivalent; background/killed: the OS displays it automatically, same as
the client app's pattern, no custom handler needed there), re-fetch this
order via whatever `rider_available_orders()`-equivalent call the rider
app already uses for order details, using `order_id`/`reference` from the
payload to know which one. The refreshed row will have the new
`receiver_phone` on it.

If the rider is actively viewing that order's details when the push
arrives, consider refreshing in place rather than requiring a manual pull;
otherwise a background refresh (so the next time they open it, it's
correct) is enough — your call on the UX, nothing in the backend
prescribes it.

## Testing

Trigger it manually: have a customer-authenticated session call
`customer_update_receiver_phone(p_order_id, p_receiver_phone)` on an order
that's `assigned`/`picked_up`/`in_transit` with a real rider attached, with
a phone number different from what's currently on the order (a repeat of
the same number is a server-side no-op — no push fires). Confirm your
device receives the push and that re-fetching the order shows the new
number.
