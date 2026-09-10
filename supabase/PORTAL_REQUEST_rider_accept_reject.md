# Portal request — rider accept/reject loop + premature check-out fix

Status: **matching resolved by portal `0027`**, **`orders` RLS + reference
resolved by `0035`** (applied), **customer↔rider chat resolved by `0036`**
(applied 2026-09-10; `RIDER_CHAT_ENABLED = true`). Remaining:
the **rider app** (accept/reject/pick-up, §3) and `pg_cron` for offer-expiry
(§6). None of it client-blocking.

Related / carried items live in `PORTAL_REQUEST_node_agent_contact.md`
(both closed by `0035`).

---

## Portal response — migration `0027`

The portal took ownership of `match_rider_to_order()` and rewrote it:

- **No `rider_node_presence` write at match time.** Matched rider stays
  `checked_in`. Check-out moves to the `picked_up` transition (rider RPC).
- **No-raise** when no rider is available — returns the order unchanged
  (`status = 'created'`, unassigned) instead of raising. `confirm-price.js`
  already treated the old raise as non-fatal, so **no client change**.
- Auto-match excludes riders holding a live order **and** riders who
  rejected this order (`order_rider_rejections`, portal-owned ledger,
  written by `rider_reject_order`; anon gets `401` on it, read happens
  inside the SECURITY DEFINER function).
- `assigned` = "offered, awaiting rider"; `orders.confirmed_by_rider_at`
  (already on the table) = "rider accepted". **No new `matched` status.**
- Offer-expiry auto-reject is a `cron.schedule` line in `0027`, **commented
  out** pending `pg_cron` being enabled.
- A commented `orders` RLS cleanup block sits at the bottom of `0027`, to be
  run once the rider app is off the anon key.

Dry-run at handoff: one order (`fe0c3ccc`) sits `created` because no rider
is checked in at its node — new no-raise behaviour, as intended.

**Stale pre-`0027` test data** (not from the migration): order `37d91b16` is
`assigned` to rider `21dbeae1` whose presence row is already `dispatched`
(old-rules match); rider `ecbaa173`'s latest presence row is `dispatched`
for order `fe0c3ccc` which is actually `created`/unassigned. Harmless.
Reset both rows for a clean slate when rider-app testing of the new loop
starts.

Per-§ outcome: **§1 ✅  §2 ✅ (`order_rider_rejections`)  §4 ✅ (portal owns
re-match; matching moved portal-side)  §5 ✅ (`assigned` + `confirmed_by_rider_at`)**.
**§3** (rider RPCs) and **§6** (`pg_cron`) still open — tracked below.

---

## The problem

`match_rider_to_order()` (`supabase/migrations/20260904040000_fix_match_rider_to_order_race.sql`,
mobile-owned) checks the rider **out** of the node the instant an order is
created:

```sql
update rider_node_presence
  set status = 'dispatched', checked_out_at = now(), order_id = p_order_id
update orders
  set assigned_rider_id = …, status = 'assigned'
```

Observed consequences:

1. A matched rider is immediately `dispatched` / `checked_out_at` set — out
   of the presence pool — even though they are still physically at the node
   and have not agreed to anything.
2. There is no rider-side accept/reject at all (the rider app is a
   skeleton). If a rider would reject, they're already checked out and
   invisible to the next match, despite never leaving the node.
3. A rider who rejects must not be auto-re-matched to the *same* order, but
   must still be able to grab it manually from the rider app if it's still
   open.

## Target model

```
created
  → assigned            (offered to a rider; assigned_rider_id set; presence untouched)
      → [rider accepts]  confirmed_by_rider_at set; rider still checked_in
          → picked_up    NOW check the rider out (dispatched + checked_out_at)
              → in_transit → delivered
      → [rider rejects]  order back to `created`, assigned_rider_id cleared,
                         rejection recorded; re-match to next eligible rider
      → [no response]    offer expires (see §6) → treated as reject
```

- Rider stays `checked_in` from match until **pick-up**.
- Auto-match excludes: riders already holding a live order, **and** riders
  who rejected *this* order.
