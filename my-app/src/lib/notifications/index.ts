import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

import { notificationsApi } from '@/lib/api/notifications';

/**
 * Push + in-app notification plumbing.
 *
 * `expo-notifications` is loaded lazily and never in Expo Go.
 *
 * Expo Go dropped Android remote-notification support in SDK 53, and the
 * package reports that by *erroring from its own module scope* the moment it is
 * imported. A top-level import therefore poisons every module that transitively
 * depends on it — which included the auth store, and so the login route, which
 * left onboarding unable to navigate past "Get Started".
 *
 * Everything below degrades to a no-op when the module is unavailable, so the
 * app behaves identically minus the push registration.
 */

type NotificationsModule = typeof import('expo-notifications');

export type NotificationSubscription = { remove: () => void };

const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

// `undefined` = not tried yet, `null` = unavailable here.
let cached: NotificationsModule | null | undefined;

/** Notification kinds (data.kind) shown as a banner inside the app — see JobAlertHost. */
export const BANNER_KINDS = new Set(['job_match', 'profile_reminder', 'rider_code', 'rider_active', 'rider_assigned']);

/**
 * Every kind the app presents itself while open, so the system banner is
 * suppressed for them: the banners above, plus delivery requests, which get a
 * full-screen card with a countdown (RiderDispatchHost).
 */
export const IN_APP_KINDS = new Set([...BANNER_KINDS, 'delivery_offer']);

function loadNotifications(): NotificationsModule | null {
  if (cached !== undefined) return cached;

  if (isExpoGo) {
    console.warn(
      '[errands] Push notifications need a development build — skipping expo-notifications in Expo Go.',
    );
    cached = null;
    return cached;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-notifications') as NotificationsModule;

    mod.setNotificationHandler({
      handleNotification: async (notification) => {
        // Job alerts and profile reminders get their own animated banner while
        // the app is open (JobAlertHost); a system banner on top would double it.
        const kind = (notification.request.content.data as Record<string, unknown> | undefined)?.kind;
        const shownInApp = typeof kind === 'string' && IN_APP_KINDS.has(kind);
        return {
          shouldShowBanner: !shownInApp,
          shouldShowList: true,
          shouldPlaySound: !shownInApp,
          shouldSetBadge: true,
        };
      },
    });

    cached = mod;
  } catch (error) {
    console.warn(
      '[errands] expo-notifications is unavailable — push notifications are disabled.',
      error instanceof Error ? error.message : error,
    );
    cached = null;
  }

  return cached;
}

/** True when push can actually be used on this build. */
export function isPushAvailable(): boolean {
  return loadNotifications() !== null;
}

function projectId(): string | undefined {
  return (
    Constants.expoConfig?.extra?.eas?.projectId ??
    (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId
  );
}

async function ensureAndroidChannel(Notifications: NotificationsModule): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'Errands',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 200, 100, 200],
    lightColor: '#8BE04E',
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
}

const noopSubscription = () => undefined;

export const notificationService = {
  /**
   * Asks for permission, gets an Expo push token and stores it against the
   * user. Returns the token, or null when push is unavailable.
   */
  async register(userId: string): Promise<string | null> {
    const Notifications = loadNotifications();
    if (!Notifications) return null;

    try {
      if (!Device.isDevice) return null;

      await ensureAndroidChannel(Notifications);

      const existing = await Notifications.getPermissionsAsync();
      let granted = existing.granted;
      if (!granted && existing.canAskAgain) {
        const requested = await Notifications.requestPermissionsAsync();
        granted = requested.granted;
      }
      if (!granted) return null;

      const id = projectId();
      if (!id) {
        console.warn('[errands] no EAS project id — push notifications disabled');
        return null;
      }

      const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: id });
      await notificationsApi.registerPushToken(
        userId,
        token,
        Platform.OS,
        Device.modelName ?? null,
      );
      return token;
    } catch (error) {
      console.warn('[errands] push registration failed', error);
      return null;
    }
  },

  async unregister(token: string | null): Promise<void> {
    if (!token) return;
    await notificationsApi.removePushToken(token);
  },

  /** Fires while the app is open. Returns an unsubscribe function. */
  onNotificationReceived(handler: (notification: unknown) => void): () => void {
    const Notifications = loadNotifications();
    if (!Notifications) return noopSubscription;

    const subscription = Notifications.addNotificationReceivedListener(handler as never);
    return () => subscription.remove();
  },

  /** Fires when the user taps a notification — used for deep linking. */
  onNotificationTapped(handler: (response: NotificationResponseLike) => void): () => void {
    const Notifications = loadNotifications();
    if (!Notifications) return noopSubscription;

    const subscription = Notifications.addNotificationResponseReceivedListener(handler as never);
    return () => subscription.remove();
  },

  async setBadgeCount(count: number): Promise<void> {
    const Notifications = loadNotifications();
    if (!Notifications) return;

    try {
      await Notifications.setBadgeCountAsync(count);
    } catch {
      // Badges are unsupported on some Android launchers; not worth surfacing.
    }
  },

  /** Local notification, used to echo realtime events while the app is open. */
  async presentLocal(title: string, body?: string, data?: Record<string, unknown>): Promise<void> {
    const Notifications = loadNotifications();
    if (!Notifications) return;

    try {
      await Notifications.scheduleNotificationAsync({
        content: { title, body, data: data ?? {} },
        trigger: null,
      });
    } catch (error) {
      console.warn('[errands] local notification failed', error);
    }
  },
};

/** Minimal shape of a tapped notification, so callers need no import either. */
export type NotificationResponseLike = {
  notification: { request: { content: { data?: Record<string, unknown> } } };
};

/**
 * Maps a notification payload to an in-app route.
 * Kept here so both push taps and in-app banners resolve the same way.
 */
export function routeForNotification(data: Record<string, unknown> | undefined): string | null {
  if (!data) return null;
  if (typeof data.conversation_id === 'string') return `/messages/${data.conversation_id}`;
  if (typeof data.ticket_id === 'string') return `/settings/support/${data.ticket_id}`;
  if (typeof data.order_id === 'string') return `/market/orders/${data.order_id}`;
  if (typeof data.product_id === 'string') return `/market/${data.product_id}`;
  if (typeof data.job_id === 'string') return `/jobs/${data.job_id}`;
  if (typeof data.errand_id === 'string') return `/errands/${data.errand_id}`;
  // A screen named by the server, e.g. the profile reminder's "/worker/setup".
  // Only in-app paths: a notification must never open an outside link.
  if (typeof data.route === 'string' && /^\/[\w\-/()]*$/.test(data.route)) return data.route;
  return null;
}
