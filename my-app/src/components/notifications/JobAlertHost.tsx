import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PulseDot } from '@/components/motion';
import { Icon, Text, type IconName } from '@/components/ui';
import { radii, spacing } from '@/constants/theme';
import { notificationsApi } from '@/lib/api/notifications';
import { BANNER_KINDS, routeForNotification } from '@/lib/notifications';
import { queryKeys } from '@/lib/query/client';
import { useAuthStore } from '@/store/authStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { NotificationRow } from '@/types/database';

type Alert = {
  id: string;
  kind: 'job_match' | 'profile_reminder' | 'rider_code' | 'rider_active' | 'rider_assigned';
  title: string;
  body: string | null;
  data: Record<string, unknown>;
};

/** How long a banner stays before it slides away by itself. */
const VISIBLE_MS = 7000;
/** Alerts that arrived while the app was closed still pop up if this recent. */
const CATCH_UP_MS = 30 * 60_000;
const SHOWN_KEY = 'errands.alerts.shown';

const META: Record<Alert['kind'], { eyebrow: string; icon: IconName; action: string }> = {
  job_match: { eyebrow: 'JOB ALERT · NEAR YOU', icon: 'briefcase', action: 'View job' },
  profile_reminder: { eyebrow: 'GET JOB ALERTS', icon: 'person-circle', action: 'Set up' },
  rider_code: { eyebrow: 'RIDER ACTIVATION', icon: 'key', action: 'Activate' },
  rider_active: { eyebrow: 'RIDER ACCOUNT', icon: 'bicycle', action: 'Open' },
  rider_assigned: { eyebrow: 'RIDER ASSIGNED', icon: 'bicycle', action: 'Track' },
};

function toAlert(row: NotificationRow): Alert | null {
  const data = (row.data ?? {}) as Record<string, unknown>;
  const kind = data.kind;
  if (typeof kind !== 'string' || !BANNER_KINDS.has(kind)) return null;
  return { id: row.id, kind: kind as Alert['kind'], title: row.title, body: row.body, data };
}

async function readShown(): Promise<string[]> {
  try {
    const stored = await AsyncStorage.getItem(SHOWN_KEY);
    return stored ? (JSON.parse(stored) as string[]) : [];
  } catch {
    return [];
  }
}

async function rememberShown(id: string) {
  const shown = await readShown();
  if (shown.includes(id)) return;
  await AsyncStorage.setItem(SHOWN_KEY, JSON.stringify([...shown, id].slice(-60))).catch(() => undefined);
}

/**
 * Pops up job alerts — "New Plumbing job near you" — and the reminder to set a
 * profile up, the moment the server writes them (patch 012).
 *
 * Mounted once at the root, above every screen. Listens on the member's own
 * notifications channel; anything else that arrives only refreshes the bell's
 * unread count. Each alert is shown once per device, including ones that came
 * in while the app was closed.
 */
export function JobAlertHost() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const queryClient = useQueryClient();
  const [queue, setQueue] = useState<Alert[]>([]);

  const enqueue = useCallback((alert: Alert) => {
    setQueue((current) => (current.some((item) => item.id === alert.id) ? current : [...current, alert].slice(-3)));
  }, []);

  // Live: straight from the database as the row is written.
  useEffect(() => {
    if (!userId) {
      setQueue([]);
      return;
    }
    return notificationsApi.subscribe(userId, (row) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.unreadNotifications(userId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications(userId) });
      // A role change (promoted to staff, or staff access removed) arrives as an
      // account update. Reloading the profile lets routing open or close the
      // console straight away — before, the notice said "restart the app".
      // Anything about an errand (a rider assigned, an application…): refresh
      // that errand, its job and its dispatch status wherever they are shown.
      const errandId = (row.data as Record<string, unknown> | null)?.errand_id;
      if (typeof errandId === 'string') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.errand(errandId) });
        void queryClient.invalidateQueries({ queryKey: ['jobs'] });
        void queryClient.invalidateQueries({ queryKey: ['dispatch', 'sender', errandId] });
      }
      if (row.type === 'account_update') {
        void useAuthStore.getState().refreshProfile();
        // Verified, a rider code sent, a rider switched on or off (patch 015).
        void queryClient.invalidateQueries({ queryKey: ['rider'] });
      }
      const alert = toAlert(row);
      if (!alert) return;
      if (process.env.EXPO_OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      enqueue(alert);
    });
  }, [userId, queryClient, enqueue]);

  // Catch-up: unread alerts from while the app was closed, once each.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void (async () => {
      try {
        const [rows, shown] = await Promise.all([notificationsApi.list(userId, 15), readShown()]);
        if (cancelled) return;
        const now = Date.now();
        rows
          .filter((row) => !row.is_read && !shown.includes(row.id))
          .map((row) => ({ row, alert: toAlert(row) }))
          .filter(
            (entry): entry is { row: NotificationRow; alert: Alert } =>
              entry.alert !== null &&
              // Job alerts go stale; reminders and rider codes do not.
              (entry.alert.kind !== 'job_match' || now - new Date(entry.row.created_at).getTime() < CATCH_UP_MS),
          )
          .reverse()
          .forEach(({ alert }) => enqueue(alert));
      } catch {
        // Offline or not migrated yet: nothing to catch up on.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, enqueue]);

  const current = queue[0];
  if (!current) return null;

  return (
    <AlertBanner
      key={current.id}
      alert={current}
      onDone={() => {
        void rememberShown(current.id);
        setQueue((items) => items.slice(1));
      }}
    />
  );
}

