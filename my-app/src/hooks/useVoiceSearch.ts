import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from 'expo-audio';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { queryKeys } from '@/lib/query/client';
import { voiceApi, type VoiceFilters, type VoiceInput, type VoiceRecording } from '@/lib/api/voice';
import { canPersistRecognitionAudio, canRecogniseSpeech, dictationOptions, getSpeechModule } from '@/lib/voice/wakeWord';
import { useLocationStore } from '@/store/locationStore';

/** Long enough to describe a job, short enough to keep uploads small on mobile data. */
export const MAX_RECORDING_MS = 60_000;

/** Under this is a stray tap, not speech. */
const MIN_SPEECH_MS = 700;

/**
 * 16 kHz mono AAC — what speech models are trained on, at a fraction of the
 * size of the music-quality preset (~240 KB for a full minute).
 */
const VOICE_RECORDING: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  isMeteringEnabled: true,
  sampleRate: 16_000,
  numberOfChannels: 1,
  bitRate: 32_000,
  web: { mimeType: 'audio/webm', bitsPerSecond: 32_000 },
};

export type RecorderStatus = 'idle' | 'starting' | 'recording' | 'denied' | 'error';

/**
 * Microphone capture for voice search. `level` is a 0–1 loudness value for the
 * listening animation; it stays at 0 where the platform has no metering.
 */
export function useVoiceRecorder() {
  const recorder = useAudioRecorder(VOICE_RECORDING);
  const state = useAudioRecorderState(recorder, 80);
  const [status, setStatus] = useState<RecorderStatus>('idle');
  const startedAt = useRef(0);

  const level =
    state.isRecording && typeof state.metering === 'number'
      ? Math.min(1, Math.max(0, (state.metering + 55) / 55))
      : 0;

  const start = useCallback(async () => {
    setStatus('starting');
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setStatus('denied');
        return false;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      startedAt.current = Date.now();
      setStatus('recording');
      return true;
    } catch (error) {
      console.warn('voice: could not start recording', error);
      setStatus('error');
      return false;
    }
  }, [recorder]);

  /** Stops and returns the recording, or null if there was nothing usable. */
  const stop = useCallback(async (): Promise<VoiceRecording | null> => {
    const durationMs = Math.max(state.durationMillis, Date.now() - startedAt.current);
    try {
      await recorder.stop();
    } catch (error) {
      console.warn('voice: could not stop recording', error);
    }
    setStatus('idle');
    void setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    const uri = recorder.uri;
    if (!uri || durationMs < MIN_SPEECH_MS) return null;
    return { uri, durationMs };
  }, [recorder, state.durationMillis]);

  const cancel = useCallback(async () => {
    try {
      if (recorder.isRecording) await recorder.stop();
    } catch {
      // Already stopped.
    }
    setStatus('idle');
    void setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
  }, [recorder]);

  // Never leave the microphone open behind a closed screen.
  useEffect(
    () => () => {
      try {
        if (recorder.isRecording) void recorder.stop();
      } catch {
        // The native recorder may already be released.
      }
    },
    [recorder],
  );

  return {
    status,
    isRecording: status === 'recording' && state.isRecording,
    durationMs: state.isRecording ? state.durationMillis : 0,
    level,
    start,
    stop,
    cancel,
  };
}

/* -------------------------------------------------------------------------- */
/* Capture: live transcription, with recording as the fallback                 */
/* -------------------------------------------------------------------------- */

export type CaptureEngine = 'device' | 'recorder';

/** One finished utterance: the phone's transcript, the audio, or both. */
export type VoiceCapture = {
  text: string;
  recording: VoiceRecording | null;
  engine: CaptureEngine;
};

/** Recogniser failures that mean "this phone or browser cannot do live captions". */
const RECOGNISER_BROKEN = new Set(['network', 'service-not-allowed', 'language-not-supported', 'audio-capture', 'client', 'unknown', 'bad-grammar']);

type DictationSession = {
  finals: string[];
  interim: string;
  audioUri: string | null;
  startedAt: number;
  cancelled: boolean;
  heardSomething: boolean;
  retriedBusy: boolean;
  fallBack: boolean;
};

/**
 * What the voice screen listens with.
 *
 * Where the phone (or browser) has a speech recogniser, people see their
 * words appear as they speak, the request runs by itself when they stop
 * talking, and nothing needs the voice service just to transcribe English.
 * Where the recogniser can also keep the audio, that goes to the server too,
 * so an Icibemba speech model gets a proper listen.
 *
 * Without a recogniser — Expo Go, Firefox, or one that fails to start — it
 * records audio instead, and the server transcribes it.
 */
