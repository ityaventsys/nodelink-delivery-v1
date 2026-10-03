import { router } from 'expo-router';
import { isRiderBlockedError, refreshDiscipline } from './discipline';

/** Opens "My record" (the discipline screen) with fresh state. */
export function openDiscipline() {
  refreshDiscipline({ force: true }).catch(() => {});
  router.push('/discipline');
}

/**
 * For check-in / accept failures: when the server refused because the rider
 * is blocked (`hint: rider_blocked:<kind>`), show the discipline screen and
 * return true so the caller skips its generic error alert.
 */
export function showBlockedIfDisciplined(error) {
  if (!isRiderBlockedError(error)) return false;
  openDiscipline();
  return true;
}
