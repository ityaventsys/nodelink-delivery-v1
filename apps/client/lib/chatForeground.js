// Orders whose rider chat is visibly handled on screen right now — the chat
// screen itself, or Track (unread badge + toast). The server pushes every
// rider-chat message whether or not the app is open (portal 0091); the
// foreground push handler skips orders listed here so the customer doesn't
// get a system notification on top of what the screen already shows.
const counts = new Map(); // orderId -> number of screens covering it

/** @returns {() => void} release */
export function coverChatOrder(orderId) {
  if (!orderId) return () => {};
  const id = String(orderId);
  counts.set(id, (counts.get(id) || 0) + 1);
  return () => {
    const left = (counts.get(id) || 1) - 1;
    if (left <= 0) counts.delete(id);
    else counts.set(id, left);
  };
}

export function isChatOrderCovered(orderId) {
  return !!orderId && counts.has(String(orderId));
}
