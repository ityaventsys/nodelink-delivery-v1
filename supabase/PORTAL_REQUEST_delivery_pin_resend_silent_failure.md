# Portal request — PIN resend reports success but SMS isn't reaching the receiver

Status: **new report, needs portal investigation.** Not yet confirmed
against prod (this repo's session couldn't query `vault.decrypted_secrets`
or the `send-delivery-pin` function logs directly), but the mechanism is
visible statically in the portal's own migration and matches the symptom
exactly — see "Root cause" below.

## Symptom

Rider-reported: PIN resend on the rider app always reports success, but the
receiver doesn't get a new code. Rider-app logs for a real attempt:

```
[DeliveryOTP] Attempting PIN resend for order: fe0c3ccc-d6ee-4e39-b137-e6883d46b400
[DeliveryOTP] Session valid: true
[DeliveryOTP] Resend RPC response: {"data": true, "error": undefined}
[DeliveryOTP] PIN resend successful
```

`rider_request_pin_resend` returns `true` with no error — the rider app is
behaving correctly on the response it's given. The problem is upstream of
that response.

## Root cause (traced in `nodelink-portal/supabase/migrations/0054_customer_update_receiver_phone.sql`)

`rider_request_pin_resend` (lines 105–140) does:

```sql
v_pin := public._generate_delivery_pin_internal(p_order_id);
perform public._send_delivery_pin_webhook(p_order_id, v_pin);

return true;
```

`return true` is unconditional — it fires once the PIN is regenerated in
the DB, regardless of whether `_send_delivery_pin_webhook` actually got the
SMS out. Two separate silent-failure paths inside that helper (lines 59–84):

1. **Fail-open on missing vault secret:**
   ```sql
   select decrypted_secret into v_secret
   from vault.decrypted_secrets
   where name = 'delivery_pin_send_secret';

   if v_secret is null then
     return;   -- no error, no log, nothing sent
   end if;
   ```
2. **Fire-and-forget HTTP call:** even when the secret exists, the webhook
   is invoked with `perform net.http_post(...)`, which discards the
   response entirely. Any non-2xx from `send-delivery-pin` — wrong/rotated
   secret, Termii provider rejection, order missing `receiver_phone` —
   disappears with it.

This was a known, accepted tradeoff when `0049` shipped (documented in our
`PORTAL_REQUEST_delivery_pin_server_trigger.md` as "fire-and-forget — PIN
is still generated/stored even if the SMS leg no-ops"), but as far as we
can tell nothing currently distinguishes "SMS actually sent" from "SMS
leg silently no-op'd" — the rider (and the customer, for the equivalent
auto-send-on-pickup path) has no way to tell.

## Possible trigger on the client side

Worth checking regardless of the above: this client's `DELIVERY_PIN_SEND_SECRET`
(the edge-function-side half of the shared secret) was last rotated
**2026-09-15T08:47Z**. If the portal's `vault.decrypted_secrets` row for
`delivery_pin_send_secret` was seeded once from an earlier value and never
re-synced after that rotation, every webhook call since would either hit
the null-secret no-op (if it was ever cleared) or get a 401 from
`send-delivery-pin` that `perform net.http_post` then throws away — both
consistent with the reported symptom.

## What we're asking for

1. **Confirm whether the SMS leg is actually firing** for real resend
   attempts (e.g. order `fe0c3ccc-d6ee-4e39-b137-e6883d46b400`) — check
   `send-delivery-pin` function invocation logs for that order/timeframe.
   Zero invocations points at the null-secret no-op; a 401 points at a
   secret mismatch; anything else is a provider-side (Termii) issue for
   you to trace further or hand back to us.
2. **Verify `vault.decrypted_secrets` still has a current `delivery_pin_send_secret`**
   matching the value on this repo's `DELIVERY_PIN_SEND_SECRET` edge
   function secret (rotated 2026-09-15T08:47Z, shared with you directly at
   the time — happy to re-share if it's easier to just re-seed).
3. **Make the failure loud instead of silent**, so this doesn't recur
   invisibly — either:
   - have `_send_delivery_pin_webhook` check `net.http_post`'s response
     (or switch to a synchronous call) and raise/log on non-2xx and on the
     missing-secret case, or
   - have `rider_request_pin_resend` (and the equivalent auto-send-on-pickup
     trigger) return/expose enough for the caller to distinguish "PIN
     regenerated + SMS confirmed sent" from "PIN regenerated, SMS leg
     failed" — even just a log row we can query would unblock debugging
     the next time this comes up, since right now there's no signal
     anywhere that a resend didn't actually reach the receiver.
4. Same question applies to the `picked_up` auto-trigger
   (`_auto_generate_and_send_delivery_pin`) and the `customer_update_receiver_phone`
   reissue path — both reuse the same `_send_delivery_pin_webhook` helper,
   so if the vault secret is stale, the *initial* PIN send on pickup and
   the reissue-on-phone-change path are silently broken too, not just
   rider-initiated resend.

## Not asking for

Nothing client-side needs to change — the rider app's handling of the RPC
response is correct given what it's told. This is entirely about the
portal-owned webhook/RPC's failure being invisible.
