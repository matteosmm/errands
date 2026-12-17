import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Appear, AuroraBackground } from '@/components/motion';
import { Button, Icon, Input, Text } from '@/components/ui';
import { spacing } from '@/constants/theme';
import { useFeature } from '@/hooks/useFeatures';
import { authApi } from '@/lib/api/auth';
import { toAppError } from '@/lib/api/errors';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import { isValidEmail, isValidZambianPhone, normalizePhone } from '@/utils/format';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

/** 0–4: length, mixed case, a digit, a symbol. Guidance only — the server sets the rule. */
function scorePassword(password: string): number {
  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score += 1;
  return Math.min(4, score);
}

const STRENGTH = [
  { label: 'Too short', tone: 'danger' },
  { label: 'Weak', tone: 'danger' },
  { label: 'Fair', tone: 'warning' },
  { label: 'Good', tone: 'success' },
  { label: 'Strong', tone: 'success' },
] as const;

/** A bar that fills and changes colour as the password gets stronger. */
function PasswordStrength({ password }: { password: string }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const score = scorePassword(password);
  const fill = useSharedValue(0);

  useEffect(() => {
    fill.value = withSpring(Math.max(0.08, score / 4), { damping: 16, stiffness: 160 });
  }, [score, fill]);

  const meta = STRENGTH[score];
  const color = colors[meta.tone];
  const barStyle = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }));

  return (
    <View style={styles.strength}>
      <View style={styles.strengthTrack}>
        <Animated.View style={[styles.strengthFill, { backgroundColor: color }, barStyle]} />
      </View>
      <Text variant="micro" style={{ color }}>
        {meta.label}
      </Text>
    </View>
  );
}