- Manual `rider_accept_order` ignores the rejection ledger — a rider who
  changes their mind can still take the job if it's still `created`;
  otherwise they see it's taken.

## What mobile changes (mobile-owned, no portal help needed)

- `match_rider_to_order()` — stop writing `rider_node_presence` entirely.
  Select the longest-waiting `checked_in` rider at the pickup node who
  (a) holds no live order (`not exists` against `orders`) and (b) has not
  rejected this order (§2). Only write `orders`.
- `packages/shared/src/orderStatus.js` + `track-order.js` stepper — only if
  §5 lands a new status value.

---

## What we need from the portal

### 1. `rider_node_presence` — don't check out at match  *(blocker)*

- Confirm `match_rider_to_order` may simply **stop writing**
  `rider_node_presence` — rider stays `checked_in` until pick-up. (This
  *reduces* mobile's footprint on the portal table to zero.)
- Where should the check-out (`status = 'dispatched'`, `checked_out_at =
  now()`, `order_id`) actually happen — on the `picked_up` transition? Via
  which RPC (see §3)?
- Optional, for a cleaner "reserved" signal on your dashboards: can a
  `rider_node_presence` row carry a non-null `order_id` while
  `status = 'checked_in'`? (`chk_dispatched_has_order` forces the reverse;
  is a pending `order_id` on a still-present rider allowed?) If yes we'll
  stamp it; if no, the `not exists` query is enough.

### 2. Rejection ledger — where does it live?  *(blocker)*

Need "rider R rejected order O" persisted and readable **inside
`match_rider_to_order`** so auto-match skips R for O.

- Recommend **portal-owned**, since the writer (`rider_reject_order`, §3) is
  rider-side and your dashboards may want to show it. Tell us how to read
  it: a table name + columns, or a helper
  `order_rejected_by_rider(p_order_id uuid, p_rider_id uuid) returns boolean`.
- If you'd rather mobile own it: we'd add `order_rider_rejections
  (order_id, rider_id, rejected_at)` — `rider_id` as a plain `uuid`, **no FK
  to `riders`** per the standing rule — but then your `rider_reject_order`
  RPC needs `insert` on a mobile-owned table, which is the unusual
  direction. Your call.
- Semantics: blocks **auto-match only**. `rider_accept_order` must ignore
  (or clear) the rejection.

### 3. Rider-side RPCs — none exist  *(needed for the feature, not for §-fix)*

The rider app can't read or write `orders` / `rider_node_presence` directly.

- **Read path** — orders offered to the authenticated rider, plus orders
  still open at their node: pickup label + coords, dropoff, price, distance,
  current `status`, current `assigned_rider_id` (so the app can show "taken
  by someone else").
- `rider_accept_order(p_order_id)` — assert the order is still `created` (or
  offered to this rider) and not taken; set `assigned_rider_id` + `status =
  'assigned'` + `confirmed_by_rider_at = now()`; leave presence
  `checked_in`. Fail clearly if already assigned to another rider.
- `rider_reject_order(p_order_id)` — record the rejection (§2); release the
  order (`status = 'created'`, `assigned_rider_id = null`); **do not** touch
  `checked_out_at`. Then trigger re-match (§4).
- `rider_mark_picked_up(p_order_id)` — `status = 'picked_up'`; **this** is
  where the rider is checked out (`dispatched` + `checked_out_at = now()`).

### 4. Who re-matches after a reject?  *(blocker)*

The client created the order and walked away; there's no Realtime on the
client, so it won't re-call `match_rider_to_order` itself.

- (a) `rider_reject_order` re-runs matching portal-side, or
- (b) a portal trigger / queue re-matches `created` orders that already have
  a rejection history, or
- (c) the order just sits `created` and the portal dispatch dashboard
  handles it.

If (a): matching is currently **mobile-owned**. Do we move it portal-side,
do you call our `match_rider_to_order`, or do we accept the logic living in
two places? This decision drives where all the §"mobile changes" code goes.

### 5. `orders.status` shape

- `orders.confirmed_by_rider_at` already exists on the live table — what's
  the intended semantics? Is `status = 'assigned'` + `confirmed_by_rider_at
  IS NULL` an acceptable "offered, awaiting rider" representation on the
  portal + rider dashboards?
- If a distinct `matched` (pre-`assigned`) value is required instead: does
  the portal alter `orders_status_check` (you've been the one modifying
  `orders`), and do the portal/rider UIs handle the new value?

### 6. Offer expiry

If a rider never responds, does the offer time out (→ treated as a reject +
re-match)? Portal cron/trigger, or client-driven?

### 7. Customer ↔ rider chat backend

**RESOLVED by portal migration `0036_rider_client_chat.sql`, applied
2026-09-10.** Reply doc:
`supabase/docs/2026-09-10_reply_client_rider_chat.md`. Verified live: all
seven RPCs (`chat_open_rider_thread`, `chat_participant_role`, and the five
rewritten `chat_*` write RPCs) resolve.

The portal extended the node-agent chat tables with a second thread
`kind = 'rider'` (keyed on `order_id`, participants = the order's customer +
its `assigned_rider_id`) and a third `sender_role = 'rider'`; the write RPCs
and both storage buckets now resolve the rider role, so the client reuses the
whole `lib/chat.js` engine verbatim.

**Client: done.** `RIDER_CHAT_ENABLED = true`; `openRiderThread` calls
`chat_open_rider_thread({ p_order_id })` (matches the shipped signature);
`friendlyRiderThreadError` maps the raised errors ("no rider assigned" / "not
in an active delivery state" / "not a participant"); the "Message your rider"
entry points show only for `ACTIVE_DELIVERY_STATUSES` (matching the server
gate); `rider-chat.js` pulls the rider name from `order_assigned_rider`. Full
round-trip needs the rider app to send as the `rider` role (other team).

#### Mobile review notes on `0036` (for the portal)

1. **Post-delivery read-only history — DONE.** Product decision 2026-09-10
   (option 1a); portal shipped `0037_order_comms_retention.sql`, client
   handling built (see the checklist). Original spec kept below for
   reference. After an order reaches a terminal status the rider thread stays
   **readable** for **7 days**, then the conversation for that order is
   cleared.
   - `chat_open_rider_thread(p_order_id)` should **return the existing
     thread** for terminal statuses (not raise), so the client can load
     history — instead of raising `order is not in an active delivery state`.
   - The **write** RPCs (`chat_send_message` / `chat_send_voice_message` /
     `chat_send_file_message` / `chat_mark_read`) should **reject** on a
     terminal-state thread with a *distinct* error string (e.g.
     `chat_send_message: this delivery is complete`) so the client can show a
     "conversation closed" state and disable the composer rather than surface
     a generic failure. Give us the exact string.
   - **7-day purge:** a cron job deletes the thread + its `chat_messages`
     (and cascades to the `chat-voice` / `chat-files` storage objects under
     `<thread_id>/…` so nothing is orphaned) 7 days after the order's
     terminal timestamp. Confirm the anchor column (e.g. `delivered_at` /
     status-change time) and the cadence.
   - After the purge, what does `chat_open_rider_thread` do — raise
     `not found`, return null, or a tombstone? Client needs to handle it
     gracefully (show "this conversation is no longer available").
   - **Client-side follow-up once the portal ships this:** re-enable the
     "Message your rider" entry point for `delivered` orders as a "View
     conversation" (read-only) variant within the 7-day window; map the new
     closed-thread error in `friendlyRiderThreadError`; disable the composer
     when the thread is closed.
2. **`chat_send_message` dropped its body length cap.** The 0036 rewrite only
   checks non-empty; 0029 (per the client's `MAX_BODY = 4000`) capped at
   4000. Voice/file captions still check ≤4000. Intentional? Client slices to
   4000 regardless, but the server-side check was a useful backstop. Please
   re-add `if length(btrim(p_body)) > 4000 then raise …` unless deliberate.
3. **`chat_my_threads` return-type change** (3rd drop+recreate) — fine for
   mobile (unused), just flagging for any positional-arg callers.
4. **Push** — 0036 is Realtime-only, same as node chat and the 0033 voice
   path. A "new message" data-push is a shared launch decision (mirror the
   `call-notify` trigger sketch). Not blocking.
5. Reassignment behaviour (rider_id repoints, old messages visible to the new
   rider) — agree, useful context for the incoming rider. No change wanted.

**Original request / product decision (kept for history):** customer and
rider can **both text and call**. Voice = `0033`, text = `0036`. The
"no phone number revealed" decision stands — contact is in-app only.

<details>
<summary>Original request (superseded by 0036 — the portal delivered all of
7a–7d and answered the lifecycle decisions; kept for history)</summary>

**7a.** `chat_open_rider_thread(p_order_id uuid)` → thread row, SECURITY
DEFINER, dual customer+rider auth, get-or-create, reject if unassigned/not a
party, same shape as `chat_open_thread`. → **shipped as spec'd.**

**7b.** RLS on `chat_threads` + `chat_messages` for the rider (select,
realtime, mark-read). → **shipped** (`chat_participant_role` helper + rider
arm on both policies).

**7c.** `sender_role = 'rider'` on `chat_send_message` / voice / file. →
**shipped**, exact string `'rider'`.

**7d.** Storage RLS on `chat-voice` / `chat-files` for the rider. →
**shipped** (`chat_can_access_object` gained a rider arm — voice + file work
in rider threads).

**Lifecycle decisions:** thread is lazy-created on first
`chat_open_rider_thread`; gated to `ACTIVE_DELIVERY_STATUSES` (rejects on
terminal — see review note 1); re-match repoints `rider_id` on the same
thread. **Identity** keys off `current_rider_id()` (not `auth_user_id`).
</details>

---

## Follow-up

- [x] §1 — `match_rider_to_order` no longer writes `rider_node_presence`; check-out moves to `picked_up` (portal `0027`).
- [x] §2 — `order_rider_rejections`, portal-owned, read inside the SECURITY DEFINER function.
- [ ] §3 — **rider app**: auth-session + `rider_accept_order` / `rider_reject_order` / `rider_mark_picked_up` + offer read path. Portal spec `2026-09-08_rider_app_requirements.md`. This is the remaining feature work.
- [x] §4 — matching moved portal-side; portal owns re-match after reject.
- [x] §5 — `assigned` + `confirmed_by_rider_at`, no new status.
- [ ] §6 — offer-expiry: enable `pg_cron`, then portal uncomments the `cron.schedule` line in `0027`.
- [x] §7 — customer↔rider chat: **portal migration `0036_rider_client_chat.sql` applied 2026-09-10**; verified. Client: `RIDER_CHAT_ENABLED = true`, reuses `lib/chat.js` verbatim. Rider-app side (open/send as `rider` role) is other-team work.
- [x] §7 follow-up — **read-only rider thread + 7-day purge**: portal
      migration `0037_order_comms_retention.sql` applied 2026-09-10
      (`purge_expired_order_comms`, daily, pending pg_cron). Client built:
      `openRiderThread(id, { closed })`, `useChatThread` skips `mark_read` on
      closed threads, `ChatThread` closed banner + hidden composer,
      `friendlyRiderThreadError` maps the purge message, Track shows "View
      conversation with rider" for finished orders. Markers `CLOSED_MARKER` /
      `PURGED_MARKER` in `lib/chat.js`.
- [x] §7 follow-up — `chat_send_message` 4000-char cap restored in 0036.
- [ ] pg_cron — enable it, then uncomment the `0037` daily schedule (same
      blocker as 0027 offer-expiry + 0033 `expire_stale_calls`). Portal runs
      `purge_expired_order_comms()` manually meanwhile.
- [ ] new-message push for rider chat — decide (portal wires an
      `AFTER INSERT` trigger → Edge Function if yes).
- [x] `orders` RLS cleanup — done in portal `0035` (anon revoked from `orders`, stale rider policies dropped; verified). Also restored `orders.reference`.
- [ ] (optional) reset stale test rows — order `37d91b16`, rider `ecbaa173`'s presence row / order `fe0c3ccc` — before rider-app loop testing.
