'use client';

import { useEffect } from 'react';

export const loadChatMarkdown = () =>
  import('../components/ChatMarkdown').then(module => ({
    default: module.ChatMarkdown,
  }));

/** Preload while a chat workspace is mounted, including an empty thread. */
export function useChatMarkdownWarmup() {
  useEffect(() => {
    const warm = () => {
      // Speculative work may fail. React still owns errors from rendering the chunk.
      void loadChatMarkdown().catch(() => {});
    };
    if (typeof globalThis.requestIdleCallback === 'function') {
      const id = globalThis.requestIdleCallback(warm);
      return () => globalThis.cancelIdleCallback(id);
    }
    const id = globalThis.setTimeout(warm, 2000);
    return () => globalThis.clearTimeout(id);
  }, []);
}
