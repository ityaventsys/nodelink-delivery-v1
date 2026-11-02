import { createContext, useContext, useMemo, useState } from 'react';

const OrderDraftContext = createContext(null);

const empty = {
  // 'send' (default) — customer is shipping something out.
  // 'receive' — customer is having something delivered to them; drives
  // dropoff.js's pre-fill (own saved address/phone as dropoff/receiver) and
  // send-elsewhere.js's copy. Set by Home when starting either flow — every
  // other screen just reads it, never sets it. Doesn't change anything sent
  // to create_order() — same order shape either way, see send-elsewhere.js.
  orderMode: 'send',
  pickupLabel: '',
  pickupLat: null,
  pickupLng: null,
  nodeId: null,
  nodeName: '',
  // The node's own coordinates. Prices are measured pickupLat/Lng → drop-off
  // (portal 0110); these are only the route's start when there is no pickup
  // position.
  nodeLat: null,
  nodeLng: null,
  // Third-party pickup only (portal migration 0051 — search-by-state pickup,
  // not GPS) — who the rider should ask for at the node. Stay empty on the
  // normal self-pickup flow, so create_order's p_sender_name/p_sender_phone
  // are omitted and the customer is treated as the pickup contact, unchanged.
  senderName: '',
  senderPhone: '',
  dropoffAddress: '',
  dropoffCity: '',
  dropoffLat: null,
  dropoffLng: null,
  dropoffZone: null, // e.g. "Mpape, Abuja" — best-effort, from /reverse-geocode
  // The picked place was a whole area ("Maitama", "Wuse Zone 5"), not a street
  // or landmark. Then dropoffDetail (street / house number / landmark, typed by
  // the customer) is required, and dropoffLabel() folds it into the address the
  // rider sees. See lib/addressSpecificity.js.
  dropoffAreaOnly: false,
  dropoffDetail: '',
  receiverPhone: '',
  packageType: '',
  packageWeightKg: '',
  packageDescription: '',
  // Customer's self-declared package value (naira, plain text like
  // packageWeightKg) — NodeLink policy requires declaring anything over
  // ₦50,000. Not sent to create_order() yet: no portal column/param exists
  // for it (see supabase/PORTAL_REQUEST_declared_value_and_git_cover.md) —
  // collected here so the UI/policy exists, persisted once the portal adds
  // one. See dropoff.js for the >₦50k trigger and >₦100k GIT-cover modal.
  declaredValueNaira: '',
  // Package size in cm (plain text like packageWeightKg) — asked for Standard
  // only, and required for interstate Standard (lib/interstate.js).
  packageLengthCm: '',
  packageWidthCm: '',
  packageHeightCm: '',
  // Standard only, optional (portal 0177): the item photo for the host / van
  // driver. Local file URI; the upload's path and time once uploaded.
  bookingPhotoUri: null,
  bookingPhotoPath: null,
  bookingPhotoUploadedAt: null,
  // Interstate Standard only: true = "Host collects from me" (the host's
  // driver picks up at pickupLat/Lng), false = the customer drops it at the
  // origin host. interstateQuote is the quote_standard_interstate() row.
  firstMile: false,
  interstateQuote: null,
  quoteKobo: null,
  deliveryOption: 'INSTANT', // 'INSTANT' | 'SCHEDULED' | 'SAME_DAY' | 'STANDARD'
  vehicleType: 'BIKE', // 'BIKE' | 'NODESEND'
  // Frozen snapshot from quote_scheduled_price() — only set/used when
  // deliveryOption === 'SCHEDULED'. Passed back verbatim into create_order()
  // on confirm, never recomputed (see confirm-price.js).
  scheduledQuote: null, // { route_mins, band, rbt_mins, price_kobo, latest_arrival_at }
  // Route rules (portal migration 0084) — set by Dropoff once node + dropoff
  // point are known. routeDurationSeconds is the Directions drive time (null
  // if the lookup failed — the server then estimates from straight-line
  // distance); it's reused for every quote and sent to create_order() as
  // p_route_mins so the server judges the same number the customer saw.
  // routeOptions is quote_delivery_options() keyed by delivery_option:
  // { available, reason, required_vehicle_type, long_haul, route_mins,
  //   interstate, dropoff_state, ... }.
  routeDurationSeconds: null,
  // Same lookup's road distance and time in current traffic (portal 0092) —
  // null when unknown; the server then prices on the straight line × 1.3.
  routeDistanceMeters: null,
  routeTrafficSeconds: null,
  // quote_price_details() row behind an Instant quoteKobo (distance_basis,
  // minimum_fare_applied, …) — null for the other delivery options.
  quoteDetails: null,
  routeOptions: null,
  // "Send again" on a returned order (portal 0094): the returned order's id.
  // confirm-price.js links the new order to it after create_order().
  reorderOfOrderId: null,
};

/** Address string sent to create_order() and shown to the customer: the
 * customer's street/landmark detail (if any) in front of the picked place. */
export function dropoffLabel(draft) {
  const detail = (draft.dropoffDetail || '').trim();
  return detail ? `${detail}, ${draft.dropoffAddress}` : draft.dropoffAddress;
}

export function OrderDraftProvider({ children }) {
  const [draft, setDraft] = useState(empty);

  const value = useMemo(
    () => ({
      draft,
      patch: (partial) => setDraft((d) => ({ ...d, ...partial })),
      reset: () => setDraft(empty),
    }),
    [draft]
  );

  return <OrderDraftContext.Provider value={value}>{children}</OrderDraftContext.Provider>;
}

export function useOrderDraft() {
  const ctx = useContext(OrderDraftContext);
  if (!ctx) throw new Error('useOrderDraft must be used inside OrderDraftProvider');
  return ctx;
}
