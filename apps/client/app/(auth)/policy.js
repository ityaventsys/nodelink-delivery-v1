import { useRef, useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius } from '@nodelink/shared';
import Button from '../../components/Button';
import { acceptPolicy } from '../../lib/policyGate';
import { LIABILITY_CAP_FLOOR_NAIRA, LIABILITY_CAP_FEE_MULTIPLIER, formatNaira } from '../../lib/packageValue';

// One-time gate between login and Home — extracted from
// NodeLink_Customer_Risk_Policy.pdf v1.0 (September 2026), with figures
// that conflicted with decisions already made directly with product
// (the liability-cap multiplier, pickup OTP scope, the weight cap)
// corrected back to match those prior decisions rather than the PDF as
// written — see lib/packageValue.js and DEVELOPMENT.md for the specifics.
// Deliberately a scroll-to-the-end gate, not a checkbox: the checkbox
// equivalent lives per-order instead, on confirm-price.js, adapted from
// the PDF's §8 text. Reached via router.replace() from index.js/verify-otp.js (see
// lib/policyGate.js's resolvePostAuthRoute()) — never pushed, so there's no
// "back" screen to return through to Home without going through this.
const SECTIONS = [
  {
    heading: '1. What you may send',
    body: [
      'NodeLink is for sealed intra-city parcels on two-wheelers in Abuja and Lagos. Typical items: documents, clothes, phones and small electronics that are declared, retail goods, gifts, and business samples within the weight cap.',
    ],
    bullets: [
      'Maximum chargeable weight: 25 kg (actual or volumetric, whichever is higher). Heavier or bulkier packages need a manual cargo quote.',
      'Cargo surcharge starts at 3.5 kg. Under 3.5 kg is included in the option price.',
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
      'High-value (declared above ₦50,000) — declare the value. OTP delivery is mandatory. Optional goods-in-transit cover at checkout (target 1%–1.5% of declared value). Without cover, the platform liability cap in §5 applies.',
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
      "The rider marks Delivered only after the receiver enters the 4-digit OTP (required for high-value; default on for all NodeLink orders unless ops turns it off for low-value Standard).",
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
      'Report in the app within 2 hours of the incident or of the failed delivery status.',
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

  // Covers the (unlikely on a phone, but possible on a tablet) case where
  // the whole policy already fits on screen without any scrolling at all.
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
        <Text style={styles.kicker}>Must-read before you send a package</Text>
        <Text style={styles.title}>Customer Risk & Acceptable Use Policy</Text>
        <Text style={styles.meta}>Version 1.0 · September 2026 · Not legal advice</Text>

        <Text style={styles.intro}>
          By creating an order in the NodeLink customer app you accept this policy. NodeLink
          connects you with independent motorcycle riders. We are a matching platform — not a
          bank, not a freight insurer by default, and not the owner of the bike. This document is
          for customers only (senders and receivers).
        </Text>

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
                <Text style={styles.bulletDot}>•</Text>
                <Text style={styles.bulletText}>{b}</Text>
              </View>
            ))}
          </View>
        ))}

        <Text style={styles.endMarker}>— End of policy —</Text>
      </ScrollView>

      <View style={styles.footer}>
        <Text style={styles.footerHint}>
          {scrolledToEnd
            ? "You've read the full policy."
            : 'Scroll to the end to continue.'}
        </Text>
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
  safe: { flex: 1, backgroundColor: colors.canvas },
  scroll: { flex: 1 },
  scrollContent: { padding: 24, paddingBottom: 40 },
  kicker: { color: colors.green, fontWeight: '700', letterSpacing: 0.6, fontSize: 12 },
  title: { color: colors.charcoal, fontSize: 26, fontWeight: '700', marginTop: 6 },
  meta: { color: colors.muted, fontSize: 12, marginTop: 6, marginBottom: 16 },
  intro: { color: colors.charcoal, fontSize: 14, lineHeight: 21, marginBottom: 20 },
  section: {
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: 16,
    marginBottom: 14,
  },
  heading: { color: colors.charcoal, fontSize: 16, fontWeight: '700', marginBottom: 8 },
  paragraph: { color: colors.charcoal, fontSize: 14, lineHeight: 20, marginBottom: 8 },
  bulletRow: { flexDirection: 'row', marginBottom: 6, paddingRight: 4 },
  bulletDot: { color: colors.green, fontSize: 14, marginRight: 8, lineHeight: 20 },
  bulletText: { color: colors.charcoal, fontSize: 14, lineHeight: 20, flex: 1 },
  endMarker: { color: colors.muted, fontSize: 12, textAlign: 'center', marginTop: 8 },
  footer: {
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    padding: 20,
    gap: 10,
  },
  footerHint: { color: colors.muted, fontSize: 12, textAlign: 'center' },
});
