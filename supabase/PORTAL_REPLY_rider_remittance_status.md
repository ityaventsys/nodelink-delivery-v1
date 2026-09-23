# Reply: rider remittance status

Reply to `PORTAL_REQUEST_rider_remittance_status.md` (rider app).

## The actual problem: the table doesn't exist

There is no `rider_remittances` table on the live database, and there never
has been. PostgREST answers the app's insert with
`PGRST205: Could not find the table 'public.rider_remittances'`. supabase-js
returns that as `{ error }` and doesn't throw, so the `try {} catch (_) {}` in
`submitRemittanceProof` never sees it.

So this is bigger than a missing read policy. **No remittance a rider has
submitted has ever reached the server.** Staff had nothing to review, and
nothing could ever turn a row `cleared`. There are also no receipt files under
`rider-documents/remittances/`, so no receipt images were stored either.

## What we're adding: migration `0076_rider_remittances.sql`

This is option 2 from your request (RPCs), built the same way as
`rider_earnings_history`. The table has RLS on and no grants to `anon` or
`authenticated`, so direct `.from('rider_remittances')` calls, both insert and
select, will be refused. Please use the RPCs.

Status: **applied live 2026-09-23 (0076 and 0077), verified.**

### Rider RPCs (need an authenticated rider session, i.e. `current_rider_id()`)

**Submit** (replaces the `.insert()`):

```js
const { data, error } = await supabase.rpc('rider_submit_remittance', {
  p_amount_kobo: amountKobo,
  p_receipt_path: uploadRes.data.path,   // the storage PATH, not the signed URL
  p_notes: notes,
});
if (error) throw error;                  // surface it; don't swallow
// data = the new row: { id, amount_kobo, receipt_path, notes, status: 'pending', created_at, ... }
```

Rules the server enforces:
- `p_amount_kobo` must be > 0.
- `p_receipt_path` must start with `remittances/<the caller's rider id>/`.
  Upload to the `rider-documents` bucket at that path, which is what the app
  already does. If `riderId` is missing, the app currently falls back to
  `remittances/general/...`, and the server will reject that. Don't submit
  without a session.
- A rider can have at most 5 `pending` remittances at a time.

**Read back** (this is what you asked for):

```js
const { data, error } = await supabase.rpc('rider_remittances_history', {
  p_from: null, p_to: null,              // optional 'YYYY-MM-DD' dates
});
// rows, newest first:
// { id, amount_kobo, receipt_path, notes, status, review_note, created_at, reviewed_at }
```

### Answers to your questions

- **Status values:** `pending` → `cleared` or `rejected`. Once reviewed, a
  status never changes again. `rejected` is real; please handle it.
- **Field names:** `status` is the source of truth. `reviewed_at` is set when
  a row is cleared *or* rejected (there's no separate `cleared_at`).
  `review_note` is written for the rider (for example "Receipt unreadable").
  It's always set on a rejection, and please show it.
- **What clearing does:** it posts a settlement to the rider's cash-debt
  ledger (`rider_cash_debt_entries`, 0041). `rider_earnings_summary()`'s debt
  figure drops by that amount. If the balance reaches zero, the rider's
  cash-trip suspension lifts. So after a status change, refresh
  `rider_earnings_summary()` too, not only the remittance list.

### Suggested client changes

1. Switch the submit to `rider_submit_remittance` and **throw on error**.
   Only add to the local cache after the RPC succeeds, keyed by the returned
   `id`.
2. Treat the upload as required. Today a failed upload is only
   `console.warn`ed and the submit continues with `receipt_url: null`. With
   0076 that submit will fail anyway, so show the upload error to the rider.
3. The Remittances tab reads from `rider_remittances_history()`. The local
   cache can remain as an offline fallback only.
4. `payments.js`'s local fallback sets `isCleared` from cached remittances.
   A remittance the rider submitted isn't cleared until staff clear it, so
   please don't derive debt state locally.

## Two things you should know

### 1. Cash is now the default payment method (migration 0077)

Before this, `orders.payment_method` defaulted to `'online'` and no customer
`create_order` took a payment method, so no delivered order was ever a cash
trip. No commission debt was ever recorded, and the server thought every rider
owed ₦0. The debt riders saw came from data on their phones.

Business rule (2026-09-23): **every order is cash unless the customer picks
online.** There's no payment integration yet; riders collect the cash and pay
NodeLink's share back through remittances, which staff review.

- 0077 changes the column default to `'cash'` and sets the 6 open customer
  orders to cash. From then on, every delivered cash order records the
  NodeLink commission as rider debt, and remittances clear it.
- The portal's Payments page no longer lists cash trips for payout, since the
  rider already has that money.
- **For the customer app:** if the customer picks online, call
  `customer_set_order_payment_method(p_order_id, 'online')` straight after
  `create_order`. It only works for the order's own customer, before a rider
  accepts. (We didn't add a parameter to `create_order`. Another overload
  would make existing calls ambiguous in PostgREST.)
- **For the rider app:** the server's `rider_earnings_summary()` debt figure
  is now the real one. Please show it, and stop working debt out from local
  trips.

### 2. Security: `rider-auth` lets anyone act as any rider

It goes well beyond the upload action. See
`2026-09-23_security_rider_auth_edge_function.md`, and please treat it as the
top priority.
