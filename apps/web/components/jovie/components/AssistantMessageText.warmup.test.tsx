import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('schedules markdown warm-up only while a chat is mounted', async () => {
  const requestIdleCallback = vi.fn(() => 1);
  const cancelIdleCallback = vi.fn();
  vi.stubGlobal('requestIdleCallback', requestIdleCallback);
  vi.stubGlobal('cancelIdleCallback', cancelIdleCallback);

  await import('./AssistantMessageText');
  const { useChatMarkdownWarmup } = await import(
    '../hooks/useChatMarkdownWarmup'
  );
  expect(requestIdleCallback).not.toHaveBeenCalled();

  const chat = renderHook(useChatMarkdownWarmup);
  expect(requestIdleCallback).toHaveBeenCalledOnce();
  chat.unmount();
  expect(cancelIdleCallback).toHaveBeenCalledWith(1);
});

it('clears the timer fallback when the chat unmounts before warm-up', async () => {
  const { useChatMarkdownWarmup } = await import(
    '../hooks/useChatMarkdownWarmup'
  );
  vi.useFakeTimers();
  vi.stubGlobal('requestIdleCallback', undefined);

  const chat = renderHook(useChatMarkdownWarmup);
  expect(vi.getTimerCount()).toBe(1);
  chat.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('handles a rejected speculative Markdown import', async () => {
  const { useChatMarkdownWarmup } = await import(
    '../hooks/useChatMarkdownWarmup'
  );
  const loadMarkdown = vi.fn(() => {
    throw new Error('Markdown chunk is unavailable');
  });
  vi.doMock('./ChatMarkdown', loadMarkdown);
  vi.useFakeTimers();
  vi.stubGlobal('requestIdleCallback', undefined);
  const chat = renderHook(useChatMarkdownWarmup);

  try {
    await vi.advanceTimersByTimeAsync(2000);
    await vi.dynamicImportSettled();
    expect(loadMarkdown).toHaveBeenCalledOnce();
  } finally {
    chat.unmount();
    vi.doUnmock('./ChatMarkdown');
  }
});
