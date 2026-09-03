export const ORDER_STATUSES = [
  'created',
  'assigned',
  'picked_up',
  'in_transit',
  'delivered',
];

// Terminal/exceptional statuses — don't fit the linear stepper sequence
// above (a cancelled order isn't "further along" than a delivered one).
// track-order.js will need to check for these separately and show a
// distinct treatment, not render them as an extra stepper step, once it's
// reconnected to real order data.
export const TERMINAL_ORDER_STATUSES = ['cancelled', 'failed'];

export const ORDER_STATUS_LABELS = {
  created: 'Created',
  assigned: 'Assigned',
  picked_up: 'Picked up',
  in_transit: 'In transit',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  failed: 'Failed',
};

export function isValidOrderStatus(status) {
  return ORDER_STATUSES.includes(status) || TERMINAL_ORDER_STATUSES.includes(status);
}
