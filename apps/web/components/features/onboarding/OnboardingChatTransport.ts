import { DefaultChatTransport, type UIMessage } from 'ai';

// @coverage-via apps/web/tests/unit/onboarding/OnboardingChat.turnstile.test.tsx

export class OnboardingChatTransport extends DefaultChatTransport<UIMessage> {
  private readonly turnstileState: { token: string | null };

  constructor(conversationId: string | null) {
    const turnstileState = { token: null as string | null };
    super({
      api: '/api/chat',
      body: {
        mode: 'onboarding' as const,
        ...(conversationId ? { onboardingConversationId: conversationId } : {}),
      },
      prepareSendMessagesRequest: ({ messages, body }) => ({
        body: {
          ...body,
          mode: 'onboarding' as const,
          messages: messages.slice(-50),
          ...(turnstileState.token
            ? { turnstileToken: turnstileState.token }
            : {}),
        },
      }),
      fetch: async (input, init) => {
        // Last-resort guard: if a future AI SDK transport drops `mode`,
        // anonymous /start must still hit the onboarding gate, not 401.
        const rawBody = init?.body;
        if (typeof rawBody === 'string') {
          try {
            const parsed: unknown = JSON.parse(rawBody);
            if (
              parsed &&
              typeof parsed === 'object' &&
              !Array.isArray(parsed) &&
              (parsed as { mode?: unknown }).mode !== 'onboarding'
            ) {
              return await globalThis.fetch(input, {
                ...init,
                body: JSON.stringify({
                  ...(parsed as Record<string, unknown>),
                  mode: 'onboarding',
                }),
              });
            }
          } catch {
            // Leave the original body alone if it is not JSON.
          }
        }
        return await globalThis.fetch(input, init);
      },
    });
    this.turnstileState = turnstileState;
  }

  setTurnstileToken(token: string | null): void {
    this.turnstileState.token = token;
  }
}
