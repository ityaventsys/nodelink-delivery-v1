import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator, Modal, Image } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { looksLikePhoneNumber } from '@nodelink/shared';
import { colors, radius, elevation, typography } from '../../lib/theme';
import Field from '../../components/Field';
import Button from '../../components/Button';
import KeyboardAvoider from '../../components/KeyboardAvoider';
import StatusPill from '../../components/StatusPill';
import DeliveryOptionSheet from '../../components/DeliveryOptionSheet';
import { useOrderDraft } from '../../lib/orderDraft';
import { dropoffLabelFor, isAreaLevelPlace, isDropoffDetailValid } from '../../lib/addressSpecificity';
import { supabase } from '../../lib/supabaseClient';
import { autocompletePlaces, getPlaceDetails, newSessionToken, reverseGeocodeZone } from '../../lib/placesProxy';
import {
  lookupQuoteRoute,
  instantQuoteArgs,
  distanceQuoteArgs,
  pickupPositionArgs,
  quoteRouteOrigin,
} from '../../lib/routeDuration';
import { useToast } from '../../lib/toast';
import { BookingPhotoError, chooseBookingPhoto } from '../../lib/bookingPhoto';
import {
  DELIVERY_OPTIONS,
  CARGO_WEIGHT_THRESHOLD_KG,
  formatRbtDuration,
  formatLagosClockTime,
  promiseTextFor,
} from '../../lib/deliveryOptions';
import {
  DECLARED_VALUE_THRESHOLD_NAIRA,
  GIT_COVER_THRESHOLD_NAIRA,
  LIABILITY_CAP_FLOOR_NAIRA,
  LIABILITY_CAP_FEE_MULTIPLIER,
  formatNaira,
  liabilityCapNaira,
} from '../../lib/packageValue';
import {
  canUseFirstMile,
  destinationHostText,
  dimsArgs,
  dropByAt,
  fetchInterstateQuote,
  formatLagosDayTime,
  friendlyInterstateError,
} from '../../lib/interstate';

const DEBOUNCE_MS = 350;
const QUOTE_DEBOUNCE_MS = 400;

const PACKAGE_TYPES = [
  { value: 'dry', label: 'Dry Goods', tag: 'General', icon: 'document-text-outline', desc: 'Suitable for documents, electronics, clothes & general boxed goods.' },
  { value: 'wet', label: 'Wet / Food', tag: 'Perishable', icon: 'water-outline', desc: 'Suitable for food deliveries, groceries, beverages & perishables.' },
  { value: 'fragile', label: 'Fragile', tag: 'Breakable', icon: 'wine-outline', desc: 'Extra care for glassware, ceramics, artwork & delicate items.' },
];

