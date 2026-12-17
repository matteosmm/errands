import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOutUp } from 'react-native-reanimated';

import { radii, spacing } from '@/constants/theme';
import { useFeature } from '@/hooks/useFeatures';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

import { Icon } from './Icon';
import { Text } from './Text';

const DISMISSED_KEY = 'errands.announcement.dismissed';

/**
 * The admin-written banner (Feature controls → Announcement banner).
 *
 * Dismissal is remembered against the exact message, so writing a new
 * announcement shows it again to everyone — including people who closed the
 * previous one.
 */
export function AnnouncementBanner() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const announcement = useFeature('announcement');
  const [dismissed, setDismissed] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    void AsyncStorage.getItem(DISMISSED_KEY)
      .then((value) => setDismissed(value))
      .catch(() => setDismissed(null));
  }, []);

  const message = announcement.message;
  if (!announcement.enabled || !message || dismissed === undefined || dismissed === message) return null;

  return (
    <Animated.View entering={FadeInDown.springify().damping(18)} exiting={FadeOutUp.duration(160)} style={styles.banner}>
      <View style={styles.icon}>
        <Icon name="megaphone" size={16} color={colors.textInverse} />
      </View>
      <Text variant="caption" style={styles.text}>
        {message}
      </Text>
      <Pressable
        onPress={() => {
          setDismissed(message);
          void AsyncStorage.setItem(DISMISSED_KEY, message).catch(() => undefined);
        }}
        hitSlop={10}
        accessibilityLabel="Dismiss announcement"
      >
        <Icon name="close" size={18} color={colors.textMuted} />
      </Pressable>
    </Animated.View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.lg,
      backgroundColor: colors.limeSoft,
      borderWidth: 1,
      borderColor: colors.lime,
    },
    icon: {
      width: 30,
      height: 30,
      borderRadius: 15,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
    },
    text: { flex: 1, color: colors.textPrimary },
  });
