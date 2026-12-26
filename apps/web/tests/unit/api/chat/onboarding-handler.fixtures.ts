import { type Mock, vi } from 'vitest';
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

export function installDefaultDbMocks(hoisted: {
  dbSelectRowsMock: Mock;
  dbSelectMock: Mock;
  dbInsertMock: Mock;
  dbOnConflictDoUpdateMock: Mock;
  dbUpdateMock: Mock;
}) {
  hoisted.dbSelectRowsMock.mockResolvedValue([]);
  hoisted.dbSelectMock.mockImplementation(() => ({
    from: () => ({
      where: () => ({
        orderBy: () => ({
          limit: hoisted.dbSelectRowsMock,
        }),
      }),
    }),
  }));
  hoisted.dbInsertMock.mockImplementation(() => ({
    values: () => ({
      returning: vi.fn().mockResolvedValue([{ id: 'conv_anonymous' }]),
      onConflictDoNothing: vi.fn().mockResolvedValue(undefined),
      onConflictDoUpdate:
        hoisted.dbOnConflictDoUpdateMock.mockResolvedValue(undefined),
    }),
  }));
  hoisted.dbUpdateMock.mockImplementation(() => ({
    set: () => ({
      where: vi.fn().mockResolvedValue(undefined),
    }),
  }));
}

export function stubRuntimeEnv({
  nodeEnv = 'development',
  vercelEnv,
  gatewayKey = 'test-gateway-key',
}: {
  readonly nodeEnv?: string;
  readonly vercelEnv?: string;
  readonly gatewayKey?: string;
} = {}) {
  vi.stubEnv('NODE_ENV', nodeEnv);
  vi.stubEnv('AI_GATEWAY_API_KEY', gatewayKey);
  vi.stubEnv('VERCEL', '');
  // These cases pin the LLM dispatch plumbing; the system-1 engine has its own
  // describe block (JOV-9627).
  vi.stubEnv('ONBOARDING_SYSTEM1_ENGINE', 'off');
  if (vercelEnv) {
    vi.stubEnv('VERCEL_ENV', vercelEnv);
  } else {
    vi.stubEnv('VERCEL_ENV', '');
  }
}
