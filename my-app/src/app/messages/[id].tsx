import { format, isSameDay, isToday, isYesterday, parseISO } from 'date-fns';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  ZoomIn,
  ZoomOut,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale, springs } from '@/components/motion';
import { Avatar, BottomSheet, EmptyState, Icon, Text, type IconName } from '@/components/ui';
import { layout, radii, spacing, typography } from '@/constants/theme';
import { useConversation } from '@/hooks/queries';
import { useFeature } from '@/hooks/useFeatures';
import { useGoBack } from '@/hooks/useGoBack';
import { useImagePicker } from '@/hooks/useImagePicker';
import { chatApi, DELETED_BODY, EDIT_WINDOW_MS, joinChatRoom } from '@/lib/api/chat';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { Message } from '@/types/models';
import { formatClockTime, formatRelativeTime } from '@/utils/format';
import { confirmAction } from '@/utils/confirm';

const PAGE = 30;
/** How long "typing…" survives without a fresh signal. */
const TYPING_TTL_MS = 3500;
/** Messages closer together than this from one sender read as one burst. */
const BURST_MS = 4 * 60 * 1000;

type Row =
  | { kind: 'message'; key: string; message: Message; burstStart: boolean; burstEnd: boolean }
  | { kind: 'day'; key: string; label: string };

function dayLabel(iso: string): string {
  const date = parseISO(iso);
  if (isToday(date)) return 'Today';
  if (isYesterday(date)) return 'Yesterday';
  return format(date, 'EEEE d MMMM');
}

/**
 * Messages arrive newest-first (the list is inverted), so a day header belongs
 * *after* the last message of that day in array order — which renders above it.
 */
function buildRows(messages: Message[]): Row[] {
  const rows: Row[] = [];
  messages.forEach((message, index) => {
    const newer = messages[index - 1];
    const older = messages[index + 1];
    const sameAsOlder =
      older &&
      older.sender_id === message.sender_id &&
      older.type !== 'system' &&
      Math.abs(new Date(message.created_at).getTime() - new Date(older.created_at).getTime()) < BURST_MS &&
      isSameDay(parseISO(message.created_at), parseISO(older.created_at));
    const sameAsNewer =
      newer &&
      newer.sender_id === message.sender_id &&
      newer.type !== 'system' &&
      Math.abs(new Date(newer.created_at).getTime() - new Date(message.created_at).getTime()) < BURST_MS &&
      isSameDay(parseISO(message.created_at), parseISO(newer.created_at));

    rows.push({
      kind: 'message',
      key: message.id,
      message,
      burstStart: !sameAsOlder,
      burstEnd: !sameAsNewer,
    });

    if (!older || !isSameDay(parseISO(message.created_at), parseISO(older.created_at))) {
      rows.push({ kind: 'day', key: `day-${message.created_at.slice(0, 10)}`, label: dayLabel(message.created_at) });
    }
  });
  return rows;
}

