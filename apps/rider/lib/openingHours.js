import { useEffect, useState } from 'react';
import { supabase } from './supabaseClient';

// Opening hours for Instant, Scheduled and Same-day (portal 0107). The times
// are settings on the server — never hard-code them here. Standard is never
// closed, and a demo account or an open-all-night setting comes back as
// `closedNow = false` with null times.

const MIN_RECHECK_MS = 30 * 1000;
const RECHECK_MARGIN_MS = 5 * 1000;

/** `opening_hours_status()` as `{ closedNow, closesAt, reopensAt, serverTime }`, or null if it failed. */
export async function fetchOpeningHoursStatus() {
  const { data, error } = await supabase.rpc('opening_hours_status');
  if (error) {
    console.warn('[openingHours] opening_hours_status failed:', error.message);
    return null;
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  return {
    closedNow: row.closed_now === true,
    closesAt: row.closes_at ?? null,
    reopensAt: row.reopens_at ?? null,
    serverTime: row.server_time ?? null,
  };
}

/**
 * The status while a screen is open: fetched once, then again just after the
 * next closing or opening passes (counted from the server's clock, not the
 * phone's). null until the first answer, and if the lookup fails.
 */
export function useOpeningHours(enabled = true) {
  const [status, setStatus] = useState(null);

  useEffect(() => {
    if (!enabled) {
      setStatus(null);
      return undefined;
    }
    let cancelled = false;
    let timer = null;

    const load = async () => {
      const next = await fetchOpeningHoursStatus();
      if (cancelled) return;
      setStatus(next);
      const boundary = Date.parse(next?.closedNow ? next?.reopensAt : next?.closesAt);
      const serverNow = Date.parse(next?.serverTime);
      if (!Number.isFinite(boundary) || !Number.isFinite(serverNow)) return;
      timer = setTimeout(load, Math.max(MIN_RECHECK_MS, boundary - serverNow + RECHECK_MARGIN_MS));
    };
    load();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [enabled]);

  return status;
}

/** "4:00 am" in Lagos time for `closes_at` / `reopens_at`, or null. */
export function formatOpeningTime(isoString) {
  if (!isoString) return null;
  try {
    return new Date(isoString).toLocaleTimeString('en-NG', {
      timeZone: 'Africa/Lagos',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return null;
  }
}
