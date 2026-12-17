import { create } from 'zustand';

type TabBarState = {
  hidden: boolean;
  setHidden: (hidden: boolean) => void;
  reveal: () => void;
};

/**
 * Whether the bottom navigation is tucked away.
 *
 * Kept in a store rather than passed down because the scroll views that drive
 * it and the bar that reacts to it live in different branches of the tree — the
 * bar is rendered by the Tabs navigator, the lists by each screen.
 */
export const useTabBarStore = create<TabBarState>((set) => ({
  hidden: false,
  setHidden: (hidden) => set((state) => (state.hidden === hidden ? state : { hidden })),
  reveal: () => set((state) => (state.hidden ? { hidden: false } : state)),
}));
