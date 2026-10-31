// A rider can hold up to MAX_RIDER_BATCH_JOBS jobs at once (portal migration
// 0062 — pricing_config.max_rider_batch_jobs). `activeJobs` is the list of
// held jobs; `activeOrder` is always the *selected* one (or null), so the
// single-job screens (home card, active-job, chat, calls) keep working
// against the selected job unchanged and only the switcher touches
// selection. The server enforces the real cap — this is a display constant.
export const MAX_RIDER_BATCH_JOBS = 3;

let state = {
  isOnDuty: false,
  currentNode: null,
  activeOrder: null,
  activeJobs: [],
  openOrders: [],
  activePassengerRide: null,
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
    activeJobs: state.activeJobs.map((o) => ({ ...o })),
    openOrders: state.openOrders.map((o) => ({ ...o })),
    activePassengerRide: state.activePassengerRide ? { ...state.activePassengerRide } : null,
  };
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Keeps `activeOrder` pointing at the selected job's latest data.
function syncSelected(preferredId) {
  const jobs = state.activeJobs;
  const keepId = preferredId ?? state.activeOrder?.id;
  const selected = jobs.find((j) => j.id === keepId) || jobs[0] || null;
  state.activeOrder = selected ? { ...selected } : null;
}

function upsertJob(order) {
  const idx = state.activeJobs.findIndex((j) => j.id === order.id);
  if (idx === -1) {
    state.activeJobs = [...state.activeJobs, { ...order }];
  } else {
    const next = state.activeJobs.slice();
    next[idx] = { ...next[idx], ...order };
    state.activeJobs = next;
  }
}

export function checkInToNode(node) {
  if (!node) return;
  state.isOnDuty = true;
  state.currentNode = node;
  emit();
}

export function goOffDuty() {
  if (state.activeJobs.length > 0) return;
  state.isOnDuty = false;
  state.currentNode = null;
  emit();
}

export function checkOut() {
  if (state.activeJobs.length > 0) return false;
  state.isOnDuty = false;
  state.currentNode = null;
  emit();
  return true;
}

/**
 * The server says the rider is no longer checked in (geofence auto-checkout,
 * dispatched on pickup, or closed by a node agent). Unlike checkOut() this
 * doesn't wait for held jobs to finish — the server is the source of truth.
 */
export function clearPresence() {
  if (!state.currentNode && !state.isOnDuty) return;
  state.isOnDuty = false;
  state.currentNode = null;
  emit();
}

export function setOpenOrders(orders) {
  state.openOrders = Array.isArray(orders) ? orders : [];
  emit();
}

/**
 * Replace the whole held-jobs list (e.g. after a sync from the server).
 * The current selection is kept if that job is still held. An empty list
 * clears everything.
 */
export function setActiveJobs(jobs) {
  const list = Array.isArray(jobs) ? jobs.filter((j) => j && j.id) : [];
  state.activeJobs = list.map((j) => ({ ...j }));
  syncSelected();
  emit();
}

/**
 * Add or update ONE job and make it the selected one. Passing null/undefined
 * clears ALL held jobs — to drop a single job (delivered, cancelled,
 * declined) use removeJob(id), or a lone `setActiveOrder(null)` would wipe
 * the rest of the batch.
 */
export function setActiveOrder(order) {
  if (!order) {
    state.activeJobs = [];
    state.activeOrder = null;
    emit();
    return;
  }
  upsertJob(order);
  syncSelected(order.id);
  emit();
}

export function selectJob(orderId) {
  if (!orderId || !state.activeJobs.some((j) => j.id === orderId)) return;
  syncSelected(orderId);
  emit();
}

/** Drop one job from the held list; selection moves to the next job. */
export function removeJob(orderId) {
  if (!orderId) return;
  const wasSelected = state.activeOrder?.id === orderId;
  state.activeJobs = state.activeJobs.filter((j) => j.id !== orderId);
  syncSelected(wasSelected ? undefined : state.activeOrder?.id);
  emit();
}

export function claimOrder(claimedOrder) {
  if (!claimedOrder) return null;
  state.openOrders = state.openOrders.filter((o) => o.id !== claimedOrder.id);
  upsertJob({ ...claimedOrder, status: 'assigned' });
  syncSelected(claimedOrder.id);
  emit();
  return state.activeOrder;
}

/** Update the SELECTED job's status. 'delivered' removes it from the list. */
export function updateActiveStatus(nextStatus) {
  const selectedId = state.activeOrder?.id;
  if (!selectedId) return;
  if (nextStatus === 'delivered') {
    removeJob(selectedId);
    return;
  }
  state.activeJobs = state.activeJobs.map((j) =>
    j.id === selectedId ? { ...j, status: nextStatus } : j
  );
  syncSelected(selectedId);
  emit();
}

/** Held jobs still waiting to be loaded at the node (accepted, not picked up). */
export function getJobsAwaitingPickup() {
  return state.activeJobs.filter((j) => j.status === 'assigned');
}

export function getOpenOrdersForCurrentNode() {
  if (!state.currentNode) return [];
  return state.openOrders.filter(
    (o) => o.pickup_node_id === state.currentNode.id && o.status === 'created'
  );
}

export function setActivePassengerRide(ride) {
  state.activePassengerRide = ride ? { ...ride } : null;
  emit();
}

export function clearActivePassengerRide() {
  state.activePassengerRide = null;
  emit();
}
