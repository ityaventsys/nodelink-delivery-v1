# Portal request — retire the "whatsapp" naming on rider phone fields

Status: **draft, not yet sent**.

Rider verification codes now go out by SMS (Termii) and the app no longer
uses the WhatsApp webhook the project started with. The database still carries
that name, and it leaks into the mobile code. The rider app's user-facing copy
is already fixed; what's left is the schema naming, which only the portal can
change safely.

## What still says "whatsapp"

| Where | Name | Used by |
|---|---|---|
| Column | `whatsapp_phone` (rider application / account row) | `rider-auth` edge function selects and filters on it; the rider app reads `account.whatsapp_phone` (`lib/onboardingStore.js`) and `riderInfo.whatsapp_phone` (`app/(auth)/sign-in.js`) |
| RPC param | `p_whatsapp_phone` on `start_web_application` | `apps/rider/lib/onboarding/phone.js`, `app/(auth)/forgot-pin.js`, `rider-auth` |
| RPC param | `p_whatsapp_phone` on `login_rider_with_pin` | `apps/rider/app/(auth)/sign-in.js`, `rider-auth` |

PostgREST binds RPC arguments **by name**, so renaming a param breaks every
caller still sending the old one. That's why the app can't rename first.

## Suggested rollout (no downtime)

1. **Portal migration:** rename the column to `phone` (or keep `whatsapp_phone`
   as a generated/compat alias for one release), and add the new param name
   `p_phone` to both RPCs. Keep the old `p_whatsapp_phone` overload working
   until step 3 — a second function signature is enough.
2. **Edge function `rider-auth`:** accept `body.phone` only (it already
   prefers `body.phone || body.whatsapp_phone`), select the new column name,
   and redeploy. Mobile will handle this file in this repo once step 1 is live.
3. **Mobile (rider app):** switch the four files above to `p_phone` / the new
   column, ship the build, and let old builds age out. Then the portal drops
   the old overload and any compat alias.

## Please confirm

- The new column and param names you want (`phone` / `p_phone` assumed).
- Whether `whatsapp_phone` is referenced by portal pages, exports or other
  functions we can't see from this repo (only `0058_nodesend_vehicle_type.sql`
  mentions it in the migrations we checked).
- Once step 1 is applied, tell mobile and we'll do steps 2–3.

No mobile behavior changes until then.
