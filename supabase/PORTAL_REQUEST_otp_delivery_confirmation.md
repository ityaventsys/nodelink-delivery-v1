# Portal request — OTP-verified delivery confirmation

Status: **draft, not yet sent**. New NodeLink policy (2026-09-14, confirmed
2026-09-14): a mandatory feature, but with genuinely nothing built for it
anywhere yet — no table, no RPC, no rider-app UX, checked across
`supabase/migrations/` and the portal's entire doc history in this repo
and found none of it. Split out from
`supabase/PORTAL_REQUEST_declared_value_and_git_cover.md` since it's a
materially bigger, separate backend lift from that request, not a small
add-on.

Explicitly acknowledged by the person driving this requirement: *"The
portal may not have implemented this but it is a feature that must be
implemented even by the portal thereafter."* — i.e. this is a firm
requirement, not a nice-to-have, even though nothing here is built and
nothing in this client repo attempts to fake it in the meantime (a
client-only mock OTP with no server-side verification would be worse than
nothing — it would look like a real safety feature while verifying
nothing).

---

## The policy, precisely (confirmed verbally 2026-09-14)

- OTP verification applies **only to delivery**, not pickup.
- It's required on **every delivery option** (Instant, Scheduled,
  Same-day, and Standard once that's a real priced flow rather than the
  current cargo stub) — no option is exempt.
- An order cannot be marked **completed/delivered** without a successful
  OTP verification at the point of handover to the receiver.
- **Future, not now**: this may later be scoped down to only orders with
  a declared value over ₦50,000 (see the declared-value request doc) — for
  now, it's universal regardless of declared value or whether a value was
  declared at all.

`NodeLink_Customer_Risk_Policy.pdf` v1.0 §3's "Restricted items" table
(High-value row) separately states *"OTP pickup and OTP delivery are
mandatory"* for declared-high-value packages — per product decision, that
pickup-OTP mention is disregarded, since it conflicts with the above,
which was decided directly with product. Flagging so nobody adds a
pickup-OTP requirement back in on the strength of the PDF alone.

## What doesn't exist yet (checked, not assumed)

- No OTP column/table anywhere in `supabase/migrations/`.
- No generation, delivery, or verification RPC in the schema.
- No portal doc (checked every file under `supabase/docs/` in the portal
  repo) mentions OTP pickup or delivery at all before this.
- Nothing in this client app or (as far as we can tell from its stubs)
  the rider app references it either.

This is a from-scratch feature request, not a gap in an existing one.

## What we'd need spec'd before building anything

1. **When the OTP is generated** — at `create_order()` time? When a rider
   is matched (`match_rider_to_order()`)? When the order transitions to
   "out for delivery"/`in_transit`? This affects whether it needs to be
   regenerated on rider reassignment.
2. **Delivery channel** — presumably the existing Termii Send SMS Hook
   (`supabase/functions/send-sms-hook`, already used for phone-OTP auth in
   this app), sent to the *receiver's* phone
   (`orders.receiver_phone`/`p_receiver_phone` at order creation) rather
   than the customer's, since the receiver is who's physically present to
   read it out to the rider. Worth explicitly confirming — receiver vs.
   customer phone changes the SMS-sending code path.
3. **Format/expiry** — digit length, TTL, whether it's resendable, and
   what happens if it expires before delivery (does it regenerate, or does
   the rider need a manual override path — and if so, who can authorize
   that).
4. **The verification RPC** — presumably something like
   `verify_delivery_otp(p_order_id, p_otp)`, callable from the **rider**
   app (the rider is the one entering what the receiver reads out), that
   on success transitions the order to `delivered`. Whatever RPC currently
   marks an order delivered (if one exists today distinct from
   `match_rider_to_order`) would need this gate added, not a new
   independent "mark delivered" path that bypasses it.
5. **Client-app surface** — presumably `track-order.js` needs to display
   the delivery code once an order reaches the relevant status (mirroring
   how it already shows the rider's contact/chat/call once assigned), so
   the receiver actually has it to read out. We'd build this side once the
   RPC/column shape exists — no point speculatively wiring a UI against an
   unspecified contract.
6. **Rider-app surface** — out of this repo's scope to spec in detail, but
   worth the portal knowing the rider app will need an OTP-entry step
   before whatever action currently completes a delivery.

## Why we're not attempting a stopgap

Every other stub built for a not-yet-backed feature in this app so far
(the Cargo screen, the declared-value/GIT-cover modal) either does nothing
functional and says so plainly, or hands off to an existing real flow
(node-agent contact). A fake OTP step has no honest equivalent — either it
verifies against something real, or it's theater that could give a false
sense of security about delivery confirmation. Better to wait for the real
spec than ship something that looks like a security control and isn't one.
