import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from '@supabase/supabase-js';
import { Platform } from 'react-native';

import { config } from '@/constants/config';
import { supabase } from '@/lib/supabase/client';
import { understandLocally } from '@/lib/voice/localUnderstanding';
import type { NearbyErrandRow } from '@/types/database';
import type { Category, ErrandSummary, LatLng } from '@/types/models';

import { toSummary, type FeedPage } from './errands';
import { AppError, isMissingSchema, toAppError, type AppErrorKind } from './errors';

/** The language the person picked before speaking. "auto" lets the server decide. */
export type VoiceLanguage = 'auto' | 'bem' | 'en';

/** What the voice-search Edge Function understood from a spoken or typed request. */
export type VoiceUnderstanding = {
  language: 'bem' | 'en' | 'mixed' | 'other';
  /** What they said, in their own words, lightly corrected. */
  transcript: string;
  english: string;
  /** A short English headline, e.g. "Laundry work in Kabwata today". */
  summary: string;
  intent: 'find_work' | 'hire_help' | 'unclear';
  categories: string[];
  categoryIds: string[];
  keywords: string[];
  localKeywords: string[];
  area: string | null;
  budgetMin: number | null;
  budgetMax: number | null;
  urgency: 'now' | 'today' | 'this_week' | 'flexible';
  confidence: 'high' | 'medium' | 'low';
  followUp: string | null;
  /** Raw speech-recogniser output, for the "we heard" line. Empty for typed requests. */
  heard: string[];
  /**
   * Open errands the AI read and judged a fit, best first — matched by
   * meaning, so "incito ya kucapa" finds "Wash my clothes". Gemini only;
   * absent from Claude, the phone, and older servers.
   */
  matches?: NearbyErrandRow[];
  /**
   * Who interpreted it: the voice-search service, or the phone itself when the
   * service could not be reached. Absent from older servers.
   */
  engine?: 'server' | 'device';
  /** Which AI the service used. */
  provider?: 'gemini' | 'claude';
};

export type VoiceRecording = { uri: string; durationMs: number };

/** What the voice screen captured: the device's own transcript, the audio, or both. */
export type VoiceInput = {
  recording?: VoiceRecording | null;
  /** Typed text, or what the phone's speech recogniser heard. */
  text?: string;
  /** True when `text` came from speech rather than the keyboard. */
  spoken?: boolean;
  language: VoiceLanguage;
  /** Lets the request be understood on the phone if the service is unreachable. */
  categories?: Pick<Category, 'id' | 'slug' | 'name'>[];
  /** Where the person is, so the AI is shown the errands near them. Omit without a real fix. */
  location?: LatLng | null;
};

/** The service is missing or down — understanding on the phone is better than an error. */
const SERVICE_UNAVAILABLE = new Set([
  'not_deployed', 'unreachable', 'not_configured', 'internal', 'bad_output', 'no_output', 'truncated', 'timeout', 'busy',
]);

/** Transcription failed, but a device transcript can stand in for it. */
const TRANSCRIPTION_FAILED = new Set(['asr_not_configured', 'asr_failed', 'asr_loading', 'empty', 'too_large']);

function canFallBackLocally(error: AppError) {
  if (error.code && SERVICE_UNAVAILABLE.has(error.code)) return true;
  // Relay errors and unlabelled 5xx answers.
  return !error.code && (error.kind === 'server' || error.kind === 'network');
}

/** The filters a voice request runs with — editable after the fact. */
export type VoiceFilters = {
  categoryIds: string[];
  keywords: string[];
  area: string | null;
  minBudget: number | null;
  maxBudget: number | null;
  urgentOnly: boolean;
  radiusKm: number;
  /**
   * The AI's own picks for the request as spoken, shown above the keyword
   * matches. Cleared once the person edits the filters: from then on the
   * filters say what they want.
   */
  aiMatches?: ErrandSummary[];
};

export function filtersFromUnderstanding(understanding: VoiceUnderstanding): VoiceFilters {
  return {
    categoryIds: understanding.categoryIds,
    keywords: [...understanding.keywords, ...understanding.localKeywords],
    area: understanding.area,
    minBudget: understanding.budgetMin,
    maxBudget: understanding.budgetMax,
    urgentOnly: false,
    radiusKm: config.defaultSearchRadiusKm,
    aiMatches: (understanding.matches ?? []).map(toSummary),
  };
}

const STATUS_KIND: Record<number, AppErrorKind> = {
  400: 'validation',
  401: 'auth',
  403: 'permission',
  413: 'validation',
  422: 'validation',
  429: 'rate_limit',
};

