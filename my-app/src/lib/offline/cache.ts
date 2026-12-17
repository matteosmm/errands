import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * A tiny read-through cache for the handful of things the app should still be
 * able to show with no connection: the signed-in profile, the category list and
 * the last errand feed.
 *
 * Deliberately not a full query-cache persister — writing every query to disk
 * on a low-end device costs more than it returns.
 */

const PREFIX = 'errands.cache.';

type Envelope<T> = { value: T; storedAt: number };

export const offlineCache = {
  async set<T>(key: string, value: T): Promise<void> {
    try {
      const envelope: Envelope<T> = { value, storedAt: Date.now() };
      await AsyncStorage.setItem(PREFIX + key, JSON.stringify(envelope));
    } catch (error) {
      console.warn('[errands] cache write failed', error);
    }
  },

  async get<T>(key: string, maxAgeMs = 7 * 24 * 60 * 60 * 1000): Promise<T | null> {
    try {
      const raw = await AsyncStorage.getItem(PREFIX + key);
      if (!raw) return null;

      const envelope = JSON.parse(raw) as Envelope<T>;
      if (Date.now() - envelope.storedAt > maxAgeMs) {
        await AsyncStorage.removeItem(PREFIX + key);
        return null;
      }
      return envelope.value;
    } catch (error) {
      console.warn('[errands] cache read failed', error);
      return null;
    }
  },

  async remove(key: string): Promise<void> {
    await AsyncStorage.removeItem(PREFIX + key).catch(() => undefined);
  },

  async clear(): Promise<void> {
    try {
      const keys = await AsyncStorage.getAllKeys();
      const ours = keys.filter((key) => key.startsWith(PREFIX));
      await Promise.all(ours.map((key) => AsyncStorage.removeItem(key)));
    } catch (error) {
      console.warn('[errands] cache clear failed', error);
    }
  },
};

export const cacheKeys = {
  categories: 'categories',
  myProfile: 'profile.me',
  feed: 'errands.feed',
  conversations: 'conversations',
} as const;
