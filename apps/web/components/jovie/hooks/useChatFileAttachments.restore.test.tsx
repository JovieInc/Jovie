import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ChatError } from '../types';
import { useChatFileAttachments } from './useChatFileAttachments';

vi.mock('@/hooks/useJovieAuth', () => ({
  useAuthSafe: () => ({ userId: 'user-1' }),
}));
vi.mock('@/lib/blob/upload-presigned-lazy', () => ({
  uploadPresignedLazy: vi.fn().mockResolvedValue({
    url: 'https://files.example.test/notes.txt',
    pathname: 'chat/user-1/notes.txt',
  }),
}));

afterEach(() => vi.unstubAllGlobals());

const url = 'https://files.example.test/notes.txt';
const errorWith = (errorCode: string, failedUrl = url): ChatError => ({
  type: 'server',
  message: 'x',
  errorCode,
  failedFiles: [{ type: 'file', mediaType: 'text/plain', url: failedUrl }],
});

it.each([
  ['a refused file', errorWith('AI_UNAVAILABLE'), 1],
  ['a file after an outage', errorWith('CHAT_STREAM_FAILED'), 0],
  [
    'a file that was not in the refused message',
    errorWith('AI_UNAVAILABLE', 'https://files.example.test/other.txt'),
    0,
  ],
])('puts back %s: %3$i', async (_name, chatError, expected) => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ blobUrl: url, contentType: 'text/plain' })
        )
      )
  );
  const onError = vi.fn();
  const { result, rerender } = renderHook(
    (props: { chatError: ChatError | null }) =>
      useChatFileAttachments({ onError, ...props }),
    { initialProps: { chatError: null as ChatError | null } }
  );
  await act(async () =>
    result.current.addFiles([
      new File(['notes'], 'notes.txt', { type: 'text/plain' }),
    ])
  );
  expect(result.current.pendingFiles[0].status).toBe('ready');
  act(() => result.current.removeFile(result.current.pendingFiles[0].id));
  expect(result.current.pendingFiles).toHaveLength(0);

  rerender({ chatError });
  rerender({ chatError: chatError && { ...chatError } });

  expect(result.current.pendingFiles).toHaveLength(expected);
  expect(result.current.toFileUIParts()).toHaveLength(expected);
});
