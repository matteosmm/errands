import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { AdminScaffold } from '@/components/admin/AdminScaffold';
import { Appear, useCountUp } from '@/components/motion';
import {
  BottomSheet,
  Button,
  ErrorState,
  Icon,
  Input,
  ListSkeleton,
  SegmentedControl,
  Text,
  type IconName,
} from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useAdminFinance } from '@/hooks/useAdmin';
import { adminApi } from '@/lib/api/admin';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { FinanceSummary } from '@/types/database';
import { formatMoney, formatPeriod } from '@/utils/format';

type Period = '7' | '30' | '90';

const PURPOSE_LABELS: Record<string, string> = {
  job: 'Errand payments',
  order: 'Smart Market orders',
  subscription: 'Subscriptions',
};

const METHOD_LABELS: Record<string, string> = {
  mobile_money: 'Mobile money',
  bank_transfer: 'Bank transfer',
  card: 'Card',
  cash: 'Cash',
};

export default function AdminFinanceScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [period, setPeriod] = useState<Period>('30');
  const [editingPlan, setEditingPlan] = useState(false);

  const financeQuery = useAdminFinance(Number(period));
  const finance = financeQuery.data;

  return (
    <AdminScaffold title="Finance" subtitle="Revenue, subscriptions and pricing" adminOnly>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={financeQuery.isRefetching}
            onRefresh={() => void financeQuery.refetch()}
            tintColor={colors.lime}
          />
        }
      >
        <SegmentedControl<Period>
          segments={[
            { value: '7', label: '7 days' },
            { value: '30', label: '30 days' },
            { value: '90', label: '90 days' },
          ]}
          value={period}
          onChange={setPeriod}
        />

        {financeQuery.isPending ? (
          <ListSkeleton count={3} />
        ) : financeQuery.isError ? (
          <ErrorState error={financeQuery.error} onRetry={() => void financeQuery.refetch()} />
        ) : finance ? (
          <>
            <Appear from="fade">
              <Hero finance={finance} />
            </Appear>

            <View style={styles.tiles}>
              <Tile
                index={0}
                icon="time-outline"
                label="Awaiting settlement"
                value={formatMoney(finance.pending_amount)}
                hint={`${finance.pending_count} payment${finance.pending_count === 1 ? '' : 's'}`}
                onPress={() => router.push('/admin/payments?status=pending' as never)}
              />
              <Tile
                index={1}
                icon="arrow-undo-outline"
                label="Refunded"
                value={formatMoney(finance.refunded)}
                hint={`Last ${finance.days} days`}
              />
              <Tile
                index={2}
                icon="close-circle-outline"
                label="Failed payments"
                value={String(finance.failed_count)}
                hint={`Last ${finance.days} days`}
                onPress={() => router.push('/admin/payments?status=failed' as never)}
              />
              <Tile
                index={3}
                icon="people-outline"
                label="Paying subscribers"
                value={String(finance.active_subscribers)}
                hint={`${finance.trial_users} on free trial`}
              />
            </View>

            <Appear delay={160} style={styles.card}>
              <Text variant="bodyStrong">Daily revenue</Text>
              <Text variant="micro" tone="muted">
                Successful payments per day. Tap a bar for the figure.
              </Text>
              <DailyChart daily={finance.daily} />
            </Appear>

            <Appear delay={220} style={styles.card}>
              <Text variant="bodyStrong">Where it comes from</Text>
              <Breakdown entries={finance.by_purpose} labels={PURPOSE_LABELS} />
            </Appear>

            <Appear delay={260} style={styles.card}>
              <Text variant="bodyStrong">How people pay</Text>
              <Breakdown entries={finance.by_method} labels={METHOD_LABELS} />
            </Appear>

            {finance.plan ? (
              <Appear delay={300} style={styles.card}>
                <View style={styles.planHeader}>
                  <View style={styles.flex}>
                    <Text variant="bodyStrong">{finance.plan.name}</Text>
                    <Text variant="micro" tone="muted">
                      Job seekers only · charged every {formatPeriod(finance.plan.period_hours)} after a{' '}
                      {finance.plan.trial_days}-day free trial. Posting and selling are free.
                    </Text>
                  </View>
                  <Text variant="heading" tone="accent">
                    {formatMoney(finance.plan.amount, finance.plan.currency)}
                  </Text>
                </View>
                <Button
                  label="Change price or trial"
                  variant="secondary"
                  size="sm"
                  icon="pricetag-outline"
                  onPress={() => setEditingPlan(true)}
                />
              </Appear>
            ) : null}

            <Button
              label="Open the payments ledger"
              variant="outline"
              icon="receipt-outline"
              onPress={() => router.push('/admin/payments')}
            />
          </>
        ) : null}
      </ScrollView>

      {finance?.plan ? (
        <PlanEditor
          visible={editingPlan}
          onClose={() => setEditingPlan(false)}
          amount={finance.plan.amount}
          trialDays={finance.plan.trial_days}
        />
      ) : null}
    </AdminScaffold>
  );
}

