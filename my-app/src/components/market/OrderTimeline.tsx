import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { Appear } from '@/components/motion';
import { Icon, Text, type IconName } from '@/components/ui';
import { spacing } from '@/constants/theme';
import type { Order, OrderStatus } from '@/lib/api/marketplace';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { MarketOrderEventRow } from '@/types/database';
import { formatClockTime, formatRelativeTime } from '@/utils/format';

type Step = { status: OrderStatus; label: string; hint: string; icon: IconName };

const DELIVERY_STEPS: Step[] = [
  { status: 'pending', label: 'Order placed', hint: 'Waiting for the seller to accept', icon: 'receipt-outline' },
  { status: 'confirmed', label: 'Accepted', hint: 'The seller is preparing it', icon: 'checkmark-circle-outline' },
  { status: 'ready', label: 'Packed', hint: 'Ready to leave the shop', icon: 'cube-outline' },
  { status: 'shipped', label: 'On the way', hint: 'Heading to your drop-off', icon: 'bicycle-outline' },
  { status: 'delivered', label: 'Delivered', hint: 'Handed over', icon: 'home-outline' },
];

const PICKUP_STEPS: Step[] = [
  { status: 'pending', label: 'Order placed', hint: 'Waiting for the seller to accept', icon: 'receipt-outline' },
  { status: 'confirmed', label: 'Accepted', hint: 'The seller is preparing it', icon: 'checkmark-circle-outline' },
  { status: 'ready', label: 'Ready for pickup', hint: 'Head over when it suits you', icon: 'bag-check-outline' },
  { status: 'delivered', label: 'Collected', hint: 'Handed over', icon: 'hand-left-outline' },
];

const RANK: Record<OrderStatus, number> = {
  pending: 0,
  confirmed: 1,
  ready: 2,
  shipped: 3,
  delivered: 4,
  cancelled: -1,
  refunded: -1,
};

/**
 * Where the order is, and when each step happened.
 *
 * A seller may skip a step (accepted straight to on-the-way), so a step counts
 * as done whenever a later one has been reached — the line never shows a gap.
 */
export function OrderTimeline({ order, events }: { order: Order; events: MarketOrderEventRow[] }) {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const steps = order.fulfilment === 'pickup' ? PICKUP_STEPS : DELIVERY_STEPS;
  const cancelled = order.status === 'cancelled' || order.status === 'refunded';
  const currentRank = RANK[order.status];

  const timeFor = (status: OrderStatus): string | null => {
    const event = [...events].reverse().find((entry) => entry.status === status);
    const iso =
      event?.created_at ??
      (status === 'pending'
        ? order.created_at
        : status === 'ready'
          ? order.ready_at
          : status === 'shipped'
            ? order.dispatched_at
            : status === 'delivered'
              ? order.completed_at
              : null);
    if (!iso) return null;
    return formatClockTime(iso) || formatRelativeTime(iso);
  };

  if (cancelled) {
    const placed = timeFor('pending');
    const when = timeFor('cancelled') ?? (order.completed_at ? formatRelativeTime(order.completed_at) : null);
    return (
      <View style={styles.list}>
        <Row icon="receipt-outline" label="Order placed" hint={placed ?? ''} state="done" last={false} />
        <Row
          icon="close-circle-outline"
          label={order.status === 'refunded' ? 'Refunded' : 'Cancelled'}
          hint={when ?? ''}
          state="failed"
          last
          color={colors.danger}
        />
      </View>
    );
  }

  return (
    <View style={styles.list}>
      {steps.map((step, index) => {
        const rank = RANK[step.status];
        const reached = order.fulfilment === 'pickup' && step.status === 'delivered' ? currentRank >= 4 : currentRank >= rank;
        const isCurrent =
          reached &&
          !steps.slice(index + 1).some((next) => currentRank >= RANK[next.status]);
        const time = reached ? timeFor(step.status) : null;
        return (
          <Appear key={step.status} index={index} from="fade">
            <Row
              icon={step.icon}
              label={step.label}
              hint={time ? `${time}${isCurrent ? ` · ${step.hint}` : ''}` : isCurrent ? step.hint : reached ? '' : step.hint}
              state={isCurrent && step.status !== 'delivered' ? 'current' : reached ? 'done' : 'todo'}
              last={index === steps.length - 1}
            />
          </Appear>
        );
      })}
    </View>
  );
}

function Row({
  icon,
  label,
  hint,
  state,
  last,
  color,
}: {
  icon: IconName;
  label: string;
  hint: string;
  state: 'done' | 'current' | 'todo' | 'failed';
  last: boolean;
  color?: string;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (state !== 'current') return;
    pulse.value = withRepeat(withSequence(withTiming(1, { duration: 900 }), withTiming(0, { duration: 900 })), -1);
  }, [state, pulse]);

  const ringStyle = useAnimatedStyle(() => ({
    opacity: 0.45 * (1 - pulse.value),
    transform: [{ scale: 1 + pulse.value * 0.7 }],
  }));

  const tint =
    color ??
    (state === 'done' || state === 'current' ? colors.accent : state === 'failed' ? colors.danger : colors.textMuted);

  return (
    <View style={styles.row}>
      <View style={styles.rail}>
        <View style={styles.dotWrap}>
          {state === 'current' ? <Animated.View style={[styles.ring, { backgroundColor: tint }, ringStyle]} /> : null}
          <View
            style={[
              styles.dot,
              state === 'todo'
                ? styles.dotTodo
                : { backgroundColor: state === 'current' ? tint : colors.limeSoft, borderColor: tint },
            ]}
          >
            <Icon
              name={state === 'done' ? 'checkmark' : icon}
              size={14}
              color={state === 'current' ? colors.textInverse : tint}
            />
          </View>
        </View>
        {!last ? <View style={[styles.line, state === 'done' && { backgroundColor: tint }]} /> : null}
      </View>
      <View style={styles.text}>
        <Text variant={state === 'current' ? 'bodyStrong' : 'body'} tone={state === 'todo' ? 'muted' : 'primary'}>
          {label}
        </Text>
        {hint ? (
          <Text variant="micro" tone="muted">
            {hint}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    list: { gap: 0 },
    row: { flexDirection: 'row', gap: spacing.md, minHeight: 56 },
    rail: { alignItems: 'center', width: 30 },
    dotWrap: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
    ring: { position: 'absolute', width: 30, height: 30, borderRadius: 15 },
    dot: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
    },
    dotTodo: { backgroundColor: colors.surface, borderColor: colors.border },
    line: { flex: 1, width: 2, marginVertical: 2, backgroundColor: colors.border },
    text: { flex: 1, gap: 2, paddingTop: 4, paddingBottom: spacing.md },
  });
