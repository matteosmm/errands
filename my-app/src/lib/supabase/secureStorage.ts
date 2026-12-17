import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Session storage for Supabase auth.
 *
 * SecureStore is backed by the Android keystore / iOS keychain and warns above
 * ~2KB per value, which a Supabase session comfortably exceeds once it carries
 * a provider token. So values are split into chunks and a small manifest keeps
 * track of how many there are. Web falls back to AsyncStorage, which is
 * localStorage there — SecureStore has no web implementation.
 */

const CHUNK_SIZE = 1800;
const isWeb = Platform.OS === 'web';

const manifestKey = (key: string) => `${key}.chunks`;
const chunkKey = (key: string, index: number) => `${key}.${index}`;

async function readChunkCount(key: string): Promise<number> {
  const raw = await SecureStore.getItemAsync(manifestKey(key));
  const parsed = raw ? Number.parseInt(raw, 10) : 0;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

async function clearChunks(key: string, count: number): Promise<void> {
  const deletions: Promise<void>[] = [SecureStore.deleteItemAsync(manifestKey(key))];
  for (let i = 0; i < count; i += 1) {
    deletions.push(SecureStore.deleteItemAsync(chunkKey(key, i)));
  }
  await Promise.all(deletions);
}

export const secureStorage = {
  async getItem(key: string): Promise<string | null> {
    if (isWeb) return AsyncStorage.getItem(key);

    try {
      const count = await readChunkCount(key);
      if (count === 0) return null;

      const parts = await Promise.all(
        Array.from({ length: count }, (_, i) => SecureStore.getItemAsync(chunkKey(key, i))),
      );
      if (parts.some((part) => part == null)) {
        // A partially written session is worse than none at all.
        await clearChunks(key, count);
        return null;
      }
      return parts.join('');
    } catch (error) {
      console.warn('[errands] secure storage read failed', error);
      return null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    if (isWeb) return AsyncStorage.setItem(key, value);

    try {
      const previous = await readChunkCount(key);
      if (previous > 0) await clearChunks(key, previous);

      const chunks: string[] = [];
      for (let i = 0; i < value.length; i += CHUNK_SIZE) {
        chunks.push(value.slice(i, i + CHUNK_SIZE));
      }

      await Promise.all(chunks.map((chunk, i) => SecureStore.setItemAsync(chunkKey(key, i), chunk)));
      await SecureStore.setItemAsync(manifestKey(key), String(chunks.length));
    } catch (error) {
      console.warn('[errands] secure storage write failed', error);
    }
  },

  async removeItem(key: string): Promise<void> {
    if (isWeb) return AsyncStorage.removeItem(key);

    try {
      const count = await readChunkCount(key);
      await clearChunks(key, Math.max(count, 1));
    } catch (error) {
      console.warn('[errands] secure storage delete failed', error);
    }
  },
};