/* -------------------------------------------------------------------------- */

function Hero({ finance }: { finance: FinanceSummary }) {
  const styles = useThemedStyles(createStyles);
  const gross = useCountUp(Number(finance.gross));
  const net = Number(finance.gross) - Number(finance.refunded);

  return (
    <View style={styles.hero}>
      <Text variant="micro" tone="muted">
        GROSS REVENUE · LAST {finance.days} DAYS
      </Text>
      <Text variant="display">{formatMoney(Math.round(gross))}</Text>
      <Text variant="caption" tone="secondary">
        {finance.successful_count} successful payment{finance.successful_count === 1 ? '' : 's'} · net of
        refunds {formatMoney(net)}
      </Text>
    </View>
  );
}

function Tile({
  icon,
  label,
  value,
  hint,
  index,
  onPress,
}: {
  icon: IconName;
  label: string;
  value: string;
  hint: string;
  index: number;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <Appear index={index} from="scale" style={styles.tileWrap}>
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
        accessibilityRole={onPress ? 'button' : undefined}
      >
        <Icon name={icon} size={18} color={colors.accent} />
        <Text variant="subheading">{value}</Text>
        <Text variant="micro" tone="secondary">
          {label}
        </Text>
        <Text variant="micro" tone="muted">
          {hint}
        </Text>
      </Pressable>
    </Appear>
  );
}

/* --------------------------------------------------------------- the chart */

const CHART_HEIGHT = 132;

/**
 * One series, so one hue and no legend — the card title names it. Bars are
 * anchored to the baseline with a rounded data end, and grow in together when
 * the period changes. Tapping a bar shows its exact figure above the plot.
 */