/**
 * One banner. Springs down from the top, counts down with a draining bar,
 * and leaves when it is tapped, closed, swiped up or the time runs out.
 */
function AlertBanner({ alert, onDone }: { alert: Alert; onDone: () => void }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, elevation } = useTheme();
  const styles = useThemedStyles(createStyles);
  const meta = META[alert.kind];

  const offset = useSharedValue(-180);
  const drag = useSharedValue(0);
  const remaining = useSharedValue(1);
  const leaving = useRef(false);

  const finish = useCallback(() => onDone(), [onDone]);

  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    offset.value = withTiming(-200, { duration: 220, easing: Easing.in(Easing.cubic) }, (done) => {
      if (done) runOnJS(finish)();
    });
  }, [offset, finish]);

  useEffect(() => {
    offset.value = withSpring(0, { damping: 16, stiffness: 180, mass: 0.8 });
    remaining.value = withTiming(0, { duration: VISIBLE_MS, easing: Easing.linear }, (done) => {
      if (done) runOnJS(leave)();
    });
  }, [offset, remaining, leave]);

  const open = () => {
    void notificationsApi.markRead(alert.id).catch(() => undefined);
    const route = routeForNotification(alert.data);
    leave();
    if (route) router.push(route as never);
  };

  const swipe = Gesture.Pan()
    .onUpdate((event) => {
      drag.value = Math.min(0, event.translationY);
    })
    .onEnd((event) => {
      if (event.translationY < -36 || event.velocityY < -500) {
        runOnJS(leave)();
      } else {
        drag.value = withSpring(0);
      }
    });

  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: offset.value + drag.value }],
    opacity: 1 + Math.max(-1, (offset.value + drag.value) / 200),
  }));
  const barStyle = useAnimatedStyle(() => ({ width: `${remaining.value * 100}%` }));

  const urgent = alert.data.is_urgent === true;
  const accent = urgent ? colors.danger : colors.accent;

  return (
    <View pointerEvents="box-none" style={[styles.host, { top: insets.top + spacing.sm }]}>
      <GestureDetector gesture={swipe}>
        <Animated.View style={[styles.card, elevation.floating, cardStyle]} accessibilityRole="alert">
          {/* Siblings, not nested: on the web each becomes a <button>, and
              buttons cannot contain buttons. */}
          <View style={styles.row}>
            <Pressable onPress={open} style={styles.main} accessibilityRole="button" accessibilityLabel={`${alert.title}. ${meta.action}`}>
              <View style={[styles.icon, { backgroundColor: urgent ? 'rgba(255, 92, 92, 0.14)' : colors.limeSoft }]}>
                <Icon name={meta.icon} size={20} color={accent} />
                {alert.kind === 'job_match' ? (
                  <View style={styles.live}>
                    <PulseDot color={urgent ? colors.danger : colors.lime} size={8} />
                  </View>
                ) : null}
              </View>

              <View style={styles.text}>
                <Text variant="micro" style={[styles.eyebrow, { color: accent }]}>
                  {meta.eyebrow}
                </Text>
                <Text variant="bodyStrong" numberOfLines={1}>
                  {alert.title}
                </Text>
                {alert.body ? (
                  <Text variant="caption" tone="secondary" numberOfLines={2}>
                    {alert.body}
                  </Text>
                ) : null}
              </View>
            </Pressable>

            <View style={styles.side}>
              <Pressable onPress={leave} hitSlop={10} accessibilityRole="button" accessibilityLabel="Dismiss" style={styles.close}>
                <Icon name="close" size={16} color={colors.textMuted} />
              </Pressable>
              <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={meta.action} style={styles.cta}>
                <Text variant="micro" style={styles.ctaText}>
                  {meta.action}
                </Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.track}>
            <Animated.View style={[styles.bar, { backgroundColor: accent }, barStyle]} />
          </View>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    host: {
      position: 'absolute',
      left: spacing.md,
      right: spacing.md,
      alignItems: 'center',
      zIndex: 2000,
    },
    card: {
      width: '100%',
      maxWidth: 560,
      borderRadius: radii.lg,
      borderCurve: 'continuous',
      overflow: 'hidden',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    row: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.sm, padding: spacing.md, paddingRight: spacing.sm },
    main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    icon: {
      width: 44,
      height: 44,
      borderRadius: radii.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    live: { position: 'absolute', top: -3, right: -3 },
    text: { flex: 1, minWidth: 0, gap: 1 },
    eyebrow: { letterSpacing: 1 },
    side: { alignItems: 'flex-end', justifyContent: 'space-between', alignSelf: 'stretch', gap: spacing.sm },
    close: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
    cta: {
      paddingHorizontal: spacing.md,
      paddingVertical: 5,
      borderRadius: radii.pill,
      backgroundColor: colors.lime,
    },
    ctaText: { color: colors.onPrimary },
    track: { height: 3, backgroundColor: colors.surfaceRaised },
    bar: { height: '100%' },
  });