export default function ChatScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { id: conversationId } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const goBack = useGoBack('/(tabs)/messages');
  const insets = useSafeAreaInsets();
  const showError = useUIStore((state) => state.showError);
  const showToast = useUIStore((state) => state.showToast);
  const { pickFromLibrary } = useImagePicker();
  const chatImages = useFeature('chat_images');

  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const conversationQuery = useConversation(conversationId);

  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [sending, setSending] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [editing, setEditing] = useState<Message | null>(null);
  const [actionsFor, setActionsFor] = useState<Message | null>(null);

  const [otherTypingUntil, setOtherTypingUntil] = useState(0);
  const [otherOnline, setOtherOnline] = useState(false);
  const [otherReadAt, setOtherReadAt] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [showJump, setShowJump] = useState(false);
  const [unseenWhileScrolled, setUnseenWhileScrolled] = useState(0);

  const listRef = useRef<FlatList<Row>>(null);
  const roomRef = useRef<ReturnType<typeof joinChatRoom> | null>(null);
  const scrolledUpRef = useRef(false);
  /** Only messages that arrive after opening animate in — not the whole history. */
  const openedAtRef = useRef(Date.now());

  const conversation = conversationQuery.data;
  const other = conversation?.other_user;
  const otherId = other?.id;

  useEffect(() => {
    if (conversation?.other_last_read_at) {
      setOtherReadAt((current) =>
        !current || conversation.other_last_read_at! > current ? conversation.other_last_read_at! : current,
      );
    }
  }, [conversation?.other_last_read_at]);

  /* ---------------------------------------------------------------------- */
  /* Load + realtime                                                         */
  /* ---------------------------------------------------------------------- */

  useEffect(() => {
    if (!conversationId) return;
    let active = true;

    setLoading(true);
    void chatApi
      .listMessages(conversationId, undefined, PAGE)
      .then((rows) => {
        if (!active) return;
        setMessages(rows);
        setHasMore(rows.length >= PAGE);
      })
      .catch((error) => showError(error, 'Could not load this conversation.'))
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [conversationId, showError]);

  useEffect(() => {
    if (!conversationId) return;
    return chatApi.subscribeToMessages(
      conversationId,
      (incoming) => {
        setMessages((current) => {
          // The sender already has this message optimistically; swap it in place.
          const withoutOptimistic = current.filter(
            (message) =>
              message.id !== incoming.id &&
              !(
                message.pending &&
                message.sender_id === incoming.sender_id &&
                (message.type === 'text' ? message.body === incoming.body : incoming.type === 'image')
              ),
          );
          return [{ ...incoming, sender: null }, ...withoutOptimistic];
        });
        if (incoming.sender_id !== userId) {
          setOtherTypingUntil(0);
          if (scrolledUpRef.current) setUnseenWhileScrolled((count) => count + 1);
        }
      },
      (updated) => {
        setMessages((current) =>
          current.map((message) => (message.id === updated.id ? { ...message, ...updated } : message)),
        );
      },
    );
  }, [conversationId, userId]);

  // Typing, presence and read receipts.
  useEffect(() => {
    if (!conversationId || !userId) return;
    const room = joinChatRoom(conversationId, userId, {
      onTyping: (from) => {
        if (from !== userId) setOtherTypingUntil(Date.now() + TYPING_TTL_MS);
      },
      onRead: (from, at) => {
        if (from !== userId) setOtherReadAt((current) => (!current || at > current ? at : current));
      },
      onPresence: (online) => setOtherOnline(Boolean(otherId && online.has(otherId))),
    });
    roomRef.current = room;
    return () => {
      room.leave();
      roomRef.current = null;
    };
  }, [conversationId, userId, otherId]);

  // Ticks the typing indicator off once its signal goes stale.
  useEffect(() => {
    if (otherTypingUntil <= Date.now()) return;
    const timer = setTimeout(() => setNow(Date.now()), otherTypingUntil - Date.now() + 50);
    return () => clearTimeout(timer);
  }, [otherTypingUntil]);
  const otherTyping = otherTypingUntil > now || otherTypingUntil > Date.now();

  // Reading = being on the thread while messages are there.
  useEffect(() => {
    if (!conversationId || messages.length === 0) return;
    void chatApi.markRead(conversationId).then(() => roomRef.current?.read());
  }, [conversationId, messages.length]);

  const loadOlder = useCallback(async () => {
    if (!conversationId || loadingMore || !hasMore || messages.length === 0) return;

    const oldest = messages[messages.length - 1];
    if (!oldest) return;

    setLoadingMore(true);
    try {
      const older = await chatApi.listMessages(conversationId, oldest.created_at, PAGE);
      setMessages((current) => [...current, ...older]);
      setHasMore(older.length >= PAGE);
    } catch (error) {
      showError(error, 'Could not load older messages.');
    } finally {
      setLoadingMore(false);
    }
  }, [conversationId, hasMore, loadingMore, messages, showError]);

  /* ---------------------------------------------------------------------- */
  /* Sending                                                                 */
  /* ---------------------------------------------------------------------- */

  const deliverText = async (optimisticId: string, body: string) => {
    if (!conversationId || !userId) return;
    try {
      const saved = await chatApi.sendText(conversationId, userId, body);
      setMessages((current) => {
        // Realtime may already have delivered it.
        if (current.some((message) => message.id === saved.id)) {
          return current.filter((message) => message.id !== optimisticId);
        }
        return current.map((message) =>
          message.id === optimisticId ? { ...saved, sender: null, pending: false } : message,
        );
      });
    } catch (error) {
      // Mark it failed rather than pretending it went through.
      setMessages((current) =>
        current.map((message) =>
          message.id === optimisticId ? { ...message, pending: false, failed: true } : message,
        ),
      );
      showError(error, 'Message not sent. Tap it to try again.');
    }
  };

  const sendText = async () => {
    const body = draft.trim();
    if (!body || !conversationId || !userId || sending) return;

    if (editing) {
      setSending(true);
      try {
        const saved = await chatApi.editMessage(editing.id, body);
        setMessages((current) => current.map((message) => (message.id === saved.id ? { ...message, ...saved } : message)));
        setEditing(null);
        setDraft('');
      } catch (error) {
        showError(error, 'Could not edit that message.');
      } finally {
        setSending(false);
      }
      return;
    }

    const optimisticId = `pending-${Date.now()}`;
    const optimistic: Message = {
      id: optimisticId,
      conversation_id: conversationId,
      sender_id: userId,
      type: 'text',
      body,
      image_url: null,
      created_at: new Date().toISOString(),
      edited_at: null,
      deleted_at: null,
      sender: null,
      pending: true,
    };

    setMessages((current) => [optimistic, ...current]);
    setDraft('');
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
    await deliverText(optimisticId, body);
  };

  const retry = (message: Message) => {
    if (!message.failed) return;
    if (message.type === 'text' && message.body) {
      setMessages((current) =>
        current.map((entry) => (entry.id === message.id ? { ...entry, failed: false, pending: true } : entry)),
      );
      void deliverText(message.id, message.body);
    } else if (message.type === 'image' && message.localUri) {
      setMessages((current) => current.filter((entry) => entry.id !== message.id));
      void sendImage(message.localUri);
    }
  };

  const sendImage = async (existingUri?: string) => {
    if (!conversationId || !userId) return;
    const uri = existingUri ?? (await pickFromLibrary())[0];
    if (!uri) return;

    // Show the photo straight away from the device; the upload catches up.
    const optimisticId = `pending-img-${Date.now()}`;
    const optimistic: Message = {
      id: optimisticId,
      conversation_id: conversationId,
      sender_id: userId,
      type: 'image',
      body: null,
      image_url: null,
      created_at: new Date().toISOString(),
      edited_at: null,
      deleted_at: null,
      sender: null,
      pending: true,
      localUri: uri,
    };
    setMessages((current) => [optimistic, ...current]);
    listRef.current?.scrollToOffset({ offset: 0, animated: true });

    try {
      const saved = await chatApi.sendImage(conversationId, userId, uri);
      setMessages((current) => {
        if (current.some((message) => message.id === saved.id)) {
          return current.filter((message) => message.id !== optimisticId);
        }
        return current.map((message) =>
          message.id === optimisticId ? { ...saved, sender: null, pending: false, localUri: uri } : message,
        );
      });
    } catch (error) {
      setMessages((current) =>
        current.map((message) =>
          message.id === optimisticId ? { ...message, pending: false, failed: true } : message,
        ),
      );
      showError(error, 'Could not send that image. Tap it to try again.');
    }
  };

  /* ---------------------------------------------------------------------- */
  /* Message actions                                                         */
  /* ---------------------------------------------------------------------- */

  const startEdit = (message: Message) => {
    setActionsFor(null);
    setEditing(message);
    setDraft(message.body ?? '');
  };

  const remove = async (message: Message) => {
    setActionsFor(null);
    const ok = await confirmAction({
      title: 'Delete this message?',
      message: 'It is removed for both of you.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    try {
      const saved = await chatApi.deleteMessage(message);
      setMessages((current) => current.map((entry) => (entry.id === saved.id ? { ...entry, ...saved } : entry)));
    } catch (error) {
      showError(error, 'Could not delete that message.');
    }
  };

  const report = (message: Message) => {
    setActionsFor(null);
    router.push(`/report?type=message&id=${message.id}`);
  };

  const rows = useMemo(() => buildRows(messages), [messages]);

  /** The newest message of mine the other person has read — where "Seen" goes. */
  const seenMarkerId = useMemo(() => {
    if (!otherReadAt) return null;
    const latestMine = messages.find((message) => message.sender_id === userId && !message.pending && !message.failed);
    return latestMine && latestMine.created_at <= otherReadAt ? latestMine.id : null;
  }, [messages, otherReadAt, userId]);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    // Inverted: offset 0 is the newest message.
    const away = event.nativeEvent.contentOffset.y > 320;
    scrolledUpRef.current = away;
    if (away !== showJump) setShowJump(away);
    if (!away && unseenWhileScrolled) setUnseenWhileScrolled(0);
  };

  const subtitle = otherTyping
    ? 'typing…'
    : otherOnline
      ? 'Online'
      : conversation?.errand_title ?? null;

  /** Where the header's shortcut goes: whatever this conversation is about. */
  const contextLink: { href: string; icon: IconName; label: string } | null = conversation?.errand_id
    ? { href: `/errands/${conversation.errand_id}`, icon: 'briefcase-outline', label: 'Open errand' }
    : conversation?.order_id
      ? { href: `/market/orders/${conversation.order_id}`, icon: 'receipt-outline', label: 'Open order' }
      : conversation?.product_id
        ? { href: `/market/${conversation.product_id}`, icon: 'pricetag-outline', label: 'Open item' }
        : conversation?.store_id
          ? { href: `/market/stores/${conversation.store_id}`, icon: 'storefront-outline', label: 'Open store' }
          : null;

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={0}
    >
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>

        <Pressable
          style={styles.headerIdentity}
          onPress={() => other && router.push(`/workers/${other.id}`)}
          accessibilityRole="button"
        >
          <View>
            <Avatar uri={other?.avatar_url} name={other?.full_name} size={38} />
            {otherOnline ? (
              <Animated.View entering={ZoomIn} exiting={ZoomOut} style={styles.onlineDot} />
            ) : null}
          </View>
          <View style={styles.flex}>
            <Text variant="bodyStrong" numberOfLines={1}>
              {other?.full_name ?? 'Conversation'}
            </Text>
            {subtitle ? (
              <Animated.View key={subtitle} entering={FadeIn.duration(180)}>
                <Text
                  variant="micro"
                  tone={otherTyping || otherOnline ? 'success' : 'accent'}
                  numberOfLines={1}
                >
                  {subtitle}
                </Text>
              </Animated.View>
            ) : null}
          </View>
        </Pressable>

        {contextLink ? (
          <Pressable
            onPress={() => router.push(contextLink.href as never)}
            hitSlop={10}
            style={styles.contextButton}
            accessibilityRole="button"
            accessibilityLabel={contextLink.label}
          >
            <Icon name={contextLink.icon} size={18} color={colors.accent} />
          </Pressable>
        ) : null}
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.lime} />
        </View>
      ) : (
        <View style={styles.flex}>
          <FlatList
            ref={listRef}
            data={rows}
            inverted
            keyExtractor={(item) => item.key}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            onEndReachedThreshold={0.4}
            onEndReached={() => void loadOlder()}
            onScroll={onScroll}
            scrollEventThrottle={64}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={otherTyping ? <TypingBubble /> : null}
            ListFooterComponent={
              loadingMore ? <ActivityIndicator color={colors.textMuted} style={styles.moreSpinner} /> : null
            }
            ListEmptyComponent={
              <View style={styles.emptyWrap}>
                <EmptyState
                  icon="chatbubble-ellipses-outline"
                  title="Say hello"
                  message="Ask about the details, agree a price, and get the job moving."
                />
              </View>
            }
            renderItem={({ item }) =>
              item.kind === 'day' ? (
                <View style={styles.dayRow}>
                  <View style={styles.dayPill}>
                    <Text variant="micro" tone="muted">
                      {item.label}
                    </Text>
                  </View>
                </View>
              ) : (
                <MessageBubble
                  message={item.message}
                  isMine={item.message.sender_id === userId}
                  burstStart={item.burstStart}
                  burstEnd={item.burstEnd}
                  seen={Boolean(
                    otherReadAt && item.message.sender_id === userId && item.message.created_at <= otherReadAt,
                  )}
                  showSeenLabel={item.message.id === seenMarkerId}
                  animate={item.message.pending === true || new Date(item.message.created_at).getTime() > openedAtRef.current}
                  onPress={() => retry(item.message)}
                  onLongPress={() => {
                    if (item.message.type === 'system' || item.message.deleted_at || item.message.pending) return;
                    setActionsFor(item.message);
                  }}
                />
              )
            }
          />

          {showJump ? (
            <Animated.View entering={ZoomIn.springify()} exiting={ZoomOut.duration(150)} style={styles.jumpWrap}>
              <PressableScale
                onPress={() => {
                  listRef.current?.scrollToOffset({ offset: 0, animated: true });
                  setUnseenWhileScrolled(0);
                }}
                style={styles.jump}
                accessibilityLabel="Jump to the latest message"
              >
                <Icon name="arrow-down" size={18} color={colors.textPrimary} />
                {unseenWhileScrolled > 0 ? (
                  <View style={styles.jumpBadge}>
                    <Text variant="micro" tone="inverse">
                      {unseenWhileScrolled}
                    </Text>
                  </View>
                ) : null}
              </PressableScale>
            </Animated.View>
          ) : null}
        </View>
      )}

      {editing ? (
        <Animated.View entering={FadeInDown.duration(180)} exiting={FadeOut.duration(120)} style={styles.editBar}>
          <Icon name="create-outline" size={16} color={colors.accent} />
          <View style={styles.flex}>
            <Text variant="micro" tone="accent">
              Editing message
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {editing.body}
            </Text>
          </View>
          <Pressable
            onPress={() => {
              setEditing(null);
              setDraft('');
            }}
            hitSlop={10}
            accessibilityLabel="Cancel editing"
          >
            <Icon name="close" size={18} color={colors.textMuted} />
          </Pressable>
        </Animated.View>
      ) : null}

      <View style={[styles.composer, { paddingBottom: insets.bottom + spacing.md }]}>
        {chatImages.enabled && !editing ? (
          <PressableScale
            onPress={() => void sendImage()}
            style={styles.composerButton}
            accessibilityLabel="Send a photo"
          >
            <Icon name="image-outline" size={20} color={colors.textSecondary} />
          </PressableScale>
        ) : null}

        <TextInput
          value={draft}
          onChangeText={(text) => {
            setDraft(text);
            if (text.trim()) roomRef.current?.typing();
          }}
          placeholder={editing ? 'Edit your message…' : 'Write a message…'}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.lime}
          multiline
          maxLength={4000}
          style={styles.input}
        />

        <SendButton
          ready={Boolean(draft.trim()) && !sending}
          busy={sending}
          icon={editing ? 'checkmark' : 'send'}
          onPress={() => void sendText()}
        />
      </View>

      <BottomSheet visible={Boolean(actionsFor)} onClose={() => setActionsFor(null)} title="Message" height={0.4}>
        {actionsFor ? (
          <View style={styles.actions}>
            {actionsFor.sender_id === userId ? (
              <>
                {actionsFor.type === 'text' &&
                Date.now() - new Date(actionsFor.created_at).getTime() < EDIT_WINDOW_MS ? (
                  <ActionRow icon="create-outline" label="Edit" onPress={() => startEdit(actionsFor)} />
                ) : null}
                <ActionRow icon="trash-outline" label="Delete for everyone" danger onPress={() => void remove(actionsFor)} />
              </>
            ) : (
              <ActionRow icon="flag-outline" label="Report this message" danger onPress={() => report(actionsFor)} />
            )}
            {actionsFor.type === 'text' && Platform.OS === 'web' ? (
              <ActionRow
                icon="copy-outline"
                label="Copy text"
                onPress={() => {
                  void navigator.clipboard?.writeText(actionsFor.body ?? '');
                  setActionsFor(null);
                  showToast('Copied.', 'success');
                }}
              />
            ) : null}
          </View>
        ) : null}
      </BottomSheet>
    </KeyboardAvoidingView>
  );
}

