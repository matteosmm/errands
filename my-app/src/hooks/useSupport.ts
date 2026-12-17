import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { supportApi } from '@/lib/api/support';
import { useAuthStore } from '@/store/authStore';
import type { SupportMessageRow } from '@/types/database';

export const supportKeys = {
  mine: (userId: string) => ['support', 'mine', userId] as const,
  ticket: (ticketId: string) => ['support', 'ticket', ticketId] as const,
  messages: (ticketId: string) => ['support', 'messages', ticketId] as const,
};

export function useMyTickets() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);

  return useQuery({
    queryKey: supportKeys.mine(userId ?? ''),
    enabled: Boolean(userId),
    queryFn: () => supportApi.myTickets(userId as string),
  });
}

export function useTicket(ticketId: string | undefined) {
  return useQuery({
    queryKey: supportKeys.ticket(ticketId ?? ''),
    enabled: Boolean(ticketId),
    queryFn: () => supportApi.getTicket(ticketId as string),
  });
}

/** The thread, kept live: replies from the other side drop in as they are sent. */
export function useTicketMessages(ticketId: string | undefined) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: supportKeys.messages(ticketId ?? ''),
    enabled: Boolean(ticketId),
    queryFn: () => supportApi.messages(ticketId as string),
  });

  useEffect(() => {
    if (!ticketId) return;
    return supportApi.subscribe(ticketId, (incoming) => {
      queryClient.setQueryData<SupportMessageRow[]>(supportKeys.messages(ticketId), (current = []) =>
        current.some((message) => message.id === incoming.id) ? current : [...current, incoming],
      );
      // Status flips with every reply (open ⇄ awaiting_user).
      void queryClient.invalidateQueries({ queryKey: supportKeys.ticket(ticketId) });
    });
  }, [ticketId, queryClient]);

  return query;
}
