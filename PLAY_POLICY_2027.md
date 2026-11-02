# Google Play policy deadlines 2027: review and plan

Reviewed 1 Nov 2026 from the Play newsletter (October 2026). Pick this up **after the 1.1.0 release**. Code facts
below were checked against `chore/expo-sdk-54` at `e57bf6c`.

## Summary

| Deadline | Requirement | Affects us? | Work |
|---|---|---|---|
| 27 Jan 2027 | Contacts: use the Android Contact Picker | No | None |
| Nov 2026 – 27 Jan 2027 | Precise location: Play Console declaration; location button when targeting API 37 | Both apps (declaration) | Play Console now; client code later |
| 27 Jan 2027 | No location foreground service for geofencing | **Rider** | 1.2.0 |
| Feb 2027 | DEX code ≥25% shrunk / optimized / obfuscated (if DEX > 10 MB); memory limits | **Both** (R8 is off) | 1.2.0 |
| Apr 2027 | Zero-tap sign-in restore on a new device | **Both** | 1.3.0 |

## 1. Contacts picker: not affected

Neither app requests `READ_CONTACTS` or uses a contacts library. Nothing to do.

## 2. Precise location / location button

- The location button is required only for apps **targeting Android 17 (API 37)**. Expo SDK 54 targets API 36, so it
  applies once we move to an SDK that targets 37 (Play makes that mandatory around Aug 2027).
- The **Play Console precise-location declaration** (opens Nov 2026, required by 27 Jan 2027, 30-day self-extension
  possible) applies to both apps now, because both request `ACCESS_FINE_LOCATION`:
  - **Rider:** live tracking and navigation during deliveries, and location sharing with dispatch while checked in.
    Needs ongoing precise location; a one-time button or coarse location can't serve it.
  - **Client:** "use my location" for the pickup pin, a one-time use. Move it to the location button when we target
    API 37.

## 3. Geofencing with a location foreground service: rider app

From 27 Jan 2027 geofencing is no longer an approved foreground-service use.

- `ARRIVAL_LOCATION_TASK` (`apps/rider/lib/arrivalWatch.js`, `refreshArrivalTask`) runs a location foreground service
  while the rider holds jobs. Its **only** job is arrival detection (local alert + `rider_mark_arrived`), and its
  notification says "On a delivery — you will be alerted when you arrive". That is the case being removed.
- The customer's live-tracking ping (`rider_delivery_location_ping`, `lib/orders.js`) is sent only from the
  active-job screen's foreground watcher. Tracking stops when the rider leaves that screen, for example to navigate in
  Google Maps.
- **Fix (recommended):** send the delivery tracking ping from the background task too, and reword the notification
  ("Sharing your location with your customer while you deliver"). The service is then justified as live location
  sharing, an allowed use; the arrival check keeps running on the same fixes. Side benefit: tracking continues while
  the rider navigates in another app.
- Alternative, not recommended: Android's Geofence API (`startGeofencingAsync`). It can take minutes to fire and is
  unreliable at our 80 m arrival radius.
- `PRESENCE_LOCATION_TASK` (`lib/presenceHeartbeat.js`, while checked in) can stay. Its purpose is location sharing
  for dispatch (matching needs a fix under 5 min old). The node-geofence auto-checkout is decided server-side from the
  same pings. Describe it that way in the foreground-service declaration, not as geofencing.

## 4. Memory and DEX code optimization (Feb 2027)

- **DEX rule:** apps with DEX over 10 MB need at least 25% each for shrinking, optimization and obfuscation. Check per
  bundle in Play Console's app bundle explorer.
- **Today:** R8 is off in both apps. `android.enableMinifyInReleaseBuilds` defaults to false, and there is no
  `expo-build-properties` plugin. The rider debug APK has about 63 MB of DEX; release will still be over 10 MB, so it
  scores 0%.
- **Fix:** add `expo-build-properties` with `enableMinifyInReleaseBuilds` and `enableShrinkResourcesInReleaseBuilds`,
  plus keep rules where needed (Notifee, CallKeep, WebRTC, Firebase). Test fully on a **release** build, since R8
  breakage only shows there.
- **Memory:** limits for apps are 2 GB+ in the foreground and 1 GB+ in the background (P90, by RAM tier), with bitmap
  memory capped at 200 MB in the background. React Native apps are normally well under that, so it's low risk. Watch
  Android vitals once enforcement starts.

## 5. Zero-tap sign-in restore (Apr 2027)

Apps with sign-in must restore it when a user moves to a new device (Android Restore Credentials API, Android 9+).
Both apps have sign-in (customer OTP, rider PIN), so both are affected. Plan for 1.3.0, before April.

## Plan

| When | What |
|---|---|
| Now (Play Console, no build) | Precise-location declaration and foreground-service declaration review, both apps, using the wording above |
| 1.1.0 | Nothing; keep testing |
| 1.2.0 (December) | Rider: background delivery tracking replaces the arrival-only task. Both apps: R8 on, tested on a release build |
| 1.3.0 (before April) | Zero-tap sign-in restore |
| When targeting API 37 | Location button for the client's "use my location" |

## Sources

- https://support.google.com/googleplay/android-developer/answer/16965181 (foreground services, geofencing)
- https://support.google.com/googleplay/android-developer/answer/17033915 (minimum scope location, declaration)
- https://support.google.com/googleplay/android-developer/answer/17492799 (memory, DEX, zero-tap restore)
- https://android-developers.googleblog.com/2026/08/app-quality-memory-optimization-secure-onboarding.html
