'use client';

import dynamic from 'next/dynamic';
import { createElement } from 'react';

/**
 * Conversation chunks for the /start chat.
 *
 * The renderers (markdown/streamdown message bodies, tool UI, proposal
 * cards) stay split out of the first-paint bundle. They warm on
 * the visitor's first interaction with the chat — or the first submit,
 * which covers the starter auto-send — never on idle: the idle warm pulled
 * ~550 KiB of conversation chunks into /start's first seconds, inside
 * Lighthouse's measured window, where their parse/eval owned ~170 ms of TBT
 * (merge-group run 42689319887: /start TBT 431 vs a 350 budget, perf 0.89
 * vs 0.92).
 */
// Inline import() inside dynamic() keeps Next's loadable preload metadata; the
// warm loaders resolve to the same chunks after interaction. Message rows
// reveal together inside OnboardingMessageList; tool cards reserve their slots
// locally so a pending chunk never suspends up to the route-level fallback.
function reserveChatSlot(minHeightClass: string) {
  return createElement('div', {
    'aria-hidden': true,
    className: `w-full ${minHeightClass}`,
  });
}

export const ChatMessage = dynamic(() =>
  import('@/components/jovie/components/ChatMessage').then(
    mod => mod.ChatMessage
  )
);
export const ToolPartsRenderer = dynamic(
  () => import('@/components/jovie/tool-ui').then(mod => mod.ToolPartsRenderer),
  { loading: () => null }
);
export const ChatProposeCheckoutCard = dynamic(
  () =>
    import('./ChatProposeCheckoutCard').then(
      mod => mod.ChatProposeCheckoutCard
    ),
  { loading: () => reserveChatSlot('min-h-32') }
);
export const ChatProposeNextStepCard = dynamic(
  () =>
    import('./ChatProposeNextStepCard').then(
      mod => mod.ChatProposeNextStepCard
    ),
  { loading: () => reserveChatSlot('min-h-24') }
);

// These cards only render for tool parts in a transcript. Keep their client
// code off the blank entry path, alongside the other conversation renderers.
export const OnboardingSpotifyArtistPickerCard = dynamic(
  () =>
    import('./OnboardingToolArtifacts').then(
      mod => mod.OnboardingSpotifyArtistPickerCard
    ),
  { loading: () => reserveChatSlot('min-h-32') }
);
export const OnboardingArtistConfirmedCard = dynamic(
  () =>
    import('./OnboardingToolArtifacts').then(
      mod => mod.OnboardingArtistConfirmedCard
    ),
  { loading: () => null }
);
export const OnboardingHandleConfirmedCard = dynamic(
  () =>
    import('./OnboardingToolArtifacts').then(
      mod => mod.OnboardingHandleConfirmedCard
    ),
  { loading: () => reserveChatSlot('min-h-24') }
);
export const OnboardingSocialLinkCard = dynamic(
  () =>
    import('./OnboardingToolArtifacts').then(
      mod => mod.OnboardingSocialLinkCard
    ),
  { loading: () => reserveChatSlot('min-h-24') }
);

const loadChatMessage = () =>
  import('@/components/jovie/components/ChatMessage').then(
    mod => mod.ChatMessage
  );
const loadToolPartsRenderer = () =>
  import('@/components/jovie/tool-ui').then(mod => mod.ToolPartsRenderer);
const loadChatProposeCheckoutCard = () =>
  import('./ChatProposeCheckoutCard').then(mod => mod.ChatProposeCheckoutCard);
const loadChatProposeNextStepCard = () =>
  import('./ChatProposeNextStepCard').then(mod => mod.ChatProposeNextStepCard);

/** Fire-and-forget warm of every conversation chunk. */
export function preloadOnboardingConversationChunks(): void {
  // Unit tests drive submitText through the real pipeline; the warm's dynamic
  // import graph can resolve after the test file's environment tears down and
  // surface as EnvironmentTeardownError unhandled rejections (vitest exits 1
  // with every test green — merge-group run 42697661623, shard 3/14). The
  // warm is a browser-navigation optimization; no-op under the test runner.
  if (process.env.NODE_ENV === 'test') return;
  void Promise.all([
    loadChatMessage(),
    loadToolPartsRenderer(),
    loadChatProposeCheckoutCard(),
    loadChatProposeNextStepCard(),
    import('./OnboardingToolArtifacts'),
  ]).catch(() => undefined);
}

const CONVERSATION_WARM_EVENTS = ['pointerdown', 'keydown'] as const;

/**
 * Attach the intent warm to the chat surface: one-shot passive capture
 * listeners, so the first pointer or key event warms the chunks while the
 * visitor is still typing and the first assistant reply renders without a
 * visible fetch. Returns the cleanup for the mounting effect.
 */
export function scheduleOnboardingConversationPreload(
  element: HTMLElement | null
): () => void {
  const warm = () => preloadOnboardingConversationChunks();
  if (!element) return () => undefined;
  for (const event of CONVERSATION_WARM_EVENTS) {
    element.addEventListener(event, warm, {
      capture: true,
      once: true,
      passive: true,
    });
  }
  return () => {
    for (const event of CONVERSATION_WARM_EVENTS) {
      element.removeEventListener(event, warm, { capture: true });
    }
  };
}
