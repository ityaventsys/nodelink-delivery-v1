import { createContext, useContext, useMemo, useState } from 'react';

const OrderDraftContext = createContext(null);

const empty = {
  pickupLabel: '',
  pickupLat: null,
  pickupLng: null,
  nodeId: null,
  nodeName: '',
  dropoffAddress: '',
  dropoffCity: '',
  dropoffLat: null,
  dropoffLng: null,
  dropoffZone: null, // e.g. "Mpape, Abuja" — best-effort, from /reverse-geocode
  receiverPhone: '',
  packageType: '',
  packageWeightKg: '',
  packageDescription: '',
  quoteKobo: null,
  deliveryOption: 'INSTANT', // 'INSTANT' | 'SCHEDULED' | 'SAME_DAY' | 'STANDARD'
  // Frozen snapshot from quote_scheduled_price() — only set/used when
  // deliveryOption === 'SCHEDULED'. Passed back verbatim into create_order()
  // on confirm, never recomputed (see confirm-price.js).
  scheduledQuote: null, // { route_mins, band, rbt_mins, price_kobo, latest_arrival_at }
};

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
