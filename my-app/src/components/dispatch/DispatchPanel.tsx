import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Appear, PressableScale } from '@/components/motion';
import { Badge, Button, Icon, Text } from '@/components/ui';
import { radii, spacing } from '@/constants/theme';
import { currentPosition, dispatchKeys, useDispatchState } from '@/hooks/useRiderDispatch';
import { dispatchApi } from '@/lib/api/dispatch';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { formatRelativeTime } from '@/utils/format';

import { Radar } from './Radar';

/**
 * Online / offline for an active rider (patch 016). Online, they are offered
 * delivery requests near them one at a time; offline, they are not.
 */
export function DispatchPanel() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.session?.user.id ?? '');
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  const stateQuery = useDispatchState();
  const state = stateQuery.data;
  const online = Boolean(state?.is_online);
  const [switching, setSwitching] = useState(false);

  const toggle = async () => {
    setSwitching(true);
    try {
      if (online) {
        queryClient.setQueryData(dispatchKeys.state(userId), await dispatchApi.setOnline(false));
        showToast('You are offline. No requests will come in.', 'info');
        return;
      }
      const position = await currentPosition();
      if (!position) {
        showToast('Turn on location to go online — requests are matched to where you are.', 'error', 5000);
        return;
      }
      const next = await dispatchApi.setOnline(true, position);
      queryClient.setQueryData(dispatchKeys.state(userId), next);
      showToast(
        next.offer ? 'Online — a request is waiting for you.' : 'You are online. Keep the app open to receive requests.',
        'success',
        4000,
      );
    } catch (error) {
      showError(error, online ? 'Could not go offline.' : 'Could not go online.');
    } finally {
      setSwitching(false);
    }
  };

  if (stateQuery.isError) {
    return (
      <View style={styles.card}>
        <Text variant="caption" tone="secondary">
          {(stateQuery.error as Error).message}
        </Text>
      </View>
    );
  }

  return (
    <Appear style={[styles.card, online && styles.cardOnline]}>
      <View style={styles.top}>
        <Radar
          icon={online ? 'navigate' : 'moon-outline'}
          color={online ? colors.accent : colors.textMuted}
          background={online ? colors.limeSoft : colors.surfaceRaised}
          size={96}
          active={online}
        />
        <View style={styles.flex}>
          <Text variant="subheading">{online ? 'You are online' : 'You are offline'}</Text>
          <Text variant="caption" tone="secondary">
            {online
              ? `Waiting for requests within ${state?.reach_km ?? 10} km${state?.online_since ? ` · since ${formatRelativeTime(state.online_since)}` : ''}`
              : 'Go online to be sent delivery requests near you, one at a time.'}
          </Text>
          {online && state?.waiting_nearby ? (
            <Badge
              label={`${state.waiting_nearby} deliver${state.waiting_nearby === 1 ? 'y' : 'ies'} waiting nearby`}
              tone="accent"
              icon="cube-outline"
              style={styles.badge}
            />
          ) : null}
        </View>
      </View>

      {state?.has_pass === false ? (
        <PressableScale onPress={() => router.push('/subscription')} style={styles.warning} accessibilityRole="button">
          <Icon name="ticket-outline" size={18} color={colors.warning} />
          <Text variant="caption" style={[styles.flex, { color: colors.warning }]}>
            Your Job Seeker Pass has run out, so requests are not sent to you. Renew it to keep riding.
          </Text>
          <Icon name="chevron-forward" size={16} color={colors.warning} />
        </PressableScale>
      ) : null}

      {state?.current_job_id ? (
        <PressableScale onPress={() => router.push(`/jobs/${state.current_job_id}`)} style={styles.current} accessibilityRole="button">
          <Icon name="bicycle" size={18} color={colors.accent} />
          <Text variant="captionStrong" style={styles.flex}>
            You have a delivery in progress — new requests wait until it is done.
          </Text>
          <Icon name="chevron-forward" size={16} color={colors.textMuted} />
        </PressableScale>
      ) : null}

      <Button
        label={online ? 'Go offline' : 'Go online'}
        icon={online ? 'power-outline' : 'radio-outline'}
        variant={online ? 'secondary' : 'primary'}
        size="lg"
        loading={switching}
        onPress={() => void toggle()}
      />

      {online ? (
        <Text variant="micro" tone="muted" center>
          Keep Errands open while you wait. Each request gives you 45 seconds to accept before it goes to the next
          rider.
        </Text>
      ) : null}
    </Appear>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      gap: spacing.lg,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    cardOnline: { borderColor: colors.accent },
    top: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    flex: { flex: 1, minWidth: 0, gap: 2 },
    badge: { marginTop: spacing.xs },
    warning: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radii.md,
      backgroundColor: 'rgba(245, 165, 36, 0.14)',
    },
    current: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radii.md,
      backgroundColor: colors.limeSoft,
    },
  });
