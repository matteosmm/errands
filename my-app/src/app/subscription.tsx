import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { Appear } from '@/components/motion';
import { Badge, Button, Card, Chip, ChipGroup, Icon, Input, Text, type IconName } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useGoBack } from '@/hooks/useGoBack';
import { useAccessStatus, useRefreshAccess, useTrialDaysLeft } from '@/hooks/useSubscription';
import { subscriptionsApi, type MobileMoneyProvider } from '@/lib/api/subscriptions';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { formatDateTime, formatMoney, formatPeriod, isValidZambianPhone, normalizePhone } from '@/utils/format';

const PROVIDERS: { value: MobileMoneyProvider; label: string }[] = [
  { value: 'airtel', label: 'Airtel Money' },
  { value: 'mtn', label: 'MTN MoMo' },
  { value: 'zamtel', label: 'Zamtel Kwacha' },
];

/** Shown until the server answers — the published price. */
const DEFAULT_PLAN = { amount: 10, currency: 'ZMW', period_hours: 336, trial_days: 14 };

const FREE_FOR_EVERYONE: { icon: IconName; label: string }[] = [
  { icon: 'add-circle-outline', label: 'Posting errands and professional jobs' },
  { icon: 'pricetag-outline', label: 'Listing items for sale and running a store' },
  { icon: 'bag-handle-outline', label: 'Buying on Smart Market' },
  { icon: 'cube-outline', label: 'Sending parcels' },
  { icon: 'chatbubbles-outline', label: 'Messaging, browsing and finishing agreed work' },
];

const PASS_UNLOCKS: { icon: IconName; label: string }[] = [
  { icon: 'hand-left-outline', label: 'Applying for errands near you' },
  { icon: 'ribbon-outline', label: 'Applying for professional jobs' },
];

const HERO_HEIGHT = 220;

