# Portal request — declared package value + Goods-in-Transit (GIT) cover

Status: **draft, not yet sent**. New NodeLink policy (2026-09-14), not
covered by any existing migration or RPC — raised while building the
client-side declaration UI, which today has nowhere to actually send what
it collects.

---

## The policy (as given, client-side)

1. Customers must declare the value of any package worth more than
   ₦50,000.
2. Packages worth more than ₦100,000 will eventually qualify for optional
   Goods-in-Transit (GIT) cover at checkout, targeted at 1%–1.5% of
   declared value. **Not built yet** — flagged to the customer via an
   in-app explainer, not a real purchase option.
3. Without cover, liability for loss/damage is capped at whichever is
   **higher**: a flat ₦20,000, or 5× the delivery fee (confirmed verbally
   2026-09-14, see `lib/packageValue.js`'s
   `LIABILITY_CAP_FLOOR_NAIRA`/`LIABILITY_CAP_FEE_MULTIPLIER`).
   `NodeLink_Customer_Risk_Policy.pdf` v1.0 §5 states a plain 1× ("...the
   delivery fee paid for that order...") instead — per product decision,
   that mismatch is disregarded in favor of this figure, decided directly
   with product before the PDF surfaced. Flagging so nobody "fixes" this
   back to match the PDF without knowing it's intentional.

OTP-verified delivery is a related but separate policy — see
`supabase/PORTAL_REQUEST_otp_delivery_confirmation.md`, split out on its
own since it's a materially bigger backend lift than this request.

## What's built on the client side today

`apps/client/app/(main)/dropoff.js` now has an "Under ₦50,000 / Over
₦50,000 — declare value" toggle; picking the latter reveals a plain
number field for the customer to type a naira amount
(`draft.declaredValueNaira` in `lib/orderDraft.js`). If that value comes
back over ₦100,000, a modal explains GIT cover isn't available yet and
states the concrete liability cap for that order (whichever is higher of
₦20,000 or 5× the already-computed delivery fee, falling back to
describing the formula in words if no quote exists yet) —
`lib/packageValue.js` holds the thresholds/formula.

**This value is not sent to `create_order()` — it can't be.** There's no
`p_declared_value_kobo` (or similar) parameter on that RPC today, and
PostgREST rejects any RPC call carrying a parameter name the function
doesn't declare. So right now this is purely a client-side capture with
nowhere to persist to; it needs the portal to add real backend support
before it does anything beyond show a modal.

## What we need from the portal

1. **A column to persist the declared value** — e.g.
   `orders.declared_value_kobo` (nullable int, kobo like every other money
   column in this schema) — and a matching `create_order()` parameter
   (e.g. `p_declared_value_kobo`, optional/nullable, consistent with how
   `p_dropoff_zone` was added as an optional trailing param).
2. **Confirm whether the >₦50,000 declaration should be enforced
   server-side** (e.g. `create_order()` rejecting a missing declaration
   above some actual/estimated value) or stays purely a client-side UI
   nudge, at least for now. We'd rather know the intended enforcement
   point than guess and build the wrong one.
3. **A future RPC/table for GIT cover itself** once it's actually built —
   out of scope for this request, just flagging that the 1%–1.5%-of-
   declared-value pricing will need its own quote/create-order wiring
   later, likely following the same additive-optional-param pattern as
   `p_dropoff_zone`/`p_length_cm` etc.

## Why this can't just be a client-side workaround

Unlike `dropoff_zone` (which degrades gracefully to `null` with zero
consequence if the lookup fails), a declared value with no backend column
just evaporates the moment the app is closed or the order is fetched back
— it's not stored anywhere a rider, node agent, or claims process could
ever see it. If GIT cover or a liability cap is meant to mean anything
operationally, the value has to actually reach the `orders` row.
