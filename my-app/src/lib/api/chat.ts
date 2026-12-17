import type { RealtimeChannel } from '@supabase/supabase-js';

import { createChannel, disposeChannel } from '@/lib/supabase/channels';
import { supabase } from '@/lib/supabase/client';
import type { MessageRow } from '@/types/database';
import type { ConversationSummary, Message } from '@/types/models';

import { isMissingSchema, toAppError, unwrap } from './errors';
import { PUBLIC_PROFILE_COLUMNS } from './profiles';
import { uploadsApi } from './uploads';

const SENDER_JOIN = `sender:profiles!messages_sender_id_fkey(id, full_name, avatar_url)`;

/** What a deleted text message is replaced with — the row has to keep a body. */
export const DELETED_BODY = 'This message was deleted';

/** Own text messages can be corrected for this long after sending. */
export const EDIT_WINDOW_MS = 15 * 60 * 1000;

type InboxRow = {
  id: string;
  errand_id: string | null;
  job_id: string | null;
  created_by: string;
  last_message_at: string;
  last_message_preview: string | null;
  created_at: string;
  errand_title: string | null;
  other_user: ConversationSummary['other_user'];
  other_last_read_at: string | null;
  unread_count: number;
};

export const chatApi = {
  /**
   * Conversation list for the inbox, in one round trip (patch 006's
   * `my_inbox`). Falls back to the original per-conversation counting on a
   * database that has not had the patch yet.
   */
  async listConversations(userId: string): Promise<ConversationSummary[]> {
    const { data, error } = await supabase.rpc('my_inbox', {});
    if (!error) {
      return ((data ?? []) as InboxRow[]).map((row) => ({
        ...row,
        unread_count: Number(row.unread_count) || 0,
      })) as ConversationSummary[];
    }
    if (!isMissingSchema(error)) throw toAppError(error, 'Could not load your messages.');
    return chatApi.listConversationsLegacy(userId);
  },

  /**
   * The unread count is computed from the member's `last_read_at` watermark
   * rather than a per-message read table — cheap, and accurate enough for a
   * two-party thread. One count query per conversation, hence the RPC above.
   */
  async listConversationsLegacy(userId: string): Promise<ConversationSummary[]> {
    const { data, error } = await supabase
      .from('conversation_members')
      .select(
        `last_read_at,
         conversation:conversations!inner(
           *,
           errand:errands(id, title),
           members:conversation_members(user_id, last_read_at, profiles:profiles(${PUBLIC_PROFILE_COLUMNS}))
         )`,
      )
      .eq('user_id', userId);
    if (error) throw toAppError(error, 'Could not load your messages.');

    type Row = {
      last_read_at: string;
      conversation: ConversationSummary & {
        errand: { id: string; title: string } | null;
        members: { user_id: string; last_read_at: string; profiles: ConversationSummary['other_user'] }[];
      };
    };

    const rows = (data ?? []) as unknown as Row[];

    const summaries = await Promise.all(
      rows.map(async (row) => {
        const conversation = row.conversation;
        const other = conversation.members?.find((m) => m.user_id !== userId);

        const { count } = await supabase
          .from('messages')
          .select('id', { count: 'exact', head: true })
          .eq('conversation_id', conversation.id)
          .neq('sender_id', userId)
          .gt('created_at', row.last_read_at);

        return {
          ...conversation,
          other_user: other?.profiles ?? null,
          other_last_read_at: other?.last_read_at ?? null,
          errand_title: conversation.errand?.title ?? null,
          unread_count: count ?? 0,
        } as ConversationSummary;
      }),
    );

    return summaries.sort(
      (a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime(),
    );
  },

  async getOrCreate(errandId: string, otherUserId: string): Promise<string> {
    const { data, error } = await supabase.rpc('get_or_create_conversation', {
      p_errand_id: errandId,
      p_other_user_id: otherUserId,
    });
    if (error) throw toAppError(error, 'Could not open that conversation.');
    return data as string;
  },

  async getConversation(conversationId: string, userId: string): Promise<ConversationSummary | null> {
    const base = `*,
         errand:errands(id, title),
         members:conversation_members(user_id, last_read_at, profiles:profiles(${PUBLIC_PROFILE_COLUMNS}))`;
    // Market chats also name the item or store they are about (patch 008).
    let result = await supabase
      .from('conversations')
      .select(`${base}, product:products(id, title), store:market_stores(id, name)`)
      .eq('id', conversationId)
      .maybeSingle();
    if (result.error && isMissingSchema(result.error)) {
      result = await supabase.from('conversations').select(base).eq('id', conversationId).maybeSingle();
    }
    const { data, error } = result;
    if (error) throw toAppError(error, 'Could not open that conversation.');
    if (!data) return null;

    const row = data as unknown as ConversationSummary & {
      errand: { id: string; title: string } | null;
      product?: { id: string; title: string } | null;
      store?: { id: string; name: string } | null;
      members: { user_id: string; last_read_at: string; profiles: ConversationSummary['other_user'] }[];
    };
    const other = row.members?.find((m) => m.user_id !== userId);

    return {
      ...row,
      other_user: other?.profiles ?? null,
      other_last_read_at: other?.last_read_at ?? null,
      errand_title: row.errand?.title ?? row.product?.title ?? row.store?.name ?? null,
      unread_count: 0,
    };
  },

  /**
   * Opens (or reuses) a Smart Market chat — buyer and seller about an item,
   * an order or a store. The database decides who may talk to whom; see
   * supabase/patches/008_market_chat.sql.
   */
  async openMarketConversation(params: {
    otherUserId: string;
    productId?: string | null;
    orderId?: string | null;
    storeId?: string | null;
  }): Promise<string> {
    const { data, error } = await supabase.rpc('get_or_create_market_conversation', {
      p_other_user_id: params.otherUserId,
      p_product_id: params.productId ?? null,
      p_order_id: params.orderId ?? null,
      p_store_id: params.storeId ?? null,
    });
    if (error) throw toAppError(error, 'Could not open the chat.');
    return data as string;
  },

  /** Newest-first page; the thread renders inverted. */
  async listMessages(conversationId: string, before?: string, limit = 30): Promise<Message[]> {
    let query = supabase
      .from('messages')
      .select(`*, ${SENDER_JOIN}`)
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (before) query = query.lt('created_at', before);

    const { data, error } = await query;
    if (error) throw toAppError(error, 'Could not load messages.');
    return (data ?? []) as unknown as Message[];
  },

  async sendText(conversationId: string, senderId: string, body: string): Promise<MessageRow> {
    const trimmed = body.trim();
    const result = await supabase
      .from('messages')
      .insert({ conversation_id: conversationId, sender_id: senderId, type: 'text', body: trimmed })
      .select('*')
      .single();
    return unwrap(result, 'Message not sent.');
  },

  async sendImage(conversationId: string, senderId: string, localUri: string): Promise<MessageRow> {
    const upload = await uploadsApi.uploadChatImage(conversationId, senderId, localUri);
    const result = await supabase
      .from('messages')
      .insert({
        conversation_id: conversationId,
        sender_id: senderId,
        type: 'image',
        image_url: upload.publicUrl,
      })
      .select('*')
      .single();
    return unwrap(result, 'Image not sent.');
  },

  /** Own messages only — RLS (`messages_update_own`) enforces it. */
  async editMessage(messageId: string, body: string): Promise<MessageRow> {
    const result = await supabase
      .from('messages')
      .update({ body: body.trim(), edited_at: new Date().toISOString() })
      .eq('id', messageId)
      .select('*')
      .single();
    return unwrap(result, 'Could not edit that message.');
  },

  /**
   * Soft delete. A text row must keep a body, so the words are replaced rather
   * than nulled — the original text does not survive on the server.
   */
  async deleteMessage(message: Pick<MessageRow, 'id' | 'type'>): Promise<MessageRow> {
    const result = await supabase
      .from('messages')
      .update({
        deleted_at: new Date().toISOString(),
        ...(message.type === 'text' ? { body: DELETED_BODY } : {}),
      })
      .eq('id', message.id)
      .select('*')
      .single();
    return unwrap(result, 'Could not delete that message.');
  },

  async markRead(conversationId: string): Promise<void> {
    const { error } = await supabase.rpc('mark_conversation_read', {
      p_conversation_id: conversationId,
    });
    if (error) console.warn('[errands] mark read failed', error.message);
  },

  async totalUnread(userId: string): Promise<number> {
    const conversations = await chatApi.listConversations(userId);
    return conversations.reduce((sum, c) => sum + c.unread_count, 0);
  },

  /** Live messages for one thread — new ones, and edits/deletions of old ones. */
  subscribeToMessages(
    conversationId: string,
    onMessage: (message: MessageRow) => void,
    onUpdate?: (message: MessageRow) => void,
  ): () => void {
    const filter = `conversation_id=eq.${conversationId}`;
    let channel: RealtimeChannel = createChannel(`messages:${conversationId}`).on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'messages', filter },
      (payload) => onMessage(payload.new as MessageRow),
    );
    if (onUpdate) {
      channel = channel.on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter },
        (payload) => onUpdate(payload.new as MessageRow),
      );
    }
    channel.subscribe();

    return () => disposeChannel(channel);
  },

  /** Live inbox updates: any conversation the user belongs to moving to the top. */
  subscribeToInbox(userId: string, onChange: () => void): () => void {
    const channel = createChannel(`inbox:${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, () =>
        onChange(),
      )
      .subscribe();

    return () => disposeChannel(channel);
  },
};

/* -------------------------------------------------------------------------- */
/* Rooms: typing, presence and read receipts                                   */
/* -------------------------------------------------------------------------- */

export type RoomHandlers = {
  onTyping?: (userId: string) => void;
  onRead?: (userId: string, at: string) => void;
  onPresence?: (onlineUserIds: Set<string>) => void;
};

type Room = {
  /** Null when the room could not be joined — signals are then simply skipped. */
  channel: RealtimeChannel | null;
  listeners: Set<RoomHandlers>;
  refs: number;
  removeTimer: ReturnType<typeof setTimeout> | null;
};

/**
 * Ephemeral signals ride Supabase broadcast and presence, not the database:
 * "is typing" and "is online" are worthless a few seconds later and should
 * never cost a write.
 *
 * Unlike the postgres-change channels, both people must join the *same*
 * topic, so the unique-topic trick in channels.ts cannot be used. Instead each
 * room is shared and reference-counted on this device, and released a moment
 * after the last screen leaves — which absorbs StrictMode's mount/unmount/mount
 * and quick back-and-forth navigation without ever binding to a channel that
 * is already subscribed.
 */
const rooms = new Map<string, Room>();

function openRoom(conversationId: string, userId: string): Room {
  const existing = rooms.get(conversationId);
  if (existing) {
    if (existing.removeTimer) {
      clearTimeout(existing.removeTimer);
      existing.removeTimer = null;
    }
    return existing;
  }

  const listeners = new Set<RoomHandlers>();
  const topic = `chat-room:${conversationId}`;

  // A previous room for this thread that is still closing would be handed back
  // by `supabase.channel()`, and binding to it throws. That only happens when
  // the same chat is reopened in the instant it is being released, so skip the
  // live signals this once rather than crash the screen.
  const closing = supabase.getChannels().some((existing) => existing.topic === `realtime:${topic}`);
  let channel: RealtimeChannel | null = null;

  if (!closing) {
    try {
      const created = supabase.channel(topic, {
        config: { presence: { key: userId }, broadcast: { self: false } },
      });
      created
        .on('broadcast', { event: 'typing' }, ({ payload }) => {
          const from = (payload as { user_id?: string })?.user_id;
          if (from) listeners.forEach((listener) => listener.onTyping?.(from));
        })
        .on('broadcast', { event: 'read' }, ({ payload }) => {
          const { user_id: from, at } = (payload ?? {}) as { user_id?: string; at?: string };
          if (from && at) listeners.forEach((listener) => listener.onRead?.(from, at));
        })
        .on('presence', { event: 'sync' }, () => {
          const online = new Set(Object.keys(created.presenceState()));
          listeners.forEach((listener) => listener.onPresence?.(online));
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            void created.track({ online_at: new Date().toISOString() });
          }
        });
      channel = created;
    } catch (error) {
      console.warn('[errands] chat room unavailable', error);
    }
  }

  const room: Room = { channel, listeners, refs: 0, removeTimer: null };
  rooms.set(conversationId, room);
  return room;
}

export function joinChatRoom(conversationId: string, userId: string, handlers: RoomHandlers) {
  const room = openRoom(conversationId, userId);
  room.refs += 1;
  room.listeners.add(handlers);

  let lastTypingSent = 0;

  return {
    /** Throttled: one signal per two seconds is plenty to keep "typing…" alive. */
    typing() {
      const now = Date.now();
      if (!room.channel || now - lastTypingSent < 2000) return;
      lastTypingSent = now;
      void room.channel.send({ type: 'broadcast', event: 'typing', payload: { user_id: userId } });
    },
    read(at = new Date().toISOString()) {
      void room.channel?.send({ type: 'broadcast', event: 'read', payload: { user_id: userId, at } });
    },
    leave() {
      room.listeners.delete(handlers);
      room.refs -= 1;
      if (room.refs > 0) return;
      room.removeTimer = setTimeout(() => {
        rooms.delete(conversationId);
        const { channel } = room;
        if (!channel) return;
        void channel.untrack().catch(() => undefined);
        void supabase.removeChannel(channel).catch(() => undefined);
      }, 1500);
    },
  };
}
