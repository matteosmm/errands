import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { radii, spacing } from '@/constants/theme';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

export type SettingsToggleProps = {
  icon?: IconName;
  label: string;
  hint?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
};

export function SettingsToggle({
  icon,
  label,
  hint,
  value,
  onValueChange,
  disabled,
}: SettingsToggleProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.row}>
      {icon ? (
        <View style={styles.icon}>
          <Icon name={icon} size={18} color={colors.accent} />
        </View>
      ) : null}

      <View style={styles.text}>
        <Text variant="body">{label}</Text>
        {hint ? (
          <Text variant="caption" tone="muted">
            {hint}
          </Text>
        ) : null}
      </View>

      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ true: colors.lime, false: colors.borderStrong }}
        thumbColor='#FFFFFF'
      />
    </View>
  );
}

export type SettingsLinkProps = {
  icon?: IconName;
  label: string;
  hint?: string;
  value?: string;
  onPress: () => void;
};

export function SettingsLink({ icon, label, hint, value, onPress }: SettingsLinkProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      accessibilityRole="button"
    >
      {icon ? (
        <View style={styles.icon}>
          <Icon name={icon} size={18} color={colors.accent} />
        </View>
      ) : null}

      <View style={styles.text}>
        <Text variant="body">{label}</Text>
        {hint ? (
          <Text variant="caption" tone="muted">
            {hint}
          </Text>
        ) : null}
      </View>

      {value ? (
        <Text variant="caption" tone="muted">
          {value}
        </Text>
      ) : null}
      <Icon name="chevron-forward" size={16} color={colors.textMuted} />
    </Pressable>
  );
}

export function SettingsGroup({ children }: { children: React.ReactNode }) {
  const styles = useThemedStyles(createStyles);
  return <View style={styles.group}>{children}</View>;
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  group: {
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  pressed: { backgroundColor: colors.surfaceRaised },
  icon: {
    width: 34,
    height: 34,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.limeSoft,
  },
  text: { flex: 1, gap: 2 },
});
