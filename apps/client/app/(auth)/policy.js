import { useRef, useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, elevation, typography } from '../../lib/theme';
import Button from '../../components/Button';
import { acceptPolicy } from '../../lib/policyGate';
import { LIABILITY_CAP_FLOOR_NAIRA, LIABILITY_CAP_FEE_MULTIPLIER, formatNaira } from '../../lib/packageValue';

const SECTIONS = [
  {
    heading: '1. What you may send',
    body: [
      'NodeLink is for sealed intra-city parcels in Abuja and expanding zones. Typical items: documents, clothes, phones and small electronics that are declared, retail goods, gifts, and business samples within the weight cap.',
    ],
    bullets: [
      'Maximum chargeable weight on Bike fleet: 25 kg. Heavier or bulkier packages must use Nodesend (Van/Truck fleet) or arrange cargo handling.',
      'Cargo surcharge starts at 3.5 kg. Under 3.5 kg is included in the base option price.',
      'Parcel must be sealed and ready at pickup. Rider may refuse an open bag.',
      'You must give a true pickup address, drop-off address, receiver phone, and item category.',
    ],
  },
  {
    heading: '2. Prohibited items (do not send)',
    body: [
      'If you send a banned item, NodeLink may cancel the order without refund of platform risk costs, freeze the account, and report the matter to the police where the law requires it.',
    ],
    bullets: [
      'Illegal goods — stolen items, or items you have no right to send.',
      'Weapons & explosives — firearms, ammo, knives sold as weapons, explosives.',
      'Drugs & poisons — illegal drugs, bulk hazardous chemicals.',
      'Cash & bearer value — cash, large foreign currency, bearer securities.',
      'Hazardous materials — fuel, gas cylinders, strong acids, explosives precursors.',
      'People & animals — live animals, remains, human transport.',
    ],
  },
  {
    heading: '3. Restricted items (allowed only with extra steps)',
    bullets: [
      'High-value (declared above ₦50,000) — declare the value. OTP delivery is mandatory. Optional goods-in-transit cover at checkout. Without cover, the platform liability cap in §5 applies.',
      'Fragile (glass, ceramics) — you pack it. NodeLink is not liable for poor packing. Mark Fragile in the app.',
      "Perishable / food — you accept spoilage risk unless Same-day or Instant is used and packing is adequate. No temperature guarantee on a standard bike.",
      'Phones & electronics — seal the box. Receiver OTP required. Photo at pickup required.',
      'Prescription medicine — only if lawful to send without a special licence. Receiver must be the named person. NodeLink does not verify medical licences.',
    ],
  },
  {
    heading: '4. Your duties at pickup and delivery',
    bullets: [
      "Pack and seal the parcel. The rider may take photos of the sealed parcel — that photo is the condition record.",
      'Be present or leave an authorised person. Waiting beyond the free wait window may add a fee.',
      "Give the receiver's working Nigerian number — delivery OTP is sent to that number.",
      "The rider marks Delivered only after the receiver enters the 6-digit OTP (required for high-value; default on for all NodeLink orders).",
      'Wrong address, unreachable receiver, or a refused parcel can be returned at extra charge or held per support instructions.',
      'You must not ask the rider to break this policy (open the bag to hide contents, skip OTP, carry cash).',
    ],
  },
  {
    heading: '5. Liability cap and claims',
    body: [
      `Unless you buy declared-value cover at checkout, NodeLink's maximum payout for loss or ` +
        `damage of a parcel in transit is ${formatNaira(LIABILITY_CAP_FLOOR_NAIRA)} or ` +
        `${LIABILITY_CAP_FEE_MULTIPLIER}× the delivery fee paid for that order, whichever is ` +
        `higher. Indirect loss (lost profit, delay cost, sentimental value) is not paid.`,
    ],
    bullets: [
      'Report in the app, or to your node agent in person or by phone, within 2 hours of the incident or of the failed delivery status.',
      'Claims target SLA: 5 business days for a first decision.',
      'No payout if the item was prohibited, undeclared high-value, unsealed, or damaged because of your packing.',
      'No payout if you skip OTP and later claim non-delivery, except proven app failure.',
      `Optional GIT cover does not apply until a licensed insurer is live. Until then, treat ` +
        `cover as "coming soon" and keep the ${formatNaira(LIABILITY_CAP_FLOOR_NAIRA)}-or-` +
        `${LIABILITY_CAP_FEE_MULTIPLIER}×-fee cap.`,
    ],
  },
  {
    heading: '6. Account action',
    body: [
      'NodeLink may warn, restrict, or close a customer account for prohibited items, OTP fraud, fake claims, abuse of riders, or chargebacks in bad faith.',
    ],
  },
];

