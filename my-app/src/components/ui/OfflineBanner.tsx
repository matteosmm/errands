import { StyleSheet, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';

import { radii, spacing } from '@/constants/theme';
import { useTheme } from '@/theme';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

import { Icon } from './Icon';
import { Text } from './Text';

/**
 * Shown whenever the device loses connectivity, so the user knows why a screen
 * is stale — rather than staring at data that silently stopped updating.
 */
export function OfflineBanner() {
  const { colors } = useTheme();
  const { isOnline } = useNetworkStatus();

  if (isOnline) return null;

  return (
    <Animated.View entering={FadeInUp.duration(180)} exiting={FadeOutUp.duration(140)}>
      <View style={styles.banner}>
        <Icon name="cloud-offline-outline" size={15} color={colors.warning} />
        <Text variant="caption" style={{ color: colors.warning }}>
          You are offline — showing saved data
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(245, 165, 36, 0.14)',
  },
});

