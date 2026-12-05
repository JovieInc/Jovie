import { buildAudioBlobPath } from '@/lib/audio/blob-path';
import {
  resolveAudioUploadMime,
  validateAudioUpload,
} from '@/lib/audio/constants';
import { uploadPresignedLazy } from '@/lib/blob/upload-presigned-lazy';
import type { WorkRef } from '@/lib/library/version-stacks';
import {
  ADD_VERSION_FALLBACK_ERROR,
  type AddVersionFields,
  type AddVersionResult,
  addVersionResultFromResponse,
  buildAddVersionPayload,
} from './library-add-version';

/**
 * Browser side of adding a version: hash the file, read its length, upload
 * it through the library audio token route (the owner-scoped
 * `jovie/audio/library/<user>/` path the versions route re-verifies), then
 * POST the version. Never throws: every failure is an `error` result.
 */

const DURATION_TIMEOUT_MS = 3000;

/** SHA-256 of the file's bytes as 64 lowercase hex characters. */
export async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    await file.arrayBuffer()
  );
  return Array.from(new Uint8Array(digest), byte =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

/** Length from the browser's own decoder, or null if it is slow or fails. */
export function readAudioDurationMs(
  file: Blob,
  timeoutMs = DURATION_TIMEOUT_MS
): Promise<number | null> {
  if (typeof Audio === 'undefined' || typeof URL.createObjectURL !== 'function')
    return Promise.resolve(null);
  return new Promise(resolve => {
    let url: string | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (value: number | null) => {
      if (timer) clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
      url = null;
      resolve(value);
    };
    try {
      const audio = new Audio();
      audio.preload = 'metadata';
      audio.addEventListener('loadedmetadata', () => {
        const seconds = audio.duration;
        finish(
          Number.isFinite(seconds) && seconds > 0
            ? Math.round(seconds * 1000)
            : null
        );
      });
      audio.addEventListener('error', () => finish(null));
      timer = setTimeout(() => finish(null), timeoutMs);
      url = URL.createObjectURL(file);
      audio.src = url;
    } catch {
      finish(null);
    }
  });
}

export interface UploadVersionInput extends AddVersionFields {
  readonly file: File;
  readonly workRef: WorkRef;
  /** Signed-in user id; owns the upload path. */
  readonly userId: string | null | undefined;
}

export async function uploadWorkVersion(
  input: UploadVersionInput
): Promise<AddVersionResult> {
  const { file, userId } = input;
  const validation = validateAudioUpload(file);
  if (!validation.ok) return { kind: 'error', message: validation.message };
  const mime = resolveAudioUploadMime({ name: file.name, type: file.type });
  if (!mime) return { kind: 'error', message: 'Unsupported Audio File' };
  if (!userId) return { kind: 'error', message: ADD_VERSION_FALLBACK_ERROR };

  try {
    const [checksumSha256, durationMs, blob] = await Promise.all([
      sha256Hex(file),
      readAudioDurationMs(file),
      uploadPresignedLazy(
        buildAudioBlobPath('library', userId, file.name),
        file,
        {
          access: 'public',
          handleUploadUrl: '/api/library/audio/upload-token',
          contentType: mime,
        }
      ),
    ]);
    const response = await fetch('/api/library/versions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        buildAddVersionPayload({
          workRef: input.workRef,
          role: input.role,
          stemLabel: input.stemLabel,
          parentVersionId: input.parentVersionId,
          checksumSha256,
          durationMs,
          blobUrl: blob.url,
          blobPathname: blob.pathname,
          fileName: file.name,
          fileMimeType: mime,
        })
      ),
    });
    const body: unknown = await response.json().catch(() => null);
    return addVersionResultFromResponse(response.status, body);
  } catch {
    return { kind: 'error', message: ADD_VERSION_FALLBACK_ERROR };
  }
}
