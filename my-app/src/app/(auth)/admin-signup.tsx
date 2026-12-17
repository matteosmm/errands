import { useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Icon, Input, Text } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useGoBack } from '@/hooks/useGoBack';
import { authApi } from '@/lib/api/auth';
import { toAppError } from '@/lib/api/errors';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { isValidEmail, isValidZambianPhone, normalizePhone } from '@/utils/format';

/**
 * Staff registration.
 *
 * A normal sign-up plus a code, checked against a hash in the database. Without
 * that gate this screen would let anyone grant themselves the ability to
 * suspend accounts and read every user's contact details and ID documents.
 */
export default function AdminSignUpScreen() {
  const router = useRouter();
  const goBack = useGoBack('/(auth)/login');
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const showToast = useUIStore((state) => state.showToast);
  const initialize = useAuthStore((state) => state.initialize);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [adminCode, setAdminCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const validate = () => {
    const next: Record<string, string> = {};
    if (fullName.trim().length < 2) next.fullName = 'Tell us your name.';
    if (!isValidEmail(email)) next.email = 'Enter a valid email address.';
    if (phone.trim() && !isValidZambianPhone(phone)) {
      next.phone = 'Use a Zambian number, e.g. 0977 123 456.';
    }
    if (password.length < 8) next.password = 'Use at least 8 characters.';
    if (adminCode.trim().length < 4) next.adminCode = 'Enter the staff code you were given.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async () => {
    if (submitting || !validate()) return;

    setSubmitting(true);
    try {
      const result = await authApi.signUpAdmin({
        email,
        password,
        fullName,
        phone: phone.trim() ? normalizePhone(phone) : undefined,
        adminCode: adminCode.trim(),
      });

      if (result.needsEmailConfirmation) {
        // Be exact: the account exists but is NOT staff yet.
        showToast(
          'Account created. Confirm your email and sign in, then enter your staff code in Settings → Staff access.',
          'info',
          7000,
        );
        router.replace('/(auth)/login');
        return;
      }

      // Signed in either way. Loading the profile now lets routing take a
      // promoted account straight to the console.
      await initialize();
      if (result.claimError) {
        showToast(
          `Your account was created, but the staff code was not accepted: ${result.claimError} You can try it again in Settings → Staff access.`,
          'error',
          8000,
        );
        return;
      }
      showToast('Staff account ready. Opening the console…', 'success');
    } catch (error) {
      const appError = toAppError(error, 'Could not create your staff account.');
      setErrors({ form: appError.message });
      showToast(appError.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.xxl },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable onPress={() => goBack()} hitSlop={12} style={styles.back} accessibilityRole="button">
          <Icon name="chevron-back" size={22} color={colors.textPrimary} />
        </Pressable>

        <View style={styles.header}>
          <View style={styles.shield}>
            <Icon name="shield-half-outline" size={22} color={colors.accent} />
          </View>
          <Text variant="title">Staff sign-up</Text>
          <Text variant="body" tone="secondary">
            For moderators and administrators. You will need the staff code from
            whoever runs the platform.
          </Text>
        </View>

        <View style={styles.form}>
          <Input
            label="Full name"
            value={fullName}
            onChangeText={setFullName}
            autoCapitalize="words"
            icon="person-outline"
            error={errors.fullName}
          />

          <Input
            label="Email"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            icon="mail-outline"
            error={errors.email}
          />

          <Input
            label="Phone number"
            value={phone}
            onChangeText={setPhone}
            placeholder="0977 123 456"
            keyboardType="phone-pad"
            icon="call-outline"
            error={errors.phone}
          />

          <Input
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder="At least 8 characters"
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            icon="lock-closed-outline"
            rightIcon={showPassword ? 'eye-off-outline' : 'eye-outline'}
            onRightIconPress={() => setShowPassword((value) => !value)}
            error={errors.password}
          />

          <Input
            label="Staff code"
            value={adminCode}
            onChangeText={setAdminCode}
            placeholder="Provided by the platform owner"
            autoCapitalize="characters"
            autoCorrect={false}
            icon="key-outline"
            error={errors.adminCode}
            hint="Checked against the server. Never stored on this device."
          />

          {errors.form ? (
            <Text variant="caption" tone="danger">
              {errors.form}
            </Text>
          ) : null}

          <Button label="Create staff account" onPress={handleSubmit} loading={submitting} />
        </View>

        <View style={styles.notice}>
          <Icon name="information-circle-outline" size={16} color={colors.textMuted} />
          <Text variant="caption" tone="muted" style={styles.flexText}>
            Staff accounts can suspend users, remove errands and view ID documents. Every action is
            recorded in the audit log against your name.
          </Text>
        </View>

        <View style={styles.notice}>
          <Icon name="key-outline" size={16} color={colors.textMuted} />
          <Text variant="caption" tone="muted" style={styles.flexText}>
            Already have an Errands account? Sign in with it, then open Settings → Staff access and
            enter your code there — no second account needed.
          </Text>
        </View>

        <View style={styles.footer}>
          <Text variant="body" tone="secondary">
            Not staff?
          </Text>
          <Text
            variant="bodyStrong"
            tone="accent"
            onPress={() => router.replace('/(auth)/register')}
            accessibilityRole="link"
          >
            Create a normal account
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    flex: { flex: 1, backgroundColor: colors.background },
    content: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: layout.screenPadding, gap: spacing.xxl, flexGrow: 1 },
    back: { alignSelf: 'flex-start' },
    header: { gap: spacing.sm, alignItems: 'flex-start' },
    shield: {
      width: 46,
      height: 46,
      borderRadius: 23,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeSoft,
      marginBottom: spacing.sm,
    },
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
    flexText: { flex: 1 },
    footer: {
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      gap: spacing.xs,
      marginTop: 'auto',
    },
  });
