import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Icon, Input, Text } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { REPORT_REASONS, reportsApi } from '@/lib/api/reports';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import type { ReportReason, ReportTarget } from '@/types/database';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

const TARGET_LABELS: Record<ReportTarget, string> = {
  user: 'this user',
  errand: 'this errand',
  message: 'this message',
  review: 'this review',
};

export default function ReportScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { type, id } = useLocalSearchParams<{ type?: ReportTarget; id?: string }>();
  const goBack = useGoBack('/(tabs)');
  const insets = useSafeAreaInsets();
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  const userId = useAuthStore((state) => state.session?.user.id ?? null);

  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const targetType: ReportTarget = type ?? 'errand';

  const handleSubmit = async () => {
    if (!reason || !id || !userId) return;

    setSubmitting(true);
    try {
      await reportsApi.submit({
        reporterId: userId,
        targetType,
        targetId: id,
        reason,
        details,
      });
      showToast('Report submitted. Our team will review it.', 'success', 4000);
      goBack();
    } catch (error) {
      showError(error, 'Could not submit your report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.lg }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <Text variant="title">Report {TARGET_LABELS[targetType]}</Text>
          <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Close">
            <Icon name="close" size={24} color={colors.textSecondary} />
          </Pressable>
        </View>

        <Text variant="body" tone="secondary">
          Reports are private. Our team reviews every one and may suspend accounts that break the
          rules.
        </Text>

        <View style={styles.reasons}>
          {REPORT_REASONS.map((option) => {
            const selected = reason === option.value;
            return (
              <Pressable
                key={option.value}
                onPress={() => setReason(option.value)}
                style={[styles.reason, selected && styles.reasonSelected]}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
              >
                <View style={[styles.radio, selected && styles.radioSelected]}>
                  {selected ? <View style={styles.radioDot} /> : null}
                </View>
                <View style={styles.flex}>
                  <Text variant="bodyStrong">{option.label}</Text>
                  <Text variant="micro" tone="muted">
                    {option.hint}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>

        <Input
          label="What happened?"
          value={details}
          onChangeText={setDetails}
          placeholder="Add anything that helps us understand the problem."
          multiline
          maxLength={2000}
          hint={`${details.length}/2000`}
        />

        <Button
          label="Submit report"
          disabled={!reason}
          loading={submitting}
          onPress={() => void handleSubmit()}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.xl },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reasons: { gap: spacing.sm },
  reason: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  reasonSelected: { borderColor: colors.lime, backgroundColor: colors.surfaceRaised },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioSelected: { borderColor: colors.lime },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.lime },
  flex: { flex: 1 },
});
