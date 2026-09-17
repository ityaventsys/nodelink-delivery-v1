let state = {
  isOnDuty: false,
  currentNode: null,
  activeOrder: null,
  openOrders: [],
};

const listeners = new Set();

function emit() {
  const snapshot = getState();
  listeners.forEach((fn) => fn(snapshot));
}

export function getState() {
  return {
    isOnDuty: state.isOnDuty,
    currentNode: state.currentNode,
    activeOrder: state.activeOrder ? { ...state.activeOrder } : null,
    openOrders: state.openOrders.map((o) => ({ ...o })),
  };
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function checkInToNode(node) {
  if (!node) return;
  state.isOnDuty = true;
  state.currentNode = node;
  emit();
}

export function goOffDuty() {
  if (state.activeOrder) return;
  state.isOnDuty = false;
  state.currentNode = null;
  emit();
}

export function checkOut() {
  if (state.activeOrder) return false;
  state.isOnDuty = false;
  state.currentNode = null;
  emit();
  return true;
}

export function setOpenOrders(orders) {
  state.openOrders = Array.isArray(orders) ? orders : [];
  emit();
}

export function setActiveOrder(order) {
  state.activeOrder = order ? { ...order } : null;
  emit();
}

export function claimOrder(claimedOrder) {
  if (!claimedOrder) return null;
  state.openOrders = state.openOrders.filter((o) => o.id !== claimedOrder.id);
  state.activeOrder = { ...claimedOrder, status: 'assigned' };
  emit();
  return state.activeOrder;
}

export function updateActiveStatus(nextStatus) {
  if (!state.activeOrder) return;
  state.activeOrder = { ...state.activeOrder, status: nextStatus };
  if (nextStatus === 'delivered') {
    state.activeOrder = null;
  }
  emit();
}

export function getOpenOrdersForCurrentNode() {
  if (!state.currentNode) return [];
  return state.openOrders.filter(
    (o) => o.pickup_node_id === state.currentNode.id && o.status === 'created'
  );
}
