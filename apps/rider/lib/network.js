import { useState, useEffect } from 'react';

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
    listeners.forEach((fn) => fn(isOnline));
    if (wasOffline && next) {
      console.log('[Network] Internet restored! Triggering app-wide data refresh.');
      restoreListeners.forEach((fn) => {
        try {
          fn();
        } catch (_) {}
      });
    }
  }
}

export async function checkConnectivity() {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);
    const res = await fetch('https://connectivitycheck.gstatic.com/generate_204', {
      method: 'GET',
      signal: controller.signal,
      headers: { 'Cache-Control': 'no-cache' },
    });
    clearTimeout(timeoutId);
    const ok = res.status === 204 || res.status === 200 || res.ok;
    updateState(ok);
    return ok;
  } catch (_) {
    updateState(false);
    return false;
  }
}

let intervalId = null;
export function startNetworkMonitor() {
  if (intervalId) return;
  checkConnectivity();
  intervalId = setInterval(() => {
    checkConnectivity();
  }, 6000);
}

export function stopNetworkMonitor() {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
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
