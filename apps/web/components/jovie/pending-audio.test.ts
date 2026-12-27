import { describe, expect, it } from 'vitest';
import type { PendingFile } from './hooks/useChatFileAttachments';
import { toPendingAudio } from './pending-audio';

const file = (over: Partial<PendingFile>) =>
  ({
    id: 'f1',
    name: 'take.wav',
    mediaType: 'audio/wav',
    status: 'ready',
    ...over,
  }) as PendingFile;

describe('toPendingAudio', () => {
  it.each([
    ['duplicate', 'Duplicate file skipped'],
    ['locked', 'Upload limit reached'],
  ] as const)('says why a %s file is not used', (status, error) => {
    expect(toPendingAudio(file({ status }))).toMatchObject({
      id: 'f1',
      status: 'failed',
      error,
    });
  });

  it("keeps the upload's own error", () => {
    expect(
      toPendingAudio(file({ status: 'failed', error: 'Too large' })).error
    ).toBe('Too large');
  });
});
