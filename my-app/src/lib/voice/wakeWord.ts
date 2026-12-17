import type { ExpoSpeechRecognitionOptions } from 'expo-speech-recognition';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

type SpeechModule = (typeof import('expo-speech-recognition'))['ExpoSpeechRecognitionModule'];

let cached: SpeechModule | null | undefined;

/** Chrome, Edge and Safari ship the Web Speech API; Firefox does not. */
function browserHasSpeechRecognition(): boolean {
  if (typeof window === 'undefined') return false;
  const scope = window as unknown as Record<string, unknown>;
  return typeof scope.SpeechRecognition !== 'undefined' || typeof scope.webkitSpeechRecognition !== 'undefined';
}

/**
 * The phone's (or browser's) speech recogniser, or null where there is none.
 *
 * Loaded lazily and defensively: the native module is missing in Expo Go and
 * in builds made before it was added, and importing it there throws at
 * startup. Hands-free and live transcription then report themselves
 * unavailable, and voice search falls back to recording audio.
 *
 * expo-speech-recognition calls requireNativeModule() at module-eval time,
 * which throws in Expo Go. We gate the require() on
 * requireOptionalNativeModule() — which returns null instead of throwing —
 * so we never load the package when the native module isn't registered.
 *
 * The web build is different: its module registers itself under another
 * name only once the package is imported, so probing first would always miss
 * it. There we check for the browser API instead and load the package.
 */
export function getSpeechModule(): SpeechModule | null {
  if (cached !== undefined) return cached;
  try {
    if (Platform.OS === 'web') {
      if (!browserHasSpeechRecognition()) {
        cached = null;
        return null;
      }
    } else {
      const probe = requireOptionalNativeModule('ExpoSpeechRecognition');
      if (!probe) {
        cached = null;
        return null;
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cached = (require('expo-speech-recognition') as typeof import('expo-speech-recognition')).ExpoSpeechRecognitionModule;
  } catch {
    cached = null;
  }
  return cached;
}

/** True when this device can transcribe speech itself. Never throws. */
export function canRecogniseSpeech(): boolean {
  const speech = getSpeechModule();
  try {
    return Boolean(speech?.isRecognitionAvailable());
  } catch {
    return false;
  }
}

/** True when the recogniser can also keep the audio it heard (Android 13+, iOS). */
export function canPersistRecognitionAudio(): boolean {
  if (Platform.OS === 'web') return false;
  try {
    return Boolean(getSpeechModule()?.supportsRecording());
  } catch {
    return false;
  }
}

/** "Errand" or "Errands" as a word of its own — recognisers sometimes hear "errant". */
const WAKE_WORD = /\b(errands?|errant)\b/i;

export function heardWakeWord(transcripts: string[]): boolean {
  return transcripts.some((transcript) => WAKE_WORD.test(transcript));
}

/**
 * Listening for one English word. Only the wake word goes through the phone's
 * recogniser; what people then ask for — in Icibemba or English — is captured
 * by the voice screen.
 */
export function wakeWordOptions(onDevice: boolean): ExpoSpeechRecognitionOptions {
  return {
    lang: 'en-US',
    interimResults: true,
    continuous: true,
    maxAlternatives: 3,
    contextualStrings: ['Errand', 'Errands'],
    requiresOnDeviceRecognition: onDevice,
    addsPunctuation: false,
    // Android 12 and below have no continuous mode; ask for long silences so
    // the session (and its start tone) restarts as rarely as possible. Some
    // recognisers ignore these.
    androidIntentOptions: {
      EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 30_000,
      EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: 30_000,
    },
  };
}

/** Icibemba work words, so the recogniser prefers them over English look-alikes. */
const VOCABULARY_HINTS = [
  'ndefwaya', 'nalefwaya', 'incito', 'imilimo', 'ukubomba', 'ukucapa', 'ifyakufwala', 'ukwipika', 'ukupyanga',
  'ukulima', 'ukutwala', 'ukusenda', 'ukulungika', 'ukukuula', 'lelo', 'mailo', 'bwangu', 'pepi', 'piece work',
  'Kabwata', 'Chilenje', 'Matero', 'Kalingalinga', 'Mtendere', 'Chawama', 'Kanyama', 'Kitwe', 'Ndola',
];

/**
 * Live transcription for the voice screen: interim results so people see
 * their words as they speak, and — where the platform allows — a copy of the
 * audio, so an Icibemba speech model can have a second, better listen.
 */
export function dictationOptions(keepAudio: boolean): ExpoSpeechRecognitionOptions {
  return {
    lang: 'en-US',
    interimResults: true,
    continuous: true,
    maxAlternatives: 1,
    addsPunctuation: true,
    contextualStrings: VOCABULARY_HINTS,
    ...(keepAudio ? { recordingOptions: { persist: true, outputSampleRate: 16_000, outputEncoding: 'pcmFormatInt16' as const } } : {}),
    volumeChangeEventOptions: { enabled: true, intervalMillis: 120 },
    // A pause to think is not the end of the request.
    androidIntentOptions: {
      EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 4_000,
      EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: 3_000,
    },
  };
}
