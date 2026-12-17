import { create } from 'zustand';

import { toAppError } from '@/lib/api/errors';

export type ToastTone = 'info' | 'success' | 'error';

export type Toast = {
  id: string;
  message: string;
  tone: ToastTone;
  /** Milliseconds before auto-dismiss. */
  duration: number;
};

type UIState = {
  toasts: Toast[];
  showToast: (message: string, tone?: ToastTone, duration?: number) => void;
  /** Convenience wrapper: normalizes anything thrown into a readable toast. */
  showError: (error: unknown, fallback?: string) => void;
  dismissToast: (id: string) => void;
};

let counter = 0;

export const useUIStore = create<UIState>((set, get) => ({
  toasts: [],

  showToast(message, tone = 'info', duration = 3200) {
    counter += 1;
    const id = `toast-${counter}`;
    set({ toasts: [...get().toasts, { id, message, tone, duration }] });

    setTimeout(() => get().dismissToast(id), duration);
  },

  showError(error, fallback) {
    get().showToast(toAppError(error, fallback).message, 'error', 4200);
  },

  dismissToast(id) {
    set({ toasts: get().toasts.filter((toast) => toast.id !== id) });
  },
}));

/** Callable outside React (API layers, stores) without pulling in a hook. */
export const toast = {
  info: (message: string) => useUIStore.getState().showToast(message, 'info'),
  success: (message: string) => useUIStore.getState().showToast(message, 'success'),
  error: (error: unknown, fallback?: string) => useUIStore.getState().showError(error, fallback),
};
