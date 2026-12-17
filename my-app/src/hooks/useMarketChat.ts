import { useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { chatApi } from '@/lib/api/chat';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';

type ChatContext = {
  otherUserId: string | null | undefined;
  productId?: string | null;
  orderId?: string | null;
  storeId?: string | null;
};

/**
 * Opens the Smart Market chat with the other side — a seller about an item,
 * a store's owner, or the counterpart on an order — and goes to it. The same
 * thread is reused next time, so "Chat" is safe to tap repeatedly.
 */
export function useMarketChat() {
  const router = useRouter();
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);
  const [opening, setOpening] = useState(false);
  const busy = useRef(false);

  const open = useCallback(
    async ({ otherUserId, productId, orderId, storeId }: ChatContext) => {
      if (busy.current) return;
      if (!otherUserId) {
        showToast('This seller can not be messaged right now.', 'error');
        return;
      }
      if (otherUserId === userId) {
        showToast('This is your own listing.', 'info');
        return;
      }
      busy.current = true;
      setOpening(true);
      try {
        const conversationId = await chatApi.openMarketConversation({ otherUserId, productId, orderId, storeId });
        router.push(`/messages/${conversationId}`);
      } catch (error) {
        showError(error, 'Could not open the chat.');
      } finally {
        busy.current = false;
        setOpening(false);
      }
    },
    [router, showError, showToast, userId],
  );

  return { open, opening };
}
