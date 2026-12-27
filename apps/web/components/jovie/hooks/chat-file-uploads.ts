import { buildAudioBlobPath } from '@/lib/audio/blob-path';
import { resolveAudioUploadMime } from '@/lib/audio/constants';
import { uploadPresignedLazy as uploadPresigned } from '@/lib/blob/upload-presigned-lazy';
import type { AudioEntityInference } from '@/lib/chat/infer-audio-entity';
import {
  convertHeicToJpeg,
  isHeicLikeMimeType,
} from '@/lib/images/heic-conversion';
import {
  buildFileBlobPath,
  resolveChatFileUploadMime,
} from '@/lib/media/file-policy';
import type { MediaLifecycleState } from '@/lib/media/lifecycle';
import { filmPreview, rememberPreview } from '../chat-films';

export interface AudioUploadResult {
  readonly fileName: string;
  readonly previewUrl: string;
  readonly releaseId: string;
  readonly releaseTitle: string;
  readonly inference: AudioEntityInference;
  readonly prompt: string;
}

export interface FileConfirmationRetry {
  readonly preview?: Awaited<ReturnType<typeof filmPreview>>;
  readonly blobPathname: string;
  readonly fileName: string;
  readonly fileMimeType: string;
  readonly previewUrl?: string;
}

class ConfirmationError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean
  ) {
    super(message);
  }
}

type UploadFilePatch = Partial<Omit<AudioUploadResult, 'fileName'>> & {
  readonly status: MediaLifecycleState;
  readonly confirmationRetry?: FileConfirmationRetry;
  readonly progress?: number;
  readonly blobUrl?: string;
  readonly mediaType?: string;
  readonly error?: string;
};

export type UploadFileUpdater = (id: string, patch: UploadFilePatch) => void;

/**
 * Verifies a non-audio Blob upload server-side (ownership + magic-byte sniff)
 * before it can be attached to a message. Throws with the server's message on
 * rejection (JOV-5872: chat image/video/document uploads previously skipped
 * this and went straight to `ready`).
 */
async function confirmChatFileUpload(
  blobPathname: string,
  fileName: string,
  fileMimeType: string,
  signal: AbortSignal
): Promise<{ blobUrl: string; contentType: string }> {
  const response = await fetch('/api/chat/files/confirm', {
    signal,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ blobPathname, fileName, fileMimeType }),
  });
  const body = (await response.json().catch(() => ({}))) as {
    readonly blobUrl?: string;
    readonly contentType?: string;
    readonly error?: string;
  };
  if (!response.ok || !body.blobUrl) {
    throw new ConfirmationError(
      body.error ?? 'File verification failed',
      response.status === 429 || response.status >= 500
    );
  }
  return {
    blobUrl: body.blobUrl,
    contentType: body.contentType ?? fileMimeType,
  };
}

/** Retry verification of the same uploaded blob; never upload or create another asset. */
export async function resumeFileConfirmation(
  id: string,
  retry: FileConfirmationRetry,
  update: UploadFileUpdater,
  signal: AbortSignal
): Promise<void> {
  update(id, {
    status: 'processing',
    confirmationRetry: undefined,
    error: undefined,
  });
  try {
    const confirmed = await confirmChatFileUpload(
      retry.blobPathname,
      retry.fileName,
      retry.fileMimeType,
      signal
    );
    rememberPreview(confirmed.blobUrl, retry.preview);
    update(id, {
      status: 'ready',
      progress: 100,
      blobUrl: confirmed.blobUrl,
      mediaType: confirmed.contentType,
      previewUrl: retry.previewUrl,
      confirmationRetry: undefined,
    });
  } catch (error) {
    if (signal.aborted) {
      if (retry.previewUrl?.startsWith('blob:'))
        URL.revokeObjectURL(retry.previewUrl);
      return;
    }
    const retryable =
      error instanceof TypeError ||
      (error instanceof ConfirmationError && error.retryable);
    update(id, {
      status: 'failed',
      error:
        error instanceof Error ? error.message : 'File verification failed',
      previewUrl: retry.previewUrl,
      confirmationRetry: retryable ? retry : undefined,
    });
  }
}

