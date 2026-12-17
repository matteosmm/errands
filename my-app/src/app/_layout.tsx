import { QueryClientProvider } from '@tanstack/react-query';
import { Stack, useRouter, useSegments, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { MaintenanceScreen } from '@/components/brand/MaintenanceScreen';
import { SplashOverlay } from '@/components/brand/SplashOverlay';
import { StartupFallback } from '@/components/brand/StartupFallback';
import { RiderDispatchHost } from '@/components/dispatch/RiderDispatchHost';
import { JobAlertHost } from '@/components/notifications/JobAlertHost';
import { ToastHost } from '@/components/ui';
import { ThemeProvider, useTheme } from '@/theme';
import { useFeature, useFeatureFlags, useFeatureSync } from '@/hooks/useFeatures';
import { useOnboarding, useOnboardingStore } from '@/hooks/useOnboarding';
import { shouldRedirectToConsole } from '@/lib/navigation/staffRouting';
import { notificationService, routeForNotification } from '@/lib/notifications';
import { queryClient } from '@/lib/query/client';
import { useAuthStore } from '@/store/authStore';
import { useLocationStore } from '@/store/locationStore';
import { useStaffViewStore } from '@/store/staffViewStore';

void SplashScreen.preventAutoHideAsync();

/**
 * Sends the user to the right place whenever auth, onboarding or profile
 * completeness changes. Keeping this in one effect avoids the redirect loops
 * that come from scattering `<Redirect />` across screens.
 */
function useAuthRouting() {
  const status = useAuthStore((state) => state.status);
  const profile = useAuthStore((state) => state.profile);
  const isProfileResolved = useAuthStore((state) => state.isProfileResolved);
  const { hasSeen, isLoading: onboardingLoading } = useOnboarding();
  const viewingAs = useStaffViewStore((state) => state.viewingAs);
  const staffHydrated = useStaffViewStore((state) => state.isHydrated);

  // `useSegments` is typed as a tuple of known route segments; the plain string
  // view is what this logic actually needs.
  const segments = useSegments() as string[];
  const router = useRouter();

  // Routing has settled once everything it depends on is known. Until then the
  // splash overlay stays up, so no half-decided screen is ever shown.
  const isSettled =
    status !== 'loading' && !onboardingLoading && (status === 'signed_out' || isProfileResolved);

  useEffect(() => {
    if (status === 'loading' || onboardingLoading) return;

    const inAuthGroup = segments[0] === '(auth)';
    const screen = segments[1];
    // Sign-up asks people to agree to the terms, so they must be able to read
    // them before they have an account.
    const isPublicPage = segments[0] === 'settings' && screen === 'legal';

    if (status === 'signed_out') {
      if (isPublicPage) return;
      if (!hasSeen) {
        if (screen !== 'onboarding') router.replace('/(auth)/onboarding');
        return;
      }
      if (!inAuthGroup) router.replace('/(auth)/login');
      return;
    }

    // Don't decide anything until the profile fetch has settled, or a null
    // profile that is merely still loading would bounce the user into setup.
    if (!isProfileResolved) return;

    // Signed in but the profile is still a stub from the auth trigger — or is
    // missing entirely, which happens for accounts created before this schema
    // existed. Both cases belong in setup rather than the tabs.
    //
    // Staff working from the console are the exception: the member onboarding
    // form (photo, area, bio) is not theirs to fill in, and making it a gate
    // kept freshly created staff accounts from ever reaching the console.
    const isStaffInConsole =
      profile != null &&
      (profile.role === 'admin' || profile.role === 'moderator') &&
      staffHydrated &&
      viewingAs === 'staff';
    const needsSetup = profile == null || (!profile.onboarding_completed && !isStaffInConsole);
    if (needsSetup) {
      if (screen !== 'profile-setup') router.replace('/(auth)/profile-setup');
      return;
    }

    // Staff get the console, not the member tabs. The rule for *when* this may
    // fire lives in staffRouting.ts, with the reasoning.
    if (
      shouldRedirectToConsole({
        role: profile.role,
        viewingAs,
        staffViewHydrated: staffHydrated,
        segments,
      })
    ) {
      router.replace('/admin');
      return;
    }

    if (inAuthGroup) router.replace('/(tabs)');
  }, [
    status,
    profile,
    isProfileResolved,
    hasSeen,
    onboardingLoading,
    viewingAs,
    staffHydrated,
    segments,
    router,
  ]);

  return isSettled;
}

function useStartupServices() {
  const initializeAuth = useAuthStore((state) => state.initialize);
  const initializeLocation = useLocationStore((state) => state.initialize);
  const hydrateOnboarding = useOnboardingStore((state) => state.hydrate);
  const hydrateStaffView = useStaffViewStore((state) => state.hydrate);
  const router = useRouter();

  useEffect(() => {
    void initializeAuth();
    void initializeLocation();
    void hydrateOnboarding();
    void hydrateStaffView();
  }, [initializeAuth, initializeLocation, hydrateOnboarding, hydrateStaffView]);

  // Hand off from the native splash as soon as React is rendering. The animated
  // SplashOverlay takes over from here and stays until routing has settled, so
  // there is no gap and no flash of a screen the user is about to be moved off.
  //
  // Retried rather than fired once. `preventAutoHideAsync()` runs at module
  // scope, so if this single call is lost — it rejects while the activity is
  // still attaching, which does happen on cold starts — the *native* splash
  // stays up permanently and every JS-side fix below is invisible behind it.
  // The retries are idempotent and stop as soon as one succeeds.
  useEffect(() => {
    let cancelled = false;

    const hide = async (attempt: number): Promise<void> => {
      if (cancelled) return;
      try {
        await SplashScreen.hideAsync();
      } catch {
        if (attempt >= 3) return;
        setTimeout(() => void hide(attempt + 1), 400 * (attempt + 1));
      }
    };

    void hide(0);
    return () => {
      cancelled = true;
    };
  }, []);

  // Tapping a push notification should land on the thing it is about.
  useEffect(() => {
    return notificationService.onNotificationTapped((response) => {
      const data = response.notification.request.content.data as Record<string, unknown> | undefined;
      const route = routeForNotification(data);
      if (route) router.push(route as never);
    });
  }, [router]);
}

/**
 * Absolute ceiling on how long the splash screen may stay up.
 *
 * The individual startup steps are bounded now, but this is the backstop for
 * anything that is not — a native module that never calls back, a promise chain
 * nobody anticipated. Without it, a single unresolved await anywhere in startup
 * shows as a frozen logo with no error, on a device with no console attached,
 * which is close to undiagnosable.
 */
function useStartupDeadline(isSettled: boolean, ms = 15000) {
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    if (isSettled) return;
    const timer = setTimeout(() => setExpired(true), ms);
    return () => clearTimeout(timer);
  }, [isSettled, ms]);

  return expired && !isSettled;
}

