# Web orders in the customer app (for the mobile team)

22 Oct 2026 · **customer app** · server side is live (migration 0137) · old builds keep working

## What changed on the server

Customers can now book without the app at **www.nodelink.ng/send** (→ portal.nodelink.ng/send). It's meant for iPhone users and people who call. They sign in with an SMS code: the **same Supabase account as the app**, same phone number. So a web order appears in the app's order list for that customer, like any other order.

Each web order is **held until the pickup node's agent phones the sender and confirms it**:

| | While held | After the agent confirms |
|---|---|---|
| `orders.source` | `'web'` | `'web'` |
| `orders.awaiting_confirmation_at` | timestamp (set) | `null` |
| `orders.confirmed_at` | `null` | timestamp |
| `orders.matching_mode` | `'manual'` | `'auto'` |
| `orders.status` | `'created'` | `'created'`, then the normal flow (`assigned`, `picked_up`, …) |
| Riders | don't see it, nobody is offered it | offered automatically, as usual |

If the agent can't reach the sender, they cancel it. It becomes `status = 'cancelled'`, with a reason starting "Cancelled by the node agent: …".

New columns the app can read (granted to `authenticated`): `source`, `awaiting_confirmation_at`, `confirmed_at`. `orders` is in Realtime, so the app sees the confirmation arrive live.

## The problem in the current build

A held web order has `matching_mode = 'manual'`, so today's app treats it as "you choose your rider" and shows the rider list / "Choose a rider" / "Switch to automatic". Both server calls refuse while it's held:

- `customer_choose_rider(...)`
- `customer_switch_to_auto_matching(...)`

They raise **`<fn>: NodeLink is confirming this order with you first — our agent will call you`** with **hint `awaiting_confirmation`**. Nothing breaks, but the customer sees buttons that only produce an error.

## What to change

In the order screen (and the order card in the list), check **`awaiting_confirmation_at` before `matching_mode`**:

```ts
const held = order.awaiting_confirmation_at != null
if (held) {
  // no rider list, no "Choose a rider", no "Switch to automatic"
  // show the waiting state below
} else if (order.matching_mode === 'manual') {
  // existing manual-matching UI
}
```

**Waiting state** (suggested words):

> **Confirming your order**
> NodeLink will call you shortly on {customer phone} to confirm this order. Once confirmed, we find you a rider.

- Status chip on the card: **"Confirming"**, not "Choose a rider".
- Keep **Cancel order** available. Customers may still cancel their own held order.
- Optional: a "Call NodeLink" button (the `support_contacts` lines, or the pickup node's contact phone).
- When Realtime delivers `awaiting_confirmation_at = null` (`matching_mode` becomes `'auto'`), switch to the normal "Finding a rider" state. No reload needed.

**Error handling**, as a safety net: if either RPC returns hint `awaiting_confirmation`, show the waiting state instead of an error toast.

**Optional:** a small "Booked on the web" label when `source = 'web'`, so customers aren't surprised by an order they don't remember placing in the app.

## Things that stay the same

- Price, tracking link, delivery PIN, chat, push notifications: all unchanged. A web order is a normal order once confirmed.
- Web orders are **cash only** (card payments are switched off anyway, 0120).
- No change for the rider app. Riders never see a held order.

## How to test

1. Sign in at www.nodelink.ng/send with a test phone that also has the customer app, and place an order inside the Ajah zone.
2. In the app, the order should show "Confirming your order", with no rider list.
3. In the portal: Orders → "Web orders to confirm" → **Confirmed — send to riders**.
4. The app should move to "Finding a rider" on its own.
