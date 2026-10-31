/**
 * Ride-hailing statuses, vehicle classes, and service modes.
 * Shared between apps/client, apps/rider, and backend services.
 */

export const RIDE_STATUSES = [
  'searching',
  'driver_assigned',
  'driver_arrived',
  'in_transit',
  'arrived_destination',
  'completed',
  'cancelled',
  'no_show',
];

export const TERMINAL_RIDE_STATUSES = ['completed', 'cancelled', 'no_show'];

export const RIDE_STATUS_LABELS = {
  searching: 'Finding nearby driver...',
  driver_assigned: 'Driver is on the way',
  driver_arrived: 'Driver has arrived',
  in_transit: 'Heading to destination',
  arrived_destination: 'Arrived at destination',
  completed: 'Trip completed',
  cancelled: 'Trip cancelled',
  no_show: 'Passenger no-show',
};

export function isActiveRide(status) {
  return ['driver_assigned', 'driver_arrived', 'in_transit', 'arrived_destination'].includes(status);
}

/**
 * Ride Vehicle Categories
 */
export const RIDE_TIERS = {
  MOTO: 'moto',
  STANDARD: 'standard',
  COMFORT: 'comfort',
  NODESEND_XL: 'nodesend_xl',
};

export const RIDE_TIER_CONFIG = {
  [RIDE_TIERS.MOTO]: {
    id: RIDE_TIERS.MOTO,
    name: 'NodeLink Moto',
    tagline: 'Fastest in traffic, helmet provided',
    seats: 1,
    icon: 'bicycle',
    baseFareKobo: 65000, // ₦650
    perKmKobo: 12000,    // ₦120/km
    perMinKobo: 2500,    // ₦25/min
    etaMins: 3,
  },
  [RIDE_TIERS.STANDARD]: {
    id: RIDE_TIERS.STANDARD,
    name: 'Standard Ride',
    tagline: 'Affordable compact everyday car with AC',
    seats: 4,
    icon: 'car-outline',
    baseFareKobo: 120000, // ₦1,200
    perKmKobo: 22000,     // ₦220/km
    perMinKobo: 4000,     // ₦40/min
    etaMins: 5,
  },
  [RIDE_TIERS.COMFORT]: {
    id: RIDE_TIERS.COMFORT,
    name: 'Comfort Ride',
    tagline: 'Spacious sedan, newer model, top drivers',
    seats: 4,
    icon: 'car-sport-outline',
    baseFareKobo: 180000, // ₦1,800
    perKmKobo: 30000,     // ₦300/km
    perMinKobo: 5500,     // ₦55/min
    etaMins: 6,
  },
  [RIDE_TIERS.NODESEND_XL]: {
    id: RIDE_TIERS.NODESEND_XL,
    name: 'NodeSend Van / XL',
    tagline: 'Group travel or extra luggage space',
    seats: 6,
    icon: 'bus-outline',
    baseFareKobo: 320000, // ₦3,200
    perKmKobo: 45000,     // ₦450/km
    perMinKobo: 8000,     // ₦80/min
    etaMins: 9,
  },
};

/**
 * Driver Service Mode
 */
export const DRIVER_SERVICES = {
  DELIVERIES: 'deliveries', // Node-based package orders
  RIDES: 'rides',           // Roaming passenger hailing
  BOTH: 'both',             // Accepts both parcel offers and passenger rides
};

export const DRIVER_SERVICE_LABELS = {
  [DRIVER_SERVICES.DELIVERIES]: 'Deliveries only (Nodes)',
  [DRIVER_SERVICES.RIDES]: 'Passenger rides (Roaming)',
  [DRIVER_SERVICES.BOTH]: 'All services (Parcels + Rides)',
};
