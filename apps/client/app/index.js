import { useEffect, useState } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { Redirect } from 'expo-router';
import { colors } from '@nodelink/shared';
import { supabase, hasSavedSession } from '../lib/supabaseClient';
import { resolvePostAuthRoute } from '../lib/policyGate';

// getSession() resolves only after supabase-js has finished restoring (and,
// if needed, refreshing) the persisted session from SecureStore — that's
// what makes this a real "already logged in?" check rather than a redirect
// that ignores the session entirely, which is what sent every app open
// through OTP again regardless of a valid stored session.
//
// getSession() also comes back empty when the access token has expired and
// the refresh could not reach the server (no signal at launch). The saved
// login is untouched in that case, so the customer goes into the app rather
// than through OTP again; supabase-js refreshes once the network is back.
// Only a login the server has rejected (which supabase-js deletes) or one
// that was never there leads to sign-up.
async function isLoggedIn() {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (data.session) return true;
    if (!error) return false;
  } catch {
    // fall through to the saved-session check
  }
  return hasSavedSession();
}

export default function Index() {
  const [destination, setDestination] = useState(null); // null while resolving

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!(await isLoggedIn())) {
        if (!cancelled) setDestination('/(auth)/sign-up');
        return;
      }
      // Also gates on NodeLink_Customer_Risk_Policy.pdf acceptance
      // (lib/policyGate.js) — an existing session alone isn't enough to
      // reach Home if the policy hasn't been accepted yet.
      // If the check itself fails, show the policy again rather than skip it.
      const dest = await resolvePostAuthRoute().catch(() => '/(auth)/policy');
      if (!cancelled) setDestination(dest);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!destination) {
    return (
      <View style={styles.wrap}>
        <ActivityIndicator color={colors.green} />
      </View>
    );
  }

  return <Redirect href={destination} />;
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
});
