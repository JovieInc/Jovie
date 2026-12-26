import type { Mock } from 'vitest';
export function makeRequest(
  body: unknown,
  cookieHeader = '',
  headers: Record<string, string> = {}
): Request {
  return new Request('http://localhost/api/chat', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie: cookieHeader,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

export function userMessage(text: string) {
  return {
    id: crypto.randomUUID(),
    role: 'user' as const,
    parts: [{ type: 'text', text }],
  };
}

export function carrierScenario(
  tryHandleAnonymousOnboardingChat: typeof import('@/app/api/chat/onboarding-handler').tryHandleAnonymousOnboardingChat
) {
  const messages = [
    {
      ...userMessage('Selected: Mira Quill'),
      metadata: { spotifyArtistId: '1234567890123456789012' },
    },
    {
      ...userMessage('Continue Without Spotify'),
      metadata: {
        onboardingEvent: 'artist_none_of_these',
        scratchName: 'Mira Quill',
      },
    },
    {
      ...userMessage('Confirmed handle @miraquill'),
      metadata: {
        onboardingEvent: 'handle_confirmed',
        handle: 'miraquill',
      },
    },
  ];
  const send = (message: unknown) =>
    tryHandleAnonymousOnboardingChat(
      makeRequest(
        { mode: 'onboarding', messages: [message] },
        'jovie_onboarding_session=valid-session.00112233-4455-6677-8899-aabbccddeeff'
      ),
      'req-step'
    );
  return { messages, send };
}
export function mockCompletedStep(rows: Mock, id: string) {
  rows
    .mockResolvedValueOnce([{ id: 'conv_anonymous' }])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([
      {
        role: 'assistant',
        content: 'Saved',
        clientMessageId: 'assistant:' + id,
      },
    ]);
}
