# Public order tracking link: spec for the client app

For: mobile team (client app). Date: 2026-09-23.
Portal side: migration `0080_order_public_tracking_link.sql` + public page
`https://portal.nodelink.ng/track/<token>`.

## What it is

A web page anyone can open without the app. It's for the **sender and
receiver who don't have NodeLink installed**. The customer shares it from the
client app over WhatsApp, SMS or any messaging app. It shows:

- the status in plain words ("Finding a rider", "Rider assigned", "Package
  picked up", "On the way", "Delivered", plus "Delivery unsuccessful" /
  "Cancelled"), with a timeline and the time of each step (Lagos time);
- a map with the pickup point, the delivery address and, **while the rider
  has the parcel** (`picked_up` / `in_transit`), the rider's live position.
  It updates every 15 s and flags the position as stale if the rider's GPS
  hasn't reported for 3 minutes;
- the rider's first name and vehicle, and the "expected by" time when the
  order has one;
- a "Share this link" button and a "Need help? Chat with NodeLink" WhatsApp
  button.

It **never** shows phone numbers, price, package details or photo, the
delivery PIN, sender/receiver names, or the rider's location before pickup or
after delivery. Links stop working **7 days after the order finishes**.

The link uses a random token per order, not the order ID or the `NL-`
reference, so one link can't be used to guess another.

## Getting the link

```js
const { data, error } = await supabase.rpc('order_tracking_link', {
  p_order_id: orderId,
});
if (error) throw error;
const { url } = Array.isArray(data) ? data[0] : data;
// url = "https://portal.nodelink.ng/track/3f0c…"
```

- Works only for the signed-in customer's **own** orders; anything else
  raises "order not found".
- The token doesn't change, so you can cache the URL per order.
- `orders.tracking_token` itself can't be read from the app (no column
  grant). Always go through the RPC.

## Sharing it

The simplest option, which covers WhatsApp and every other app:

```js
import { Share } from 'react-native';

await Share.share({
  message: `Track your NodeLink delivery ${order.reference} live here: ${url}`,
});
```

To send straight to the receiver on WhatsApp (their number in `234…` form, no `+`):

```js
const text = encodeURIComponent(`Your package is on its way with NodeLink (${order.reference}). Track it live: ${url}`);
await Linking.openURL(`https://wa.me/${receiver234}?text=${text}`);
```

Put the URL at the end of the message so WhatsApp builds its link preview
("Track your NodeLink delivery"). The preview is deliberately generic and
contains no order details.

**Suggested placement:** a "Share tracking link" action on the order details
screen, available from `created` until 7 days after delivery. Consider also
offering it right after the order is placed ("Let the receiver know").

## Staff/walk-in orders

The portal's order page has a **Tracking link** button (copy link, "Send to
sender" / "Send to receiver" on WhatsApp). Node agents use it for walk-in
senders, so there's nothing for the app to do there.

## Behaviour notes

- If a rider declines and the order is re-matched, the page shows the latest
  "Rider assigned" time and the new rider's name.
- The receiver still needs the delivery PIN, which is sent by SMS as today.
  The page doesn't show it.
