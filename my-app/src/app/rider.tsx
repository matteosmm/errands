import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DispatchPanel } from '@/components/dispatch/DispatchPanel';
import { Appear, PressableScale, PulseDot } from '@/components/motion';
import { Badge, Button, Chip, ChipGroup, ErrorState, Icon, ListSkeleton, Text, type IconName } from '@/components/ui';
import { CodeInput, type CodeInputHandle } from '@/components/ui/CodeInput';
import { layout, radii, spacing } from '@/constants/theme';
import { useGoBack } from '@/hooks/useGoBack';
import { riderKeys, useRiderAccount } from '@/hooks/useRider';
import { VEHICLE_LABEL } from '@/lib/api/delivery';
import { toAppError } from '@/lib/api/errors';
import { ridersApi } from '@/lib/api/riders';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { DeliveryVehicle } from '@/types/database';
import { formatDateTime } from '@/utils/format';

const VEHICLES: { value: DeliveryVehicle; icon: IconName }[] = [
  { value: 'bicycle', icon: 'bicycle-outline' },
  { value: 'motorbike', icon: 'speedometer-outline' },
  { value: 'car', icon: 'car-outline' },
  { value: 'van', icon: 'bus-outline' },
];

/**
 * Become a delivery rider (patch 015).
 *
 *   1. Choose your vehicle and ask to ride.
 *   2. Verify your ID.
 *   3. The moment staff approve it, a six-digit code is sent to you.
 *   4. Enter it — and delivery jobs open up.
 */
