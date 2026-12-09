'use client';

import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import { runVoiceNavigationTool } from './navigation-tool';

/** Bind the session's navigation tool to the authenticated shell's router. */
export function useVoiceNavigation() {
  const router = useRouter();
  return useCallback(
    (call: Omit<Parameters<typeof runVoiceNavigationTool>[0], 'navigate'>) =>
      runVoiceNavigationTool({ ...call, navigate: href => router.push(href) }),
    [router]
  );
}
