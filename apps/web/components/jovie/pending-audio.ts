import type { PendingAudio } from './hooks/useChatAudioAttachments';
import type { PendingFile } from './hooks/useChatFileAttachments';

/** An attached file as the audio preview strip shows it. */
export function toPendingAudio(file: PendingFile): PendingAudio {
  const status: PendingAudio['status'] =
    file.status === 'queued'
      ? 'uploading'
      : file.status === 'duplicate' || file.status === 'locked'
        ? 'failed'
        : file.status;

  return {
    id: file.id,
    name: file.name,
    mediaType: file.mediaType,
    status,
    error:
      file.error ??
      (file.status === 'duplicate'
        ? 'Duplicate file skipped'
        : file.status === 'locked'
          ? 'Upload limit reached'
          : undefined),
    previewUrl: file.previewUrl,
    inference: file.inference,
    releaseId: file.releaseId,
    releaseTitle: file.releaseTitle,
    prompt: file.prompt,
  };
}