function naira(kobo) {
  if (kobo == null) return null;
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

// Every quote/create RPC now rejects a chargeable weight over 25kg (2026-09-13
// spec §4) — this app doesn't collect dimensions, so the entered weight IS
// the chargeable weight, and the field's own onBlur redirects to /cargo
// before this can ever fire in practice. Kept as defense-in-depth (a race,
// or dimensions support added later) rather than trusted as the only guard.
function cargoCapMessage(msg) {
  if (/over 25\s*kg|not eligible for automated retail pricing|chargeable_kg over/i.test(msg)) {
    return 'This package is too heavy or bulky for automated pricing — contact your service node to arrange it.';
  }
  return null;
}

function friendlyQuoteError(error) {
  const msg = error?.message ?? '';
  const capMsg = cargoCapMessage(msg);
  if (capMsg) return capMsg;
  if (/pickup node not found or has no coordinates/i.test(msg)) {
    return 'That pickup point is no longer valid. Go back and pick again.';
  }
  if (/package_weight_kg must be greater than zero/i.test(msg)) {
    return 'Enter a valid package weight.';
  }
  if (/duration_seconds must be zero or greater/i.test(msg)) {
    return 'Could not estimate price. Try again.';
  }
  if (/pricing_config is not set up/i.test(msg)) {
    return 'Pricing isn’t configured yet. Try again shortly.';
  }
  return msg || 'Could not get a price. Try again.';
}

function friendlyScheduledQuoteError(error, sameDayAvailable) {
  const msg = error?.message ?? '';
  const capMsg = cargoCapMessage(msg);
  if (capMsg) return capMsg;
  // quote_scheduled_price() rejects routes over 120 minutes — exact wording
  // isn't pinned down (portal spec just says "raises an error"), so match
  // loosely and fall back to the raw message otherwise. Only suggest
  // Same-day when quote_delivery_options() says this route can have it
  // (portal 0084: a long trip, or one ending after the working day, can't).
  if (/120|up to 2h|too long|too far|exceeds|not available for this (trip|route)/i.test(msg)) {
    return sameDayAvailable
      ? 'Scheduled isn’t available for this trip — it’s too far by road. Try Same-day delivery instead.'
      : 'Scheduled isn’t available for this trip — it’s too far by road. Try Instant delivery instead.';
  }
  if (/pricing_config is not set up/i.test(msg)) {
    return 'Pricing isn’t configured yet. Try again shortly.';
  }
  return msg ? `${msg} Try Instant delivery instead.` : 'Could not get a Scheduled price. Try Instant delivery instead.';
}

// quote_same_day_price()'s and quote_standard_price()'s error surface —
// both have the same shape.
function friendlyFlatRateQuoteError(error) {
  const msg = error?.message ?? '';
  const capMsg = cargoCapMessage(msg);
  if (capMsg) return capMsg;
  if (/package_weight_kg must be greater than zero/i.test(msg)) {
    return 'Enter a valid package weight.';
  }
  if (/pricing_config is not set up/i.test(msg)) {
    return 'Pricing isn’t configured yet. Try again shortly.';
  }
  return msg || 'Could not get a price. Try again.';
}

// Portal 0179: every NodeSend quote refuses until NodeSend prices are set
// (it used to come back at the bike price). Bike is unaffected.
const NODESEND_UNPRICED_MESSAGE = 'NodeSend prices aren’t set yet, so NodeSend can’t be booked for now.';
const isNodeSendUnpriced = (error) => error?.hint === 'nodesend_prices_not_set';

const STANDARD_NOT_BOOKABLE_MESSAGE =
  'Long-distance Standard delivery can’t be booked in the app yet. Choose another speed.';

export default function DropoffScreen() {
  const scrollRef = useRef(null);
  const router = useRouter();
  const { showToast } = useToast();
  const { draft, patch } = useOrderDraft();
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);
  const [resolvingDetails, setResolvingDetails] = useState(false);
  const [placesError, setPlacesError] = useState(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState(null);
  const [nodeSendUnpriced, setNodeSendUnpriced] = useState(false);
  // quote_delivery_options() in flight — quotes wait for it, since it can
  // force NodeSend or rule the chosen option out for this route.
  const [checkingRoute, setCheckingRoute] = useState(false);
  const [optionSheetOpen, setOptionSheetOpen] = useState(false);
  const [showDescription, setShowDescription] = useState(!!draft.packageDescription);
  const [declaringValue, setDeclaringValue] = useState(!!draft.declaredValueNaira);
  const [gitModalVisible, setGitModalVisible] = useState(false);
  const [cargoModalVisible, setCargoModalVisible] = useState(false);
  const [underNodeSendModalVisible, setUnderNodeSendModalVisible] = useState(false);
  const sessionTokenRef = useRef(newSessionToken());
  const debounceRef = useRef(null);
  const quoteDebounceRef = useRef(null);
  // True while vehicleType is NODESEND only because the route forced it, so
  // it can go back to Bike if the customer picks a shorter dropoff.
  const vehicleForcedRef = useRef(false);

  const hasDropoffPoint = draft.dropoffLat != null && draft.dropoffLng != null;
  const weightNum = parseFloat(draft.packageWeightKg);
  const hasValidWeight = Number.isFinite(weightNum) && weightNum > 0;
  const declaredValueNum = parseFloat(draft.declaredValueNaira);
  const hasValidDeclaredValue = Number.isFinite(declaredValueNum) && declaredValueNum > 0;
  const isBike = (draft.vehicleType || 'BIKE') === 'BIKE';
  const isNodeSend = draft.vehicleType === 'NODESEND';
  // Portal 0084: this option on this route is long distance — NodeSend only,
  // whatever the weight. null row = route not checked yet (or the check failed;
  // the server still enforces it on create_order).
  const routeRow = draft.routeOptions?.[draft.deliveryOption] ?? null;
  // Portal 0157: Standard is NodeSend-only on every route, so don't wait for
  // the route check to say so.
  const isStandard = draft.deliveryOption === 'STANDARD';
  const nodeSendRequired = isStandard || routeRow?.required_vehicle_type === 'NODESEND';
  // Portal 0158: Standard to another state can't be booked with create_order
  // — it has its own quote and booking (lib/interstate.js, confirm-interstate.js).
  const standardInterstate = isStandard && !!routeRow?.interstate;
  // Portal 0177: Standard is booked on weight alone (plus an optional
  // photo); the host or the van driver re-weighs it.
  const firstMileAllowed = canUseFirstMile(draft);
  // Portal 0164: the quote says when the host can't collect from this address
  // (outside the origin state, or a drive over 120 minutes) — hide the option then.
  const firstMileBlockedReason = draft.interstateQuote?.first_mile_unavailable_reason || null;
  // Strictly over, not >= — the backend cap is genuinely ">25kg" (25.0kg
  // exactly still prices fine per its worked fixtures, confirmed against the
  // 2026-09-13 doc §4). For BIKE, anything over 25kg requires switching to
  // NODESEND (Van/Truck) or reducing weight. NODESEND is strictly for packages > 25kg.
  const overBikeLimit = hasValidWeight && isBike && weightNum > CARGO_WEIGHT_THRESHOLD_KG;
  const underNodeSendLimit =
    hasValidWeight && isNodeSend && !nodeSendRequired && weightNum <= CARGO_WEIGHT_THRESHOLD_KG;

  // Discrete, on-blur trigger (not on every keystroke) — opens the
  // switch modal in place rather than navigating away, so typing an incompatible
  // weight doesn't yank the customer off Dropoff; they can switch fleet or just
  // fix the number. Mirrors handleDeclaredValueBlur's GIT-modal pattern below.
  function handleWeightBlur() {
    if (overBikeLimit) {
      setCargoModalVisible(true);
    } else if (underNodeSendLimit) {
      setUnderNodeSendModalVisible(true);
    }
  }

  // Same on-blur pattern as weight — shows the GIT-cover explainer the
  // moment a declared value crosses GIT_COVER_THRESHOLD_NAIRA, not on every
  // keystroke. See lib/packageValue.js for the policy this implements and
  // why nothing here is sent to create_order() yet.
  function handleDeclaredValueBlur() {
    if (hasValidDeclaredValue && declaredValueNum > GIT_COVER_THRESHOLD_NAIRA) {
      setGitModalVisible(true);
    }
  }

  const applyDropoffPoint = (lat, lng, label, city, areaOnly = false) => {
    patch({
      dropoffAddress: label,
      dropoffCity: city ?? '',
      dropoffLat: lat,
      dropoffLng: lng,
      dropoffAreaOnly: areaOnly,
      dropoffDetail: '',
      dropoffZone: null,
      quoteKobo: null,
      quoteDetails: null,
      scheduledQuote: null,
      routeDurationSeconds: null,
      routeDistanceMeters: null,
      routeTrafficSeconds: null,
      routeOptions: null,
    });
  };

  // "Receive a package" pre-fill (Home → send-elsewhere → here): the
  // customer is the receiver, so default dropoff to their own saved
  // business address and receiverPhone to their own phone — same
  // clients.address*/phone columns pickup.js/confirm-price.js already read,
  // just applied to the opposite field here. Still fully editable (e.g.
  // deliver to the office instead), and only fires once, and only into
  // still-empty fields, so it never clobbers a resumed draft or a value the
  // customer already typed while this was in flight.
  const receivePrefillRef = useRef(false);
  const [addressWasPrefilled, setAddressWasPrefilled] = useState(false);
  useEffect(() => {
    if (draft.orderMode !== 'receive' || receivePrefillRef.current) return;
    receivePrefillRef.current = true;

    supabase.auth.getUser().then(async ({ data }) => {
      const user = data?.user;
      if (!user?.id) return;
      const { data: client } = await supabase
        .from('clients')
        .select('address, address_lat, address_lng, phone')
        .eq('id', user.id)
        .single();
      if (!client) return;

      if (!hasDropoffPoint && client.address_lat != null && client.address_lng != null) {
        setQuery(client.address || '');
        applyDropoffPoint(client.address_lat, client.address_lng, client.address || '');
        setAddressWasPrefilled(true);
      }
      if (!draft.receiverPhone && client.phone) {
        patch({ receiverPhone: client.phone });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.orderMode]);

  // Best-effort dropoff_zone lookup (create_order()'s optional p_dropoff_zone)
  // — fires as soon as a dropoff point is set, same moment as the duration
  // call below. Independent of weight/quote readiness: it's just metadata,
  // never blocks pricing or order creation (see portal spec §3).
  useEffect(() => {
    if (!hasDropoffPoint) return;
    let cancelled = false;
    reverseGeocodeZone(draft.dropoffLat, draft.dropoffLng).then(({ zone }) => {
      if (!cancelled) patch({ dropoffZone: zone });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.dropoffLat, draft.dropoffLng, hasDropoffPoint]);

  // Route rules (portal migration 0084): once node + dropoff are known, get the
  // drive time once and ask the server which options this route allows. Re-run
  // on every mount too (not cached in the draft), since Same-day's answer
  // depends on the time of day.
  useEffect(() => {
    if (!draft.nodeId || !hasDropoffPoint) {
      setCheckingRoute(false);
      return;
    }
    let cancelled = false;
    setCheckingRoute(true);
    (async () => {
      // One lookup, pickup position → drop-off (what the price is measured
      // on, portal 0092 and 0110), reused for the route rules, every quote
      // and create_order.
      const origin = quoteRouteOrigin(draft);
      const route = await lookupQuoteRoute(origin.lat, origin.lng, draft.dropoffLat, draft.dropoffLng);
      const durationSeconds = route.durationSeconds;
      const routePatch = {
        routeDurationSeconds: durationSeconds,
        routeDistanceMeters: route.distanceMeters,
        routeTrafficSeconds: route.trafficSeconds,
      };
      const { data, error } = await supabase.rpc('quote_delivery_options', {
        p_pickup_node_id: draft.nodeId,
        ...pickupPositionArgs(draft),
        p_dropoff_lat: draft.dropoffLat,
        p_dropoff_lng: draft.dropoffLng,
        p_duration_seconds: durationSeconds,
      });
      if (cancelled) return;
      setCheckingRoute(false);
      if (error) {
        // Not fatal: quotes and create_order still apply the same rules
        // server-side, so the customer sees the reason there instead.
        console.warn('[dropoff] quote_delivery_options failed:', error.message);
        patch({ ...routePatch, routeOptions: null });
        return;
      }
      const byOption = {};
      for (const row of data ?? []) byOption[row.delivery_option] = row;
      patch({ ...routePatch, routeOptions: byOption });
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.nodeId, draft.pickupLat, draft.pickupLng, draft.dropoffLat, draft.dropoffLng, hasDropoffPoint]);

  // Standard, and a long trip on Instant, are NodeSend-only — switch the fleet
  // for the customer, and switch it back if a later dropoff/option no longer
  // needs it. (No dropoff yet = no route check to wait for.)
  useEffect(() => {
    if (nodeSendRequired && !isNodeSend) {
      vehicleForcedRef.current = true;
      patch({ vehicleType: 'NODESEND' });
    } else if (!nodeSendRequired && vehicleForcedRef.current && (draft.routeOptions || !hasDropoffPoint)) {
      vehicleForcedRef.current = false;
      if (isNodeSend && !(hasValidWeight && weightNum > CARGO_WEIGHT_THRESHOLD_KG)) {
        patch({ vehicleType: 'BIKE' });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeSendRequired, isNodeSend, draft.routeOptions, hasDropoffPoint]);

  // Re-quotes whenever the inputs the active delivery option's quote RPC
  // depends on change — dropoff point, weight, pickup node, or the option
  // itself. All are charged on the route Dropoff looked up once: Instant on
  // distance and time, Scheduled on drive time, and Scheduled/Same-day/
  // Standard on distance past the included km (portal 0104).
  useEffect(() => {
    if (quoteDebounceRef.current) clearTimeout(quoteDebounceRef.current);
    setQuoteError(null);
    setNodeSendUnpriced(false);

    // overCargoLimit: don't even attempt a quote that the server will
    // reject — handleWeightBlur() is the actual redirect, this just avoids
    // a wasted call (and a confusing error flash) in between typing and blur.
    //
    // checkingRoute / nodeSendRequired-but-still-Bike: wait for the route
    // check and the forced fleet switch above, or the quote would be for the
    // wrong vehicle (quote_price now errors for a Bike on a long trip, and
    // create_order refuses Standard on a Bike).
    if (
      !draft.nodeId ||
      !hasDropoffPoint ||
      !hasValidWeight ||
      overBikeLimit ||
      checkingRoute ||
      (nodeSendRequired && !isNodeSend)
    ) {
      patch({ quoteKobo: null, quoteDetails: null, scheduledQuote: null, interstateQuote: null });
      return;
    }

    // The route rules the chosen option out (too far, past the working day,
    // long-distance pricing not set up) — show the server's own reason.
    if (routeRow && !routeRow.available) {
      setQuoteError(routeRow.reason || 'This delivery speed isn’t available for this trip. Choose another.');
      patch({ quoteKobo: null, quoteDetails: null, scheduledQuote: null, interstateQuote: null });
      return;
    }

    // Long-distance Standard inside a state is priced by quote_long_haul_price
    // (portal 0084 §2), which isn't in the app yet — quote_standard_price
    // would give a price create_order then refuses.
    if (isStandard && !standardInterstate && routeRow?.long_haul) {
      setQuoteError(STANDARD_NOT_BOOKABLE_MESSAGE);
      patch({ quoteKobo: null, quoteDetails: null, scheduledQuote: null, interstateQuote: null });
      return;
    }

    quoteDebounceRef.current = setTimeout(async () => {
      setQuoting(true);

      if (standardInterstate) {
        const { quote, error } = await fetchInterstateQuote(draft);
        setQuoting(false);
        if (error) {
          setQuoteError(friendlyInterstateError(error));
          patch({ quoteKobo: null, quoteDetails: null, scheduledQuote: null, interstateQuote: null });
          return;
        }
        // First mile was on but the host can't collect from here any more:
        // switch it off, which quotes again for dropping at the host.
        if (draft.firstMile && quote.first_mile_unavailable_reason) {
          patch({ firstMile: false, quoteKobo: null, interstateQuote: quote });
          return;
        }
        patch({ quoteKobo: quote.price_kobo, quoteDetails: null, scheduledQuote: null, interstateQuote: quote });
        return;
      }

      if (draft.deliveryOption === 'SAME_DAY' || isStandard) {
        const { data, error } = await supabase.rpc(isStandard ? 'quote_standard_price' : 'quote_same_day_price', {
          p_package_weight_kg: weightNum,
          ...(isStandard ? dimsArgs(draft) : { p_length_cm: null, p_width_cm: null, p_height_cm: null }),
          p_vehicle_type: draft.vehicleType || 'BIKE',
          ...distanceQuoteArgs(draft),
        });
        setQuoting(false);

        if (error) {
          if (isNodeSendUnpriced(error)) {
          setNodeSendUnpriced(true);
          setQuoteError(NODESEND_UNPRICED_MESSAGE);
        } else {
          setQuoteError(friendlyFlatRateQuoteError(error));
        }
          patch({ quoteKobo: null, quoteDetails: null, scheduledQuote: null, interstateQuote: null });
          return;
        }
        const quote = Array.isArray(data) ? data[0] : data;
        patch({ quoteKobo: quote?.price_kobo ?? null, quoteDetails: null, scheduledQuote: null, interstateQuote: null });
        return;
      }

      // Same Directions duration the route check used; 0 if it failed
      // (portal-confirmed valid for these two — see lib/routeDuration.js).
      const durationSeconds = draft.routeDurationSeconds ?? 0;

      if (draft.deliveryOption === 'SCHEDULED') {
        const { data, error } = await supabase.rpc('quote_scheduled_price', {
          p_duration_seconds: durationSeconds,
          p_package_weight_kg: weightNum,
          p_length_cm: null,
          p_width_cm: null,
          p_height_cm: null,
          p_vehicle_type: draft.vehicleType || 'BIKE',
          ...distanceQuoteArgs(draft),
        });
        setQuoting(false);

        if (error) {
          if (isNodeSendUnpriced(error)) {
          setNodeSendUnpriced(true);
          setQuoteError(NODESEND_UNPRICED_MESSAGE);
        } else {
          setQuoteError(friendlyScheduledQuoteError(error, draft.routeOptions?.SAME_DAY?.available ?? true));
        }
          patch({ quoteKobo: null, quoteDetails: null, scheduledQuote: null, interstateQuote: null });
          return;
        }
        const quote = Array.isArray(data) ? data[0] : data;
        patch({ quoteKobo: quote?.price_kobo ?? null, quoteDetails: null, scheduledQuote: quote ?? null, interstateQuote: null });
        return;
      }

      // quote_price_details = quote_price plus how the price was measured
      // (portal 0092) — Confirm tells the customer when it's an estimate.
      const { data, error } = await supabase.rpc(
        'quote_price_details',
        instantQuoteArgs(draft, weightNum)
      );
      setQuoting(false);

      const details = Array.isArray(data) ? data[0] : data;
      if (error || details?.price_kobo == null) {
        if (isNodeSendUnpriced(error)) {
          setNodeSendUnpriced(true);
          setQuoteError(NODESEND_UNPRICED_MESSAGE);
        } else {
          setQuoteError(friendlyQuoteError(error ?? { message: '' }));
        }
        patch({ quoteKobo: null, quoteDetails: null, scheduledQuote: null, interstateQuote: null });
        return;
      }
      // Long trips: vehicleType is NODESEND by now, and quote_price prices
      // that at the long-distance rate itself (portal 0084 §2).
      patch({ quoteKobo: details.price_kobo, quoteDetails: details, scheduledQuote: null, interstateQuote: null });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, QUOTE_DEBOUNCE_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    draft.nodeId,
    draft.pickupLat,
    draft.pickupLng,
    draft.dropoffLat,
    draft.dropoffLng,
    draft.dropoffCity,
    draft.deliveryOption,
    draft.vehicleType,
    weightNum,
    draft.firstMile,
    hasDropoffPoint,
    hasValidWeight,
    overBikeLimit,
    checkingRoute,
    draft.routeOptions,
    draft.routeDurationSeconds,
    draft.routeDistanceMeters,
    draft.routeTrafficSeconds,
  ]);

  function handleQueryChange(text) {
    setQuery(text);
    setPlacesError(null);
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (text.trim().length < 3) {
      setSuggestions([]);
      return;
    }

    debounceRef.current = setTimeout(async () => {
      setSearching(true);
      const { suggestions: results, error } = await autocompletePlaces(text, sessionTokenRef.current);
      setSearching(false);
      if (error) {
        setPlacesError(error);
        setSuggestions([]);
        return;
      }
      setSuggestions(results);
    }, DEBOUNCE_MS);
  }

  async function handleSuggestionSelect(suggestion) {
    setSuggestions([]);
    setQuery(suggestion.mainText);
    setResolvingDetails(true);
    setPlacesError(null);

    const { formattedAddress, latitude, longitude, city, hasStreetLevel, error } = await getPlaceDetails(
      suggestion.placeId,
      sessionTokenRef.current
    );
    setResolvingDetails(false);

    if (error || latitude == null || longitude == null) {
      setPlacesError(error || 'Could not get coordinates for that place. Try another result.');
      return;
    }

    applyDropoffPoint(
      latitude,
      longitude,
      dropoffLabelFor(suggestion.mainText, formattedAddress, suggestion.secondaryText),
      city,
      isAreaLevelPlace(suggestion.types, hasStreetLevel)
    );
    sessionTokenRef.current = newSessionToken(); // session ends once details are fetched
  }

  const selectedOption = DELIVERY_OPTIONS.find((o) => o.value === draft.deliveryOption);
  const isReceive = draft.orderMode === 'receive';
  const isReceiverPhoneValid = looksLikePhoneNumber(draft.receiverPhone);
  const isDeclaredValueValid =
    !declaringValue || (hasValidDeclaredValue && declaredValueNum > DECLARED_VALUE_THRESHOLD_NAIRA);

  // Strictly gate navigation to confirm-price: all essential fields must be
  // filled and valid. When invalid, button is disabled.
  const needsDropoffDetail = draft.dropoffAreaOnly && !isDropoffDetailValid(draft.dropoffDetail);
  const canProceed = Boolean(
    draft.nodeId &&
    hasDropoffPoint &&
    !needsDropoffDetail &&
    hasValidWeight &&
    !overBikeLimit &&
    !underNodeSendLimit &&
    draft.packageType &&
    isReceiverPhoneValid &&
    isDeclaredValueValid &&
    draft.quoteKobo &&
    !quoting &&
    !checkingRoute
  );

  async function pickBookingPhoto(camera) {
    try {
      const photo = await chooseBookingPhoto({ camera });
      if (photo) patch({ bookingPhotoUri: photo.uri, bookingPhotoPath: null, bookingPhotoUploadedAt: null });
    } catch (err) {
      showToast(err instanceof BookingPhotoError ? err.message : 'Could not get that photo. Try again.', {
        tone: 'error',
      });
    }
  }

  function validationMessage() {
    if (!draft.nodeId) return 'Choose a pickup point first.';
    if (!hasDropoffPoint) return isReceive ? 'Choose a delivery address first.' : 'Choose a dropoff address first.';
    if (needsDropoffDetail) return 'Add a street, house number or landmark so the courier can find the exact spot.';
    if (!hasValidWeight) return 'Enter the package weight.';
    if (overBikeLimit) return `Packages over ${CARGO_WEIGHT_THRESHOLD_KG}kg must use NodeSend.`;
    if (underNodeSendLimit) return `NodeSend is strictly for cargo over ${CARGO_WEIGHT_THRESHOLD_KG}kg. Switch to Bike delivery.`;
    if (!draft.packageType) return 'Select a package type.';
    if (!isReceiverPhoneValid) {
      return isReceive ? 'Enter your phone number.' : "Enter the receiver's phone number.";
    }
    if (!isDeclaredValueValid) {
      const limit = formatNaira(DECLARED_VALUE_THRESHOLD_NAIRA);
      return `Enter what the package is worth (over ${limit}), or pick "Under ${limit}".`;
    }
    if (!selectedOption?.enabled) return 'This delivery option isn’t available yet — choose another.';
    if (routeRow && !routeRow.available) return routeRow.reason || 'This delivery speed isn’t available for this trip.';
    if (isStandard && !standardInterstate && routeRow?.long_haul) return STANDARD_NOT_BOOKABLE_MESSAGE;
    if (quoting || checkingRoute) return null;
    if (!draft.quoteKobo) return quoteError || 'Could not get a price yet — check the fields above.';
    return null;
  }

  const estimate = useMemo(() => naira(draft.quoteKobo), [draft.quoteKobo]);
  // Only concrete once a quote exists (the weight/dropoff/node gate this
  // screen's quote effect already requires) — falls back to describing the
  // formula in words in the modal below when it doesn't.
  const capNaira = liabilityCapNaira(draft.quoteKobo != null ? draft.quoteKobo / 100 : null);

  return (
    <KeyboardAvoider style={styles.wrap} scrollRef={scrollRef}>
      <Stack.Screen options={{ title: 'Dropoff' }} />
      <ScrollView ref={scrollRef} style={styles.sheet} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.optionHeader}>
          <View style={styles.optionHeaderLeft}>
            <View style={styles.optionBadge}>
              <Ionicons name="flash" size={16} color={colors.green} />
            </View>
            <View>
              <Text style={styles.optionHeaderLabel}>DELIVERY SPEED</Text>
              <Text style={styles.optionHeaderValue}>{selectedOption?.label ?? 'Instant'}</Text>
            </View>
          </View>
          <Pressable style={styles.changePill} onPress={() => setOptionSheetOpen(true)} hitSlop={8}>
            <Text style={styles.changeLink}>Change</Text>
          </Pressable>
        </View>

        <Text style={styles.label}>{isReceive ? 'Delivery address' : 'Dropoff address'}</Text>
        <Text style={styles.hint}>
          {isReceive
            ? addressWasPrefilled
              ? 'Where should the courier bring your package? Pre-filled from your saved address — edit if you want it elsewhere.'
              : 'Where should the courier bring your package?'
            : 'Search for a street, house or landmark — a whole area (like "Maitama") isn’t enough for a courier to find you'}
        </Text>

        <Field
          placeholder="Search for a street, house or landmark"
          value={query}
          onChangeText={handleQueryChange}
          editable={!resolvingDetails}
        />
        {searching ? <ActivityIndicator style={{ marginTop: 8 }} size="small" color={colors.green} /> : null}
        {suggestions.length > 0 ? (
          <View style={styles.stateList}>
            {suggestions.map((s) => (
              <Pressable
                key={s.placeId}
                style={styles.stateRow}
                onPress={() => handleSuggestionSelect(s)}
              >
                <Ionicons name="location-outline" size={18} color={colors.subtle} style={{ marginTop: 2 }} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.stateRowText}>{s.mainText}</Text>
                  {s.secondaryText ? <Text style={styles.suggestionSecondary}>{s.secondaryText}</Text> : null}
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}

        {placesError ? <Text style={styles.error}>{placesError}</Text> : null}
        {resolvingDetails ? (
          <Text style={styles.chosen}>Locating destination…</Text>
        ) : draft.dropoffAddress ? (
          <View style={styles.selectedAddressCard}>
            <Ionicons name="checkmark-circle" size={16} color={colors.green} />
            <Text style={styles.chosenText} numberOfLines={2}>{draft.dropoffAddress}</Text>
          </View>
        ) : null}

        {draft.dropoffAreaOnly && !resolvingDetails ? (
          <View style={styles.areaWarning}>
            <View style={styles.areaWarningHeader}>
              <Ionicons name="warning-outline" size={16} color={colors.orange} />
              <Text style={styles.areaWarningTitle}>That’s a whole area, not an address</Text>
            </View>
            <Text style={styles.areaWarningBody}>
              The courier would only be taken to the middle of the area. Add the street, house number or a
              nearby landmark — or search again and pick a more specific result.
            </Text>
            <Field
              placeholder="e.g. 12 Gana St, opposite Shoprite"
              value={draft.dropoffDetail}
              onChangeText={(text) => patch({ dropoffDetail: text })}
              autoCapitalize="sentences"
            />
          </View>
        ) : null}

        <View style={styles.fleetSummaryCard}>
          <View style={styles.fleetSummaryLeft}>
            <View
              style={[
                styles.fleetSummaryBadge,
                draft.vehicleType === 'NODESEND' ? styles.fleetBadgeBlue : styles.fleetBadgeGreen,
              ]}
            >
              <Ionicons
                name={draft.vehicleType === 'NODESEND' ? 'car' : 'bicycle'}
                size={18}
                color={draft.vehicleType === 'NODESEND' ? colors.blue : colors.green}
              />
            </View>
            <View style={styles.fleetSummaryTextCol}>
              <Text style={styles.fleetSummaryLabel}>SELECTED FLEET</Text>
              <Text style={styles.fleetSummaryValue} numberOfLines={1}>
                {draft.vehicleType === 'NODESEND' ? 'NodeSend' : 'Bike'}
                <Text style={styles.fleetSummaryCap}>
                  {draft.vehicleType === 'NODESEND'
                    ? isStandard
                      ? ' • By van / truck'
                      : nodeSendRequired
                        ? ' • Long distance'
                        : ' • Above 25kg'
                    : ' • Up to 25kg'}
                </Text>
              </Text>
            </View>
          </View>
          <Pressable
            style={styles.changeFleetBtn}
            onPress={() => {
              if (draft.vehicleType === 'NODESEND') {
                if (isStandard) {
                  showToast('Standard delivery is by van / truck only. For a bike, choose Instant, Scheduled or Same-day.', {
                    tone: 'error',
                  });
                  return;
                }
                if (nodeSendRequired) {
                  showToast(
                    `This trip is about ${formatRbtDuration(routeRow.route_mins)} by road — too long for a bike, so it goes by NodeSend.`,
                    { tone: 'error' }
                  );
                  return;
                }
                if (hasValidWeight && weightNum > CARGO_WEIGHT_THRESHOLD_KG) {
                  setCargoModalVisible(true);
                  return;
                }
                vehicleForcedRef.current = false;
                patch({ vehicleType: 'BIKE' });
              } else {
                if (hasValidWeight && weightNum <= CARGO_WEIGHT_THRESHOLD_KG) {
                  setUnderNodeSendModalVisible(true);
                  return;
                }
                patch({ vehicleType: 'NODESEND' });
              }
            }}
            hitSlop={8}
          >
            <Ionicons name="swap-horizontal" size={15} color={colors.blue} />
            <Text style={styles.changeFleetText}>Switch</Text>
          </Pressable>
        </View>

        {nodeSendUnpriced && isNodeSend ? (
          <View style={styles.nodeSendUnpricedBox}>
            <Ionicons name="alert-circle" size={16} color={colors.orange} />
            <Text style={styles.nodeSendUnpricedText}>
              {NODESEND_UNPRICED_MESSAGE}{' '}
              {isStandard
                ? 'Standard goes by van only, so choose Instant, Scheduled or Same-day by Bike.'
                : nodeSendRequired
                  ? 'This trip is too long for a bike. Try again later.'
                  : hasValidWeight && weightNum > CARGO_WEIGHT_THRESHOLD_KG
                    ? `Bike takes up to ${CARGO_WEIGHT_THRESHOLD_KG} kg.`
                    : 'Tap Switch to send it by Bike.'}
            </Text>
          </View>
        ) : null}

        {nodeSendRequired && isNodeSend && !isStandard ? (
          <Text style={styles.hint}>
            Long-distance trip (about {formatRbtDuration(routeRow.route_mins)} by road) — only NodeSend can
            take it, at the long-distance rate.
          </Text>
        ) : null}

        <Text style={[styles.label, styles.sectionSpacing]}>Package details</Text>

        <Field
          label="Weight (kg)"
          placeholder="e.g. 2.5"
          keyboardType="decimal-pad"
          value={draft.packageWeightKg}
          onChangeText={(packageWeightKg) => patch({ packageWeightKg })}
          onBlur={handleWeightBlur}
        />
        {overBikeLimit ? (
          <Text style={styles.error}>
            Packages over {CARGO_WEIGHT_THRESHOLD_KG}kg exceed motorcycle capacity. Please switch fleet to NodeSend above.
          </Text>
        ) : null}
        {underNodeSendLimit ? (
          <Text style={styles.error}>
            NodeSend is strictly for cargo over {CARGO_WEIGHT_THRESHOLD_KG}kg. Please switch fleet to Bike above.
          </Text>
        ) : null}

        {/* Optional item photo, every option since portal 0179 (0177: Standard only). */}
        <>
          <Text style={styles.chipsLabel}>Photo of the item (optional)</Text>
          {draft.bookingPhotoUri ? (
            <View style={styles.bookingPhotoRow}>
              <Image source={{ uri: draft.bookingPhotoUri }} style={styles.bookingPhotoThumb} resizeMode="cover" />
              <View style={{ flex: 1, gap: 6 }}>
                <Pressable onPress={() => pickBookingPhoto(true)} hitSlop={6} style={styles.bookingPhotoAction}>
                  <Ionicons name="camera-reverse-outline" size={15} color={colors.blue} />
                  <Text style={styles.bookingPhotoActionText}>Retake</Text>
                </Pressable>
                <Pressable
                  onPress={() => patch({ bookingPhotoUri: null, bookingPhotoPath: null, bookingPhotoUploadedAt: null })}
                  hitSlop={6}
                  style={styles.bookingPhotoAction}
                >
                  <Ionicons name="trash-outline" size={15} color={colors.orange} />
                  <Text style={[styles.bookingPhotoActionText, { color: colors.orange }]}>Remove</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.valueRow}>
              <Pressable style={styles.valuePill} onPress={() => pickBookingPhoto(true)}>
                <Text style={styles.valuePillText}>Take a photo</Text>
              </Pressable>
              <Pressable style={styles.valuePill} onPress={() => pickBookingPhoto(false)}>
                <Text style={styles.valuePillText}>Choose from gallery</Text>
              </Pressable>
            </View>
          )}
          <Text style={styles.hint}>
            {!isStandard
              ? 'It helps your courier know what to expect.'
              : `${
                  standardInterstate
                    ? 'It helps our host plan space for it. The host weighs the parcel when it arrives. '
                    : 'It helps the van driver come with the right van. The driver weighs the parcel at pickup. '
                }If it's 20% or more over the weight you entered, you pay the difference before it moves.`}
          </Text>
        </>

        {standardInterstate ? (
          <>
            <Text style={[styles.label, styles.sectionSpacing]}>
              Getting it to {draft.interstateQuote?.origin_host_name || 'the NodeLink host'}
            </Text>
            <Text style={styles.hint}>
              {routeRow?.dropoff_state
                ? `This goes to ${routeRow.dropoff_state} by a carrier from our host in your state.`
                : 'This goes to another state by a carrier from our host in your state.'}
            </Text>
            <View style={styles.valueRow}>
              <Pressable
                style={[styles.valuePill, !draft.firstMile && styles.valuePillActive]}
                onPress={() => patch({ firstMile: false })}
              >
                <Text style={[styles.valuePillText, !draft.firstMile && styles.valuePillTextActive]}>
                  I’ll drop it at the host
                </Text>
              </Pressable>
              {!firstMileBlockedReason ? (
                <Pressable
                  style={[
                    styles.valuePill,
                    draft.firstMile && styles.valuePillActive,
                    !firstMileAllowed && styles.valuePillDisabled,
                  ]}
                  onPress={() => {
                    if (!firstMileAllowed) {
                      showToast('Set a pickup location first so the host knows where to collect.', { tone: 'error' });
                      return;
                    }
                    // Another origin host may serve the collection address: Dropoff quotes again.
                    patch({ firstMile: true });
                  }}
                >
                  <Text style={[styles.valuePillText, draft.firstMile && styles.valuePillTextActive]}>
                    Host collects from me
                    {draft.interstateQuote?.first_mile_fee_kobo > 0
                      ? ` for ${naira(draft.interstateQuote.first_mile_fee_kobo)}`
                      : ''}
                  </Text>
                </Pressable>
              ) : null}
            </View>
            {firstMileBlockedReason ? <Text style={styles.hint}>{firstMileBlockedReason}</Text> : null}
          </>
        ) : null}

        <Text style={styles.chipsLabel}>Package type</Text>
        <View style={styles.chipsRow}>
          {PACKAGE_TYPES.map((type) => {
            const active = draft.packageType === type.value;
            return (
              <Pressable
                key={type.value}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => patch({ packageType: type.value })}
              >
                <View style={[styles.chipIconWrap, active && styles.chipIconWrapActive]}>
                  <Ionicons
                    name={type.icon}
                    size={20}
                    color={active ? colors.green : colors.muted}
                  />
                </View>
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {type.label}
                </Text>
                <Text style={[styles.chipTag, active && styles.chipTagActive]}>
                  {type.tag}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {draft.packageType ? (
          <View style={styles.packageHintCard}>
            <Ionicons name="information-circle-outline" size={16} color={colors.green} />
            <Text style={styles.packageHintText}>
              {PACKAGE_TYPES.find((t) => t.value === draft.packageType)?.desc}
            </Text>
          </View>
        ) : null}

        <Text style={[styles.label, styles.sectionSpacing]}>Package value</Text>
        <Text style={styles.hint}>
          NodeLink policy requires declaring the value of any package worth more than{' '}
          {formatNaira(DECLARED_VALUE_THRESHOLD_NAIRA)}.
        </Text>
        <View style={styles.valueRow}>
          <Pressable
            style={[styles.valuePill, !declaringValue && styles.valuePillActive]}
            onPress={() => {
              setDeclaringValue(false);
              patch({ declaredValueNaira: '' });
            }}
          >
            <Text style={[styles.valuePillText, !declaringValue && styles.valuePillTextActive]}>
              Under {formatNaira(DECLARED_VALUE_THRESHOLD_NAIRA)}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.valuePill, declaringValue && styles.valuePillActive]}
            onPress={() => setDeclaringValue(true)}
          >
            <Text style={[styles.valuePillText, declaringValue && styles.valuePillTextActive]}>
              Over {formatNaira(DECLARED_VALUE_THRESHOLD_NAIRA)} (Declare)
            </Text>
          </Pressable>
        </View>

        {declaringValue ? (
          <View style={{ marginTop: 12 }}>
            <Field
              label="Declared value (₦)"
              placeholder="e.g. 75000"
              keyboardType="number-pad"
              value={draft.declaredValueNaira}
              onChangeText={(declaredValueNaira) => patch({ declaredValueNaira })}
              onBlur={handleDeclaredValueBlur}
            />
            {hasValidDeclaredValue && declaredValueNum <= DECLARED_VALUE_THRESHOLD_NAIRA ? (
              <Text style={styles.error}>
                This is for packages worth more than {formatNaira(DECLARED_VALUE_THRESHOLD_NAIRA)} —
                pick "Under" above if that's not this package.
              </Text>
            ) : null}
          </View>
        ) : null}

        {showDescription ? (
          <Field
            label="Description (optional)"
            placeholder="e.g. Small box, handle with care"
            value={draft.packageDescription}
            onChangeText={(packageDescription) => patch({ packageDescription })}
            style={{ marginTop: 10 }}
          />
        ) : (
          <Pressable onPress={() => setShowDescription(true)} style={styles.addNoteBtn}>
            <Ionicons name="add-circle-outline" size={16} color={colors.blue} />
            <Text style={styles.switchLink}>Add a note about the package (optional)</Text>
          </Pressable>
        )}

        <Field
          label={isReceive ? 'Your phone' : 'Receiver phone'}
          placeholder="0802 000 0000"
          keyboardType="phone-pad"
          value={draft.receiverPhone}
          onChangeText={(receiverPhone) => patch({ receiverPhone })}
          style={{ marginTop: 6 }}
        />

        {quoting || (checkingRoute && hasValidWeight) ? (
          <View style={styles.estimateCard}>
            <ActivityIndicator size="small" color={colors.green} />
            <Text style={styles.estimatingText}>
              {checkingRoute ? 'Checking the route…' : 'Calculating price quote…'}
            </Text>
          </View>
        ) : quoteError ? (
          <Text style={styles.error}>{quoteError}</Text>
        ) : estimate ? (
          <View style={styles.estimateCard}>
            <View style={styles.estimateHeader}>
              <Text style={styles.estimateLabel}>
                {selectedOption ? `${selectedOption.label} Delivery` : 'Estimated price'}
              </Text>
              <View style={styles.estimateBadge}>
                <Text style={styles.estimateBadgeText}>ESTIMATE</Text>
              </View>
            </View>
            <Text style={styles.estimateValue}>{estimate}</Text>
            {standardInterstate && draft.interstateQuote ? (
              <>
                <View style={styles.arrivalBox}>
                  <Ionicons name="bus-outline" size={15} color={colors.green} />
                  <Text style={styles.estimateArrival}>
                    {!draft.interstateQuote.next_departure_at
                      ? `${draft.interstateQuote.origin_host_name || 'The host'} will call you with the bus time`
                      : draft.firstMile && draft.interstateQuote.first_mile_due_at
                        ? // Portal 0164: with first mile the bus is the first one after the collection.
                          `Collected by ${formatLagosDayTime(draft.interstateQuote.first_mile_due_at)}; leaves ${formatLagosDayTime(
                            draft.interstateQuote.next_departure_at
                          )}, arrives about ${formatLagosDayTime(draft.interstateQuote.expected_arrival_at)}`
                        : `Expected to leave ${formatLagosDayTime(
                            draft.interstateQuote.next_departure_at
                          )}, arrive about ${formatLagosDayTime(draft.interstateQuote.expected_arrival_at)}`}
                  </Text>
                </View>
                <Text style={styles.estimateNote}>
                  {draft.firstMile
                    ? 'The host’s driver collects it from your pickup point. '
                    : draft.interstateQuote.next_departure_at
                      ? `Drop it at ${draft.interstateQuote.origin_host_name || 'the host'} by ${formatLagosDayTime(
                          dropByAt(draft.interstateQuote)
                        )}. `
                      : `Drop it at ${draft.interstateQuote.origin_host_name || 'the host'}. `}
                  {destinationHostText(draft.interstateQuote)
                    ? `Delivered by ${destinationHostText(draft.interstateQuote)}. `
                    : ''}
                  Price is re-checked upon confirmation.
                </Text>
              </>
            ) : draft.deliveryOption === 'SCHEDULED' && draft.scheduledQuote ? (
              <>
                <View style={styles.arrivalBox}>
                  <Ionicons name="time-outline" size={15} color={colors.green} />
                  <Text style={styles.estimateArrival}>
                    Latest arrival in {formatRbtDuration(draft.scheduledQuote.rbt_mins)}
                    {' '}(by {formatLagosClockTime(draft.scheduledQuote.latest_arrival_at)})
                  </Text>
                </View>
                <Text style={styles.estimateNote}>
                  Price is frozen for the promised window — won't change if the courier finishes early.
                </Text>
              </>
            ) : promiseTextFor(draft.deliveryOption) ? (
              <>
                <View style={styles.arrivalBox}>
                  <Ionicons name="flash-outline" size={15} color={colors.green} />
                  <Text style={styles.estimateArrival}>{promiseTextFor(draft.deliveryOption)}</Text>
                </View>
                <Text style={styles.estimateNote}>
                  Price is re-checked upon confirmation.
                </Text>
              </>
            ) : (
              <Text style={styles.estimateNote}>
                {draft.quoteDetails?.night_surge_kobo > 0
                  ? `Includes a night charge of ${naira(draft.quoteDetails.night_surge_kobo)}. `
                  : ''}
                Price is re-checked upon confirmation.
              </Text>
            )}
          </View>
        ) : null}

        {/* The button is disabled until everything is filled in, and a
            disabled button can't explain itself, so say what's missing. */}
        {!canProceed && !quoting && !checkingRoute && validationMessage() ? (
          <View style={styles.missingBox} accessibilityLiveRegion="polite">
            <Ionicons name="information-circle" size={16} color={colors.orange} />
            <Text style={styles.missingText}>{validationMessage()}</Text>
          </View>
        ) : null}

        <Button
          label="See price and confirm"
          disabled={!canProceed || quoting || checkingRoute}
          onPress={() => {
            if (overBikeLimit) {
              setCargoModalVisible(true);
              return;
            }
            if (underNodeSendLimit) {
              setUnderNodeSendModalVisible(true);
              return;
            }
            const message = validationMessage();
            if (message) {
              showToast(message, { tone: 'error' });
              return;
            }
            router.push(standardInterstate ? '/(main)/confirm-interstate' : '/(main)/confirm-price');
          }}
        />
      </ScrollView>

      <DeliveryOptionSheet
        visible={optionSheetOpen}
        selected={draft.deliveryOption}
        availability={draft.routeOptions}
        onClose={() => setOptionSheetOpen(false)}
        onSelect={(option) => {
          patch({ deliveryOption: option });
          setOptionSheetOpen(false);
        }}
      />

      <Modal
        visible={gitModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setGitModalVisible(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setGitModalVisible(false)}>
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalTopRow}>
              <View style={[styles.modalIconWrap, { backgroundColor: '#EFF6FF' }]}>
                <Ionicons name="shield-checkmark" size={26} color="#2563EB" />
              </View>
              <StatusPill label="POLICY ADVISORY" variant="blue" size="sm" />
            </View>

            <Text style={styles.modalTitle}>Goods-in-Transit Cover</Text>
            <Text style={styles.modalSub}>
              Protecting high-value items during transit across the NodeLink network.
            </Text>

            <View style={styles.modalCallout}>
              <Ionicons name="information-circle" size={18} color="#2563EB" style={{ marginTop: 1 }} />
              <Text style={styles.modalCalloutText}>
                Parcels declared above {formatNaira(GIT_COVER_THRESHOLD_NAIRA)} qualify for optional cover. This feature is coming soon.
              </Text>
            </View>

            <View style={styles.modalCalloutWarning}>
              <Ionicons name="shield-outline" size={18} color="#EA580C" style={{ marginTop: 1 }} />
              <Text style={styles.modalCalloutWarningText}>
                Without optional cover, default liability is capped at {formatNaira(LIABILITY_CAP_FLOOR_NAIRA)} or {LIABILITY_CAP_FEE_MULTIPLIER}× your delivery fee{capNaira != null ? ` (${formatNaira(capNaira)} for this order)` : ''}.
              </Text>
            </View>

            <Button label="I understand" variant="primary" onPress={() => setGitModalVisible(false)} />
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={cargoModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCargoModalVisible(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setCargoModalVisible(false)}>
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalTopRow}>
              <View style={[styles.modalIconWrap, { backgroundColor: '#FFF7ED' }]}>
                <Ionicons name="cube" size={24} color="#EA580C" />
              </View>
              <StatusPill label="LIMIT REACHED" variant="orange" size="sm" />
            </View>

            <Text style={styles.modalTitle}>Package Exceeds Bike Limit</Text>
            <Text style={styles.modalSub}>
              Motorcycle deliveries are restricted to packages up to {CARGO_WEIGHT_THRESHOLD_KG}kg for courier safety.
            </Text>

            <View style={styles.fleetComparisonCard}>
              <View style={styles.fleetCompareItem}>
                <View style={styles.fleetCompareTop}>
                  <View style={styles.fleetBadgeRow}>
                    <Ionicons name="bicycle" size={15} color={colors.muted} />
                    <Text style={styles.fleetCompareName}>Bike Delivery</Text>
                  </View>
                  <Text style={styles.fleetCompareLimitMuted}>Max 25kg</Text>
                </View>
                <Text style={styles.fleetCompareDesc}>Weight limit exceeded for motorcycles</Text>
              </View>

              <View style={styles.fleetCompareDivider} />

              <View style={styles.fleetCompareItem}>
                <View style={styles.fleetCompareTop}>
                  <View style={styles.fleetBadgeRow}>
                    <Ionicons name="car" size={16} color="#16A34A" />
                    <Text style={[styles.fleetCompareName, { color: '#16A34A' }]}>NodeSend</Text>
                  </View>
                  <View style={styles.nodesendPill}>
                    <Text style={styles.nodesendPillText}>Eligible</Text>
                  </View>
                </View>
                <Text style={styles.fleetCompareDescActive}>Heavy cargo with automated pricing</Text>
              </View>
            </View>

            <View style={{ gap: 10, marginTop: 4 }}>
              <Button
                label="Switch to NodeSend"
                variant="primary"
                onPress={() => {
                  patch({ vehicleType: 'NODESEND' });
                  setCargoModalVisible(false);
                }}
              />
              <Button
                label="Adjust weight"
                variant="ghost"
                onPress={() => setCargoModalVisible(false)}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={underNodeSendModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setUnderNodeSendModalVisible(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setUnderNodeSendModalVisible(false)}>
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalTopRow}>
              <View style={[styles.modalIconWrap, { backgroundColor: '#F0FDF4' }]}>
                <Ionicons name="bicycle" size={24} color="#16A34A" />
              </View>
              <StatusPill label="BIKE ELIGIBLE" variant="green" size="sm" />
            </View>

            <Text style={styles.modalTitle}>Package Eligible for Bike</Text>
            <Text style={styles.modalSub}>
              NodeSend is strictly for cargo above {CARGO_WEIGHT_THRESHOLD_KG}kg. Packages up to 25kg must use Bike delivery for fast dispatch and standard rates.
            </Text>

            <View style={styles.fleetComparisonCard}>
              <View style={styles.fleetCompareItem}>
                <View style={styles.fleetCompareTop}>
                  <View style={styles.fleetBadgeRow}>
                    <Ionicons name="car" size={16} color={colors.muted} />
                    <Text style={styles.fleetCompareName}>NodeSend</Text>
                  </View>
                  <Text style={styles.fleetCompareLimitMuted}>Min 25.1kg</Text>
                </View>
                <Text style={styles.fleetCompareDesc}>Strictly reserved for heavy cargo above 25kg</Text>
              </View>

              <View style={styles.fleetCompareDivider} />

              <View style={styles.fleetCompareItem}>
                <View style={styles.fleetCompareTop}>
                  <View style={styles.fleetBadgeRow}>
                    <Ionicons name="bicycle" size={16} color="#16A34A" />
                    <Text style={[styles.fleetCompareName, { color: '#16A34A' }]}>Bike Delivery</Text>
                  </View>
                  <View style={styles.nodesendPill}>
                    <Text style={styles.nodesendPillText}>Recommended</Text>
                  </View>
                </View>
                <Text style={styles.fleetCompareDescActive}>Fast standard motorcycle delivery up to 25kg</Text>
              </View>
            </View>

            <View style={{ gap: 10, marginTop: 4 }}>
              <Button
                label="Switch to Bike"
                variant="primary"
                onPress={() => {
                  patch({ vehicleType: 'BIKE' });
                  setUnderNodeSendModalVisible(false);
                }}
              />
              <Button
                label="Adjust weight"
                variant="ghost"
                onPress={() => setUnderNodeSendModalVisible(false)}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </KeyboardAvoider>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg },
  sheet: { flex: 1 },
  scroll: { padding: 20, paddingBottom: 48, gap: 8 },
  label: { color: colors.charcoal, fontSize: 14, fontWeight: '700' },
  sectionSpacing: { marginTop: 18 },
  hint: { color: colors.muted, fontSize: 13, marginBottom: 8, lineHeight: 18 },
  addNoteBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 6 },
  switchLink: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  stateList: {
    marginTop: 6,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...elevation.md,
  },
  stateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  stateRowText: { color: colors.charcoal, fontSize: 14, fontWeight: '600' },
  suggestionSecondary: { color: colors.muted, fontSize: 12, marginTop: 2 },
  error: { color: colors.orange, fontSize: 13, marginTop: 6, fontWeight: '500' },
  chosen: { color: colors.muted, fontSize: 13, marginTop: 6 },
  selectedAddressCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.softGreen,
    padding: 12,
    borderRadius: radius.md,
    marginTop: 6,
  },
  areaWarning: {
    marginTop: 10,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.softOrange,
    borderWidth: 1,
    borderColor: colors.orange,
    gap: 8,
  },
  areaWarningHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  areaWarningTitle: { color: colors.charcoal, fontSize: 13, fontWeight: '700' },
  areaWarningBody: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  chosenText: { color: colors.green, fontSize: 13, fontWeight: '600', flex: 1 },
  estimateCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 20,
    marginTop: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#0F172A',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  estimateHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  estimateLabel: { color: colors.muted, fontSize: 13, fontWeight: '700' },
  estimateBadge: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#86EFAC',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  estimateBadgeText: {
    color: '#16A34A',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  estimateValue: { color: colors.charcoal, fontSize: 34, fontWeight: '800', marginTop: 4, letterSpacing: -0.5 },
  arrivalBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#86EFAC',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    marginTop: 10,
  },
  estimateArrival: { color: '#16A34A', fontSize: 13, fontWeight: '700' },
  estimateNote: { color: colors.muted, fontSize: 12, marginTop: 8, lineHeight: 17 },
  estimatingText: { color: colors.muted, fontSize: 13, marginTop: 6, textAlign: 'center' },
  chipsLabel: { color: colors.charcoal, fontSize: 13, fontWeight: '700', marginBottom: 8 },
  chipsRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  chip: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.mintLight,
    borderColor: colors.green,
  },
  chipIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  chipIconWrapActive: {
    backgroundColor: colors.surface,
  },
  chipText: { color: colors.charcoal, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  chipTextActive: { color: colors.green },
  chipTag: { color: colors.muted, fontSize: 10, fontWeight: '600', marginTop: 2, textAlign: 'center' },
  chipTagActive: { color: colors.green },
  packageHintCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.mintLight,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.mintBorder,
  },
  packageHintText: {
    color: colors.charcoal,
    fontSize: 12,
    lineHeight: 17,
    flex: 1,
  },
  valueRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  valuePill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  valuePillActive: {
    backgroundColor: colors.mintLight,
    borderColor: colors.green,
  },
  valuePillText: {
    color: colors.charcoal,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  valuePillTextActive: {
    color: colors.green,
    fontWeight: '700',
  },
  valuePillDisabled: { opacity: 0.5 },
  bookingPhotoRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  bookingPhotoThumb: { width: 84, height: 84, borderRadius: radius.md, backgroundColor: '#E2E8F0' },
  bookingPhotoAction: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  bookingPhotoActionText: { color: colors.blue, fontSize: 13, fontWeight: '700' },
  optionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    ...elevation.sm,
  },
  optionHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  optionBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.softGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionHeaderLabel: { color: colors.muted, fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  optionHeaderValue: { color: colors.charcoal, fontSize: 15, fontWeight: '700', marginTop: 1 },
  changePill: {
    backgroundColor: colors.softBlue,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  changeLink: { color: colors.blue, fontSize: 12, fontWeight: '700' },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    alignSelf: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.8)',
    shadowColor: '#0F172A',
    shadowOpacity: 0.16,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  modalTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modalIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    color: colors.charcoal,
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.3,
    marginBottom: 6,
  },
  modalSub: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 14,
    fontWeight: '500',
  },
  modalCallout: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: radius.md,
    padding: 12,
    marginBottom: 12,
  },
  modalCalloutText: {
    color: '#1E40AF',
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
    flex: 1,
  },
  modalCalloutWarning: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: radius.md,
    padding: 12,
    marginBottom: 18,
  },
  modalCalloutWarningText: {
    color: '#9A3412',
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
    flex: 1,
  },
  fleetComparisonCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    marginBottom: 18,
    gap: 4,
  },
  fleetCompareItem: {
    gap: 4,
  },
  fleetCompareTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  fleetBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  fleetCompareName: {
    color: colors.charcoal,
    fontSize: 14,
    fontWeight: '700',
  },
  fleetCompareLimitMuted: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 0,
  },
  nodesendPill: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#86EFAC',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
    flexShrink: 0,
  },
  nodesendPillText: {
    color: '#16A34A',
    fontSize: 11,
    fontWeight: '700',
  },
  fleetCompareDesc: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 16,
  },
  fleetCompareDescActive: {
    color: '#166534',
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  fleetCompareDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 8,
  },
  fleetSummaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    padding: 14,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: 6,
    marginBottom: 4,
    gap: 12,
  },
  fleetSummaryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    flexShrink: 1,
  },
  fleetSummaryBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  fleetBadgeGreen: {
    backgroundColor: '#F0FDF4',
  },
  fleetBadgeBlue: {
    backgroundColor: '#EFF6FF',
  },
  fleetSummaryTextCol: {
    flex: 1,
    flexShrink: 1,
  },
  fleetSummaryLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.muted,
    letterSpacing: 0.5,
  },
  fleetSummaryValue: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.charcoal,
    marginTop: 1,
    flexShrink: 1,
  },
  fleetSummaryCap: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.muted,
  },
  changeFleetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    flexShrink: 0,
  },
  nodeSendUnpricedBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    marginTop: 8,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255, 107, 0, 0.08)',
  },
  nodeSendUnpricedText: { flex: 1, color: colors.charcoal, fontSize: 13, fontWeight: '600', lineHeight: 18 },
  missingBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    marginBottom: 10,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255, 107, 0, 0.08)',
  },
  missingText: {
    flex: 1,
    color: colors.charcoal,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  changeFleetText: {
    color: colors.blue,
    fontSize: 12,
    fontWeight: '700',
  },
});