export async function uploadImageAttachment(
  file: File,
  id: string,
  updateFile: UploadFileUpdater,
  userId: string,
  signal: AbortSignal
): Promise<void> {
  updateFile(id, { status: 'uploading', progress: 0 });
  let previewUrl: string | undefined;
  try {
    let processedFile = file;
    if (isHeicLikeMimeType(file.type)) {
      try {
        processedFile = await convertHeicToJpeg(file);
      } catch {
        updateFile(id, {
          status: 'failed',
          error: 'Could not process HEIC. Try JPEG or PNG.',
        });
        return;
      }
    }

    const uploadMime = resolveChatFileUploadMime(processedFile);
    if (!uploadMime) {
      throw new Error('Unsupported image file type');
    }

    previewUrl = URL.createObjectURL(processedFile);
    const blob = await uploadPresigned(
      buildFileBlobPath('chat', userId, processedFile.name),
      processedFile,
      {
        access: 'public',
        abortSignal: signal,
        handleUploadUrl: '/api/chat/files/upload-token',
        contentType: uploadMime,
      }
    );
    await resumeFileConfirmation(
      id,
      {
        blobPathname: blob.pathname,
        fileName: processedFile.name,
        fileMimeType: uploadMime,
        previewUrl,
      },
      updateFile,
      signal
    );
  } catch (err) {
    if (previewUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl);
    }
    updateFile(id, {
      status: 'failed',
      error:
        err instanceof Error ? err.message : `Failed to upload ${file.name}.`,
    });
  }
}

export async function uploadAudioAttachment(
  file: File,
  id: string,
  updateFile: UploadFileUpdater,
  userId: string,
  signal: AbortSignal,
  onAudioUploaded?: (result: AudioUploadResult) => void
): Promise<void> {
  updateFile(id, { status: 'uploading', progress: 0 });
  try {
    const uploadMime = resolveAudioUploadMime({
      name: file.name,
      type: file.type,
    });
    if (!uploadMime) {
      throw new Error('Unsupported audio file type');
    }

    const blob = await uploadPresigned(
      buildAudioBlobPath('chat', userId, file.name),
      file,
      {
        access: 'public',
        abortSignal: signal,
        handleUploadUrl: '/api/library/audio/upload-token',
        contentType: uploadMime,
      }
    );
    updateFile(id, { status: 'processing' });
    const response = await fetch('/api/chat/audio', {
      signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        blobUrl: blob.url,
        blobPathname: blob.pathname,
        fileName: file.name,
        fileMimeType: uploadMime,
        fileSizeBytes: file.size,
      }),
    });
    const body = (await response.json().catch(() => ({}))) as {
      readonly previewUrl?: string;
      readonly releaseId?: string;
      readonly releaseTitle?: string;
      readonly prompt?: string;
      readonly inference?: import('@/lib/chat/infer-audio-entity').AudioEntityInference;
      readonly error?: string;
    };
    if (!response.ok || !body.previewUrl || !body.prompt || !body.inference) {
      throw new Error(body.error ?? 'Audio upload failed');
    }
    onAudioUploaded?.({
      fileName: file.name,
      previewUrl: body.previewUrl,
      releaseId: body.releaseId ?? '',
      releaseTitle: body.releaseTitle ?? '',
      inference: body.inference,
      prompt: body.prompt,
    });
    updateFile(id, {
      status: 'ready',
      progress: 100,
      blobUrl: blob.url,
      previewUrl: body.previewUrl,
      inference: body.inference,
      releaseId: body.releaseId,
      releaseTitle: body.releaseTitle,
      prompt: body.prompt,
    });
  } catch (err) {
    updateFile(id, {
      status: 'failed',
      error: err instanceof Error ? err.message : 'Upload failed',
    });
  }
}

export async function uploadGenericAttachment(
  file: File,
  id: string,
  updateFile: UploadFileUpdater,
  userId: string,
  signal: AbortSignal
): Promise<void> {
  updateFile(id, { status: 'uploading', progress: 0 });
  try {
    const uploadMime = resolveChatFileUploadMime(file);
    if (!uploadMime) {
      throw new Error('Unsupported file type');
    }
    const preview = uploadMime.startsWith('video/')
      ? filmPreview(file, signal)
      : undefined;
    const blob = await uploadPresigned(
      buildFileBlobPath('chat', userId, file.name),
      file,
      {
        access: 'public',
        abortSignal: signal,
        handleUploadUrl: '/api/chat/files/upload-token',
        contentType: uploadMime,
      }
    );
    await resumeFileConfirmation(
      id,
      {
        blobPathname: blob.pathname,
        fileName: file.name,
        fileMimeType: uploadMime,
        preview: await preview,
      },
      updateFile,
      signal
    );
  } catch (err) {
    updateFile(id, {
      status: 'failed',
      error: err instanceof Error ? err.message : 'Upload failed',
    });
  }
}
