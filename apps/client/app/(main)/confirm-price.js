import { useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { colors, radius } from '@nodelink/shared';
import Button from '../../components/Button';
import { useOrderDraft } from '../../lib/orderDraft';
import { supabase } from '../../lib/supabaseClient';
import { estimateDurationSeconds } from '../../lib/routeDuration';
import { formatRbtDuration, formatLagosClockTime, promiseTextFor } from '../../lib/deliveryOptions';
import { LIABILITY_CAP_FLOOR_NAIRA, LIABILITY_CAP_FEE_MULTIPLIER, formatNaira } from '../../lib/packageValue';

function naira(kobo) {
  if (kobo == null) return '₦ —';
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

const DELIVERY_LABELS = {
  INSTANT: 'Instant',
  SCHEDULED: 'Scheduled',
  SAME_DAY: 'Same-day',
  STANDARD: 'Standard',
};

// Every quote/create RPC rejects a chargeable weight over 25kg (2026-09-13
// doc §4) — shared between friendlyError() below (which just needs the
// friendly copy) and handleConfirm() (which also needs to know whether to
// show the "Contact node agent" link, since a plain string can't carry
// that). Dropoff's own weight-field gate should already redirect to /cargo
// before this can normally fire here; this is defense-in-depth for a
// re-quote-at-confirm race, same as before.
const OVER_WEIGHT_ERROR_RE = /over 25\s*kg|not eligible for automated retail pricing|chargeable_kg over/i;

// Adapted from NodeLink_Customer_Risk_Policy.pdf v1.0 §8 ("Short in-app
// checkbox text") — the per-order re-affirmation, separate from the
// one-time full-policy read gate (app/(auth)/policy.js). The cap figure is
// built from lib/packageValue.js's constants, not the PDF's own wording,
// since the PDF's "the delivery fee" (1×) was disregarded in favor of the
// already-decided 5× figure — see that file's comment and DEVELOPMENT.md.
// Not persisted to create_order() — no portal column/param for it, same
// story as declared value (see PORTAL_REQUEST_declared_value_and_git_cover.md).
const POLICY_CHECKBOX_TEXT =
  'I confirm this parcel is lawful, sealed, and within NodeLink rules. I will not send cash, ' +
  'weapons, drugs, or stolen goods. I understand payout without optional cover is capped at ' +
  `${formatNaira(LIABILITY_CAP_FLOOR_NAIRA)} or ${LIABILITY_CAP_FEE_MULTIPLIER}× the delivery ` +
  'fee, whichever is higher, and that delivery may require a receiver OTP.';

export default function ConfirmPriceScreen() {
  const router = useRouter();
  const { draft, reset } = useOrderDraft();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState(null);
  // Set alongside `error` whenever a quote/create RPC rejects for being over
  // the 25kg auto-pricing cap — see OVER_WEIGHT_ERROR_RE. Drives the
  // "Contact node agent" link below the error text, scoped to draft.nodeId
  // (the actual pickup node this order is at) rather than sending the
  // customer to look up their nearest node themselves.
  const [manualQuoteBlocked, setManualQuoteBlocked] = useState(false);
  const [policyChecked, setPolicyChecked] = useState(false);

  async function handleConfirm() {
    if (!policyChecked) return; // button is disabled too — belt and suspenders
    setCreating(true);
    setError(null);
    setManualQuoteBlocked(false);

    const weightKg = parseFloat(draft.packageWeightKg);
    const isScheduled = draft.deliveryOption === 'SCHEDULED';
    const isFlatRate = draft.deliveryOption === 'SAME_DAY' || draft.deliveryOption === 'STANDARD';
    let freshPriceKobo;

    if (isScheduled) {
      // Scheduled is a frozen quote, not a re-quote: quote_scheduled_price()
      // is a preview the customer already saw on Dropoff, and create_order()
      // checks p_price_kobo against rbt_base + cargo server-side rather than
      // trusting it — so we pass back exactly what was quoted, unrounded,
      // even if time has passed since. Re-quoting here would risk a mismatch
      // against what the customer actually saw and agreed to.
      // See portal spec "Client app — delivery options, Scheduled/RBT
      // pricing, dropoff zones" §2, and the 2026-09-13 cargo-pricing doc §0.
      if (!draft.scheduledQuote) {
        setCreating(false);
        setError('Missing the Scheduled quote. Go back to Dropoff and try again.');
        return;
      }
      freshPriceKobo = draft.scheduledQuote.price_kobo;
    } else if (isFlatRate) {
      // Unlike Scheduled, nothing here is time-sensitive or rider-availability-
      // dependent (flat option base + cargo, purely a function of weight) —
      // re-quoting at confirm is safe and matches Instant's existing pattern,
      // rather than needing a frozen-snapshot rule like Scheduled's.
      const rpcName = draft.deliveryOption === 'SAME_DAY' ? 'quote_same_day_price' : 'quote_standard_price';
      const { data, error: quoteError } = await supabase.rpc(rpcName, {
        p_package_weight_kg: weightKg,
        // Explicit nulls, not an omission: the portal has both a pre- and
        // post-dimensions overload of every quote RPC live at once, and
        // omitting p_length_cm/p_width_cm/p_height_cm leaves Postgres
        // unable to pick between them ("Could not choose the best
        // candidate function"). See dropoff.js's quote effect for the
        // fuller version of this comment.
        p_length_cm: null,
        p_width_cm: null,
        p_height_cm: null,
      });

      if (quoteError) {
        setCreating(false);
        setError(friendlyError(quoteError));
        setManualQuoteBlocked(OVER_WEIGHT_ERROR_RE.test(quoteError.message ?? ''));
        return;
      }
      const quote = Array.isArray(data) ? data[0] : data;
      freshPriceKobo = quote?.price_kobo;
    } else {
      // Re-quote right before creating the order — quote_price is explicitly
      // ephemeral (rider check-ins and staff pricing changes can shift it
      // between screens), so the value shown on Dropoff isn't reused as-is.
      // See the portal's "Quote & Order RPCs" integration guide, step 7.
      const durationSeconds = await estimateDurationSeconds(
        draft.pickupLat,
        draft.pickupLng,
        draft.dropoffLat,
        draft.dropoffLng
      );
      const { data, error: quoteError } = await supabase.rpc('quote_price', {
        p_pickup_node_id: draft.nodeId,
        p_dropoff_lat: draft.dropoffLat,
        p_dropoff_lng: draft.dropoffLng,
        p_package_weight_kg: weightKg,
        p_duration_seconds: durationSeconds,
        p_dropoff_city: draft.dropoffCity || null,
        // See the flat-rate branch above — same overload-ambiguity fix.
        p_length_cm: null,
        p_width_cm: null,
        p_height_cm: null,
      });

      if (quoteError) {
        setCreating(false);
        setError(friendlyError(quoteError));
        setManualQuoteBlocked(OVER_WEIGHT_ERROR_RE.test(quoteError.message ?? ''));
        return;
      }
      freshPriceKobo = data;
    }

    // clients.phone (not auth.users.phone — format isn't guaranteed there,
    // see lib/otpAuth.js) — sent every time per the integration guide
    // ("safe to always send"), not just on a customer's first order.
    const { data: authData } = await supabase.auth.getUser();
    const userId = authData?.user?.id;
    let customerPhone = null;
    if (userId) {
      const { data: client } = await supabase.from('clients').select('phone').eq('id', userId).single();
      customerPhone = client?.phone ?? null;
    }

    const { data, error: rpcError } = await supabase.rpc('create_order', {
      p_pickup_node_id: draft.nodeId,
      // The customer's saved business address (or whatever they picked on
      // the Pickup screen this order) — not the service node's own address.
      // p_pickup_node_id above still drives which node's riders can be
      // matched; it's unrelated to what's shown/sent as the pickup point.
      p_pickup_label: draft.pickupLabel,
      p_pickup_lat: draft.pickupLat,
      p_pickup_lng: draft.pickupLng,
      p_dropoff_label: draft.dropoffAddress,
      p_dropoff_lat: draft.dropoffLat,
      p_dropoff_lng: draft.dropoffLng,
      p_receiver_phone: draft.receiverPhone,
      p_price_kobo: freshPriceKobo,
      p_package_weight_kg: weightKg,
      p_package_type: draft.packageType,
      p_package_description: draft.packageDescription || null,
      p_package_photo_url: null, // no upload UI/storage path yet
      p_customer_phone: customerPhone,
      // Same overload-ambiguity fix as the quote RPCs above — create_order()
      // has the same pre-/post-dimensions overload pair on the portal side.
      p_length_cm: null,
      p_width_cm: null,
      p_height_cm: null,
      // Third-party pickup only (send-elsewhere.js) — empty on the normal
      // self-pickup flow, so these are omitted and create_order treats the
      // customer as the pickup contact, unchanged (portal migration 0051).
      ...(draft.senderName
        ? { p_sender_name: draft.senderName, p_sender_phone: draft.senderPhone || null }
        : {}),
      // dropoff_zone is optional/nullable everywhere — only sent when the
      // best-effort reverse-geocode on Dropoff actually resolved one.
      ...(draft.dropoffZone ? { p_dropoff_zone: draft.dropoffZone } : {}),
      // The four RBT fields are required together, and only for SCHEDULED —
      // frozen forever on the order once created (see handleConfirm above).
      // Same-day/Standard need just the option name, no extra fields
      // (2026-09-13 doc §1). Instant is the one left untouched: omitting
      // p_delivery_option defaults it to 'INSTANT' server-side.
      ...(isScheduled
        ? {
            p_delivery_option: 'SCHEDULED',
            p_rbt_route_mins: draft.scheduledQuote.route_mins,
            p_rbt_band: draft.scheduledQuote.band,
            p_rbt_mins: draft.scheduledQuote.rbt_mins,
            p_rbt_latest_arrival_at: draft.scheduledQuote.latest_arrival_at,
          }
        : isFlatRate
          ? { p_delivery_option: draft.deliveryOption }
          : {}),
    });

    setCreating(false);

    if (rpcError) {
      setError(friendlyError(rpcError));
      setManualQuoteBlocked(OVER_WEIGHT_ERROR_RE.test(rpcError.message ?? ''));
      return;
    }

    // create_order returns a single `orders` row (RETURNS orders, not a
    // SETOF/table). Unwrapping defensively anyway — PostgREST's exact
    // wrapping behavior for a composite-returning function wasn't worth
    // gambling on, same lesson as nearby_service_node's response shape.
    let order = Array.isArray(data) ? data[0] : data;

    if (!order?.id) {
      setError('Something went wrong creating the order. Try again.');
      return;
    }

    // Matching is best-effort here — if no rider is currently checked in
    // at the node, the order still exists (status stays 'created'), it
    // just isn't assigned yet. Not treated as a failure of order
    // creation itself.
    //
    // match_rider_to_order is PORTAL-owned as of portal migration 0027
    // (see DEVELOPMENT.md → "Rider matching"). New semantics: it no longer
    // raises on "no rider available" — it just returns the order unchanged
    // — and it no longer checks the matched rider out (they stay on-site,
    // able to reject from the rider app). The matchError branch below now
    // only fires on a real failure (network / RLS), not on an empty node.
    const { data: matchData, error: matchError } = await supabase.rpc('match_rider_to_order', {
      p_order_id: order.id,
    });
    if (matchError) {
      console.warn('[confirm-price] match_rider_to_order failed (non-fatal):', matchError.message);
    } else {
      const matched = Array.isArray(matchData) ? matchData[0] : matchData;
      if (matched?.id) order = matched;
    }

    router.replace({
      pathname: '/(main)/track-order',
      params: { orderId: order.id },
    });
    reset();
  }

  return (
    <View style={styles.wrap}>
      <Stack.Screen options={{ title: 'Confirm' }} />
      <ScrollView style={styles.sheet} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Row k="Pickup" v={draft.pickupLabel || draft.nodeName || '—'} />
          {draft.senderName ? (
            <Row
              k="Pickup contact"
              v={draft.senderPhone ? `${draft.senderName} · ${draft.senderPhone}` : draft.senderName}
            />
          ) : null}
          <Row k="Dropoff" v={draft.dropoffAddress || '—'} />
          <Row k="Delivery" v={DELIVERY_LABELS[draft.deliveryOption] || 'Instant'} />
          <Row k="Package" v={draft.packageType || '—'} />
          <Row k="Weight" v={draft.packageWeightKg ? `${draft.packageWeightKg} kg` : '—'} />
          <Row k="Receiver" v={draft.receiverPhone || '—'} />
        </View>
        <Text style={styles.price}>{naira(draft.quoteKobo)}</Text>
        {draft.deliveryOption === 'SCHEDULED' && draft.scheduledQuote ? (
          <>
            <Text style={styles.arrival}>
              Latest arrival in {formatRbtDuration(draft.scheduledQuote.rbt_mins)}
              {' '}(by {formatLagosClockTime(draft.scheduledQuote.latest_arrival_at)})
            </Text>
            <Text style={styles.note}>
              This is the price for the promised window, frozen from your quote — it won't
              change even if the rider finishes early. A rider will be matched automatically
              if one's currently checked in at the pickup node.
            </Text>
          </>
        ) : promiseTextFor(draft.deliveryOption) ? (
          <>
            <Text style={styles.arrival}>{promiseTextFor(draft.deliveryOption)}</Text>
            <Text style={styles.note}>
              Price is re-checked when you confirm, in case it's changed. A rider will be matched
              automatically if one's currently checked in at the pickup node.
            </Text>
          </>
        ) : (
          <Text style={styles.note}>
            Price is re-checked when you confirm, in case it's changed. A rider will be matched
            automatically if one's currently checked in at the pickup node.
          </Text>
        )}
        <Pressable style={styles.agreeRow} onPress={() => setPolicyChecked((v) => !v)}>
          <View style={[styles.checkbox, policyChecked && styles.checkboxOn]}>
            {policyChecked ? <View style={styles.checkboxDot} /> : null}
          </View>
          <Text style={styles.agreeText}>{POLICY_CHECKBOX_TEXT}</Text>
        </Pressable>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {manualQuoteBlocked && draft.nodeId ? (
          <Pressable
            style={styles.contactAgentLink}
            hitSlop={8}
            onPress={() =>
              router.push({
                pathname: '/(main)/contact-agent',
                params: { nodeId: draft.nodeId, nodeName: draft.nodeName },
              })
            }
          >
            <Text style={styles.contactAgentLinkText}>
              Contact {draft.nodeName || 'the node agent'} to arrange this delivery →
            </Text>
          </Pressable>
        ) : null}
        <Button
          label="Confirm and create order"
          variant="accent"
          disabled={!policyChecked}
          loading={creating}
          onPress={handleConfirm}
        />
        <View style={{ height: 12 }} />
        <Button label="Cancel" variant="ghost" disabled={creating} onPress={() => router.back()} />
      </ScrollView>
    </View>
  );
}

function friendlyError(error) {
  const msg = error?.message ?? '';
  if (OVER_WEIGHT_ERROR_RE.test(msg)) {
    return 'This package is too heavy or bulky for automated pricing.';
  }
  if (/pickup node is not a valid active|pickup node not found or has no coordinates/i.test(msg)) {
    return 'That pickup point is no longer valid. Go back and pick again.';
  }
  if (/price must be greater than zero/i.test(msg)) {
    return 'Something went wrong with the price estimate. Go back to Dropoff and try again.';
  }
  if (/package_weight_kg must be greater than zero/i.test(msg)) {
    return 'Enter a valid package weight. Go back to Dropoff and try again.';
  }
  if (/duration_seconds must be zero or greater/i.test(msg)) {
    return 'Could not get a price. Try again.';
  }
  if (/package_type must be wet/i.test(msg)) {
    // portal error text is "package_type must be wet, dry or fragile"
    return 'Choose a package type. Go back to Dropoff and try again.';
  }
  if (/pricing_config is not set up/i.test(msg)) {
    return 'Pricing isn’t configured yet. Try again shortly.';
  }
  if (/no client record exists.*no phone was provided/i.test(msg)) {
    return 'Your account needs a verified phone on file. Try signing out and back in.';
  }
  if (/no authenticated client session/i.test(msg)) {
    return 'Your session expired. Sign in again.';
  }
  if (/price.*(match|mismatch)/i.test(msg)) {
    return 'The price changed. Go back to Dropoff to get a fresh quote.';
  }
  return msg || 'Could not create the order. Try again.';
}

function Row({ k, v }) {
  return (
    <View style={styles.row}>
      <Text style={styles.k}>{k}</Text>
      <Text style={styles.v}>{v}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.canvas },
  sheet: { flex: 1 },
  scroll: { padding: 24, paddingBottom: 48 },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 24,
  },
  row: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  k: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  v: { color: colors.charcoal, fontSize: 16, marginTop: 4 },
  price: { color: colors.charcoal, fontSize: 40, fontWeight: '700' },
  arrival: { color: colors.green, fontSize: 15, fontWeight: '600', marginTop: 6 },
  note: { color: colors.muted, marginTop: 8, marginBottom: 16, lineHeight: 20 },
  error: { color: colors.orange, marginBottom: 12, fontSize: 14 },
  contactAgentLink: { marginTop: -4, marginBottom: 16 },
  contactAgentLinkText: { color: colors.blue, fontSize: 14, fontWeight: '700' },
  agreeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 16 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkboxOn: { backgroundColor: colors.green },
  checkboxDot: { width: 10, height: 10, borderRadius: 2, backgroundColor: colors.white },
  agreeText: { color: colors.charcoal, fontSize: 13, lineHeight: 18, flex: 1 },
});
