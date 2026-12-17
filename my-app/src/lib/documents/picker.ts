import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

import { AppError } from '@/lib/api/errors';
import type { PickedDocument } from '@/types/models';

type DocumentPickerModule = typeof import('expo-document-picker');

let cached: DocumentPickerModule | null | undefined;

/**
 * expo-document-picker, or null where this build has no native side for it.
 *
 * Like the speech module, it calls requireNativeModule() as it loads, which
 * throws on an app built before it was added — an over-the-air update to an
 * older APK would otherwise crash on the apply screen. The web build has no
 * native side to probe and always has the picker.
 */
function loadPicker(): DocumentPickerModule | null {
  if (cached !== undefined) return cached;
  try {
    if (Platform.OS !== 'web' && !requireOptionalNativeModule('ExpoDocumentPicker')) {
      cached = null;
      return null;
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cached = require('expo-document-picker') as DocumentPickerModule;
  } catch {
    cached = null;
  }
  return cached;
}

export const CV_MAX_BYTES = 10 * 1024 * 1024;

/** PDF and Word — what employers actually open. */
export const CV_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

export function canPickDocuments(): boolean {
  return loadPicker() !== null;
}

/** Lets the applicant choose their CV. Null when they back out. */
export async function pickCv(): Promise<PickedDocument | null> {
  const picker = loadPicker();
  if (!picker) {
    throw new AppError('Attaching a CV needs the latest version of the app. Please update it and try again.', 'validation');
  }

  const result = await picker.getDocumentAsync({
    type: CV_MIME_TYPES,
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets?.length) return null;

  const asset = result.assets[0];
  if (asset.size != null && asset.size > CV_MAX_BYTES) {
    throw new AppError('That file is over 10 MB. Save your CV as a smaller PDF and try again.', 'validation');
  }

  return {
    uri: asset.uri,
    name: asset.name || 'CV.pdf',
    mimeType: asset.mimeType ?? null,
    size: asset.size ?? null,
    file: (asset as { file?: Blob }).file,
  };
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