/**
 * Maintenance mode, set from the admin console. Staff are exempt so they can
 * keep working (and turn it off again); a signed-out visitor can step past it
 * to the login screen, which is how staff get in at all while it is on.
 */
function useMaintenanceGate() {
  const maintenance = useFeature('maintenance_mode');
  const featuresQuery = useFeatureFlags();
  const status = useAuthStore((state) => state.status);
  const role = useAuthStore((state) => state.profile?.role);
  const [staffBypass, setStaffBypass] = useState(false);

  const isStaff = role === 'admin' || role === 'moderator';

  // Once maintenance ends, the next one starts fresh.
  useEffect(() => {
    if (!maintenance.enabled) setStaffBypass(false);
  }, [maintenance.enabled]);

  const blocked =
    maintenance.enabled && !isStaff && !(status === 'signed_out' && staffBypass);

  return {
    blocked,
    message: maintenance.message,
    retry: () => void featuresQuery.refetch(),
    staffSignIn: status === 'signed_out' ? () => setStaffBypass(true) : undefined,
  };
}

function RootNavigator() {
  useStartupServices();
  useFeatureSync();
  const isSettled = useAuthRouting();
  const stalled = useStartupDeadline(isSettled);
  const maintenance = useMaintenanceGate();
  const { colors, isDark } = useTheme();
  const initialize = useAuthStore((state) => state.initialize);

  return (
    <>
      {/*
        Inside the provider, so the icons flip with the theme.

        `translucent` with a transparent background leaves the status bar
        unfilled — the screen draws all the way up behind the clock, instead of
        sitting under a painted strip. Screens already pad by the top inset, so
        nothing ends up underneath it.
      */}
      <StatusBar style={isDark ? 'light' : 'dark'} translucent backgroundColor="transparent" />

      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="(auth)" options={{ animation: 'fade' }} />
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        {/* Reached by `replace`, so it cross-fades like the other two roots
            rather than sliding in as though it were pushed onto the tabs. */}
        <Stack.Screen name="admin" options={{ animation: 'fade' }} />
        <Stack.Screen name="map" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="voice" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="report" options={{ presentation: 'modal' }} />
      </Stack>

      {stalled ? (
        <StartupFallback
          error={new Error('Startup did not finish within 15 seconds.')}
          onRetry={() => void initialize()}
        />
      ) : !isSettled ? (
        <SplashOverlay />
      ) : maintenance.blocked ? (
        <MaintenanceScreen
          message={maintenance.message}
          onRetry={maintenance.retry}
          onStaffSignIn={maintenance.staffSignIn}
        />
      ) : null}
    </>
  );
}

/** Split out so it can sit inside ThemeProvider and read the active palette. */
function ThemedRoot() {
  const { colors } = useTheme();

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.background }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <RootNavigator />
          {/* Above every screen: job alerts near you and profile reminders. */}
          <JobAlertHost />
          {/* Online riders: position check-ins and incoming delivery requests. */}
          <RiderDispatchHost />
          <ToastHost />
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider>
      <ThemedRoot />
    </ThemeProvider>
  );
}

/**
 * Expo Router renders this instead of the tree when a route throws.
 *
 * A release build has no red box and no console, so without it any render-time
 * error is indistinguishable from the app hanging — which is precisely the
 * failure this app was showing. `retry` remounts the segment.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <ThemeProvider>
      <StartupFallback error={error} onRetry={() => void retry()} />
    </ThemeProvider>
  );
}
