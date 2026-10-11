# Portal request — let riders read back their remittance status

Status: **answered and implemented.** The portal replied in
`PORTAL_REPLY_rider_remittance_status.md` (migrations 0076/0077, live
2026-09-23); the rider app switched to `rider_submit_remittance` and
`rider_remittances_history` on 2026-10-08. The text below is the original
request, kept for context.

The rider app's Earnings & Remittance screen has a "Remittances" tab where
riders submit proof of paying down their COD cash debt (screenshot/photo of
a bank transfer + amount). Today that tab can never show anything but
"UNDER REVIEW", even for remittances your team has already verified and
cleared, because the app has no way to read the row back after it's
inserted.

## What's missing

`apps/rider/lib/payments.js` (`submitRemittanceProof`) does:

```js
await supabase.from('rider_remittances').insert({
  rider_id: riderId,
  amount_kobo: amountKobo,
  receipt_url: receiptUrl,
  notes: notes.trim(),
  status: 'pending',
});
```

That's the only place `rider_remittances` is touched from this repo — there
is no `.select()` anywhere, and no RPC that returns remittance rows to a
rider. The table itself isn't in this repo's tracked migrations either, so
we can't check or add an RLS policy for it ourselves.

The app currently fakes the list locally: it caches what it submitted
(`status: 'pending'`) in on-device SecureStore and displays that forever.
Once your side flips a row's `status` to `cleared` (or whatever the real
status values are), the rider has no way to see that — the app is blind to
any status change made after submission.

## What we need from the portal

Either of these unblocks the fix; pick whichever fits your access model:

1. **RLS SELECT policy** on `rider_remittances` scoped to
   `rider_id = auth.uid()` (or however rider identity maps on that table),
   so the app can query `supabase.from('rider_remittances').select('*').eq('rider_id', riderId)`
   directly, or
2. **A read RPC**, e.g. `rider_remittances_history(p_from, p_to)`, returning
   each remittance's `id`, `amount_kobo`, `status`, `created_at`, and
   `cleared_at` (or equivalent) for the calling rider — matching the
   pattern already used by `rider_earnings_history` / `rider_order_history`.

We have no preference between the two — whichever matches how you already
gate access to rider-owned rows elsewhere.

## Please confirm

- Which of the two options above, and the exact status values a row can
  hold (we're assuming `pending` / `cleared`, please correct if there are
  more, e.g. `rejected`).
- The field name that carries the source-of-truth `status` visible to the
  rider (currently only `status: 'pending'` is written by the app; we don't
  know what your side sets it to on review).

No mobile behavior changes until this is available — the client-side fix
(fetch + reconcile with the local submission cache) is ready to wire up as
soon as read access exists.