export default function SubscriptionScreen() {
  const goBack = useGoBack('/(tabs)');
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  const statusQuery = useAccessStatus();
  const refreshAccess = useRefreshAccess();
  const trialDaysLeft = useTrialDaysLeft();

  const [phone, setPhone] = useState('');
  const [provider, setProvider] = useState<MobileMoneyProvider>('airtel');
  const [paymentId, setPaymentId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const status = statusQuery.data;
  const plan = status?.plan ?? DEFAULT_PLAN;
  const price = formatMoney(plan.amount, plan.currency);
  const period = formatPeriod(plan.period_hours);
  const paidActive = Boolean(status?.has_access && !status.in_trial && status.expires_at);

  // While the customer approves the prompt on their handset, watch our own
  // payments row — the webhook is what flips it.
  useEffect(() => {
    if (!paymentId) return;

    pollRef.current = setInterval(async () => {
      try {
        const state = await subscriptionsApi.paymentStatus(paymentId);
        if (state === 'successful') {
          setPaymentId(null);
          setNotice(null);
          showToast('Payment received. Your Job Seeker Pass is active.', 'success');
          await refreshAccess();
        } else if (state === 'failed') {
          setPaymentId(null);
          setNotice('The payment was declined. Try again or use another number.');
        }
      } catch {
        // Transient network trouble; keep polling.
      }
    }, 4000);

    // Stop after two minutes rather than polling forever on a dead prompt.
    const timeout = setTimeout(() => {
      setPaymentId(null);
      setNotice('We have not heard back yet. If you approved it, check again in a moment.');
    }, 120_000);

    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
      clearTimeout(timeout);
    };
  }, [paymentId, refreshAccess, showToast]);

  const subscribe = async () => {
    if (!isValidZambianPhone(phone)) {
      setNotice('Enter the mobile money number, e.g. 0977 123 456.');
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const result = await subscriptionsApi.subscribe(normalizePhone(phone), provider);
      setPaymentId(result.paymentId);
      setNotice(result.message ?? 'Approve the prompt on your phone.');
    } catch (error) {
      showError(error, 'Could not start the payment.');
    } finally {
      setBusy(false);
    }
  };

  const waiting = Boolean(paymentId);

  const statusBadge = !status ? null : status.in_trial ? (
    <Badge label={`Free trial until ${formatDateTime(status.trial_ends_at)}`} tone="success" icon="gift-outline" />
  ) : status.has_access ? (
    <Badge label={`Active until ${formatDateTime(status.expires_at)}`} tone="success" icon="checkmark-circle" />
  ) : (
    <Badge label="Not active" tone="danger" icon="lock-closed" />
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}>
          <Icon name="chevron-back" size={22} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.flex}>
          <Text variant="heading">Job Seeker Pass</Text>
          <Text variant="caption" tone="secondary">Only for applying to work</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.huge }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ---------------------------------------------------------------- */}
        {/* The pass                                                         */}
        {/* ---------------------------------------------------------------- */}
        <Appear from="scale">
          <View style={styles.hero}>
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Svg width="100%" height="100%">
                <Defs>
                  <LinearGradient id="passGradient" x1="0" y1="0" x2="1" y2="1">
                    <Stop offset="0" stopColor="#1F5A3B" />
                    <Stop offset="0.55" stopColor="#123826" />
                    <Stop offset="1" stopColor="#0A2016" />
                  </LinearGradient>
                </Defs>
                <Rect width="100%" height="100%" fill="url(#passGradient)" />
              </Svg>
            </View>
            <Shimmer />
            <View style={styles.heroGlow} pointerEvents="none" />

            <View style={styles.heroTop}>
              <View style={styles.heroChip}>
                <Icon name="briefcase" size={14} color="#0A2016" />
                <Text variant="micro" style={styles.heroChipText}>JOB SEEKER PASS</Text>
              </View>
              {statusBadge}
            </View>

            <View>
              <View style={styles.priceRow}>
                <Text style={styles.price}>{price}</Text>
                <Text variant="bodyStrong" style={styles.pricePeriod}>/ {period}</Text>
              </View>
              <Text variant="caption" style={styles.heroCopy}>
                {plan.trial_days} days free from sign-up, then {price} for every {period} you want to keep applying.
              </Text>
            </View>
          </View>
        </Appear>

        {status?.in_trial && trialDaysLeft != null ? (
          <Appear index={1}>
            <TrialProgress daysLeft={trialDaysLeft} totalDays={plan.trial_days || 14} />
          </Appear>
        ) : null}

        {status && !status.has_access ? (
          <Appear index={1}>
            <View style={styles.lockNotice}>
              <Icon name="information-circle" size={18} color={colors.warning} />
              <Text variant="caption" style={[styles.flex, { color: colors.warning }]}>
                Your free trial for applying has ended. Everything else — posting, selling, buying and
                messaging — is still free.
              </Text>
            </View>
          </Appear>
        ) : null}

        {/* ---------------------------------------------------------------- */}
        {/* What is free, what the pass is for                               */}
        {/* ---------------------------------------------------------------- */}
        <Appear index={2}>
          <Card style={styles.listCard}>
            <View style={styles.listHeader}>
              <Text variant="subheading">Your pass unlocks</Text>
              <Badge label={`${price} / ${period}`} tone="accent" />
            </View>
            {PASS_UNLOCKS.map((item) => (
              <FeatureRow key={item.label} icon={item.icon} label={item.label} tone="accent" />
            ))}
          </Card>
        </Appear>

        <Appear index={3}>
          <Card style={styles.listCard}>
            <View style={styles.listHeader}>
              <Text variant="subheading">Always free, for everyone</Text>
              <Badge label="K0" tone="success" />
            </View>
            {FREE_FOR_EVERYONE.map((item) => (
              <FeatureRow key={item.label} icon={item.icon} label={item.label} tone="success" />
            ))}
            <Text variant="micro" tone="muted" style={styles.listFoot}>
              Posting work or selling never needs a pass — the people who hire and sell on Errands pay nothing.
            </Text>
          </Card>
        </Appear>

        {/* ---------------------------------------------------------------- */}
        {/* Pay                                                               */}
        {/* ---------------------------------------------------------------- */}
        <Appear index={4}>
          <Card style={styles.payCard}>
            <Text variant="subheading">{paidActive ? `Add another ${period}` : 'Pay with mobile money'}</Text>
            <Text variant="caption" tone="secondary">
              {paidActive
                ? 'Extra time is added on top of what you already have.'
                : status?.in_trial
                  ? 'You do not need to pay yet. Paying now adds the pass after your free trial.'
                  : `${price} gives you ${period} of applying for work.`}
            </Text>

            <View style={styles.group}>
              <ChipGroup scroll={false}>
                {PROVIDERS.map((option) => (
                  <Chip
                    key={option.value}
                    label={option.label}
                    selected={provider === option.value}
                    onPress={() => setProvider(option.value)}
                  />
                ))}
              </ChipGroup>
            </View>

            <Input
              label="Mobile money number"
              value={phone}
              onChangeText={setPhone}
              placeholder="0977 123 456"
              keyboardType="phone-pad"
              icon="phone-portrait-outline"
              editable={!waiting}
            />

            {notice ? (
              <Text variant="caption" tone={waiting ? 'secondary' : 'danger'} style={styles.notice}>
                {notice}
              </Text>
            ) : null}

            <Button
              label={waiting ? 'Waiting for approval…' : `Pay ${price}`}
              icon={waiting ? undefined : 'flash'}
              loading={busy || waiting}
              onPress={() => void subscribe()}
              style={styles.payButton}
            />

            <Text variant="micro" tone="muted" center>
              You will get a prompt on your phone. The pass starts as soon as the payment clears.
            </Text>
          </Card>
        </Appear>

        <View style={styles.security}>
          <Icon name="shield-checkmark-outline" size={16} color={colors.textMuted} />
          <Text variant="caption" tone="muted" style={styles.flex}>
            Payments are handled by Bila. Errands never sees your PIN, and a payment is only confirmed by Bila
            calling our server — never by this app.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Pieces                                                                      */
