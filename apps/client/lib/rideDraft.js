import { createContext, useContext, useMemo, useState, useEffect } from 'react';
import { RIDE_TIERS, RIDE_TIER_CONFIG, RIDE_STATUSES } from '@nodelink/shared';

const RideDraftContext = createContext(null);

const DEFAULT_ABUJA_PICKUP = {
  address: 'Aminu Kano Crescent, Wuse 2, Abuja',
  lat: 9.0765,
  lng: 7.4764,
};

const DEFAULT_ABUJA_DESTINATION = {
  address: 'Transcorp Hilton, Maitama, Abuja',
  lat: 9.0833,
  lng: 7.4983,
};

const INITIAL_DRAFT = {
  activeMode: 'ride', // 'ride' | 'send'
  pickupAddress: DEFAULT_ABUJA_PICKUP.address,
  pickupLat: DEFAULT_ABUJA_PICKUP.lat,
  pickupLng: DEFAULT_ABUJA_PICKUP.lng,
  dropoffAddress: '',
  dropoffLat: null,
  dropoffLng: null,
  selectedTier: RIDE_TIERS.STANDARD,
  paymentMethod: 'cash', // 'cash' | 'card'
  driverNote: '',
  // Active ride state
  activeRideId: null,
  rideStatus: 'idle', // 'idle' | 'searching' | 'driver_assigned' | 'driver_arrived' | 'in_transit' | 'arrived_destination' | 'completed' | 'cancelled'
  driver: null,
  fareKobo: 185000, // ₦1,850
  distanceKm: 4.8,
  durationMins: 12,
  waitSecondsRemaining: 300, // 5 min free waiting
  tripStartTime: null,
  rating: 0,
  tipKobo: 0,
  reviewComment: '',
};

const MOCK_DRIVER = {
  id: 'drv_demo_01',
  name: 'Ibrahim Danladi',
  photo: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80',
  phone: '0803 456 7890',
  rating: 4.92,
  tripsCount: 1420,
  vehicleModel: 'Toyota Corolla (2020)',
  vehicleColor: 'Silver Grey',
  licensePlate: 'RSH-842-AB',
  coords: {
    latitude: 9.0782,
    longitude: 7.4812,
  },
  etaMins: 4,
};

export function RideDraftProvider({ children }) {
  const [draft, setDraft] = useState(INITIAL_DRAFT);

  function setMode(mode) {
    setDraft((prev) => ({ ...prev, activeMode: mode }));
  }

  function patchRide(fields) {
    setDraft((prev) => ({ ...prev, ...fields }));
  }

  function calculateFare(tierId, distanceKm = 4.8) {
    const config = RIDE_TIER_CONFIG[tierId] || RIDE_TIER_CONFIG[RIDE_TIERS.STANDARD];
    const fare = config.baseFareKobo + Math.round(distanceKm * config.perKmKobo);
    return Math.max(fare, config.baseFareKobo);
  }

  function selectTier(tierId) {
    setDraft((prev) => ({
      ...prev,
      selectedTier: tierId,
      fareKobo: calculateFare(tierId, prev.distanceKm),
    }));
  }

  function startRideSearch() {
    const rideId = 'rd_' + Date.now().toString(36);
    setDraft((prev) => ({
      ...prev,
      activeRideId: rideId,
      rideStatus: 'searching',
    }));
  }

  function simulateDriverAccepted() {
    setDraft((prev) => ({
      ...prev,
      rideStatus: 'driver_assigned',
      driver: MOCK_DRIVER,
    }));
  }

  function simulateDriverArrived() {
    setDraft((prev) => ({
      ...prev,
      rideStatus: 'driver_arrived',
      waitSecondsRemaining: 300,
    }));
  }

  function startTrip() {
    setDraft((prev) => ({
      ...prev,
      rideStatus: 'in_transit',
      tripStartTime: Date.now(),
    }));
  }

  function arriveDestination() {
    setDraft((prev) => ({
      ...prev,
      rideStatus: 'arrived_destination',
    }));
  }

  function completeTrip(rating = 5, tipKobo = 0) {
    setDraft((prev) => ({
      ...prev,
      rideStatus: 'completed',
      rating,
      tipKobo,
    }));
  }

  function cancelRide(reason = 'Customer cancelled') {
    setDraft((prev) => ({
      ...prev,
      rideStatus: 'cancelled',
      activeRideId: null,
      driver: null,
    }));
  }

  function resetRide() {
    setDraft((prev) => ({
      ...INITIAL_DRAFT,
      activeMode: prev.activeMode,
      pickupAddress: prev.pickupAddress,
      pickupLat: prev.pickupLat,
      pickupLng: prev.pickupLng,
    }));
  }

  const value = useMemo(
    () => ({
      draft,
      setMode,
      patchRide,
      selectTier,
      calculateFare,
      startRideSearch,
      simulateDriverAccepted,
      simulateDriverArrived,
      startTrip,
      arriveDestination,
      completeTrip,
      cancelRide,
      resetRide,
    }),
    [draft]
  );

  return <RideDraftContext.Provider value={value}>{children}</RideDraftContext.Provider>;
}

export function useRideDraft() {
  const ctx = useContext(RideDraftContext);
  if (!ctx) {
    throw new Error('useRideDraft must be used within RideDraftProvider');
  }
  return ctx;
}
