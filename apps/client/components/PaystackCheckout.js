import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../lib/theme';
import { PAYMENT_DONE_URL, setCheckoutPresenter } from '../lib/orderPayments';

// The Paystack checkout, shown over whatever screen asked for it. It loads
// the hosted page the server started (authorization_url) and closes itself
// the moment Paystack sends the payer back to PAYMENT_DONE_URL — the app then
// asks the server what happened (lib/orderPayments.js). Mounted once in the
// root layout; opened through presentCheckout().
export default function PaystackCheckout() {
  const [url, setUrl] = useState(null);
  const [loading, setLoading] = useState(true);
  const resolveRef = useRef(null);

  const finish = useCallback((reason) => {
    const resolve = resolveRef.current;
    resolveRef.current = null;
    setUrl(null);
    if (resolve) resolve(reason);
  }, []);

  useEffect(() => {
    setCheckoutPresenter(
      (checkoutUrl) =>
        new Promise((resolve) => {
          // Only one checkout at a time — a second request replaces the first.
          if (resolveRef.current) resolveRef.current('replaced');
          resolveRef.current = resolve;
          setLoading(true);
          setUrl(checkoutUrl);
        })
    );
    return () => setCheckoutPresenter(null);
  }, []);

  const isDone = (target) => typeof target === 'string' && target.startsWith(PAYMENT_DONE_URL);

  return (
    <Modal visible={!!url} animationType="slide" onRequestClose={() => finish('closed')}>
      <SafeAreaView style={styles.wrap} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <Text style={styles.title}>Pay by card</Text>
          <Pressable
            onPress={() => finish('closed')}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Close payment"
          >
            <Ionicons name="close" size={24} color={colors.charcoal} />
          </Pressable>
        </View>
        {url ? (
          <View style={styles.flex}>
            <WebView
              source={{ uri: url }}
              style={styles.flex}
              onLoadEnd={() => setLoading(false)}
              // Never load the done page itself — reaching it is the signal.
              onShouldStartLoadWithRequest={(request) => {
                if (isDone(request.url)) {
                  finish('done');
                  return false;
                }
                return true;
              }}
              onNavigationStateChange={(nav) => {
                if (isDone(nav.url)) finish('done');
              }}
              // Bank / 3-D Secure pages open in this same view.
              setSupportMultipleWindows={false}
              javaScriptEnabled
              domStorageEnabled
            />
            {loading ? (
              <View style={styles.loading} pointerEvents="none">
                <ActivityIndicator size="large" color={colors.green} />
              </View>
            ) : null}
          </View>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.white },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: { color: colors.charcoal, fontSize: 17, fontWeight: '800' },
  loading: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
});
