import { DefaultChatTransport, type UIMessage } from 'ai';
import { onboardingDraft } from './onboardingChatHelpers';
import { onboardingRequest } from './onboardingChatTransport.request';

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
          messages: messages
            .filter(message => message.id !== 'restore-artist-draft')
            .slice(-50),
          ...(turnstileState.token
            ? { turnstileToken: turnstileState.token }
            : {}),
        },
      }),
      fetch: async (input, init) => {
        const raw = init?.body;
        if (typeof raw !== 'string')
          return onboardingRequest(input, init ?? {});
        const body = JSON.parse(raw);
        return onboardingRequest(
          input,
          {
            ...init,
            body: JSON.stringify({ ...body, mode: 'onboarding' }),
          },
          onboardingDraft(body.messages?.at(-1))
        );
      },
    });
    this.turnstileState = turnstileState;
  }

  setTurnstileToken(token: string | null): void {
    this.turnstileState.token = token;
  }
}
