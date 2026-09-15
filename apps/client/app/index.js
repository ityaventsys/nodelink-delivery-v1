import { useEffect, useState } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { Redirect } from 'expo-router';
import { colors } from '@nodelink/shared';
import { supabase } from '../lib/supabaseClient';
import { resolvePostAuthRoute } from '../lib/policyGate';

// getSession() resolves only after supabase-js has finished restoring (and,
// if needed, refreshing) the persisted session from SecureStore — that's
// what makes this a real "already logged in?" check rather than a redirect
// that ignores the session entirely, which is what sent every app open
// through OTP again regardless of a valid stored session.
export default function Index() {
  const [destination, setDestination] = useState(null); // null while resolving

  useEffect(() => {
    let cancelled = false;
    supabase.auth.getSession().then(async ({ data }) => {
      if (cancelled) return;
      if (!data.session) {
        setDestination('/(auth)/sign-up');
        return;
      }
      // Also gates on NodeLink_Customer_Risk_Policy.pdf acceptance
      // (lib/policyGate.js) — an existing session alone isn't enough to
      // reach Home if the policy hasn't been accepted yet.
      const dest = await resolvePostAuthRoute();
      if (!cancelled) setDestination(dest);
    });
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
