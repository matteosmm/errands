import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Appear } from '@/components/motion';
import { Text } from '@/components/ui';
import { radii, spacing } from '@/constants/theme';
import { dispatchKeys } from '@/hooks/useRiderDispatch';
import { dispatchApi } from '@/lib/api/dispatch';
import { queryKeys } from '@/lib/query/client';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

import { Radar } from './Radar';

/** How often the sender's screen moves dispatch on while they wait. */
const POLL_MS = 6_000;

/**
 * "Finding you a rider" — the sender's view of dispatch (patch 016).
 *
 * Polling here is not only for display: each check moves the request on to the
 * next rider when the current one lets it expire, so a sender watching the
 * screen is never stuck behind a rider who walked away from their phone.
 */
export function SenderDispatchStatus({ errandId }: { errandId: string }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: dispatchKeys.sender(errandId),
    queryFn: () => dispatchApi.advance(errandId),
    refetchInterval: (current) => (current.state.data?.state === 'assigned' || current.state.data?.state === 'closed' ? false : POLL_MS),
    retry: false,
  });

  const status = query.data;

  // Assigned: refresh the errand so the page shows the job and the rider.
  useEffect(() => {
    if (status?.state === 'assigned') {
      void queryClient.invalidateQueries({ queryKey: queryKeys.errand(errandId) });
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
    }
  }, [status?.state, errandId, queryClient]);

  // Seconds left on the current rider's decision.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (status?.state !== 'offered') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [status?.state]);

  // Patch 016 not run, or not this sender's errand: say nothing rather than an error.
  if (query.isError || !status || status.state === 'closed' || status.state === 'assigned') return null;

  const secondsLeft =
    status.state === 'offered' ? Math.max(0, Math.ceil((new Date(status.expires_at).getTime() - now) / 1000)) : 0;

  const title =
    status.state === 'offered'
      ? 'A rider is looking at your request'
      : status.state === 'unlocated'
        ? 'This delivery has no pickup pin'
        : 'Finding you a rider';

  const detail =
    status.state === 'offered'
      ? `${status.distance_km != null ? `${status.distance_km} km from the pickup · ` : ''}${secondsLeft}s to accept${status.tried > 1 ? ` · rider ${status.tried} asked` : ''}`
      : status.state === 'unlocated'
        ? 'Riders cannot be matched without a pickup location. Riders can still apply.'
        : status.online_nearby > 0
          ? `${status.online_nearby} rider${status.online_nearby === 1 ? '' : 's'} online nearby — asking the nearest free one first.`
          : 'No riders online near the pickup right now. The first one to come online nearby gets your request, and riders can still apply.';

  return (
    <Appear from="scale" style={[styles.card, status.state === 'offered' && styles.cardLive]}>
      <Radar
        icon={status.state === 'offered' ? 'bicycle' : 'search'}
        color={status.state === 'unlocated' ? colors.textMuted : colors.accent}
        background={colors.limeSoft}
        size={84}
        active={status.state === 'searching' || status.state === 'offered'}
      />
      <View style={styles.flex}>
        <Text variant="subheading">{title}</Text>
        <Text variant="caption" tone="secondary">
          {detail}
        </Text>
        {status.state === 'offered' ? (
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${Math.min(100, (secondsLeft / 45) * 100)}%`, backgroundColor: colors.lime }]} />
          </View>
        ) : null}
      </View>
    </Appear>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    cardLive: { borderColor: colors.accent },
    flex: { flex: 1, minWidth: 0, gap: spacing.xs },
    track: { height: 5, borderRadius: 3, backgroundColor: colors.surfaceRaised, overflow: 'hidden', marginTop: spacing.xs },
    fill: { height: '100%', borderRadius: 3 },
  });
