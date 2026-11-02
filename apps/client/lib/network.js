import { useState, useEffect } from 'react';
import NetInfo from '@react-native-community/netinfo';

let isOnline = true;
const listeners = new Set();
const restoreListeners = new Set();

export function getNetworkState() {
  return isOnline;
}

export function subscribeNetwork(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function onNetworkRestored(callback) {
  restoreListeners.add(callback);
  return () => restoreListeners.delete(callback);
}

function updateState(next) {
  if (isOnline !== next) {
    const wasOffline = !isOnline;
    isOnline = next;
    listeners.forEach((fn) => {
      try {
        fn(isOnline);
      } catch (_) {}
    });
    if (wasOffline && next) {
      restoreListeners.forEach((fn) => {
        try {
          fn();
        } catch (_) {}
      });
    }
  }
}

// One slow or failed ping is normal on mobile data, so "offline" is only
// declared after several failed checks spread over a short window. A single
// good check marks the app online again straight away.
const PING_TIMEOUT_MS = 8000;
const OFFLINE_AFTER_FAILS = 3;
const OFFLINE_AFTER_MS = 12000;
const CHECK_EVERY_MS = 15000;
const RECHECK_EVERY_MS = 4000;

let failCount = 0;
let firstFailAt = 0;
let checking = null;
let timerId = null;
let netInfoUnsub = null;
let monitoring = false;

function recordResult(ok) {
  if (ok) {
    failCount = 0;
    firstFailAt = 0;
    updateState(true);
    return;
  }
  failCount += 1;
  if (!firstFailAt) firstFailAt = Date.now();
  if (failCount >= OFFLINE_AFTER_FAILS && Date.now() - firstFailAt >= OFFLINE_AFTER_MS) {
    updateState(false);
  }
}

async function ping() {
  const net = await NetInfo.fetch();
  if (net.isConnected === false) return false;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);
  try {
    const res = await fetch('https://connectivitycheck.gstatic.com/generate_204', {
      method: 'GET',
      signal: controller.signal,
      headers: { 'Cache-Control': 'no-cache' },
    });
    return res.status === 204 || res.ok;
  } finally {
    clearTimeout(timeoutId);
  }
}

function scheduleNext() {
  if (!monitoring) return;
  if (timerId) clearTimeout(timerId);
  // Check again soon while a drop is unconfirmed or the app is offline.
  const delay = failCount > 0 || !isOnline ? RECHECK_EVERY_MS : CHECK_EVERY_MS;
  timerId = setTimeout(checkConnectivity, delay);
}

export function checkConnectivity() {
  if (checking) return checking;
  checking = ping()
    .catch(() => false)
    .then((ok) => {
      recordResult(ok);
      return ok;
    })
    .finally(() => {
      checking = null;
      scheduleNext();
    });
  return checking;
}

export function startNetworkMonitor() {
  if (monitoring) return;
  monitoring = true;
  checkConnectivity();
  netInfoUnsub = NetInfo.addEventListener(() => {
    checkConnectivity();
  });
}

export function stopNetworkMonitor() {
  monitoring = false;
  if (timerId) {
    clearTimeout(timerId);
    timerId = null;
  }
  if (netInfoUnsub) {
    netInfoUnsub();
    netInfoUnsub = null;
  }
}

export function useNetworkStatus() {
  const [online, setOnline] = useState(isOnline);

  useEffect(() => {
    startNetworkMonitor();
    const unsub = subscribeNetwork(setOnline);
    return unsub;
  }, []);

  return { isOnline: online, checkNow: checkConnectivity };
}
