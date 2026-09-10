export const ORDER_STATUSES = [
  'created',
  'assigned',
  'picked_up',
  'in_transit',
  'delivered',
];

export const ORDER_STATUS_LABELS = {
  created: 'Created',
  assigned: 'Assigned',
  picked_up: 'Picked up',
  in_transit: 'In transit',
  delivered: 'Delivered',
};

// Rider stepper only (no "created")
export const RIDER_JOB_STATUSES = [
  'assigned',
  'picked_up',
  'in_transit',
  'delivered',
];

export function isValidOrderStatus(status) {
  return ORDER_STATUSES.includes(status);
}
