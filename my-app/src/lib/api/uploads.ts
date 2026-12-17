import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase/client';
import type { PickedDocument } from '@/types/models';
import { base64ToBytes } from '@/utils/base64';

import { AppError, toAppError } from './errors';

export type UploadResult = {
  path: string;
  publicUrl: string;
};

function extensionOf(uri: string): string {
  const match = /\.([a-z0-9]+)(?:\?|#|$)/i.exec(uri);
  const ext = match?.[1]?.toLowerCase();
  return ext && ext.length <= 4 ? ext : 'jpg';
}

function contentTypeFor(ext: string): string {
  switch (ext) {
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'pdf':
      return 'application/pdf';
    default:
      return 'image/jpeg';
  }
}

/**
 * Reads a local file and uploads it to a Supabase Storage bucket.
 *
 * React Native's `Blob` cannot be handed to supabase-js reliably, so the file
 * is read as base64 (the SDK 54 `File` API) and uploaded as raw bytes.
 */
async function uploadLocalFile(
  bucket: string,
  objectPath: string,
  localUri: string,
): Promise<UploadResult> {
  try {
    const ext = extensionOf(localUri);
    const contentType = contentTypeFor(ext);
    const file = new File(localUri);
    const base64 = await file.base64();
    const bytes = base64ToBytes(base64);

    if (bytes.byteLength === 0) {
      throw new AppError('That file appears to be empty.', 'validation');
    }

    const { error } = await supabase.storage.from(bucket).upload(objectPath, bytes, {
      contentType,
      upsert: true,
    });
    if (error) throw toAppError(error, 'Upload failed.');

    const { data } = supabase.storage.from(bucket).getPublicUrl(objectPath);
    return { path: objectPath, publicUrl: data.publicUrl };
  } catch (error) {
    throw toAppError(error, 'Upload failed.');
  }
}

function uniqueName(uri: string): string {
  const ext = extensionOf(uri);
  const stamp = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${stamp}-${rand}.${ext}`;
}

export const uploadsApi = {
  async uploadAvatar(userId: string, localUri: string): Promise<UploadResult> {
    return uploadLocalFile('avatars', `${userId}/${uniqueName(localUri)}`, localUri);
  },

  async uploadErrandImage(userId: string, localUri: string): Promise<UploadResult> {
    return uploadLocalFile('errand-images', `${userId}/${uniqueName(localUri)}`, localUri);
  },

  async uploadProductImage(userId: string, localUri: string): Promise<UploadResult> {
    return uploadLocalFile('product-images', `${userId}/${uniqueName(localUri)}`, localUri);
  },

  async uploadChatImage(
    conversationId: string,
    userId: string,
    localUri: string,
  ): Promise<UploadResult> {
    const result = await uploadLocalFile(
      'chat-images',
      `${conversationId}/${userId}/${uniqueName(localUri)}`,
      localUri,
    );
    // The chat bucket is private, so hand back a time-limited signed URL.
    const { data, error } = await supabase.storage
      .from('chat-images')
      .createSignedUrl(result.path, 60 * 60 * 24 * 7);
    if (error) throw toAppError(error, 'Could not prepare the image.');
    return { path: result.path, publicUrl: data.signedUrl };
  },

  async uploadVerificationDocument(userId: string, localUri: string): Promise<UploadResult> {
    return uploadLocalFile('verification', `${userId}/${uniqueName(localUri)}`, localUri);
  },

  /**
   * A CV for a professional application, into the private `cvs` bucket
   * (patch 013) under the applicant's own folder. Returns the storage path;
   * there is no public URL — the poster gets a short-lived signed link.
   */
  async uploadCv(userId: string, document: PickedDocument): Promise<{ path: string }> {
    const ext = (/\.([a-z0-9]{2,5})$/i.exec(document.name)?.[1] ?? 'pdf').toLowerCase();
    const contentType =
      document.mimeType ||
      (ext === 'docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : ext === 'doc'
          ? 'application/msword'
          : 'application/pdf');
    const path = `${userId}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

    try {
      // The web picker gives a File; on a phone the CV is read from its URI.
      const body: Blob | Uint8Array =
        Platform.OS === 'web'
          ? (document.file ?? (await (await fetch(document.uri)).blob()))
          : base64ToBytes(await new File(document.uri).base64());

      const size = body instanceof Uint8Array ? body.byteLength : body.size;
      if (size === 0) throw new AppError('That file appears to be empty.', 'validation');

      const { error } = await supabase.storage.from('cvs').upload(path, body, { contentType, upsert: false });
      if (error) {
        if (/bucket not found/i.test(error.message)) {
          throw new AppError('CV uploads need the latest database update. Please try again later.', 'server');
        }
        throw toAppError(error, 'Could not upload your CV.');
      }
      return { path };
    } catch (error) {
      throw toAppError(error, 'Could not upload your CV.');
    }
  },

  async signedUrl(bucket: string, path: string, expiresInSeconds = 3600): Promise<string> {
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, expiresInSeconds);
    if (error) throw toAppError(error, 'Could not load that file.');
    return data.signedUrl;
  },

  async remove(bucket: string, paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    const { error } = await supabase.storage.from(bucket).remove(paths);
    if (error) throw toAppError(error, 'Could not delete that file.');
  },
};
