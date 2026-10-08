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
//
// `returned` (portal 0094): the package went back to the sender. A return in
// progress is NOT a status — the order stays `in_transit` and
// `orders.return_status` ('in_progress' | 'rejected') tracks it.
export const TERMINAL_ORDER_STATUSES = ['cancelled', 'failed', 'returned'];

export const ORDER_STATUS_LABELS = {
  created: 'Created',
  assigned: 'Assigned',
  picked_up: 'Picked up',
  in_transit: 'In transit',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  failed: 'Failed',
  returned: 'Returned',
};

export function isValidOrderStatus(status) {
  return ORDER_STATUSES.includes(status) || TERMINAL_ORDER_STATUSES.includes(status);
}

// The order is with a rider, mid-delivery — the window where customer↔rider
// contact is available (voice call `call_ring`, rider chat
// `chat_open_rider_thread`, `order_assigned_rider`). All three portal RPCs
// gate on exactly this set, so the buttons should too.
export const ACTIVE_DELIVERY_STATUSES = ['assigned', 'picked_up', 'in_transit'];

export function isActiveDelivery(status) {
  return ACTIVE_DELIVERY_STATUSES.includes(status);
}
