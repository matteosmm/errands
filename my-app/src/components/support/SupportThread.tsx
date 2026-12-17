import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Appear, PressableScale } from '@/components/motion';
import { Icon, Text } from '@/components/ui';
import { layout, radii, spacing, typography } from '@/constants/theme';
import { supportKeys, useTicketMessages } from '@/hooks/useSupport';
import { supportApi } from '@/lib/api/support';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { SupportMessageRow } from '@/types/database';
import { formatDateTime } from '@/utils/format';

/**
 * The conversation on a support request, used by both sides.
 *
 * `perspective` decides which bubbles sit on the right: a member's own words,
 * or — in the console — the staff team's, whichever staff member wrote them.
 */
export function SupportThread({
  ticketId,
  perspective,
  closed = false,
  header,
}: {
  ticketId: string;
  perspective: 'member' | 'staff';
  closed?: boolean;
  header?: ReactNode;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const showError = useUIStore((state) => state.showError);

  const messagesQuery = useTicketMessages(ticketId);
  const messages = messagesQuery.data ?? [];
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<FlatList<SupportMessageRow>>(null);

  // Opening the thread is reading it.
  useEffect(() => {
    void supportApi.markRead(ticketId).then(() => {
      void queryClient.invalidateQueries({ queryKey: ['support', 'mine'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'tickets'] });
    });
  }, [ticketId, messages.length, queryClient]);

  const send = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const saved = await supportApi.reply(ticketId, body);
      setDraft('');
      queryClient.setQueryData<SupportMessageRow[]>(supportKeys.messages(ticketId), (current = []) =>
        current.some((message) => message.id === saved.id) ? current : [...current, saved],
      );
      void queryClient.invalidateQueries({ queryKey: supportKeys.ticket(ticketId) });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'tickets'] });
      void queryClient.invalidateQueries({ queryKey: ['support', 'mine'] });
    } catch (error) {
      showError(error, 'Message not sent.');
    } finally {
      setSending(false);
    }
  };

  const isMine = (message: SupportMessageRow) =>
    perspective === 'staff' ? message.is_staff : !message.is_staff;

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {messagesQuery.isPending ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.lime} />
        </View>
      ) : (
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListHeaderComponent={header ? <View style={styles.header}>{header}</View> : null}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
          renderItem={({ item }) => {
            const mine = isMine(item);
            return (
              <Appear from="fade" style={[styles.row, mine ? styles.rowMine : styles.rowTheirs]}>
                <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}>
                  {!mine ? (
                    <Text variant="micro" tone="accent">
                      {item.is_staff ? 'Errands support' : 'Member'}
                    </Text>
                  ) : null}
                  <Text variant="body" tone={mine ? 'inverse' : 'primary'}>
                    {item.body}
                  </Text>
                  <Text variant="micro" tone={mine ? 'inverse' : 'muted'} style={styles.time}>
                    {formatDateTime(item.created_at)}
                  </Text>
                </View>
              </Appear>
            );
          }}
        />
      )}

      {closed && perspective === 'member' ? (
        <View style={[styles.closedBar, { paddingBottom: insets.bottom + spacing.md }]}>
          <Icon name="lock-closed-outline" size={16} color={colors.textMuted} />
          <Text variant="caption" tone="muted" style={styles.flex}>
            This request is closed. Open a new one if you still need help.
          </Text>
        </View>
      ) : (
        <View style={[styles.composer, { paddingBottom: insets.bottom + spacing.md }]}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={perspective === 'staff' ? 'Reply to the member…' : 'Add a message…'}
            placeholderTextColor={colors.textMuted}
            selectionColor={colors.lime}
            multiline
            maxLength={4000}
            style={styles.input}
          />
          <PressableScale
            onPress={() => void send()}
            disabled={!draft.trim() || sending}
            haptic="light"
            style={[styles.send, (!draft.trim() || sending) && styles.sendDisabled]}
            accessibilityLabel="Send"
          >
            {sending ? (
              <ActivityIndicator size="small" color={colors.textInverse} />
            ) : (
              <Icon name="send" size={17} color={colors.textInverse} />
            )}
          </PressableScale>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    flex: { flex: 1 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    list: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.lg, gap: spacing.sm },
    header: { paddingBottom: spacing.md },

    row: { flexDirection: 'row' },
    rowMine: { justifyContent: 'flex-end' },
    rowTheirs: { justifyContent: 'flex-start' },
    bubble: {
      maxWidth: '84%',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      borderRadius: radii.lg,
      gap: spacing.xs,
    },
    bubbleMine: { backgroundColor: colors.lime, borderBottomRightRadius: radii.xs },
    bubbleTheirs: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderBottomLeftRadius: radii.xs,
    },
    time: { opacity: 0.75, alignSelf: 'flex-end' },

    composer: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: spacing.sm,
      paddingHorizontal: layout.screenPadding,
      paddingTop: spacing.md,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      backgroundColor: colors.surface,
    },
    input: {
      flex: 1,
      maxHeight: 140,
      minHeight: 44,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      borderRadius: radii.lg,
      backgroundColor: colors.surfaceRaised,
      color: colors.textPrimary,
      fontSize: typography.body.fontSize,
    },
    send: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
    },
    sendDisabled: { opacity: 0.45 },
    closedBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: layout.screenPadding,
      paddingTop: spacing.md,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
  });
