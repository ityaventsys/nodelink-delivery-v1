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
  receiverPhone: '',
  packageType: '',
  packageWeightKg: '',
  packageDescription: '',
  quoteKobo: null,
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
