import * as Notifications from 'expo-notifications';
import { ensureNotificationChannels } from './notifications';

// Portal 0128: a rider whose documents pass riders.documents_valid_until is
// suspended until NodeLink re-checks them. Warn them this many days before.
export const DOCUMENTS_REMINDER_DAYS = 14;
const REMINDER_ID = 'documents-expiry-reminder';
const DAY_MS = 24 * 60 * 60 * 1000;

/** "24 April 2027", or null for a missing/invalid date. */
export function formatDocumentsDate(validUntil) {
  if (!validUntil) return null;
  const d = new Date(validUntil);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Whole days left (0 on the day itself, negative once past), or null. */
export function daysUntilDocumentsExpire(validUntil) {
  if (!validUntil) return null;
  const t = new Date(validUntil).getTime();
  if (Number.isNaN(t)) return null;
  return Math.floor((t - Date.now()) / DAY_MS);
}

/**
 * Schedules one local reminder at 9am, DOCUMENTS_REMINDER_DAYS before the
 * date, replacing any earlier one so a renewed date moves it. Nothing is
 * scheduled once that moment has passed; the account screen says it instead.
 */
export async function scheduleDocumentsReminder(validUntil) {
  try {
    await Notifications.cancelScheduledNotificationAsync(REMINDER_ID).catch(() => {});
    const expires = validUntil ? new Date(validUntil) : null;
    if (!expires || Number.isNaN(expires.getTime())) return;
    const at = new Date(expires.getTime() - DOCUMENTS_REMINDER_DAYS * DAY_MS);
    at.setHours(9, 0, 0, 0);
    if (at.getTime() <= Date.now()) return;
    await ensureNotificationChannels();
    await Notifications.scheduleNotificationAsync({
      identifier: REMINDER_ID,
      content: {
        title: 'Your documents expire soon',
        body: `Your rider documents are valid until ${formatDocumentsDate(validUntil)}. Renew them with NodeLink before then to keep riding.`,
        channelId: 'default',
        data: { type: 'documents_expiry' },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: 'default' },
    });
  } catch (err) {
    console.warn('[documentsExpiry] Could not schedule reminder:', err?.message || err);
  }
}
