# Portal request — options for an unmatched order, and a push for rider chat

Date: 2026-10-03
From: mobile (client app)
Status: **answered — portal `0091`, live 2026-10-03** (reply:
`nodelink-portal/supabase/docs/2026-10-03_reply_unmatched_order_options_and_chat_push.md`).
Client built: both options on the Track "Finding you a rider" card
(`components/FindingRiderCard.js`, `lib/riderChoice.js`), chat push routing
and foreground suppression (`lib/push.js`, `lib/chatForeground.js`).

## Context

When an automatically-matched order's offer expires (or is declined) it goes
back to `created`. The client Track screen now shows a live "Finding you
another rider" card for that state and retries `match_rider_to_order`
immediately and every 20 s. That is all the client can do today: both things
a customer could usefully change at that point are create-time-only.

## 1. Switch an unmatched order from automatic to manual matching

Today only `customer_switch_to_auto_matching` exists, and it is one way.
`customer_choose_rider` on an auto order raises "uses automatic matching".

Ask: `customer_switch_to_manual_matching(p_order_id)` — allowed while the
order is `created` (unassigned) or `assigned` with no `accepted_by_rider_at`;
withdraws any pending auto offer; sets `matching_mode = 'manual'`; returns
the order row. After it, the existing `customer_order_available_riders` /
`customer_choose_rider` flow applies unchanged, so the client just shows the
existing rider picker.

## 2. Add (or raise) the extra for the rider after the order exists

`price_boost_kobo` can only be set through `create_order` today.

Ask: `customer_set_price_boost(p_order_id, p_price_boost_kobo)` — allowed in
the same pre-acceptance window as §1; same rules as at creation (whole naira,
capped at `max_price_boost_pct` of the quote); may only increase; updates
`price_kobo` (total) and the rider-earning estimate together; returns the
order row. Questions for the portal:

- Prepaid orders: is topping up a paid order possible, or cash orders only?
- Should raising the extra make riders who ignored/declined the order
  eligible for auto-match again? (Mobile would like yes — that is the point
  of the incentive.)

## 3. Push notification for a new rider-chat message

Still open from the 0036 follow-ups ("new-message push for rider chat —
decide"). The client now shows an unread badge on Track's Message button and
a toast + haptic when a rider message arrives, but only while the Track
screen is open — both ride on Realtime. With the app backgrounded or on
another screen the customer gets nothing.

Ask: on `chat_messages` insert in a `kind = 'rider'` thread, push to the
other participant via the existing `_shared/push.ts` path, with `data`
`{ type: 'chat_message', order_id, thread_id }` and a `notification`
title/body.
