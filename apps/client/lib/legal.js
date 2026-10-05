import { Linking } from 'react-native';

// Public pages on the portal (reply 2026-10-05, play store readiness §3).
// The same URLs are in the Play Console listing — change them there too.
export const LEGAL_URLS = {
  privacy: 'https://portal.nodelink.ng/privacy',
  terms: 'https://portal.nodelink.ng/terms',
  deleteAccount: 'https://portal.nodelink.ng/delete-account',
};

export function openLegalPage(key) {
  const url = LEGAL_URLS[key];
  if (url) Linking.openURL(url).catch(() => {});
}
