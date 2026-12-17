import { useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Icon, Input, Text } from '@/components/ui';
import { spacing } from '@/constants/theme';
import { authApi } from '@/lib/api/auth';
import { toAppError } from '@/lib/api/errors';
import { useUIStore } from '@/store/uiStore';
import { isValidEmail } from '@/utils/format';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

export default function ForgotPasswordScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const goBack = useGoBack('/(auth)/login');
  const insets = useSafeAreaInsets();
  const showToast = useUIStore((state) => state.showToast);

  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (!isValidEmail(email)) {
      setError('Enter a valid email address.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await authApi.resetPassword(email);
      setSent(true);
    } catch (caught) {
      const appError = toAppError(caught, 'Could not start the password reset.');
      setError(appError.message);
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
          <Text variant="title">Reset your password</Text>
          <Text variant="body" tone="secondary">
            {sent
              ? 'If that email is registered, a reset link is on its way. It can take a minute to arrive.'
              : 'Enter the email you signed up with and we will send you a reset link.'}
          </Text>
        </View>

        {sent ? (
          <Button label="Back to sign in" onPress={() => router.replace('/(auth)/login')} />
        ) : (
          <View style={styles.form}>
            <Input
              label="Email"
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              icon="mail-outline"
              error={error}
              onSubmitEditing={handleSubmit}
              returnKeyType="send"
            />
            <Button label="Send reset link" onPress={handleSubmit} loading={submitting} />
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: spacing.xl, gap: spacing.xxl },
  back: { alignSelf: 'flex-start' },
  header: { gap: spacing.sm },
  form: { gap: spacing.xl },
});
