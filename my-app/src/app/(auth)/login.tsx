import { Link, useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandFooter } from '@/components/brand/BrandFooter';
import { BrandMark } from '@/components/brand/BrandMark';
import { Appear, AuroraBackground } from '@/components/motion';
import { Button, Icon, Input, Text, type IconName } from '@/components/ui';
import { spacing } from '@/constants/theme';
import { authApi } from '@/lib/api/auth';
import { toAppError } from '@/lib/api/errors';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import { isValidEmail } from '@/utils/format';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

const TRUST: { icon: IconName; label: string }[] = [
  { icon: 'shield-checkmark-outline', label: 'Verified profiles' },
  { icon: 'cash-outline', label: 'Pay in Kwacha' },
  { icon: 'pricetag-outline', label: 'Free to post' },
];

export default function LoginScreen() {
  const styles = useThemedStyles(createStyles);
  const { colors, isDark, elevation } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const showToast = useUIStore((state) => state.showToast);
  const initialize = useAuthStore((state) => state.initialize);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});

  const validate = () => {
    const next: typeof errors = {};
    if (!isValidEmail(email)) next.email = 'Enter a valid email address.';
    if (password.length < 6) next.password = 'Password must be at least 6 characters.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async () => {
    if (submitting || !validate()) return;

    setSubmitting(true);
    setErrors({});
    try {
      await authApi.signIn({ email, password });
      // The auth listener picks the session up; refresh so routing has a profile.
      await initialize();
    } catch (error) {
      const appError = toAppError(error, 'Could not sign you in.');
      setErrors({ form: appError.message });
      showToast(appError.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <AuroraBackground
        colors={
          isDark
            ? ['rgba(139, 224, 78, 0.12)', 'rgba(79, 169, 245, 0.08)', 'rgba(139, 224, 78, 0.06)']
            : ['rgba(139, 224, 78, 0.26)', 'rgba(79, 169, 245, 0.14)', 'rgba(250, 204, 21, 0.12)']
        }
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + spacing.huge, paddingBottom: insets.bottom + spacing.xxl },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Appear from="scale">
            <BrandMark size={32} underline={false} />
          </Appear>
          <Appear index={1}>
            <Text variant="display" accessibilityRole="header">Welcome back.</Text>
          </Appear>
          <Appear index={2}>
            <Text variant="body" tone="secondary" style={styles.subtitle}>
              Sign in to find help, earn locally, and keep your day moving.
            </Text>
          </Appear>
          <Appear index={3} style={styles.trustRow}>
            {TRUST.map((item) => (
              <View key={item.label} style={styles.trustPill}>
                <Icon name={item.icon} size={13} color={colors.accent} />
                <Text variant="micro" tone="secondary">{item.label}</Text>
              </View>
            ))}
          </Appear>
        </View>

        <Appear index={4} style={[styles.form, elevation.floating]}>
          <Input
            label="Email"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
            icon="mail-outline"
            error={errors.email}
          />

          <Input
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder="Your password"
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoComplete="password"
            textContentType="password"
            icon="lock-closed-outline"
            rightIcon={showPassword ? 'eye-off-outline' : 'eye-outline'}
            onRightIconPress={() => setShowPassword((value) => !value)}
            error={errors.password}
            onSubmitEditing={handleSubmit}
            returnKeyType="go"
          />

          <Link href="/(auth)/forgot-password" asChild>
            <Text variant="captionStrong" tone="accent" style={styles.forgot}>
              Forgot password?
            </Text>
          </Link>

          {errors.form ? (
            <Text variant="caption" tone="danger">
              {errors.form}
            </Text>
          ) : null}

          <Button label="Sign in" icon="arrow-forward" iconPosition="right" size="lg" onPress={handleSubmit} loading={submitting} />
        </Appear>

        <View style={styles.footer}>
          <Text variant="body" tone="secondary">
            New to Errands?
          </Text>
          <Text
            variant="bodyStrong"
            tone="accent"
            onPress={() => router.push('/(auth)/register')}
            accessibilityRole="link"
          >
            Create an account
          </Text>
        </View>

        <Text
          variant="caption"
          tone="muted"
          center
          onPress={() => router.push('/(auth)/admin-signup')}
          accessibilityRole="link"
        >
          Staff sign-up
        </Text>

        <BrandFooter />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: spacing.xl, gap: spacing.huge, flexGrow: 1 },
  header: { gap: spacing.lg },
  subtitle: { maxWidth: 320 },
  trustRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  trustPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.border,
  },
  form: { gap: spacing.xl, padding: spacing.xl, backgroundColor: colors.surface, borderRadius: 24, borderCurve: 'continuous', borderWidth: 1, borderColor: colors.border },
  forgot: { alignSelf: 'flex-end' },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: 'auto',
  },
});
