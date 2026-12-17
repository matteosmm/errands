import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Appear, PressableScale } from '@/components/motion';
import { Badge, Button, Chip, ChipGroup, EmptyState, Icon, Input, ListSkeleton, Text } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useGoBack } from '@/hooks/useGoBack';
import { useMyTickets } from '@/hooks/useSupport';
import { isMissingSchema } from '@/lib/api/errors';
import { reportsApi } from '@/lib/api/reports';
import { SUPPORT_CATEGORIES, SUPPORT_STATUS_META, supportApi } from '@/lib/api/support';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { SupportCategory } from '@/types/database';
import { formatRelativeTime } from '@/utils/format';

export default function SupportScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const goBack = useGoBack('/settings/help');
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ new?: string; category?: string }>();
  const queryClient = useQueryClient();
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);
  const userId = useAuthStore((state) => state.session?.user.id ?? null);

  const ticketsQuery = useMyTickets();
  const tickets = ticketsQuery.data ?? [];

  const [composing, setComposing] = useState(params.new === '1');
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<SupportCategory>(
    SUPPORT_CATEGORIES.some((entry) => entry.value === params.category)
      ? (params.category as SupportCategory)
      : 'general',
  );
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);

  const submit = async () => {
    if (subject.trim().length < 3) {
      showToast('Give your request a short title.', 'error');
      return;
    }
    if (body.trim().length < 10) {
      showToast('Tell us a little more so we can help.', 'error');
      return;
    }

    setSending(true);
    try {
      const ticket = await supportApi.open({ subject, category, body });
      setSubject('');
      setBody('');
      setComposing(false);
      void queryClient.invalidateQueries({ queryKey: ['support', 'mine'] });
      router.push(`/settings/support/${ticket.id}` as never);
    } catch (error) {
      // Before the help-desk tables exist, the request still has to reach the
      // team — through the old moderation queue, as the Help screen used to.
      if (isMissingSchema(error) && userId) {
        try {
          await reportsApi.submit({
            reporterId: userId,
            targetType: 'user',
            targetId: userId,
            reason: 'other',
            details: `[Support · ${category}] ${subject.trim()}\n\n${body.trim()}`,
          });
          setSubject('');
          setBody('');
          setComposing(false);
          showToast('Thanks — our team will look into it.', 'success', 4000);
        } catch (fallbackError) {
          showError(fallbackError, 'Could not send your request.');
        }
      } else {
        showError(error, 'Could not send your request.');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text variant="heading" style={styles.flex}>
          Support
        </Text>
        {!composing ? (
          <Button label="New" icon="add" size="sm" fullWidth={false} onPress={() => setComposing(true)} />
        ) : null}
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {composing ? (
          <Appear style={styles.form}>
            <Text variant="subheading">How can we help?</Text>
            <ChipGroup>
              {SUPPORT_CATEGORIES.map((entry) => (
                <Chip
                  key={entry.value}
                  label={entry.label}
                  selected={category === entry.value}
                  onPress={() => setCategory(entry.value)}
                />
              ))}
            </ChipGroup>
            <Input
              label="Title"
              value={subject}
              onChangeText={setSubject}
              placeholder="e.g. I was charged twice"
              maxLength={140}
            />
            <Input
              label="Details"
              value={body}
              onChangeText={setBody}
              placeholder="What happened? Which screen were you on?"
              multiline
              maxLength={4000}
              hint="A real person reads every request. We usually reply within a day."
            />
            <View style={styles.formActions}>
              {tickets.length > 0 ? (
                <Button label="Cancel" variant="ghost" fullWidth={false} onPress={() => setComposing(false)} />
              ) : null}
              <Button label="Send request" icon="send" loading={sending} onPress={() => void submit()} style={styles.flex} />
            </View>
          </Appear>
        ) : null}

        {ticketsQuery.isPending ? (
          <ListSkeleton count={3} />
        ) : tickets.length === 0 && !composing ? (
          <EmptyState
            icon="chatbubbles-outline"
            title="No requests yet"
            message="If something is not working, or you need a hand, our team is here."
            actionLabel="Contact support"
            onAction={() => setComposing(true)}
          />
        ) : (
          tickets.map((ticket, index) => {
            const status = SUPPORT_STATUS_META[ticket.status];
            return (
              <Appear key={ticket.id} index={index}>
                <PressableScale
                  onPress={() => router.push(`/settings/support/${ticket.id}` as never)}
                  style={styles.ticket}
                  accessibilityRole="button"
                >
                  <View style={styles.ticketTop}>
                    {ticket.unread_by_user ? <View style={styles.dot} /> : null}
                    <Text variant="bodyStrong" numberOfLines={1} style={styles.flex}>
                      {ticket.subject}
                    </Text>
                    <Text variant="micro" tone="muted">
                      {formatRelativeTime(ticket.last_message_at)}
                    </Text>
                  </View>
                  <Text variant="caption" tone="secondary" numberOfLines={2}>
                    {ticket.last_message_preview}
                  </Text>
                  <Badge label={status.label} tone={status.tone} />
                </PressableScale>
              </Appear>
            );
          })
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: layout.screenPadding,
      paddingBottom: spacing.lg,
    },
    flex: { flex: 1 },
    content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.md },
    form: {
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      marginBottom: spacing.md,
    },
    formActions: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
    ticket: {
      gap: spacing.sm,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'flex-start',
    },
    ticketTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, alignSelf: 'stretch' },
    dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.lime },
  });
