import { useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Appear } from '@/components/motion';
import { Badge, Button, Icon, Input, Text } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useIsAdmin } from '@/hooks/useAdmin';
import { useGoBack } from '@/hooks/useGoBack';
import { authApi } from '@/lib/api/auth';
import { toAppError } from '@/lib/api/errors';
import { useAuthStore } from '@/store/authStore';
import { useStaffViewStore } from '@/store/staffViewStore';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

/**
 * Redeem a staff code from an account that is already signed in.
 *
 * Staff sign-up can only redeem the code straight away when the project hands
 * back a session at sign-up. With email confirmation on, or when the code was
 * mistyped, the account exists as an ordinary member — and until now there was
 * nowhere to enter the code again. This is that place. The code is checked in
 * the database (claim_admin_role) and can only ever promote the caller.
 */
export default function StaffAccessScreen() {
  const router = useRouter();
  const goBack = useGoBack('/settings');
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const showToast = useUIStore((state) => state.showToast);

  const role = useAuthStore((state) => state.profile?.role ?? 'user');
  const refreshProfile = useAuthStore((state) => state.refreshProfile);
  const setViewingAs = useStaffViewStore((state) => state.setViewingAs);
  const isStaff = useIsAdmin();

  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openConsole = () => {
    setViewingAs('staff');
    router.replace('/admin');
  };

  const activate = async () => {
    if (code.trim().length < 4) {
      setError('Enter the staff code you were given.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await authApi.claimAdminRole(code);
      await refreshProfile();
      setCode('');
      showToast('Staff access is on. Opening the console…', 'success');
      openConsole();
    } catch (caught) {
      setError(toAppError(caught, 'That staff code is not valid.').message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.sm }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Pressable onPress={() => goBack()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
            <Icon name="chevron-back" size={24} color={colors.textPrimary} />
          </Pressable>
          <Text variant="heading">Staff access</Text>
        </View>

        <Appear from="scale" style={styles.hero}>
          <View style={styles.shield}>
            <Icon name="shield-half-outline" size={26} color={colors.accent} />
          </View>
          <Text variant="subheading" center>
            {isStaff ? `You are ${role === 'admin' ? 'an administrator' : 'a moderator'}` : 'Activate a staff account'}
          </Text>
          <Text variant="caption" tone="secondary" center style={styles.heroCopy}>
            {isStaff
              ? 'Your account has access to the staff console. Open it below, or keep using the member app.'
              : 'For moderators and administrators. Enter the code you were given by whoever runs Errands.'}
          </Text>
          <Badge label={`Current role: ${role}`} tone={isStaff ? 'accent' : 'neutral'} icon="person-circle-outline" />
        </Appear>

        {isStaff ? (
          <Appear index={1}>
            <Button label="Open the staff console" icon="arrow-forward" iconPosition="right" onPress={openConsole} />
          </Appear>
        ) : (
          <Appear index={1} style={styles.form}>
            <Input
              label="Staff code"
              value={code}
              onChangeText={(value) => {
                setCode(value);
                setError(null);
              }}
              placeholder="Provided by the platform owner"
              autoCapitalize="characters"
              autoCorrect={false}
              icon="key-outline"
              error={error}
              hint={error ? undefined : 'Checked on the server. Never stored on this device.'}
              onSubmitEditing={() => void activate()}
              returnKeyType="go"
            />
            <Button label="Activate staff access" icon="shield-checkmark-outline" loading={busy} onPress={() => void activate()} />
          </Appear>
        )}

        <View style={styles.notice}>
          <Icon name="information-circle-outline" size={16} color={colors.textMuted} />
          <Text variant="caption" tone="muted" style={styles.flex}>
            Staff can suspend users, remove errands and view ID documents. Every action is recorded in the
            audit log against your name. Administrators can also change anyone's role from the console.
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: {
      width: '100%',
      maxWidth: 560,
      alignSelf: 'center',
      paddingHorizontal: layout.screenPadding,
      paddingBottom: spacing.huge,
      gap: spacing.xl,
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    hero: {
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.xl,
      borderRadius: radii.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    shield: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeSoft,
      marginBottom: spacing.xs,
    },
    heroCopy: { maxWidth: 360 },
    form: { gap: spacing.lg },
    notice: {
      flexDirection: 'row',
      gap: spacing.sm,
      padding: spacing.lg,
      borderRadius: radii.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    flex: { flex: 1 },
  });