export function useVoiceCapture(onCaptured: (capture: VoiceCapture) => void) {
  const recorder = useVoiceRecorder();
  const deviceSupported = useMemo(() => canRecogniseSpeech(), []);
  const keepAudio = useMemo(() => canPersistRecognitionAudio(), []);
  const [deviceBroken, setDeviceBroken] = useState(false);
  const engine: CaptureEngine = deviceSupported && !deviceBroken ? 'device' : 'recorder';

  const [deviceStatus, setDeviceStatus] = useState<RecorderStatus>('idle');
  const [transcript, setTranscript] = useState('');
  const [deviceLevel, setDeviceLevel] = useState(0);
  const [deviceDuration, setDeviceDuration] = useState(0);

  const session = useRef<DictationSession | null>(null);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCapturedRef = useRef(onCaptured);
  onCapturedRef.current = onCaptured;
  const recorderRef = useRef(recorder);
  recorderRef.current = recorder;

  /** Ends the dictation session and hands over whatever was heard. */
  const finish = useCallback(() => {
    const current = session.current;
    if (!current) return;
    session.current = null;
    if (stopTimer.current) clearTimeout(stopTimer.current);
    setDeviceLevel(0);
    setDeviceStatus('idle');
    if (current.cancelled) return;

    if (current.fallBack) {
      // Live captions do not work here; record instead, without making the
      // person tap again.
      setDeviceBroken(true);
      setTranscript('');
      void recorderRef.current.start();
      return;
    }

    const text = [...current.finals, current.interim].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    const durationMs = Date.now() - current.startedAt;
    const recording = current.audioUri && durationMs >= MIN_SPEECH_MS ? { uri: current.audioUri, durationMs } : null;
    onCapturedRef.current({ text, recording, engine: 'device' });
  }, []);

  // Recogniser events. Every handler checks for a live session first: the
  // hands-free listener shares the same recogniser while this screen sits in
  // the navigation stack.
  useEffect(() => {
    if (!deviceSupported) return;
    const speech = getSpeechModule();
    if (!speech) return;

    const subscriptions = [
      speech.addListener('start', () => {
        if (session.current) session.current.startedAt = Date.now();
      }),
      speech.addListener('result', (event) => {
        const current = session.current;
        if (!current || current.cancelled) return;
        current.heardSomething = true;
        const text = event.results[0]?.transcript?.trim() ?? '';
        if (event.isFinal) {
          if (text) current.finals.push(text);
          current.interim = '';
        } else {
          current.interim = text;
        }
        setTranscript([...current.finals, current.interim].filter(Boolean).join(' '));
      }),
      speech.addListener('volumechange', (event) => {
        if (session.current) setDeviceLevel(Math.min(1, Math.max(0, (event.value + 2) / 12)));
      }),
      // Browsers have no volume events; speech start/end is the next best thing.
      speech.addListener('speechstart', () => {
        if (session.current) setDeviceLevel((value) => Math.max(value, 0.5));
      }),
      speech.addListener('speechend', () => {
        if (session.current) setDeviceLevel(0);
      }),
      speech.addListener('audioend', (event) => {
        if (session.current && event?.uri) session.current.audioUri = event.uri;
      }),
      speech.addListener('error', (event) => {
        const current = session.current;
        if (!current || event.error === 'aborted') return;
        if (event.error === 'not-allowed') {
          current.cancelled = true;
          session.current = null;
          setDeviceStatus('denied');
          return;
        }
        if (event.error === 'busy' && !current.retriedBusy) {
          // The hands-free listener is still letting go of the microphone.
          current.retriedBusy = true;
          setTimeout(() => {
            try {
              if (session.current === current) speech.start(dictationOptions(keepAudio));
            } catch {
              current.fallBack = true;
              finish();
            }
          }, 500);
          return;
        }
        if (!current.heardSomething && (RECOGNISER_BROKEN.has(event.error) || event.error === 'busy')) {
          current.fallBack = true;
        }
        // 'no-speech' and friends: the 'end' event follows and hands over
        // whatever there is (possibly nothing).
      }),
      speech.addListener('end', () => {
        const current = session.current;
        // A busy retry is still pending; this 'end' belongs to the failed try.
        if (current?.retriedBusy && !current.heardSomething && !current.fallBack && Date.now() - current.startedAt < 1500) return;
        finish();
      }),
    ];

    return () => {
      subscriptions.forEach((subscription) => subscription.remove());
      if (session.current) {
        session.current.cancelled = true;
        session.current = null;
        try {
          speech.abort();
        } catch {
          // Already stopped.
        }
      }
      if (stopTimer.current) clearTimeout(stopTimer.current);
    };
  }, [deviceSupported, keepAudio, finish]);

  const start = useCallback(async () => {
    setTranscript('');
    setDeviceLevel(0);
    setDeviceDuration(0);
    if (engine === 'recorder') return recorderRef.current.start();

    const speech = getSpeechModule();
    if (!speech) {
      setDeviceBroken(true);
      return recorderRef.current.start();
    }

    setDeviceStatus('starting');
    try {
      // The browser asks for the microphone itself when recognition starts.
      if (Platform.OS !== 'web') {
        const permission = await speech.requestPermissionsAsync();
        if (!permission.granted) {
          setDeviceStatus('denied');
          return false;
        }
      }
      session.current = {
        finals: [],
        interim: '',
        audioUri: null,
        startedAt: Date.now(),
        cancelled: false,
        heardSomething: false,
        retriedBusy: false,
        fallBack: false,
      };
      speech.start(dictationOptions(keepAudio));
      setDeviceStatus('recording');
      return true;
    } catch (error) {
      console.warn('voice: live transcription could not start', error);
      session.current = null;
      setDeviceStatus('idle');
      setDeviceBroken(true);
      return recorderRef.current.start();
    }
  }, [engine, keepAudio]);

  /** Stop listening and search with what was said. */
  const stop = useCallback(async () => {
    if (engine === 'recorder') {
      const recording = await recorderRef.current.stop();
      onCapturedRef.current({ text: '', recording, engine: 'recorder' });
      return;
    }
    if (!session.current) return;
    try {
      // A graceful stop: the recogniser sends its last words, then 'end'.
      getSpeechModule()?.stop();
    } catch {
      finish();
      return;
    }
    // Some recognisers never send 'end' after a stop — do not hang on them.
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopTimer.current = setTimeout(finish, 2500);
  }, [engine, finish]);

  /** Stop listening and throw away what was said. */
  const cancel = useCallback(async () => {
    if (engine === 'recorder') return recorderRef.current.cancel();
    if (session.current) session.current.cancelled = true;
    session.current = null;
    try {
      getSpeechModule()?.abort();
    } catch {
      // Already stopped.
    }
    setDeviceStatus('idle');
    setDeviceLevel(0);
    setTranscript('');
  }, [engine]);

  // A running clock for the live-caption engine (the recorder keeps its own).
  useEffect(() => {
    if (engine !== 'device' || deviceStatus !== 'recording') return;
    const timer = setInterval(() => {
      if (session.current) setDeviceDuration(Date.now() - session.current.startedAt);
    }, 200);
    return () => clearInterval(timer);
  }, [engine, deviceStatus]);

  const status = engine === 'recorder' ? recorder.status : deviceStatus;
  const isRecording = engine === 'recorder' ? recorder.isRecording : deviceStatus === 'recording';
  const durationMs = engine === 'recorder' ? recorder.durationMs : deviceDuration;

  // A minute is plenty; stop and search rather than listening forever.
  useEffect(() => {
    if (isRecording && durationMs >= MAX_RECORDING_MS) void stop();
  }, [isRecording, durationMs, stop]);

  return {
    engine,
    /** True when words appear on screen while the person speaks. */
    live: engine === 'device',
    /** Live captions were tried and failed here, so this is recording instead. */
    fellBack: deviceSupported && deviceBroken,
    status,
    isRecording,
    durationMs,
    level: engine === 'recorder' ? recorder.level : deviceLevel,
    transcript,
    start,
    stop,
    cancel,
  };
}

/** Speech or text in, structured filters out — see supabase/functions/voice-search. */
export function useVoiceUnderstand() {
  return useMutation({
    mutationFn: (input: VoiceInput) => voiceApi.understand(input),
  });
}

/** Open errands ranked against a voice request, around the user's location. */
export function useVoiceMatches(filters: VoiceFilters | null) {
  const coords = useLocationStore((state) => state.location.coords);

  return useInfiniteQuery({
    queryKey: queryKeys.errandFeed({ voice: filters, lat: coords.latitude, lng: coords.longitude }),
    enabled: filters !== null,
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      voiceApi.matches({ filters: filters!, location: coords, offset: pageParam as number }),
    getNextPageParam: (lastPage) => lastPage.nextOffset,
  });
}