export default function RiderAccountScreen() {
  const router = useRouter();
  const goBack = useGoBack('/settings');
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.session?.user.id ?? '');
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  const accountQuery = useRiderAccount();
  const account = accountQuery.data;

  const [vehicle, setVehicle] = useState<DeliveryVehicle | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [code, setCode] = useState('');
  const [checking, setChecking] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const codeRef = useRef<CodeInputHandle>(null);

  const refresh = () => void queryClient.invalidateQueries({ queryKey: riderKeys.mine(userId) });

  const requestAccount = async () => {
    const chosen = vehicle ?? account?.vehicle ?? null;
    if (!chosen) {
      showToast('Choose the vehicle you deliver with.', 'info');
      return;
    }
    setRequesting(true);
    try {
      const next = await ridersApi.request(chosen);
      queryClient.setQueryData(riderKeys.mine(userId), next);
      showToast(
        next.status === 'code_sent'
          ? 'Your ID is already verified — your activation code is on its way.'
          : 'Request sent. Verify your ID next.',
        'success',
        4500,
      );
    } catch (error) {
      showError(error, 'Could not send your rider request.');
    } finally {
      setRequesting(false);
    }
  };

  const activate = async (entered = code) => {
    if (entered.length < 6 || checking) return;
    setChecking(true);
    setCodeError(null);
    try {
      const result = await ridersApi.activate(entered);
      if (result.ok) {
        showToast('You are an active rider. Delivery jobs are open to you.', 'success', 4500);
        setCode('');
        refresh();
      } else {
        setCodeError(result.message);
        codeRef.current?.shake();
        setCode('');
        refresh();
      }
    } catch (error) {
      setCodeError(toAppError(error).message);
      codeRef.current?.shake();
    } finally {
      setChecking(false);
    }
  };

  const status = account?.status ?? 'none';
  const verified = account?.verification_status === 'verified';
  const idPending = account?.verification_status === 'pending';

  // Stepper: request → verify ID → enter code → riding.
  const steps: { label: string; done: boolean; current: boolean }[] = [
    { label: 'Ask to ride', done: status !== 'none', current: status === 'none' },
    { label: 'Verify your ID', done: verified, current: status === 'pending' },
    { label: 'Enter your code', done: status === 'active', current: status === 'code_sent' },
    { label: 'Take deliveries', done: status === 'active', current: status === 'active' },
  ];

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.sm, paddingBottom: insets.bottom + spacing.huge }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Pressable onPress={() => goBack()} hitSlop={12} style={styles.back} accessibilityRole="button" accessibilityLabel="Back">
            <Icon name="chevron-back" size={22} color={colors.textPrimary} />
          </Pressable>
          <View style={styles.flex}>
            <Text variant="heading">Rider account</Text>
            <Text variant="caption" tone="secondary">
              Deliver parcels and earn — activated with a code once your ID is verified
            </Text>
          </View>
        </View>

        {accountQuery.isPending ? (
          <ListSkeleton count={2} />
        ) : accountQuery.isError ? (
          <ErrorState error={accountQuery.error} onRetry={() => void accountQuery.refetch()} />
        ) : (
          <>
            {/* Progress -------------------------------------------------- */}
            <Appear style={styles.stepper}>
              {steps.map((step, index) => (
                <View key={step.label} style={styles.step}>
                  <View
                    style={[
                      styles.stepDot,
                      step.done && styles.stepDotDone,
                      step.current && !step.done && styles.stepDotCurrent,
                    ]}
                  >
                    {step.done ? (
                      <Icon name="checkmark" size={14} color={colors.onPrimary} />
                    ) : (
                      <Text variant="micro" style={step.current ? { color: colors.accent } : undefined}>
                        {index + 1}
                      </Text>
                    )}
                  </View>
                  <Text variant="micro" tone={step.done || step.current ? 'primary' : 'muted'} center numberOfLines={2}>
                    {step.label}
                  </Text>
                  {index < steps.length - 1 ? (
                    <View style={[styles.stepLine, step.done && styles.stepLineDone]} />
                  ) : null}
                </View>
              ))}
            </Appear>

            {/* Not a rider yet ------------------------------------------- */}
            {status === 'none' ? (
              <Appear index={1} style={styles.card}>
                <Text variant="subheading">What do you deliver with?</Text>
                <ChipGroup scroll={false}>
                  {VEHICLES.map((option) => (
                    <Chip
                      key={option.value}
                      label={VEHICLE_LABEL[option.value]}
                      icon={option.icon}
                      selected={vehicle === option.value}
                      onPress={() => setVehicle(option.value)}
                    />
                  ))}
                </ChipGroup>
                <Text variant="caption" tone="secondary">
                  After you ask, verify your ID. As soon as our team approves it, we send you a six-digit
                  activation code here and as a notification.
                </Text>
                <Button label="Ask to become a rider" icon="bicycle-outline" loading={requesting} onPress={() => void requestAccount()} />
              </Appear>
            ) : null}

            {/* Waiting for ID -------------------------------------------- */}
            {status === 'pending' ? (
              <Appear index={1} style={styles.card}>
                <View style={styles.statusRow}>
                  <PulseDot color={colors.warning} />
                  <Text variant="subheading" style={styles.flex}>
                    {idPending ? 'We are checking your ID' : verified ? 'Your code is on its way' : 'Verify your ID to get your code'}
                  </Text>
                </View>
                <Text variant="caption" tone="secondary">
                  {idPending
                    ? 'Your activation code is sent the moment our team approves it — usually within a day. Keep notifications on.'
                    : verified
                      ? 'Your ID is verified. If your activation code has not arrived, ask support to send it.'
                      : 'Upload your NRC, passport or driving licence. Your activation code is sent as soon as it is approved.'}
                </Text>
                {verified ? (
                  <Button label="Ask support for my code" variant="secondary" icon="chatbubbles-outline" onPress={() => router.push('/settings/support?new=1')} />
                ) : !idPending ? (
                  <Button label="Verify my ID" icon="shield-checkmark-outline" onPress={() => router.push('/settings/verification')} />
                ) : null}
                {account?.vehicle ? (
                  <Badge label={`Riding a ${VEHICLE_LABEL[account.vehicle].toLowerCase()}`} tone="neutral" icon="bicycle-outline" />
                ) : null}
              </Appear>
            ) : null}

            {/* Enter the code -------------------------------------------- */}
            {status === 'code_sent' ? (
              <Appear index={1} style={styles.card}>
                <View style={styles.statusRow}>
                  <Icon name="key" size={18} color={colors.accent} />
                  <Text variant="subheading" style={styles.flex}>
                    Enter your activation code
                  </Text>
                </View>
                <Text variant="caption" tone="secondary">
                  We sent you a six-digit code
                  {account?.code_sent_at ? ` on ${formatDateTime(account.code_sent_at)}` : ''}. Check your notifications.
                </Text>
                <CodeInput
                  ref={codeRef}
                  value={code}
                  onChange={(next) => {
                    setCode(next);
                    setCodeError(null);
                  }}
                  onComplete={(full) => void activate(full)}
                  error={Boolean(codeError)}
                  disabled={checking || account?.attempts_left === 0}
                />
                {codeError ? (
                  <Text variant="caption" tone="danger" center>
                    {codeError}
                  </Text>
                ) : account?.code_expires_at ? (
                  <Text variant="micro" tone="muted" center>
                    Expires {formatDateTime(account.code_expires_at)}
                    {account.attempts_left != null ? ` · ${account.attempts_left} tries left` : ''}
                  </Text>
                ) : null}
                <Button label="Activate" icon="checkmark-circle-outline" loading={checking} disabled={code.length < 6} onPress={() => void activate()} />
                <PressableScale onPress={() => router.push('/notifications')} style={styles.linkRow} accessibilityRole="button">
                  <Icon name="notifications-outline" size={16} color={colors.accent} />
                  <Text variant="captionStrong" tone="accent">
                    Find the code in my notifications
                  </Text>
                </PressableScale>
                <PressableScale onPress={() => router.push('/settings/support?new=1')} style={styles.linkRow} accessibilityRole="button">
                  <Icon name="help-circle-outline" size={16} color={colors.textMuted} />
                  <Text variant="caption" tone="muted">
                    Code expired or lost? Ask support to send a new one.
                  </Text>
                </PressableScale>
              </Appear>
            ) : null}

            {/* Riding ---------------------------------------------------- */}
            {status === 'active' ? <DispatchPanel /> : null}
            {status === 'active' ? (
              <Appear index={1} from="scale" style={[styles.card, styles.activeCard]}>
                <View style={styles.activeBadge}>
                  <Icon name="checkmark-done" size={26} color={colors.onPrimary} />
                </View>
                <Text variant="subheading" center>
                  You are an active rider
                </Text>
                <Text variant="caption" tone="secondary" center>
                  {account?.vehicle ? `${VEHICLE_LABEL[account.vehicle]} · ` : ''}
                  {account?.activated_at ? `since ${formatDateTime(account.activated_at)}` : 'ready to deliver'}
                  . You get alerts for delivery jobs near you and can apply for them.
                </Text>
                <Button
                  label="Find delivery jobs"
                  icon="arrow-forward"
                  iconPosition="right"
                  onPress={() => router.push('/(tabs)/explore?category=delivery')}
                />
              </Appear>
            ) : null}

            {status === 'revoked' ? (
              <Appear index={1} style={styles.card}>
                <View style={styles.statusRow}>
                  <Icon name="close-circle" size={18} color={colors.danger} />
                  <Text variant="subheading" style={styles.flex}>
                    Your rider account is switched off
                  </Text>
                </View>
                <Text variant="caption" tone="secondary">
                  Contact support if you think this is a mistake.
                </Text>
                <Button label="Contact support" variant="secondary" onPress={() => router.push('/settings/support?new=1')} />
              </Appear>
            ) : null}
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: layout.screenPadding, gap: spacing.xl },
    flex: { flex: 1, minWidth: 0, gap: 2 },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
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
    stepper: { flexDirection: 'row' },
    step: { flex: 1, alignItems: 'center', gap: spacing.xs },
    stepDot: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1.5,
      borderColor: colors.borderStrong,
      zIndex: 1,
    },
    stepDotDone: { backgroundColor: colors.lime, borderColor: colors.lime },
    stepDotCurrent: { borderColor: colors.accent, boxShadow: `0 0 0 4px ${colors.limeSoft}` },
    stepLine: { position: 'absolute', top: 13, left: '50%', right: '-50%', height: 2, backgroundColor: colors.border },
    stepLineDone: { backgroundColor: colors.lime },
    card: {
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    linkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, alignSelf: 'center' },
    activeCard: { alignItems: 'center' },
    activeBadge: {
      width: 60,
      height: 60,
      borderRadius: 30,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
    },
  });