/** Pulls the friendly `{ error, code }` body out of a non-2xx function response. */
async function toVoiceError(error: unknown): Promise<AppError> {
  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response | undefined;
    const status = response?.status ?? 500;
    const body = (await response?.json().catch(() => null)) as { error?: string; code?: string; message?: string } | null;

    if (status === 404 && !body?.code) {
      return new AppError("Voice search isn't set up on the server yet.", 'server', { code: 'not_deployed', cause: error });
    }
    return new AppError(body?.error ?? 'Voice search had a problem. Please try again.', STATUS_KIND[status] ?? 'server', {
      code: body?.code,
      cause: error,
      retryable: status >= 500 || status === 429,
    });
  }
  // No response at all: offline, or (on the web) a function that is not
  // deployed, since the platform's 404 carries no CORS headers.
  if (error instanceof FunctionsFetchError) {
    return new AppError("We couldn't reach voice search. Check your connection and try again.", 'network', {
      code: 'unreachable',
      cause: error,
    });
  }
  if (error instanceof FunctionsRelayError) {
    return new AppError('Voice search is busy right now. Please try again in a moment.', 'server', { cause: error });
  }
  return toAppError(error, 'Voice search had a problem. Please try again.');
}

/** Builds the multipart body. React Native and the web attach files differently. */
async function recordingForm(
  recording: VoiceRecording,
  language: VoiceLanguage,
  deviceText?: string,
  location?: LatLng | null,
): Promise<FormData> {
  const form = new FormData();
  form.append('language', language);
  // A second opinion for the server: what the phone's own recogniser heard.
  if (deviceText?.trim()) form.append('device_text', deviceText.trim());
  if (location) {
    form.append('lat', String(location.latitude));
    form.append('lng', String(location.longitude));
  }

  if (Platform.OS === 'web') {
    const blob = await (await fetch(recording.uri)).blob();
    const extension = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('wav') ? 'wav' : 'webm';
    form.append('audio', blob, `voice.${extension}`);
  } else {
    const extension = recording.uri.split('?')[0].split('.').pop()?.toLowerCase() || 'm4a';
    // React Native's FormData streams the file from its URI.
    form.append('audio', {
      uri: recording.uri,
      name: `voice.${extension}`,
      type:
        extension === 'm4a' || extension === 'mp4'
          ? 'audio/mp4'
          : extension === 'caf'
            ? 'audio/x-caf'
            : `audio/${extension}`,
    } as unknown as Blob);
  }
  return form;
}

async function invokeVoiceSearch(
  body: FormData | { text: string; language: VoiceLanguage; spoken?: boolean; lat?: number; lng?: number },
) {
  const { data, error } = await supabase.functions.invoke('voice-search', { body });
  if (error) throw await toVoiceError(error);
  if (!data || typeof data !== 'object' || 'error' in data) {
    throw new AppError((data as { error?: string })?.error ?? 'Voice search had a problem. Please try again.', 'server');
  }
  return { ...(data as VoiceUnderstanding), engine: 'server' as const };
}

/* -------------------------------------------------------------------------- */
/* Matching                                                                    */
/* -------------------------------------------------------------------------- */

type ScoredRow = NearbyErrandRow & { match_score?: number | null };

const cleanTerm = (term: string) => term.toLowerCase().replace(/[%_\\]/g, '').trim();

/**
 * The same scoring as voice_match_errands (patch 009), for databases that
 * have not run the patch yet. Only sees the first page of the plain feed.
 */
function scoreLocally(row: NearbyErrandRow, filters: VoiceFilters, categoryIds: Set<string>): number {
  const title = row.title.toLowerCase();
  const description = (row.description ?? '').toLowerCase();
  const categoryName = (row.category_name ?? '').toLowerCase();
  const terms = [...new Set(filters.keywords.map(cleanTerm))].filter((t) => t.length >= 3).slice(0, 12);
  const area = filters.area ? cleanTerm(filters.area) : '';

  let score = row.category_id && categoryIds.has(row.category_id) ? 6 : 0;
  for (const term of terms) {
    if (title.includes(term)) score += 3;
    if (description.includes(term)) score += 1;
    if (categoryName.includes(term)) score += 1;
  }
  if (area && ((row.city ?? '').toLowerCase().includes(area) || (row.address_label ?? '').toLowerCase().includes(area))) {
    score += 2;
  }
  return score;
}