function DailyChart({ daily }: { daily: FinanceSummary['daily'] }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [selected, setSelected] = useState<number | null>(null);
  const progress = useSharedValue(0);

  const max = useMemo(() => Math.max(1, ...daily.map((day) => Number(day.amount))), [daily]);

  useEffect(() => {
    setSelected(null);
    progress.value = 0;
    progress.value = withTiming(1, { duration: 650, easing: Easing.out(Easing.cubic) });
  }, [daily, progress]);

  if (daily.length === 0) {
    return (
      <Text variant="caption" tone="muted">
        No payments in this period.
      </Text>
    );
  }

  const focus = selected != null ? daily[selected] : null;
  // Thin bars with a 2px gap; very long ranges get thinner bars, never overlap.
  const gap = daily.length > 45 ? 1 : 2;

  return (
    <View style={styles.chart}>
      <View style={styles.readout}>
        {focus ? (
          <>
            <Text variant="captionStrong">{formatMoney(Number(focus.amount))}</Text>
            <Text variant="micro" tone="muted">
              {new Date(focus.day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ·{' '}
              {focus.count} payment{focus.count === 1 ? '' : 's'}
            </Text>
          </>
        ) : (
          <Text variant="micro" tone="muted">
            Peak day {formatMoney(max)}
          </Text>
        )}
      </View>

      <View style={[styles.plot, { gap }]}>
        {daily.map((day, index) => (
          <Bar
            key={day.day}
            ratio={Number(day.amount) / max}
            progress={progress}
            color={selected == null || selected === index ? colors.accent : colors.borderStrong}
            onPress={() => setSelected(selected === index ? null : index)}
          />
        ))}
      </View>

      <View style={styles.axis}>
        <Text variant="micro" tone="muted">
          {new Date(daily[0].day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
        </Text>
        <Text variant="micro" tone="muted">
          Today
        </Text>
      </View>
    </View>
  );
}

function Bar({
  ratio,
  progress,
  color,
  onPress,
}: {
  ratio: number;
  progress: SharedValue<number>;
  color: string;
  onPress: () => void;
}) {
  const styles = useThemedStyles(createStyles);
  // A zero day still gets a hairline so the timeline reads as continuous.
  const height = Math.max(2, ratio * CHART_HEIGHT);

  const animated = useAnimatedStyle(() => ({ height: height * progress.value }));

  return (
    // The hit target is the full column, not just the bar — small days must
    // still be tappable.
    <Pressable onPress={onPress} style={styles.barHit} accessibilityRole="button">
      <Animated.View style={[styles.bar, { backgroundColor: color }, animated]} />
    </Pressable>
  );
}

function Breakdown({ entries, labels }: { entries: Record<string, number>; labels: Record<string, string> }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const rows = Object.entries(entries)
    .map(([key, value]) => ({ key, label: labels[key] ?? key, value: Number(value) }))
    .sort((a, b) => b.value - a.value);
  const total = rows.reduce((sum, row) => sum + row.value, 0);

  if (rows.length === 0) {
    return (
      <Text variant="caption" tone="muted">
        Nothing yet in this period.
      </Text>
    );
  }

  return (
    <View style={styles.breakdown}>
      {rows.map((row, index) => {
        const share = total > 0 ? row.value / total : 0;
        return (
          <Appear key={row.key} index={index} style={styles.breakdownRow}>
            <View style={styles.breakdownLabels}>
              <Text variant="caption">{row.label}</Text>
              <Text variant="captionStrong">
                {formatMoney(row.value)}{' '}
                <Text variant="micro" tone="muted">
                  {Math.round(share * 100)}%
                </Text>
              </Text>
            </View>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.max(2, share * 100)}%`, backgroundColor: colors.accent }]} />
            </View>
          </Appear>
        );
      })}
    </View>
  );
}

/* ----------------------------------------------------------------- pricing */

function PlanEditor({
  visible,
  onClose,
  amount,
  trialDays,
}: {
  visible: boolean;
  onClose: () => void;
  amount: number;
  trialDays: number;
}) {
  const styles = useThemedStyles(createStyles);
  const queryClient = useQueryClient();
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);
  const [price, setPrice] = useState(String(amount));
  const [trial, setTrial] = useState(String(trialDays));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setPrice(String(amount));
      setTrial(String(trialDays));
    }
  }, [visible, amount, trialDays]);

  const save = async () => {
    const nextPrice = Number(price.replace(',', '.'));
    const nextTrial = Number.parseInt(trial, 10);
    if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
      showToast('Enter a price above zero.', 'error');
      return;
    }
    if (!Number.isFinite(nextTrial) || nextTrial < 0) {
      showToast('Enter the trial length in days.', 'error');
      return;
    }

    setSaving(true);
    try {
      await adminApi.updatePlan(nextPrice, nextTrial);
      showToast('Pricing updated. New charges use it straight away.', 'success', 4000);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'finance'] });
      void queryClient.invalidateQueries({ queryKey: ['subscription'] });
      onClose();
    } catch (error) {
      showError(error, 'Could not update pricing.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Subscription pricing" height={0.62}>
      <View style={styles.sheetBody}>
        <Input
          label="Price per period (ZMW)"
          value={price}
          onChangeText={setPrice}
          keyboardType="decimal-pad"
          icon="cash-outline"
        />
        <Input
          label="Free trial (days)"
          value={trial}
          onChangeText={setTrial}
          keyboardType="number-pad"
          icon="gift-outline"
          hint="Applies to accounts created from now on. Existing trials are not shortened."
        />
        <Button label="Save pricing" loading={saving} onPress={() => void save()} />
      </View>
    </BottomSheet>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    content: {
      paddingHorizontal: layout.screenPadding,
      paddingBottom: spacing.huge,
      gap: spacing.lg,
    },
    flex: { flex: 1, gap: 2 },
    pressed: { backgroundColor: colors.surfaceRaised },

    hero: {
      gap: spacing.xs,
      padding: spacing.xl,
      borderRadius: radii.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },

    tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
    tileWrap: { flexGrow: 1, flexBasis: '45%' },
    tile: {
      gap: 2,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },

    card: {
      gap: spacing.sm,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },

    chart: { gap: spacing.sm, marginTop: spacing.sm },
    readout: { minHeight: 36, justifyContent: 'flex-end' },
    plot: {
      height: CHART_HEIGHT,
      flexDirection: 'row',
      alignItems: 'flex-end',
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    barHit: { flex: 1, height: '100%', justifyContent: 'flex-end' },
    bar: { width: '100%', borderTopLeftRadius: 4, borderTopRightRadius: 4 },
    axis: { flexDirection: 'row', justifyContent: 'space-between' },

    breakdown: { gap: spacing.md, marginTop: spacing.sm },
    breakdownRow: { gap: spacing.xs },
    breakdownLabels: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
    track: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceSunken, overflow: 'hidden' },
    fill: { height: '100%', borderRadius: 4 },

    planHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    sheetBody: { gap: spacing.lg, paddingBottom: spacing.xl },
  });
