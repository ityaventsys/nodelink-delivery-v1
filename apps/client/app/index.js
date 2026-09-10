import { useEffect, useState } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { Redirect } from 'expo-router';
import { colors } from '@nodelink/shared';
import { supabase } from '../lib/supabaseClient';

// getSession() resolves only after supabase-js has finished restoring (and,
// if needed, refreshing) the persisted session from SecureStore — that's
// what makes this a real "already logged in?" check rather than a redirect
// that ignores the session entirely, which is what sent every app open
// through OTP again regardless of a valid stored session.
export default function Index() {
  const [checking, setChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);

  useEffect(() => {
    let cancelled = false;
    supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      setAuthenticated(!!data.session);
      setChecking(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (checking) {
    return (
      <View style={styles.wrap}>
        <ActivityIndicator color={colors.green} />
      </View>
    );
  }

  return <Redirect href={authenticated ? '/(main)' : '/(auth)/sign-up'} />;
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
});
