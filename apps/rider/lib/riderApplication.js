import { Alert, Linking } from 'react-native';

// New riders apply on the portal's web form, not in the app. The old in-app
// flow called RPCs the public key can't reach (see
// supabase/PORTAL_GUIDE_rider_auth_security.md), so it never worked. Once the
// application is approved, the rider signs in here with phone + PIN.
export const RIDER_APPLY_URL = 'https://portal.nodelink.ng/apply';

export function openRiderApplication() {
  Linking.openURL(RIDER_APPLY_URL).catch(() => {
    Alert.alert('Unable to open', `Visit ${RIDER_APPLY_URL} in your browser to apply.`);
  });
}
