'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { queryKeys } from '@/lib/queries/keys';

export function useOnboardingSourceRefresh({
  fromOnboarding,
  conversationId,
  profileId,
}: {
  readonly fromOnboarding: boolean;
  readonly conversationId: string | null;
  readonly profileId: string | null;
}): void {
  const queryClient = useQueryClient();
  // Refresh a source-backed handoff as import finishes, alongside any existing
  // presence run. Polling is bounded and a later focus retries a slow import.
  useEffect(() => {
    if (!fromOnboarding || !conversationId || !profileId) return;

    let cancelled = false;
    let timer: ReturnType<typeof globalThis.setTimeout> | null = null;
    let ticks = 0;
    let finished = false;
    let inFlight = false;
    const MAX_TICKS = 60;
    const TICK_MS = 2000;
    const schedule = (ms: number) => {
      timer = globalThis.setTimeout(() => {
        void tick();
      }, ms);
    };

    const tick = async () => {
      if (cancelled || finished || inFlight || ticks >= MAX_TICKS) return;
      ticks += 1;
      inFlight = true;
      try {
        const response = await fetch('/api/onboarding/presence-build', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        });
        if (!response.ok || cancelled) return;
        const payload = (await response.json()) as {
          done?: boolean;
          advanced?: boolean;
          disabled?: boolean;
          missing?: boolean;
          degraded?: boolean;
        };
        if (payload.advanced) {
          await queryClient.invalidateQueries({
            queryKey: queryKeys.chat.conversation(conversationId),
          });
        }
        if (payload.degraded) {
          schedule(TICK_MS);
          return;
        }
        if (payload.done || payload.disabled || payload.missing) {
          finished = true;
          return;
        }
        schedule(TICK_MS);
      } catch {
        // Non-blocking — chat remains usable.
      } finally {
        inFlight = false;
      }
    };

    const retryOnFocus = () => {
      if (cancelled) return;
      if (timer !== null) globalThis.clearTimeout(timer);
      ticks = 0;
      finished = false;
      void tick();
    };
    globalThis.addEventListener('focus', retryOnFocus);
    schedule(400);
    return () => {
      cancelled = true;
      globalThis.removeEventListener('focus', retryOnFocus);
      if (timer !== null) globalThis.clearTimeout(timer);
    };
  }, [profileId, conversationId, fromOnboarding, queryClient]);
}
