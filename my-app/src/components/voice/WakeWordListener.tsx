import * as Haptics from 'expo-haptics';
import { usePathname, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { useFeature } from '@/hooks/useFeatures';
import { getSpeechModule, heardWakeWord, wakeWordOptions } from '@/lib/voice/wakeWord';
import { useVoiceWakeStore } from '@/store/voiceWakeStore';

/** Errors that just mean "nobody spoke" — restart quietly. */
const QUIET_ERRORS = new Set(['aborted', 'no-speech', 'speech-timeout']);

/**
 * Hands-free voice search. While the member has it switched on and the app is
 * on screen, the phone listens for "Errand"; hearing it opens voice search
 * already recording, so they can go straight on to say what work they want.
 *
 * Renders nothing. It stops whenever the app is in the background, and while
 * the voice screen is open — that screen needs the microphone itself.
 */
export function WakeWordListener() {
  const router = useRouter();
  const pathname = usePathname();
  const { enabled: featureOn } = useFeature('voice_search');
  const handsFree = useVoiceWakeStore((state) => state.handsFree);
  const isHydrated = useVoiceWakeStore((state) => state.isHydrated);
  const hydrate = useVoiceWakeStore((state) => state.hydrate);
  const setStatus = useVoiceWakeStore((state) => state.setStatus);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setAppActive(state === 'active'));
    return () => subscription.remove();
  }, []);

  const shouldListen = isHydrated && handsFree && featureOn && appActive && pathname !== '/voice';

  useEffect(() => {
    if (!shouldListen) {
      setStatus('off');
      return;
    }

    const speech = getSpeechModule();
    if (!speech || !speech.isRecognitionAvailable()) {
      setStatus('unavailable');
      return;
    }

    let stopped = false;
    let triggered = false;
    let failures = 0;
    // On-device keeps the audio on the phone; fall back to the cloud
    // recogniser when this phone has no offline English model.
    let onDevice = speech.supportsOnDeviceRecognition();
    let restartTimer: ReturnType<typeof setTimeout> | null = null;

    const start = async () => {
      if (stopped) return;
      try {
        // Browsers ask for the microphone themselves; a refusal arrives as a
        // 'not-allowed' error below.
        if (Platform.OS !== 'web') {
          const permission = await speech.getPermissionsAsync();
          if (stopped) return;
          if (!permission.granted) {
            stopped = true;
            setStatus('denied');
            return;
          }
        }
        speech.start(wakeWordOptions(onDevice));
        setStatus('listening');
      } catch (error) {
        console.warn('voice: wake word could not start', error);
        failures += 1;
        scheduleRestart();
      }
    };

    const scheduleRestart = () => {
      if (stopped || triggered) return;
      if (restartTimer) clearTimeout(restartTimer);
      // Back off when something keeps failing (no network, mic busy).
      const delay = Math.min(20_000, 700 * 2 ** Math.min(failures, 5));
      restartTimer = setTimeout(() => void start(), delay);
    };

    const subscriptions = [
      speech.addListener('result', (event) => {
        failures = 0;
        if (triggered || stopped) return;
        if (!heardWakeWord(event.results.map((result) => result.transcript))) return;

        triggered = true;
        speech.abort();
        if (process.env.EXPO_OS !== 'web') {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }
        router.push('/voice?autostart=1');
      }),
      speech.addListener('error', (event) => {
        if (event.error === 'not-allowed') {
          stopped = true;
          setStatus('denied');
          return;
        }
        if (event.error === 'language-not-supported' && onDevice) {
          onDevice = false;
          scheduleRestart();
          return;
        }
        if (event.error === 'service-not-allowed' || event.error === 'language-not-supported') {
          stopped = true;
          setStatus('unavailable');
          return;
        }
        if (!QUIET_ERRORS.has(event.error)) failures += 1;
      }),
      // Sessions end on silence (and every minute or so on iOS): keep going.
      speech.addListener('end', () => scheduleRestart()),
    ];

    void start();

    return () => {
      stopped = true;
      if (restartTimer) clearTimeout(restartTimer);
      subscriptions.forEach((subscription) => subscription.remove());
      try {
        speech.abort();
      } catch {
        // Already stopped.
      }
    };
  }, [shouldListen, router, setStatus]);

  return null;
}
