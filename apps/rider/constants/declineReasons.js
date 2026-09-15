// NodeLink Rider Decline & Cancellation Reason Codes
// Stable codes for backend storage (order_rider_rejections.reason) + short UI labels

export const DECLINE_GROUPS = [
  {
    id: 'safety',
    title: 'Safety & Prohibited',
    icon: 'shield-alert-outline',
    isSafety: true,
    reasons: [
      { code: 'prohibited_item', label: 'Prohibited or unsafe item' },
      { code: 'weapons_or_explosives', label: 'Weapons / explosives' },
      { code: 'suspected_drugs', label: 'Suspected illegal drugs' },
      { code: 'cash_or_valuables_as_parcel', label: 'Cash or valuables as the parcel' },
      { code: 'fuel_gas_chemicals', label: 'Fuel, gas, or chemicals' },
      { code: 'unsealed_parcel', label: 'Parcel not properly sealed' },
      { code: 'sender_asked_skip_otp', label: 'Sender asked to skip OTP / tracking' },
    ],
  },
  {
    id: 'size_weight',
    title: 'Size, Weight & Load',
    icon: 'cube-outline',
    reasons: [
      { code: 'package_oversize', label: 'Package too large for bike' },
      { code: 'package_above_25kg', label: 'Package above 25 kg' },
      { code: 'package_above_50kg', label: 'Package above 50 kg / unsafe load' },
      { code: 'cannot_secure_on_bike', label: 'Cannot secure load safely on bike' },
      { code: 'too_many_items', label: 'Too many items for one trip' },
    ],
  },
  {
    id: 'distance_time',
    title: 'Distance, Zone & Time',
    icon: 'map-outline',
    reasons: [
      { code: 'dropoff_too_far', label: 'Drop-off too far' },
      { code: 'outside_my_zone', label: 'Outside my active zone' },
      { code: 'wrong_area', label: "Wrong area / I don't work there" },
      { code: 'schedule_too_tight', label: 'Deadline / schedule too tight' },
      { code: 'not_enough_time', label: 'Not enough time to complete' },
    ],
  },
  {
    id: 'pay_terms',
    title: 'Pay & Job Terms',
    icon: 'wallet-outline',
    reasons: [
      { code: 'price_too_low', label: 'Pay too low for this trip' },
      { code: 'cash_job_prefer_online', label: 'Prefer online-paid job (not cash)' },
      { code: 'already_at_debt_limit', label: 'Cannot take cash job (debt limit)' },
    ],
  },
  {
    id: 'pickup_situation',
    title: 'Pickup / Customer Situation',
    icon: 'person-circle-outline',
    reasons: [
      { code: 'pickup_location_unclear', label: 'Pickup location unclear' },
      { code: 'sender_unreachable', label: 'Cannot reach sender' },
      { code: 'long_wait_at_pickup', label: 'Wait at pickup too long' },
      { code: 'customer_changed_details', label: 'Customer changed details' },
    ],
  },
  {
    id: 'rider_situation',
    title: 'My Situation',
    icon: 'bicycle-outline',
    reasons: [
      { code: 'bike_issue', label: 'Bike or mechanical issue' },
      { code: 'low_fuel', label: 'Low fuel' },
      { code: 'weather_unsafe', label: 'Weather unsafe to ride' },
      { code: 'personal_emergency', label: 'Personal emergency' },
      { code: 'end_of_shift', label: 'Ending my shift' },
    ],
  },
  {
    id: 'other',
    title: 'Other',
    icon: 'ellipsis-horizontal-circle-outline',
    reasons: [
      { code: 'duplicate_or_error', label: 'Job looks wrong / duplicate' },
      { code: 'other', label: 'Other (note recommended)' },
    ],
  },
];

export const ALL_DECLINE_REASONS = DECLINE_GROUPS.flatMap((g) =>
  g.reasons.map((r) => ({ ...r, groupId: g.id, groupTitle: g.title, isSafety: !!g.isSafety }))
);

export const DEFAULT_DECLINE_CODE = 'price_too_low';

export function getDeclineReasonByCode(code) {
  return (
    ALL_DECLINE_REASONS.find((r) => r.code === code) || {
      code,
      label: code,
      groupId: 'other',
      groupTitle: 'Other',
      isSafety: false,
    }
  );
}

export function isSafetyDeclineCode(code) {
  const item = ALL_DECLINE_REASONS.find((r) => r.code === code);
  return item?.isSafety || false;
}
