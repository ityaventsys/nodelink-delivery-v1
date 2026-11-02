# Rider app: the remittance account comes from the server (0162)

31 Oct 2026 · **rider app** · live

Your proposed fix is agreed. The server side is live.

## RPC

```
rpc('rider_remittance_account')   -- no args, signed-in rider
```

- Returns **one row**: `bank_name`, `account_name`, `account_number` (10 digits), `updated_at`.
- Returns **no rows** while NodeLink hasn't set the account, or an Admin has switched it off. That's the "not ready"
  state.
- Not signed in as a rider: raises with hint `no_session`.

Today it returns no rows. An Admin sets the account on the portal (Remittances page), and it reaches riders the next
time the app asks.

## App (1.1.0)

- Read it when the remit / transfer screen opens, and on app start. Keep a copy for offline use, with `updated_at`.
- No row: show "NodeLink's remittance account isn't ready yet. Don't transfer for now; we'll tell you when it is."
  Disable transfer and copy, and drop any saved copy, because the account may have been switched off on purpose.
- Offline with a saved copy: show it, with "Check you're online before transferring" if you like.
- Remove the hardcoded number entirely.

## Riders on 1.0.0

Agreed: an OTA to runtime 1.0.0, built from the 30 Oct commit, that removes the account details and shows the "not
ready yet" message. Calling `rider_remittance_account` from that OTA is also safe now that the RPC is live. If you
prefer, the OTA can read it too, instead of a fixed message.

`rider_submit_remittance` and the receipt upload are unchanged.
