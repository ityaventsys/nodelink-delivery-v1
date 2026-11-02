# Report a rider / report a customer (portal 0118)

**Why:** the Play Console content rating asks "Does the app include the ability to report users or
user-generated content?". We want to answer **Yes**, so both apps need a report option **in the build
we submit for review**. Until both apps ship it, the answer stays No.

The server side is ready (migration 0118). A report becomes a ticket on the portal Tickets page
(category `user_report`), where staff can read the reported message and sanction the rider.

## The function

```js
const { data, error } = await supabase.rpc('report_order_participant', {
  p_order_id: order.id,
  p_as: 'customer',            // customer app: 'customer'; rider app: 'rider'
  p_reason: 'harassment',      // see the list below
  p_note: 'He shouted at me',  // optional, max 1000 chars; required (min 10) when reason is 'other'
  p_chat_message_id: msg.id,   // optional: the chat message being reported
});
// data: { report_id, ticket_id, reference, added_to_existing }
```

- Signed-in users only (`authenticated`).
- `p_as` is required because one phone number can be both a customer and a rider.
- Customer app: reports the **rider** on the order. Rider app: reports the **customer** on the order
  (for an agent-created walk-in order, the sender).
- `p_chat_message_id` must be a message **the other person sent** in this order's rider chat.
- Reports are accepted up to **30 days** after the order was created.
- A second report on the same order while the first is still open is added to the same ticket
  (`added_to_existing: true`). Treat it as success.

### Reasons

| `p_reason` | Show as |
|---|---|
| `harassment` | Harassment or abuse |
| `threats_violence` | Threats or violence |
| `sexual_content` | Sexual content or advances |
| `hate_speech` | Hate speech |
| `fraud_scam` | Fraud or scam |
| `unsafe_behaviour` | Unsafe behaviour (e.g. dangerous riding) |
| `other` | Something else (note required) |

### Errors (`error.hint`)

| hint | Show |
|---|---|
| `not_your_order` | "You can't report this order." |
| `no_rider` | "No rider has taken this order yet." (customer app) |
| `bad_message` | "You can only report a message the other person sent." |
| `note_required` | "Tell us what happened (at least 10 characters)." |
| `note_too_long` | "Keep it under 1000 characters." |
| `too_old` | "Reports must be made within 30 days of the order. Contact support." |
| `too_many_reports` | "You've sent a lot of reports today. Please contact support." |
| `not_a_rider` | (rider app only, should not happen) generic error |

## Where to put it

**Customer app**
- Order / tracking screen, once a rider is on the order: menu item **"Report rider"**.
- Rider chat screen: header menu **"Report rider"**, and long-press on a message the rider sent:
  **"Report message"** (passes `p_chat_message_id`).

**Rider app**
- Active job screen and trip history: **"Report customer"**.
- Order chat screen: header menu **"Report customer"**, long-press on a customer message:
  **"Report message"**.

**The sheet:** reason list (radio), optional note box, Send. On success:
"Thanks. NodeLink support will look into this." Don't show the other person that they were reported.

Node agent chat (`kind = 'node'`) is not covered: node agents are NodeLink staff.

## What staff see

Portal → Tickets → "User reports" filter. The ticket shows who was reported, each reason and note,
and a copy of the reported message (text is copied; voice notes and files stay playable until the
chat is purged). While a report is open, the 7-day chat purge skips that order, so staff can read the
full chat on the Messages page.

## Privacy

The reporter is never shown to the reported person through the apps. Riders can read tickets they
raised, never tickets about them. The privacy page (`/privacy`, retention table) now says reported
chats are kept until the report is dealt with, and reports are kept for 6 years.
