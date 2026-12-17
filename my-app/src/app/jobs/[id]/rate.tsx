import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, Button, Card, Icon, Input, RatingInput, Text } from '@/components/ui';
import { layout, spacing } from '@/constants/theme';
import { useJob, useSubmitRating } from '@/hooks/queries';
import { useAuthStore } from '@/store/authStore';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

const PROMPTS = [
  'What went wrong?',
  'What could have been better?',
  'How was it overall?',
  'What went well?',
  'What made this great?',
];

export default function RateJobScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { id } = useLocalSearchParams<{ id: string }>();
  const goBack = useGoBack('/jobs');
  const insets = useSafeAreaInsets();

  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const jobQuery = useJob(id);
  const submit = useSubmitRating();

  const [stars, setStars] = useState(0);
  const [review, setReview] = useState('');

  const job = jobQuery.data;
  const isClient = job?.client_id === userId;
  const counterparty = isClient ? job?.worker : job?.client;

  const handleSubmit = async () => {
    if (!id || stars === 0) return;
    await submit.mutateAsync({ jobId: id, stars, review: review.trim() || undefined });
    goBack();
  };

  if (job?.my_rating) {
    return (
      <View style={[styles.screen, styles.center, { paddingTop: insets.top }]}>
        <Icon name="checkmark-circle" size={40} color={colors.success} />
        <Text variant="heading" center>
          Already rated
        </Text>
        <Text variant="body" tone="secondary" center>
          You have given feedback for this job.
        </Text>
        <Button label="Go back" variant="secondary" fullWidth={false} onPress={() => goBack()} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.sm }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
            <Icon name="chevron-back" size={24} color={colors.textPrimary} />
          </Pressable>
          <Text variant="heading">Rate this job</Text>
        </View>

        <Card>
          <View style={styles.party}>
            <Avatar uri={counterparty?.avatar_url} name={counterparty?.full_name} size={64} />
            <Text variant="subheading">{counterparty?.full_name ?? 'Errands user'}</Text>
            <Text variant="caption" tone="muted" center>
              {job?.errand?.title ?? 'Completed errand'}
            </Text>
          </View>

          <View style={styles.starsBlock}>
            <RatingInput value={stars} onChange={setStars} />
            <Text variant="caption" tone="secondary" center>
              {stars === 0 ? 'Tap to rate' : (PROMPTS[stars - 1] ?? '')}
            </Text>
          </View>
        </Card>

        <Input
          label="Review (optional)"
          value={review}
          onChangeText={setReview}
          placeholder="Was the work done well? Were they on time? Would you work with them again?"
          multiline
          maxLength={1500}
          hint={`${review.length}/1500`}
        />

        <Text variant="caption" tone="muted">
          Ratings are public and permanent. You can only rate a job once.
        </Text>

        <Button
          label="Submit rating"
          disabled={stars === 0}
          loading={submit.isPending}
          onPress={() => void handleSubmit()}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  center: { alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.xl },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  party: { alignItems: 'center', gap: spacing.sm },
  starsBlock: {
    gap: spacing.md,
    marginTop: spacing.xl,
    paddingTop: spacing.xl,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
