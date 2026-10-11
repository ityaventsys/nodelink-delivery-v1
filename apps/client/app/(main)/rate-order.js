import { useCallback, useEffect, useState, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { colors, radius } from '../../lib/theme';
import Button from '../../components/Button';
import KeyboardAvoider from '../../components/KeyboardAvoider';
import RatingStars from '../../components/RatingStars';
import { useToast } from '../../lib/toast';
import {
  fetchRatingState,
  rateOrder,
  formatRiderRating,
  MAX_COMMENT_LENGTH,
} from '../../lib/ratings';

const PROMPTS = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];

// Where the delivered push (data.type = 'order_delivered') and the "Rate your
// rider" prompt land. Skippable by design — the header back button is always
// available and nothing here blocks ordering again.
export default function RateOrderScreen() {
  const scrollRef = useRef(null);
  const { orderId } = useLocalSearchParams();
  const router = useRouter();
  const { showToast } = useToast();

  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await fetchRatingState(orderId);
    setState(data);
    setLoadError(error);
    setLoading(false);
  }, [orderId]);

  useEffect(() => {
    load();
  }, [load]);

  async function submit() {
    if (stars < 1 || stars > 5 || submitting) return;
    setSubmitting(true);
    const { code, error } = await rateOrder(orderId, stars, comment);
    setSubmitting(false);
    if (!error) {
      showToast('Thanks for rating your rider');
      await load();
      return;
    }
    showToast(error, { tone: 'error' });
    // These two mean the form is no longer valid — show the real state.
    if (code !== 'error') load();
  }

  const riderName = state?.rider_name || 'your rider';

  let body;
  if (loading) {
    body = <ActivityIndicator size="large" color={colors.green} style={styles.loader} />;
  } else if (loadError || !state) {
    body = (
      <View style={styles.center}>
        <Text style={styles.title}>Something went wrong</Text>
        <Text style={styles.muted}>{loadError || 'Could not load rating details.'}</Text>
        <Button label="Try again" variant="secondary" onPress={load} style={styles.action} />
      </View>
    );
  } else if (state.can_rate) {
    body = (
      <>
        <Text style={styles.title}>How was your delivery?</Text>
        <Text style={styles.muted}>
          Rate {riderName}
          {state.rider_rating != null && state.rider_rating_count > 0
            ? ` · currently ★ ${formatRiderRating(state.rider_rating)}`
            : ''}
        </Text>

        <View style={styles.starsWrap}>
          <RatingStars rating={stars} size={40} onChange={setStars} disabled={submitting} />
          <Text style={styles.prompt}>{PROMPTS[stars] || 'Tap a star to rate'}</Text>
        </View>

        <TextInput
          style={styles.input}
          value={comment}
          onChangeText={(t) => setComment(t.slice(0, MAX_COMMENT_LENGTH))}
          placeholder="Add a comment (optional)"
          placeholderTextColor={colors.subtle}
          multiline
          maxLength={MAX_COMMENT_LENGTH}
          editable={!submitting}
          textAlignVertical="top"
        />
        <Text style={styles.counter}>
          {comment.length}/{MAX_COMMENT_LENGTH}
        </Text>

        <Button
          label="Submit rating"
          onPress={submit}
          disabled={stars < 1}
          loading={submitting}
          style={styles.action}
        />
        <Button label="Not now" variant="ghost" onPress={() => router.back()} style={styles.action} />
      </>
    );
  } else if (state.reason === 'already_rated' || state.rated) {
    body = (
      <View style={styles.center}>
        <Text style={styles.title}>You rated {riderName}</Text>
        <RatingStars rating={state.stars} size={32} />
        {state.comment ? <Text style={styles.comment}>{state.comment}</Text> : null}
        <Button label="Done" variant="secondary" onPress={() => router.back()} style={styles.action} />
      </View>
    );
  } else {
    const message =
      state.reason === 'window_closed'
        ? 'The time to rate this delivery has passed.'
        : state.reason === 'not_delivered'
        ? 'You can rate once the delivery is complete.'
        : 'Rating is not available for this order.';
    body = (
      <View style={styles.center}>
        <Text style={styles.muted}>{message}</Text>
        <Button label="Close" variant="secondary" onPress={() => router.back()} style={styles.action} />
      </View>
    );
  }

  return (
    <KeyboardAvoider style={styles.wrap} scrollRef={scrollRef}>
      <Stack.Screen options={{ title: 'Rate your rider' }} />
      <ScrollView ref={scrollRef} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {body}
      </ScrollView>
    </KeyboardAvoider>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 24, gap: 8, flexGrow: 1 },
  loader: { marginTop: 48 },
  center: { alignItems: 'center', gap: 12, paddingTop: 32 },
  title: { color: colors.charcoal, fontSize: 22, fontWeight: '800', textAlign: 'center' },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  starsWrap: { alignItems: 'center', gap: 10, marginVertical: 24 },
  prompt: { color: colors.charcoal, fontSize: 15, fontWeight: '600' },
  input: {
    minHeight: 110,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: 14,
    fontSize: 15,
    color: colors.charcoal,
  },
  counter: { color: colors.subtle, fontSize: 12, textAlign: 'right', marginBottom: 12 },
  comment: { color: colors.charcoal, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  action: { alignSelf: 'stretch', marginTop: 4 },
});