export default function PolicyScreen() {
  const router = useRouter();
  const [scrolledToEnd, setScrolledToEnd] = useState(false);
  const [saving, setSaving] = useState(false);
  const viewportHeightRef = useRef(0);

  function handleScroll(e) {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    const paddingToBottom = 24;
    if (layoutMeasurement.height + contentOffset.y >= contentSize.height - paddingToBottom) {
      setScrolledToEnd(true);
    }
  }

  function handleContentSizeChange(_width, height) {
    if (viewportHeightRef.current > 0 && height <= viewportHeightRef.current) {
      setScrolledToEnd(true);
    }
  }

  async function handleAgree() {
    if (!scrolledToEnd || saving) return;
    setSaving(true);
    await acceptPolicy();
    setSaving(false);
    router.replace('/(main)');
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        onLayout={(e) => {
          viewportHeightRef.current = e.nativeEvent.layout.height;
        }}
        onContentSizeChange={handleContentSizeChange}
        onScroll={handleScroll}
        scrollEventThrottle={32}
      >
        <View style={styles.badge}>
          <Ionicons name="shield-checkmark" size={14} color={colors.green} />
          <Text style={styles.kicker}>CUSTOMER AGREEMENT</Text>
        </View>

        <Text style={styles.title}>Customer Risk & Acceptable Use Policy</Text>
        <Text style={styles.meta}>Version 1.1 · September 2026</Text>

        <View style={styles.introCard}>
          <Text style={styles.intro}>
            By creating an order in the NodeLink app, or by having one created for you at a NodeLink
            service node, you accept this policy. NodeLink
            connects you with verified independent dispatch couriers. We are a matching platform — not a
            freight insurer by default.
          </Text>
        </View>

        {SECTIONS.map((section) => (
          <View key={section.heading} style={styles.section}>
            <Text style={styles.heading}>{section.heading}</Text>
            {section.body?.map((p, i) => (
              <Text key={i} style={styles.paragraph}>
                {p}
              </Text>
            ))}
            {section.bullets?.map((b, i) => (
              <View key={i} style={styles.bulletRow}>
                <Ionicons name="checkmark-circle" size={14} color={colors.green} style={{ marginTop: 3 }} />
                <Text style={styles.bulletText}>{b}</Text>
              </View>
            ))}
          </View>
        ))}

        <Text style={styles.endMarker}>— End of Policy Agreement —</Text>
      </ScrollView>

      <View style={styles.footer}>
        <View style={styles.hintRow}>
          <Ionicons
            name={scrolledToEnd ? 'checkmark-circle' : 'arrow-down-circle-outline'}
            size={16}
            color={scrolledToEnd ? colors.green : colors.muted}
          />
          <Text style={[styles.footerHint, scrolledToEnd && styles.footerHintReady]}>
            {scrolledToEnd
              ? "You've reviewed the full agreement."
              : 'Scroll to the end to activate the agreement button.'}
          </Text>
        </View>
        <Button
          label="I Agree & Continue"
          variant="primary"
          disabled={!scrolledToEnd}
          loading={saving}
          onPress={handleAgree}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { flex: 1 },
  scrollContent: { padding: 20, paddingBottom: 32 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: colors.softGreen,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    marginBottom: 10,
  },
  kicker: { color: colors.green, fontWeight: '800', letterSpacing: 0.6, fontSize: 11 },
  title: { color: colors.charcoal, fontSize: 26, fontWeight: '800', letterSpacing: -0.5 },
  meta: { color: colors.muted, fontSize: 12, marginTop: 4, marginBottom: 14, fontWeight: '500' },
  introCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  intro: { color: colors.charcoal, fontSize: 13, lineHeight: 19 },
  section: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 18,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.borderLight,
    ...elevation.sm,
  },
  heading: { color: colors.charcoal, fontSize: 15, fontWeight: '800', marginBottom: 8 },
  paragraph: { color: colors.charcoal, fontSize: 13, lineHeight: 19, marginBottom: 8 },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 8 },
  bulletText: { color: colors.muted, fontSize: 13, lineHeight: 18, flex: 1 },
  endMarker: { color: colors.subtle, fontSize: 12, textAlign: 'center', marginTop: 12, marginBottom: 8 },
  footer: {
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    padding: 20,
    gap: 12,
    ...elevation.md,
  },
  hintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  footerHint: { color: colors.muted, fontSize: 12, textAlign: 'center' },
  footerHintReady: { color: colors.green, fontWeight: '600' },
});