export default function RegisterScreen() {
  const { colors, isDark, elevation } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const goBack = useGoBack('/(auth)/login');
  const insets = useSafeAreaInsets();
  const showToast = useUIStore((state) => state.showToast);
  const initialize = useAuthStore((state) => state.initialize);
  // Read before signed-in, which is why app_features is readable by anon.
  const signups = useFeature('new_signups');

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const validate = () => {
    const next: Record<string, string> = {};
    if (fullName.trim().length < 2) next.fullName = 'Tell us your name.';
    if (!isValidEmail(email)) next.email = 'Enter a valid email address.';
    if (phone.trim().length > 0 && !isValidZambianPhone(phone)) {
      next.phone = 'Use a Zambian number, e.g. 0977 123 456.';
    }
    if (password.length < 8) next.password = 'Use at least 8 characters.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async () => {
    if (submitting || !validate()) return;

    setSubmitting(true);
    try {
      const result = await authApi.signUp({
        email,
        password,
        fullName,
        phone: phone.trim() ? normalizePhone(phone) : undefined,
      });

      if (result.needsEmailConfirmation) {
        // Be explicit: nothing is signed in yet, so do not pretend it worked.
        showToast('Check your email to confirm your account, then sign in.', 'info', 5000);
        router.replace('/(auth)/login');
        return;
      }

      await initialize();
    } catch (error) {
      const appError = toAppError(error, 'Could not create your account.');
      setErrors({ form: appError.message });
      showToast(appError.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <AuroraBackground
        colors={
          isDark
            ? ['rgba(139, 224, 78, 0.12)', 'rgba(79, 169, 245, 0.08)', 'rgba(139, 224, 78, 0.06)']
            : ['rgba(139, 224, 78, 0.24)', 'rgba(79, 169, 245, 0.12)', 'rgba(250, 204, 21, 0.12)']
        }
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.xxl },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Pressable onPress={() => goBack()} hitSlop={12} style={styles.back} accessibilityRole="button" accessibilityLabel="Back">
          <Icon name="chevron-back" size={22} color={colors.textPrimary} />
        </Pressable>

        <View style={styles.header}>
          <Appear>
            <Text variant="title">Create your account</Text>
          </Appear>
          <Appear index={1}>
            <Text variant="body" tone="secondary">
              One account lets you post errands and work on them.
            </Text>
          </Appear>
        </View>

        <Appear index={2} style={styles.pricing}>
          <View style={[styles.priceCard, elevation.card]}>
            <View style={styles.priceIcon}>
              <Icon name="megaphone-outline" size={18} color={colors.accent} />
            </View>
            <Text variant="captionStrong">Hiring or selling</Text>
            <Text variant="heading" tone="accent">Free</Text>
            <Text variant="micro" tone="muted">Post errands, jobs and items — always K0.</Text>
          </View>
          <View style={[styles.priceCard, elevation.card]}>
            <View style={styles.priceIcon}>
              <Icon name="briefcase-outline" size={18} color={colors.accent} />
            </View>
            <Text variant="captionStrong">Looking for work</Text>
            <Text variant="heading">2 weeks free</Text>
            <Text variant="micro" tone="muted">Then K10 every 2 weeks to apply.</Text>
          </View>
        </Appear>

        {!signups.enabled ? (
          <View style={[styles.paused, { borderColor: colors.warning }]}>
            <Icon name="pause-circle-outline" size={20} color={colors.warning} />
            <Text variant="caption" style={styles.pausedText}>
              New sign-ups are paused for a little while. Please check back soon — existing accounts can still sign
              in.
            </Text>
          </View>
        ) : null}

        <Appear index={3} style={[styles.form, elevation.floating]}>
          <Input
            label="Full name"
            value={fullName}
            onChangeText={setFullName}
            placeholder="e.g. Chanda Mwale"
            autoCapitalize="words"
            autoComplete="name"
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
            autoComplete="email"
            icon="mail-outline"
            error={errors.email}
          />

          <Input
            label="Phone number"
            value={phone}
            onChangeText={setPhone}
            placeholder="0977 123 456"
            keyboardType="phone-pad"
            autoComplete="tel"
            icon="call-outline"
            hint="Optional, but clients reach you faster with it."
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

          {password.length > 0 ? <PasswordStrength password={password} /> : null}

          {errors.form ? (
            <Text variant="caption" tone="danger">
              {errors.form}
            </Text>
          ) : null}

          <Button
            label="Create account"
            icon="arrow-forward"
            iconPosition="right"
            size="lg"
            onPress={handleSubmit}
            loading={submitting}
            disabled={!signups.enabled}
          />

          <Text variant="caption" tone="muted" center>
            By continuing you agree to the Errands{' '}
            <Text
              variant="caption"
              tone="accent"
              onPress={() => router.push({ pathname: '/settings/legal', params: { doc: 'terms' } })}
              accessibilityRole="link"
            >
              Terms of Service
            </Text>{' '}
            and{' '}
            <Text
              variant="caption"
              tone="accent"
              onPress={() => router.push({ pathname: '/settings/legal', params: { doc: 'privacy' } })}
              accessibilityRole="link"
            >
              Privacy Policy
            </Text>
            .
          </Text>
        </Appear>

        <View style={styles.footer}>
          <Text variant="body" tone="secondary">
            Already have an account?
          </Text>
          <Text
            variant="bodyStrong"
            tone="accent"
            onPress={() => router.replace('/(auth)/login')}
            accessibilityRole="link"
          >
            Sign in
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: spacing.xl, gap: spacing.xxl, flexGrow: 1 },
  back: {
    alignSelf: 'flex-start',
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  header: { gap: spacing.sm },
  pricing: { flexDirection: 'row', gap: spacing.md },
  priceCard: {
    flex: 1,
    gap: 2,
    padding: spacing.lg,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  priceIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.limeSoft,
    marginBottom: spacing.sm,
  },
  form: {
    gap: spacing.lg,
    padding: spacing.xl,
    borderRadius: 24,
    borderCurve: 'continuous',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  strength: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: -spacing.xs },
  strengthTrack: { flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  strengthFill: { height: '100%', borderRadius: 3 },
  paused: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: 14,
    borderWidth: 1,
    backgroundColor: colors.surface,
  },
  pausedText: { flex: 1 },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: 'auto',
  },
});