export const voiceApi = {
  /**
   * Turns what someone said or typed into errand filters.
   *
   * The voice-search Edge Function does the real work — Gemini listens to the
   * recording, works out the meaning and picks matching errands (or Claude
   * reads a transcript) — and no AI or speech keys live in the app. Around it,
   * three fallbacks keep voice search working:
   *
   *   1. Audio the server cannot transcribe (no speech model configured, or
   *      it failed) is retried with the phone's own transcript.
   *   2. English requests the phone already transcribed skip the upload.
   *   3. When the service is not deployed or not reachable at all, the request
   *      is understood on the phone with a small Icibemba/English vocabulary.
   */
  async understand(input: VoiceInput): Promise<VoiceUnderstanding> {
    const text = input.text?.trim() ?? '';
    const heard = input.spoken && text ? [text] : [];
    const local = () => understandLocally(text, input.language, input.categories ?? [], heard);
    const fallBack = (error: AppError) => {
      if (text && input.categories && canFallBackLocally(error)) return { ...local(), engine: 'device' as const };
      throw error;
    };

    // Audio is only worth uploading when the server can hear something the
    // phone could not — Icibemba, or speech the phone did not transcribe.
    const sendAudio = Boolean(input.recording) && (!text || input.language !== 'en');

    const where = input.location ? { lat: input.location.latitude, lng: input.location.longitude } : {};

    if (sendAudio && input.recording) {
      try {
        return await invokeVoiceSearch(await recordingForm(input.recording, input.language, text, input.location));
      } catch (caught) {
        const error = caught instanceof AppError ? caught : toAppError(caught);
        if (!text) {
          if (canFallBackLocally(error)) {
            throw new AppError(
              "Voice search can't listen right now. Type what you're looking for below and we'll find it.",
              'server',
              { code: error.code, cause: error },
            );
          }
          throw error;
        }
        if (!(error.code && TRANSCRIPTION_FAILED.has(error.code))) return fallBack(error);
        // The server could not transcribe it — fall through and send the
        // phone's transcript instead.
      }
    }

    if (text.length < 2) {
      throw new AppError("We didn't catch that. Tap the microphone and speak for a few seconds.", 'validation', { code: 'empty' });
    }

    try {
      const result = await invokeVoiceSearch({ text, language: input.language, spoken: input.spoken, ...where });
      return heard.length && result.heard.length === 0 ? { ...result, heard } : result;
    } catch (caught) {
      return fallBack(caught instanceof AppError ? caught : toAppError(caught));
    }
  },

  /** Open errands ranked against a voice request, best match first. */
  async matches(params: { filters: VoiceFilters; location?: LatLng | null; offset?: number; limit?: number }): Promise<FeedPage> {
    const { filters } = params;
    const limit = params.limit ?? config.pageSize;
    const offset = params.offset ?? 0;
    const keywords = [...new Set(filters.keywords.map(cleanTerm))].filter((t) => t.length >= 3);

    const { data, error } = await supabase.rpc('voice_match_errands', {
      p_lat: params.location?.latitude ?? null,
      p_lng: params.location?.longitude ?? null,
      p_radius_km: filters.radiusKm,
      p_category_ids: filters.categoryIds.length ? filters.categoryIds : null,
      p_keywords: keywords.length ? keywords : null,
      p_area: filters.area,
      p_min_budget: filters.minBudget,
      p_max_budget: filters.maxBudget,
      p_urgent_only: filters.urgentOnly,
      p_limit: limit,
      p_offset: offset,
    });

    // The AI's picks lead the first page; keyword matches follow, without
    // repeating them on any page.
    const picks = filters.aiMatches ?? [];
    const picked = new Set(picks.map((errand) => errand.id));
    const withPicks = (items: ErrandSummary[], first: boolean) => [
      ...(first ? picks : []),
      ...items.filter((errand) => !picked.has(errand.id)),
    ];

    if (!error) {
      const rows = (data ?? []) as ScoredRow[];
      return {
        items: withPicks(rows.map(toSummary), offset === 0),
        nextOffset: rows.length === limit ? offset + limit : null,
      };
    }
    if (!isMissingSchema(error)) throw toAppError(error, 'Could not load matching errands.');

    // Patch 009 not run yet: rank the nearest open errands on the device.
    if (offset > 0) return { items: [], nextOffset: null };
    const { data: nearby, error: nearbyError } = await supabase.rpc('nearby_errands', {
      p_lat: params.location?.latitude ?? null,
      p_lng: params.location?.longitude ?? null,
      p_radius_km: filters.radiusKm,
      p_category_ids: null,
      p_search: null,
      p_min_budget: filters.minBudget,
      p_max_budget: filters.maxBudget,
      p_limit: 50,
      p_offset: 0,
    });
    if (nearbyError) throw toAppError(nearbyError, 'Could not load matching errands.');

    const wanted = new Set(filters.categoryIds);
    const hasCriteria = wanted.size > 0 || keywords.length > 0 || Boolean(filters.area);
    const ranked = ((nearby ?? []) as NearbyErrandRow[])
      .filter((row) => !filters.urgentOnly || row.is_urgent)
      .map((row) => ({ row, score: scoreLocally(row, filters, wanted) }))
      .filter(({ score }) => !hasCriteria || score > 0)
      .sort((a, b) => b.score - a.score || Number(b.row.is_urgent) - Number(a.row.is_urgent));

    return { items: withPicks(ranked.map(({ row }) => toSummary(row)), true), nextOffset: null };
  },
};
