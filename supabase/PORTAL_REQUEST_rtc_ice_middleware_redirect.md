# Portal request — `/api/rtc/ice` is redirected to `/login` before it ever runs

Status: **ready to send** — root cause fully reproduced and pinned down, not
a guess. This explains the symptom from a live device test: a call rings,
the rider accepts, the client shows "connecting…" then something like
"connected," but there's no audio in either direction and the elapsed-time
counter never starts.

---

## What's happening

Every call falls back to public STUN with no TURN relay. `apps/client/lib/rtc/ice.js`
logs this on every single call attempt:

```
WARN  [rtc/ice] falling back to public STUN (no relay): JSON Parse error: Unexpected character: <
```

That warning fires when `fetch(ICE_URL)` returns something that isn't JSON.
Reproduced directly against the deployed route:

```bash
curl -i -X POST https://portal.nodelink.ng/api/rtc/ice \
  -H "Authorization: Bearer <a real Supabase access token>" \
  -H "Content-Type: application/json" -d '{}'
```

```
HTTP/2 307
location: /login
content-type: application/json
{"redirect": "/login", "status": "307"}
```

`fetch()` follows that redirect automatically, lands on the portal's actual
`/login` HTML page (200 OK, `<!DOCTYPE html>…`), and `res.json()` on that
HTML body is exactly the "Unexpected character: `<`" error above.

## Root cause (found in the portal repo)

`app/api/rtc/ice/route.ts` is written correctly — it does its own manual
bearer-token check (`supabaseAdmin.auth.getUser(token)`) and would work fine
called directly. The problem is one layer up: `middleware.ts` runs
`updateSession()` (`lib/supabase/middleware.ts`) against **every** route
except a short allowlist, and that function only recognizes the portal's own
**cookie-based** web session:

```ts
const PUBLIC_PATH_PREFIXES = ["/apply", "/login", "/api/onboarding"]
...
const { data: { user } } = await supabase.auth.getUser() // cookie-based
if (!user && !isPublicPath(request.nextUrl.pathname)) {
  redirect to /login
}
```

A mobile app request carries no portal session cookie — only the
`Authorization` header the route itself expects. So the middleware sees
`user: null`, `/api/rtc/ice` isn't in `PUBLIC_PATH_PREFIXES`, and it
redirects to `/login` **before `route.ts` ever runs**. The route's own
bearer-token auth is correct and never even gets a chance to execute.

## Requested fix

One line, following the exact pattern already used for `/api/onboarding`
(another route that does its own manual auth and is already exempted for
that reason):

```diff
- const PUBLIC_PATH_PREFIXES = ["/apply", "/login", "/api/onboarding"]
+ const PUBLIC_PATH_PREFIXES = ["/apply", "/login", "/api/onboarding", "/api/rtc/ice"]
```

(`lib/supabase/middleware.ts`, top of file.) This doesn't weaken anything —
`route.ts` still 401s any request without a valid bearer token itself; this
just lets those requests reach that check instead of being redirected first.

## Also worth fixing while in there: method

`route.ts` only exports `POST` — there's no `GET` handler. Once the
middleware stops intercepting, a bare `GET` will correctly 405 instead of
redirecting. **No client change is needed for this part** —
`apps/client/lib/rtc/ice.js` already tries `GET` first and retries with
`POST` on a 405, so it'll self-correct automatically once the middleware
fix lands. Flagging only so the 405-on-GET isn't mistaken for a second bug
once the redirect is fixed.

## How to verify

```bash
curl -i -X POST https://portal.nodelink.ng/api/rtc/ice \
  -H "Authorization: Bearer <a real Supabase access token>" \
  -H "Content-Type: application/json" -d '{}'
```

Should return `200` with `{ "ok": true, "iceServers": [...], "ttlSeconds": ... }`,
not a `307` to `/login`. After that, a real call between two devices should
get a TURN relay candidate and actually pass audio — worth a live two-device
test call afterward, not just the curl check, since STUN-only calls can
still coincidentally connect on a permissive network (e.g. both devices on
the same WiFi) even with this bug present.