/* -------------------------------------------------------------------------- */

/** A soft band of light that sweeps across the pass every few seconds. */
function Shimmer() {
  const sweep = useSharedValue(0);

  useEffect(() => {
    sweep.value = withRepeat(
      withSequence(
        withTiming(0, { duration: 0 }),
        withDelay(1800, withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.cubic) })),
      ),
      -1,
      false,
    );
  }, [sweep]);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: -260 + sweep.value * 900 }, { rotate: '18deg' }],
    opacity: sweep.value > 0 && sweep.value < 1 ? 1 : 0,
  }));

  return <Animated.View pointerEvents="none" style={[shimmerStyles.band, style]} />;
}

function TrialProgress({ daysLeft, totalDays }: { daysLeft: number; totalDays: number }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const fill = useSharedValue(0);
  const ratio = Math.max(0, Math.min(1, daysLeft / Math.max(1, totalDays)));

  useEffect(() => {
    fill.value = withDelay(250, withTiming(ratio, { duration: 900, easing: Easing.out(Easing.cubic) }));
  }, [ratio, fill]);

  const barStyle = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }));

  return (
    <Card style={styles.trialCard}>
      <View style={styles.trialRow}>
        <Icon name="gift-outline" size={18} color={colors.accent} />
        <Text variant="bodyStrong" style={styles.flex}>
          {daysLeft} of {totalDays} free days left
        </Text>
      </View>
      <View style={styles.track}>
        <Animated.View style={[styles.trackFill, barStyle]} />
      </View>
      <Text variant="micro" tone="muted">
        Apply for as many errands and jobs as you like until then — no payment needed.
      </Text>
    </Card>
  );
}

function FeatureRow({ icon, label, tone }: { icon: IconName; label: string; tone: 'accent' | 'success' }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const color = tone === 'accent' ? colors.accent : colors.success;
  return (
    <View style={styles.featureRow}>
      <View style={[styles.featureIcon, { backgroundColor: tone === 'accent' ? colors.limeSoft : 'rgba(52, 211, 153, 0.14)' }]}>
        <Icon name={icon} size={16} color={color} />
      </View>
      <Text variant="body" style={styles.flex}>{label}</Text>
      <Icon name="checkmark" size={18} color={color} />
    </View>
  );
}

const shimmerStyles = StyleSheet.create({
  band: {
    position: 'absolute',
    top: -80,
    bottom: -80,
    width: 90,
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
  },
});

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    flex: { flex: 1, minWidth: 0 },
    header: {
      width: '100%',
      maxWidth: 640,
      alignSelf: 'center',
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: layout.screenPadding,
      paddingBottom: spacing.lg,
    },
    back: {
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    content: {
      width: '100%',
      maxWidth: 640,
      alignSelf: 'center',
      paddingHorizontal: layout.screenPadding,
      gap: spacing.lg,
    },
    hero: {
      minHeight: HERO_HEIGHT,
      borderRadius: radii.xl,
      borderCurve: 'continuous',
      overflow: 'hidden',
      padding: spacing.xxl,
      justifyContent: 'space-between',
      gap: spacing.xl,
    },
    heroGlow: {
      position: 'absolute',
      right: -60,
      top: -60,
      width: 200,
      height: 200,
      borderRadius: 100,
      backgroundColor: 'rgba(139, 224, 78, 0.22)',
    },
    heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap' },
    heroChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
      borderRadius: radii.pill,
      backgroundColor: '#A8F06B',
    },
    heroChipText: { color: '#0A2016', letterSpacing: 1 },
    priceRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
    price: { color: '#FFFFFF', fontSize: 56, lineHeight: 60, fontWeight: '800', letterSpacing: -2 },
    pricePeriod: { color: '#C5E8B5', marginBottom: 10 },
    heroCopy: { color: '#CFDDD4', marginTop: spacing.sm, maxWidth: 420 },
    trialCard: { gap: spacing.md },
    trialRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    track: { height: 10, borderRadius: 5, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
    trackFill: { height: '100%', borderRadius: 5, backgroundColor: colors.lime },
    lockNotice: {
      flexDirection: 'row',
      gap: spacing.sm,
      padding: spacing.lg,
      borderRadius: radii.md,
      backgroundColor: 'rgba(245, 165, 36, 0.14)',
    },
    listCard: { gap: spacing.md },
    listHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginBottom: spacing.xs },
    listFoot: { marginTop: spacing.xs },
    featureRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    featureIcon: { width: 32, height: 32, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center' },
    payCard: { gap: spacing.sm },
    group: { gap: spacing.md, marginVertical: spacing.md },
    notice: { marginTop: spacing.md },
    payButton: { marginTop: spacing.lg, marginBottom: spacing.md },
    security: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', paddingHorizontal: spacing.xs },
  });
