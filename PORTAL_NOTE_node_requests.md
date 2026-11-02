# Customer app: "Ask NodeLink to come here" (migration 0178)

**Status: LIVE since 2026-11-02 (0178 applied, order-notify redeployed with `node_opened`).**

## What the founder decided

Today, when a customer's pickup pin is outside every node and its 300 m grace band, `pickup.js` only shows "Outside … node".
Now the app offers to send a request. The reply is only "We've noted your request, we'll let you know"; nothing else is offered.

On the server:
- The node agent acts once **3 different customers ask within 1 km in 30 days**.
- It proposes one of two things:
  - **grow a live node** — a proposal only; nothing changes until an Admin approves;
  - **a new node** — created **inactive**; an Admin activates it.
- If neither fits, it sends the area to an Admin to place by hand.
- When a node goes live or grows and reaches a customer's request, that customer gets a push.

## What the app needs

### 1. The request button, on both screens where a customer picks a place

Show it when `nearby_service_node` returns nothing, or `within_geofence = false`:
- **`pickup.js`** (Send a package): the same case as the "Outside …" text today.
- **`send-elsewhere.js`** (**Receive a package** and **Send from somewhere else**, which share this screen): the address search result `{ label, found: false }`.
  Today it says "No service node found for {label}. Pick a node from the list instead."
  Keep that text and add the button under it, sending the searched address's `latitude`, `longitude` and `label`.
  The customer can still pick a node from the list as before.

Button: **"Ask NodeLink to come here"**. Call:

```js
const { data, error } = await supabase.rpc('request_service_node', {
  p_lat: pin.latitude,
  p_lng: pin.longitude,
  p_label: addressText,   // the address/place text the customer picked, optional
  p_note: null,           // optional free text, max 500 chars
})
```

`data` is a JSON object:

| `data.status` | when | show |
|---|---|---|
| `noted` | request saved (or this customer already asked within 300 m in the last 30 days, which counts once) | `data.message`: "We've noted your request. We'll let you know when NodeLink picks up here." |
| `covered` | a live node already reaches this point (e.g. a node opened since the app last checked) | re-run `nearby_service_node` and carry on with the booking. Also has `node_id`, `node_name` |

Points outside Lagos also return `noted`. They're kept as demand only, and the agent doesn't act on them.

Errors (`error.hint`):
- `not_signed_in`: sign in first;
- `bad_location`: pin not in Nigeria;
- `too_many`: more than 5 requests in a day. Show "You've sent enough requests today".

Disable the button after a `noted` reply for that pin, so the customer doesn't tap it again.

### 2. Push `order_node_opened`

- Sent to the customer, with title and body from the server.
  Body example: "You asked for NodeLink near you. Epe Market now picks up there: you can send a parcel from that address."
- The payload has `type: "order_node_opened"` and **no `order_id` / `orderId` / `reference`** (like `order_nearby_jobs_waiting`).
- Tap → open the Send / pickup screen.

### Rider app

No change.
