import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { radii } from '@/constants/theme';

import { Icon } from './Icon';
import { Text } from './Text';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

export type AvatarProps = {
  uri?: string | null;
  name?: string | null;
  size?: number;
  verified?: boolean;
  ring?: boolean;
};

function initials(name?: string | null): string {
  if (!name) return '';
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part.charAt(0).toUpperCase()).join('');
}

export function Avatar({ uri, name, size = 44, verified = false, ring = false }: AvatarProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const badgeSize = Math.max(14, Math.round(size * 0.32));

  return (
    <View style={{ width: size, height: size }}>
      <View
        style={[
          styles.frame,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            borderWidth: ring ? 2 : 1,
            borderColor: ring ? colors.lime : colors.border,
          },
        ]}
      >
        {uri ? (
          <Image
            source={{ uri }}
            style={{ width: '100%', height: '100%' }}
            contentFit="cover"
            transition={160}
            // Downscaled decode keeps list scrolling smooth on low-end devices.
            recyclingKey={uri}
            cachePolicy="memory-disk"
          />
        ) : (
          <Text variant={size > 48 ? 'heading' : 'captionStrong'} tone="secondary">
            {initials(name)}
          </Text>
        )}
      </View>

      {verified ? (
        <View
          style={[
            styles.verified,
            { width: badgeSize, height: badgeSize, borderRadius: badgeSize / 2 },
          ]}
        >
          <Icon name="checkmark" size={badgeSize * 0.6} color={colors.textInverse} />
        </View>
      ) : null}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  frame: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: colors.surfaceRaised,
  },
  verified: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.lime,
    borderWidth: 2,
    borderColor: colors.background,
    borderRadius: radii.pill,
  },
});