/* -------------------------------------------------------------------------- */

function MessageBubble({
  message,
  isMine,
  burstStart,
  burstEnd,
  seen,
  showSeenLabel,
  animate,
  onPress,
  onLongPress,
}: {
  message: Message;
  isMine: boolean;
  burstStart: boolean;
  burstEnd: boolean;
  seen: boolean;
  showSeenLabel: boolean;
  animate: boolean;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  if (message.type === 'system') {
    return (
      <View style={styles.systemRow}>
        <Text variant="micro" tone="muted" center>
          {message.body}
        </Text>
      </View>
    );
  }

  const deleted = Boolean(message.deleted_at);
  const imageSource = message.image_url ?? message.localUri ?? null;

  const bubble = (
    <Pressable
      onPress={message.failed ? onPress : undefined}
      onLongPress={onLongPress}
      delayLongPress={280}
      style={[
        styles.bubble,
        isMine ? styles.bubbleMine : styles.bubbleTheirs,
        // Bursts read as one block: only the outer corners stay round.
        isMine && !burstEnd && styles.mineJoinNewer,
        isMine && !burstStart && styles.mineJoinOlder,
        !isMine && !burstEnd && styles.theirsJoinNewer,
        !isMine && !burstStart && styles.theirsJoinOlder,
        deleted && styles.bubbleDeleted,
        message.failed && styles.bubbleFailed,
      ]}
      accessibilityHint={message.failed ? 'Tap to try sending again' : 'Long press for options'}
    >
      {deleted ? (
        <View style={styles.deletedRow}>
          <Icon name="ban-outline" size={14} color={colors.textMuted} />
          <Text variant="caption" tone="muted" style={styles.deletedText}>
            {DELETED_BODY}
          </Text>
        </View>
      ) : message.type === 'image' && imageSource ? (
        <View>
          <Image source={{ uri: imageSource }} style={styles.bubbleImage} contentFit="cover" transition={160} />
          {message.pending ? (
            <View style={styles.imageOverlay}>
              <ActivityIndicator color="#FFFFFF" />
            </View>
          ) : null}
        </View>
      ) : (
        <Text variant="body" tone={isMine ? 'inverse' : 'primary'}>
          {message.body}
        </Text>
      )}

      {burstEnd || message.failed || message.pending ? (
        <View style={styles.bubbleMeta}>
          {message.edited_at && !deleted ? (
            <Text variant="micro" tone={isMine ? 'inverse' : 'muted'} style={styles.bubbleTime}>
              edited ·
            </Text>
          ) : null}
          <Text variant="micro" tone={isMine ? 'inverse' : 'muted'} style={styles.bubbleTime}>
            {message.failed
              ? 'Not sent · tap to retry'
              : formatClockTime(message.created_at) || formatRelativeTime(message.created_at)}
          </Text>
          {isMine ? (
            <Icon
              name={
                message.failed
                  ? 'alert-circle'
                  : message.pending
                    ? 'time-outline'
                    : seen
                      ? 'checkmark-done'
                      : 'checkmark'
              }
              size={14}
              color={message.failed ? colors.danger : colors.textInverse}
            />
          ) : null}
        </View>
      ) : null}
    </Pressable>
  );

  return (
    <View style={[styles.bubbleRow, isMine ? styles.bubbleRowMine : styles.bubbleRowTheirs, !burstEnd && styles.tight]}>
      {animate ? (
        <Animated.View
          entering={FadeInDown.springify()
            .damping(springs.enter.damping)
            .stiffness(springs.enter.stiffness)}
          style={styles.bubbleWrap}
        >
          {bubble}
        </Animated.View>
      ) : (
        <View style={styles.bubbleWrap}>{bubble}</View>
      )}
      {showSeenLabel ? (
        <Animated.View entering={FadeIn.duration(200)}>
          <Text variant="micro" tone="muted" style={styles.seenLabel}>
            Seen
          </Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

/** Three dots, each rising in turn — the shape everyone reads as "typing". */
function TypingBubble() {
  const styles = useThemedStyles(createStyles);
  return (
    <Animated.View entering={FadeInDown.springify().damping(18)} exiting={FadeOut.duration(120)} style={styles.bubbleRowTheirs}>
      <View style={[styles.bubble, styles.bubbleTheirs, styles.typingBubble]}>
        {[0, 1, 2].map((index) => (
          <TypingDot key={index} index={index} />
        ))}
      </View>
    </Animated.View>
  );
}

function TypingDot({ index }: { index: number }) {
  const styles = useThemedStyles(createStyles);
  const lift = useSharedValue(0);

  useEffect(() => {
    lift.value = withDelay(
      index * 140,
      withRepeat(withSequence(withTiming(1, { duration: 280 }), withTiming(0, { duration: 280 })), -1, false),
    );
  }, [index, lift]);

  const style = useAnimatedStyle(() => ({
    opacity: 0.4 + lift.value * 0.6,
    transform: [{ translateY: -3 * lift.value }],
  }));

  return <Animated.View style={[styles.typingDot, style]} />;
}

/** Grows into place when there is something to send. */
function SendButton({
  ready,
  busy,
  icon,
  onPress,
}: {
  ready: boolean;
  busy: boolean;
  icon: IconName;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const scale = useSharedValue(ready ? 1 : 0.86);

  useEffect(() => {
    scale.value = withSpring(ready || busy ? 1 : 0.86, springs.press);
  }, [ready, busy, scale]);

  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <Animated.View style={style}>
      <PressableScale
        onPress={onPress}
        disabled={!ready}
        haptic="light"
        style={[styles.sendButton, !ready && !busy && styles.sendDisabled]}
        accessibilityLabel={icon === 'checkmark' ? 'Save edit' : 'Send message'}
      >
        {busy ? (
          <ActivityIndicator size="small" color={colors.textInverse} />
        ) : (
          <Icon name={icon} size={17} color={colors.textInverse} />
        )}
      </PressableScale>
    </Animated.View>
  );
}

function ActionRow({
  icon,
  label,
  onPress,
  danger = false,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  danger?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <PressableScale onPress={onPress} style={styles.actionRow} accessibilityRole="button">
      <Icon name={icon} size={20} color={danger ? colors.danger : colors.textPrimary} />
      <Text variant="body" tone={danger ? 'danger' : 'primary'}>
        {label}
      </Text>
    </PressableScale>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: layout.screenPadding,
      paddingBottom: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    headerIdentity: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    contextButton: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeSoft,
    },
    onlineDot: {
      position: 'absolute',
      right: -1,
      bottom: -1,
      width: 12,
      height: 12,
      borderRadius: 6,
      backgroundColor: colors.success,
      borderWidth: 2,
      borderColor: colors.background,
    },
    flex: { flex: 1 },

    listContent: {
      paddingHorizontal: layout.screenPadding,
      paddingVertical: spacing.lg,
      gap: spacing.sm,
    },
    emptyWrap: { transform: [{ scaleY: -1 }] },
    moreSpinner: { marginVertical: spacing.lg },

    dayRow: { alignItems: 'center', paddingVertical: spacing.sm },
    dayPill: {
      paddingHorizontal: spacing.md,
      paddingVertical: 4,
      borderRadius: radii.pill,
      backgroundColor: colors.surfaceRaised,
    },

    bubbleRow: { gap: 2 },
    bubbleRowMine: { alignItems: 'flex-end' },
    bubbleRowTheirs: { alignItems: 'flex-start' },
    tight: { marginBottom: -spacing.xs },
    bubbleWrap: { maxWidth: '80%' },
    bubble: {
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
    mineJoinNewer: { borderBottomRightRadius: radii.xs },
    mineJoinOlder: { borderTopRightRadius: radii.xs },
    theirsJoinNewer: { borderBottomLeftRadius: radii.xs },
    theirsJoinOlder: { borderTopLeftRadius: radii.xs },
    bubbleDeleted: { backgroundColor: colors.surfaceSunken, borderWidth: 1, borderColor: colors.border },
    bubbleFailed: { opacity: 0.7 },
    deletedRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    deletedText: { fontStyle: 'italic' },
    bubbleImage: { width: 208, height: 208, borderRadius: radii.md },
    imageOverlay: {
      ...StyleSheet.absoluteFillObject,
      borderRadius: radii.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(0,0,0,0.35)',
    },
    bubbleMeta: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-end' },
    bubbleTime: { opacity: 0.75 },
    seenLabel: { marginRight: spacing.xs },

    typingBubble: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: spacing.md + 2 },
    typingDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.textMuted },

    systemRow: { alignItems: 'center', paddingVertical: spacing.sm },

    jumpWrap: { position: 'absolute', right: layout.screenPadding, bottom: spacing.lg },
    jump: {
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    jumpBadge: {
      position: 'absolute',
      top: -6,
      right: -6,
      minWidth: 20,
      height: 20,
      borderRadius: 10,
      paddingHorizontal: 5,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
    },

    editBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: layout.screenPadding,
      paddingVertical: spacing.sm,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      backgroundColor: colors.surfaceRaised,
    },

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
    composerButton: {
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: 'center',
      justifyContent: 'center',
    },
    input: {
      flex: 1,
      maxHeight: 120,
      minHeight: 42,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      borderRadius: radii.lg,
      backgroundColor: colors.surfaceRaised,
      color: colors.textPrimary,
      fontSize: typography.body.fontSize,
    },
    sendButton: {
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
    },
    sendDisabled: { opacity: 0.45 },

    actions: { gap: spacing.xs, paddingBottom: spacing.xl },
    actionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.sm,
      borderRadius: radii.md,
    },
  });
