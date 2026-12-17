import { createChannel, disposeChannel } from '@/lib/supabase/channels';
import { supabase } from '@/lib/supabase/client';
import type {
  SupportCategory,
  SupportMessageRow,
  SupportTicketRow,
} from '@/types/database';

import { toAppError } from './errors';

/**
 * The member side of the help desk. Writes go through RPCs that enforce the
 * workflow (who may reply, status changes, notifications); reads are plain
 * selects filtered by RLS to the member's own tickets.
 */
export const SUPPORT_CATEGORIES: { value: SupportCategory; label: string }[] = [
  { value: 'general', label: 'General' },
  { value: 'account', label: 'My account' },
  { value: 'payments', label: 'Payments' },
  { value: 'safety', label: 'Safety' },
  { value: 'bug', label: 'Something is broken' },
  { value: 'other', label: 'Other' },
];

export const supportApi = {
  async myTickets(userId: string): Promise<SupportTicketRow[]> {
    const { data, error } = await supabase
      .from('support_tickets')
      .select('*')
      .eq('user_id', userId)
      .order('last_message_at', { ascending: false });
    if (error) throw toAppError(error, 'Could not load your requests.');
    return (data ?? []) as SupportTicketRow[];
  },

  async getTicket(ticketId: string): Promise<SupportTicketRow | null> {
    const { data, error } = await supabase
      .from('support_tickets')
      .select('*')
      .eq('id', ticketId)
      .maybeSingle();
    if (error) throw toAppError(error, 'Could not open that request.');
    return (data ?? null) as SupportTicketRow | null;
  },

  async messages(ticketId: string): Promise<SupportMessageRow[]> {
    const { data, error } = await supabase
      .from('support_messages')
      .select('*')
      .eq('ticket_id', ticketId)
      .order('created_at', { ascending: true });
    if (error) throw toAppError(error, 'Could not load the conversation.');
    return (data ?? []) as SupportMessageRow[];
  },

  async open(input: { subject: string; category: SupportCategory; body: string }): Promise<SupportTicketRow> {
    const { data, error } = await supabase.rpc('open_support_ticket', {
      p_subject: input.subject.trim(),
      p_category: input.category,
      p_body: input.body.trim(),
    });
    if (error) throw toAppError(error, 'Could not send your request.');
    return data as SupportTicketRow;
  },

  async reply(ticketId: string, body: string): Promise<SupportMessageRow> {
    const { data, error } = await supabase.rpc('reply_support_ticket', {
      p_ticket_id: ticketId,
      p_body: body.trim(),
    });
    if (error) throw toAppError(error, 'Message not sent.');
    return data as SupportMessageRow;
  },

  async markRead(ticketId: string): Promise<void> {
    const { error } = await supabase.rpc('mark_support_ticket_read', { p_ticket_id: ticketId });
    if (error) console.warn('[errands] support mark read failed', error.message);
  },

  /** New replies on one ticket. Returns an unsubscribe function. */
  subscribe(ticketId: string, onMessage: (message: SupportMessageRow) => void): () => void {
    const channel = createChannel(`support:${ticketId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'support_messages',
          filter: `ticket_id=eq.${ticketId}`,
        },
        (payload) => onMessage(payload.new as SupportMessageRow),
      )
      .subscribe();
    return () => disposeChannel(channel);
  },
};

export const SUPPORT_STATUS_META: Record<
  SupportTicketRow['status'],
  { label: string; tone: 'accent' | 'info' | 'success' | 'neutral' }
> = {
  open: { label: 'Waiting for support', tone: 'accent' },
  awaiting_user: { label: 'Support replied', tone: 'info' },
  resolved: { label: 'Resolved', tone: 'success' },
  closed: { label: 'Closed', tone: 'neutral' },
};
