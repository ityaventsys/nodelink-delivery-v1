import { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../lib/theme';
import { fetchDiscountPreview, fetchMyCoupons, fetchMyReferral, rewardHintText } from '../lib/rewards';

function naira(kobo) {
  if (kobo == null) return '₦ —';
  return '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
}

function shortDate(iso) {
  try {
    return new Date(iso).toLocaleDateString('en-NG', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short' });
  } catch {
    return '';
  }
}

/**
 * Code + coupon picker on the Confirm screens (portal 0159). Asks the server
 * for a preview whenever the total, code or coupon changes and reports back
 * through `onChange({ code, couponId, preview })` — `code` / `couponId` only
 * when the server accepted them, so the screen never sends one that
 * customer_apply_order_discounts would refuse. Renders nothing while the
 * server's discounts switch is off (`discounts_live`), as the note asks.
 *
 * `priceKobo` is the total INCLUDING any extra for the rider; `boostKobo` is
 * that extra (never discounted).
 */
export default function DiscountCard({ priceKobo, boostKobo = 0, interstate = false, disabled = false, onChange }) {
  const [live, setLive] = useState(false);
  const [coupons, setCoupons] = useState([]);
  const [codeText, setCodeText] = useState('');
  const [appliedCode, setAppliedCode] = useState(null);
  const [couponId, setCouponId] = useState(null);
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    let cancelled = false;
    fetchMyReferral().then((ref) => {
      if (cancelled || !ref?.discounts_live) return;
      setLive(true);
      fetchMyCoupons().then((list) => {
        if (!cancelled) setCoupons(list.filter((c) => c.status === 'available'));
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!live || priceKobo == null) {
      onChangeRef.current?.({ code: null, couponId: null, preview: null });
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      const { preview: row, error: previewError } = await fetchDiscountPreview({
        priceKobo,
        boostKobo,
        code: appliedCode,
        couponId,
        interstate,
      });
      if (cancelled) return;
      setLoading(false);
      setError(previewError);
      setPreview(row);
      onChangeRef.current?.({
        code: appliedCode && row && !row.promo_hint ? appliedCode : null,
        couponId: couponId && row && !row.coupon_hint ? couponId : null,
        preview: row,
      });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [live, priceKobo, boostKobo, appliedCode, couponId, interstate]);

  if (!live) return null;

  const promoProblem = appliedCode && preview?.promo_hint ? rewardHintText(preview.promo_hint, preview.promo_note) : null;
  const couponProblem = couponId && preview?.coupon_hint ? rewardHintText(preview.coupon_hint, preview.coupon_note) : null;
  const discounted = preview && priceKobo != null && preview.amount_kobo < priceKobo;

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>CODE OR COUPON</Text>

      {appliedCode ? (
        <View style={styles.appliedRow}>
          <Ionicons
            name={promoProblem ? 'alert-circle' : 'pricetag'}
            size={16}
            color={promoProblem ? colors.orange : colors.green}
          />
          <Text style={styles.appliedText}>{appliedCode}</Text>
          <Pressable
            onPress={() => {
              setAppliedCode(null);
              setCodeText('');
            }}
            disabled={disabled}
            hitSlop={8}
          >
            <Text style={styles.link}>Remove</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            value={codeText}
            onChangeText={(t) => setCodeText(t.toUpperCase().replace(/\s/g, ''))}
            placeholder="Enter a code"
            placeholderTextColor={colors.subtle}
            autoCapitalize="characters"
            autoCorrect={false}
            editable={!disabled}
          />
          <Pressable
            style={[styles.applyBtn, (!codeText || disabled) && styles.applyBtnDisabled]}
            onPress={() => setAppliedCode(codeText)}
            disabled={!codeText || disabled}
          >
            <Text style={styles.applyText}>Apply</Text>
          </Pressable>
        </View>
      )}
      {promoProblem ? <Text style={styles.problem}>{promoProblem}</Text> : null}

      {coupons.length > 0 ? (
        <>
          <Text style={styles.subTitle}>Your coupons (one per order)</Text>
          <View style={styles.chipRow}>
            {coupons.map((c) => {
              const active = couponId === c.id;
              return (
                <Pressable
                  key={c.id}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setCouponId(active ? null : c.id)}
                  disabled={disabled}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{naira(c.amount_kobo)}</Text>
                  <Text style={styles.chipSub}>until {shortDate(c.expires_at)}</Text>
                </Pressable>
              );
            })}
          </View>
          {couponProblem ? <Text style={styles.problem}>{couponProblem}</Text> : null}
        </>
      ) : null}

      {loading ? (
        <ActivityIndicator size="small" color={colors.green} style={{ marginTop: 10 }} />
      ) : error ? (
        <Text style={styles.problem}>{error}</Text>
      ) : discounted ? (
        <View style={styles.summary}>
          {preview.promo_kobo > 0 ? (
            <Line label={preview.referral ? 'Invite discount' : `Code ${preview.promo_code || ''}`} kobo={preview.promo_kobo} />
          ) : null}
          {preview.coupon_kobo > 0 ? <Line label="Coupon" kobo={preview.coupon_kobo} /> : null}
          {preview.credit_kobo > 0 ? <Line label="Credit" kobo={preview.credit_kobo} /> : null}
          <View style={styles.payRow}>
            <Text style={styles.payLabel}>You pay</Text>
            <Text style={styles.payValue}>{naira(preview.amount_kobo)}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function Line({ label, kobo }) {
  return (
    <View style={styles.lineRow}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>−{naira(kobo)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
  },
  cardTitle: { color: colors.subtle, fontSize: 11, fontWeight: '800', letterSpacing: 0.6, marginBottom: 12 },
  subTitle: { color: colors.muted, fontSize: 12, fontWeight: '700', marginTop: 14, marginBottom: 8 },
  inputRow: { flexDirection: 'row', gap: 8 },
  input: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    fontWeight: '700',
    color: colors.charcoal,
    letterSpacing: 1,
  },
  applyBtn: {
    paddingHorizontal: 16,
    justifyContent: 'center',
    borderRadius: radius.md,
    backgroundColor: colors.green,
  },
  applyBtnDisabled: { opacity: 0.4 },
  applyText: { color: colors.white, fontSize: 14, fontWeight: '800' },
  appliedRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  appliedText: { flex: 1, color: colors.charcoal, fontSize: 15, fontWeight: '800', letterSpacing: 1 },
  link: { color: colors.blue, fontSize: 13, fontWeight: '700' },
  problem: { color: colors.orange, fontSize: 12, fontWeight: '600', marginTop: 8, lineHeight: 17 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
  },
  chipActive: { borderColor: colors.green, backgroundColor: colors.mintLight },
  chipText: { color: colors.charcoal, fontSize: 14, fontWeight: '800' },
  chipTextActive: { color: colors.green },
  chipSub: { color: colors.muted, fontSize: 11, marginTop: 1 },
  summary: { marginTop: 14, borderTopWidth: 1, borderTopColor: colors.borderLight, paddingTop: 10, gap: 4 },
  lineRow: { flexDirection: 'row', justifyContent: 'space-between' },
  lineLabel: { color: colors.muted, fontSize: 13 },
  lineValue: { color: colors.green, fontSize: 13, fontWeight: '700' },
  payRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  payLabel: { color: colors.charcoal, fontSize: 15, fontWeight: '800' },
  payValue: { color: colors.green, fontSize: 18, fontWeight: '900' },
});
