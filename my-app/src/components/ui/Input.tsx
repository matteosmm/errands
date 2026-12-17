import { useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { radii, spacing, typography } from '@/constants/theme';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

export type InputProps = Omit<TextInputProps, 'style'> & {
  label?: string;
  hint?: string;
  error?: string | null;
  icon?: IconName;
  rightIcon?: IconName;
  onRightIconPress?: () => void;
  rightIconLabel?: string;
  containerStyle?: StyleProp<ViewStyle>;
  /** Renders a fixed prefix inside the field, e.g. "K" for money. */
  prefix?: string;
};

const WEB_NO_OUTLINE = { outlineStyle: 'none' } as unknown as TextStyle;

export function Input({
  label,
  hint,
  error,
  icon,
  rightIcon,
  onRightIconPress,
  rightIconLabel,
  containerStyle,
  prefix,
  multiline,
  onFocus,
  onBlur,
  ...rest
}: InputProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [focused, setFocused] = useState(false);

  return (
    <View style={[styles.container, containerStyle]}>
      {label ? (
        <Text variant="captionStrong" tone="secondary" style={styles.label}>
          {label}
        </Text>
      ) : null}

      <View
        style={[
          styles.field,
          multiline && styles.multiline,
          focused && styles.focused,
          Boolean(error) && styles.errored,
        ]}
      >
        {icon ? (
          <Icon name={icon} size={18} color={focused ? colors.accent : colors.textMuted} />
        ) : null}
        {prefix ? (
          <Text variant="bodyStrong" tone="secondary">
            {prefix}
          </Text>
        ) : null}

        <TextInput
          {...rest}
          accessibilityLabel={rest.accessibilityLabel ?? label}
          multiline={multiline}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.lime}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          // The field draws its own focus ring; the browser's would double it.
          style={[styles.input, multiline && styles.inputMultiline, Platform.OS === 'web' && WEB_NO_OUTLINE]}
        />

        {rightIcon ? (
          <Pressable onPress={onRightIconPress} accessibilityRole="button"
            accessibilityLabel={rightIconLabel ?? (rightIcon === 'eye-outline' ? 'Show password' : rightIcon === 'eye-off-outline' ? 'Hide password' : 'Field action')}
            style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={rightIcon} size={18} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>

      {error ? (
        <Text variant="caption" tone="danger" style={styles.helper}>
          {error}
        </Text>
      ) : hint ? (
        <Text variant="caption" tone="muted" style={styles.helper}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  container: { gap: spacing.sm },
  label: { marginLeft: spacing.xs },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 52,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  multiline: { alignItems: 'flex-start', paddingVertical: spacing.md, minHeight: 120 },
  focused: { borderColor: colors.accent, backgroundColor: colors.surface, boxShadow: `0 0 0 3px ${colors.limeSoft}` },
  errored: { borderColor: colors.danger },
  input: {
    flex: 1,
    minWidth: 0,
    color: colors.textPrimary,
    fontSize: typography.body.fontSize,
    paddingVertical: spacing.md,
  },
  inputMultiline: { textAlignVertical: 'top', paddingVertical: 0 },
  helper: { marginLeft: spacing.xs },
});
