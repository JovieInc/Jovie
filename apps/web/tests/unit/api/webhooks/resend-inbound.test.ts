import { createHmac } from 'node:crypto';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => {
  const profileLimitMock = vi.fn();
  const profileWhereMock = vi.fn(() => ({ limit: profileLimitMock }));
  const profileFromMock = vi.fn(() => ({ where: profileWhereMock }));
  const selectMock = vi.fn(() => ({ from: profileFromMock }));

  return {
    captureCriticalErrorMock: vi.fn(),
    loggerErrorMock: vi.fn(),
    loggerInfoMock: vi.fn(),
    loggerWarnMock: vi.fn(),
    findThreadMock: vi.fn(),
    selectMock,
    profileLimitMock,
  };
});

const TEST_WEBHOOK_SECRET = vi.hoisted(
  () => 'dGVzdC1zZWNyZXQtZm9yLXVuaXQtdGVzdHM='
);

vi.mock('@/lib/db', () => ({
  db: {
    select: hoisted.selectMock,
    insert: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock('@/lib/db/schema/inbox', () => ({
  emailThreads: {
    id: 'id',
    messageCount: 'messageCount',
  },
  inboundEmails: {},
}));

vi.mock('@/lib/db/schema/profiles', () => ({
  creatorProfiles: {
    id: 'id',
    displayName: 'displayName',
    username: 'username',
    genres: 'genres',
  },
}));

vi.mock('@/lib/env-server', () => ({
  env: {
    RESEND_INBOUND_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    RESEND_API_KEY: undefined,
  },
}));

vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: hoisted.captureCriticalErrorMock,
}));

vi.mock('@/lib/http/server-fetch', () => ({
  ServerFetchTimeoutError: class extends Error {
    timeoutMs = 10_000;
  },
  serverFetch: vi.fn(),
}));

vi.mock('@/lib/inbox/classifier', () => ({
  classifyEmail: vi.fn(),
}));

vi.mock('@/lib/inbox/constants', () => ({
  normalizeSubject: vi.fn((value: string | undefined | null) => value ?? ''),
}));

vi.mock('@/lib/inbox/threading', () => ({
  findThread: hoisted.findThreadMock,
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: {
    error: hoisted.loggerErrorMock,
    info: hoisted.loggerInfoMock,
    warn: hoisted.loggerWarnMock,
  },
}));

vi.mock('drizzle-orm', () => ({
  eq: vi.fn(),
  sql: vi.fn(),
}));

function signPayload(
  rawBody: string,
  timestamp: string,
  secret: string
): string {
  const secretBytes = Buffer.from(
    secret.startsWith('whsec_') ? secret.slice(6) : secret,
    'base64'
  );
  const signature = createHmac('sha256', secretBytes)
    .update(`${timestamp}.${rawBody}`)
    .digest('base64');
  return `v1,${signature}`;
}

describe('POST /api/webhooks/resend-inbound', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    hoisted.profileLimitMock.mockResolvedValue([
      {
        id: 'profile_123',
        displayName: 'Test Artist',
        username: 'artist',
        genres: ['pop'],
      },
    ]);
  });

  it('captures critical errors when inbound email processing fails', async () => {
    const thrownError = new Error('Thread lookup failed');
    hoisted.findThreadMock.mockRejectedValue(thrownError);
    const rawBody = JSON.stringify({
      type: 'email.received',
      data: {
        email_id: 'email_123',
        from: 'fan@example.com',
        to: ['artist@jovie.fm'],
        subject: 'Hello',
        message_id: 'message_123',
      },
    });
    const timestamp = Math.floor(Date.now() / 1000).toString();

    const { POST } = await import('@/app/api/webhooks/resend-inbound/route');
    const response = await POST(
      new NextRequest('http://localhost/api/webhooks/resend-inbound', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'svix-timestamp': timestamp,
          'svix-signature': signPayload(
            rawBody,
            timestamp,
            TEST_WEBHOOK_SECRET
          ),
        },
        body: rawBody,
      })
    );

    expect(response.status).toBe(500);
    expect(hoisted.loggerErrorMock).toHaveBeenCalledWith(
      'Inbound email processing failed',
      expect.objectContaining({
        username: 'artist',
        from: 'fan@example.com',
        error: 'Thread lookup failed',
      })
    );
    expect(hoisted.captureCriticalErrorMock).toHaveBeenCalledWith(
      'Resend inbound webhook processing failed',
      thrownError,
      {
        route: '/api/webhooks/resend-inbound',
        username: 'artist',
        from: 'fan@example.com',
        recipientEmail: 'artist@jovie.fm',
        emailId: 'email_123',
      }
    );
  });
});

// JOV-9779: plus-addressed mail (the release-email canary inbox) reaches the
// artist named by the local part before `+`; the full address is kept.
describe('POST /api/webhooks/resend-inbound plus-addressing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    hoisted.profileLimitMock.mockResolvedValue([
      {
        id: 'profile_123',
        displayName: 'Canary',
        username: 'release-canary',
        genres: [],
      },
    ]);
  });

  it('resolves artist+tag@ to the artist username and keeps the tagged recipient', async () => {
    hoisted.findThreadMock.mockRejectedValue(new Error('stop after lookup'));
    const recipient = 'release-canary+synthetic-release-email@jovie.fm';
    const rawBody = JSON.stringify({
      type: 'email.received',
      data: {
        email_id: 'email_456',
        from: 'notifications@send.jov.ie',
        to: [recipient],
        subject: 'Release canary rel-1',
        message_id: 'message_456',
      },
    });
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const { POST } = await import('@/app/api/webhooks/resend-inbound/route');
    await POST(
      new NextRequest('http://localhost/api/webhooks/resend-inbound', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'svix-timestamp': timestamp,
          'svix-signature': signPayload(
            rawBody,
            timestamp,
            TEST_WEBHOOK_SECRET
          ),
        },
        body: rawBody,
      })
    );

    expect(hoisted.captureCriticalErrorMock).toHaveBeenCalledWith(
      'Resend inbound webhook processing failed',
      expect.any(Error),
      expect.objectContaining({
        username: 'release-canary',
        recipientEmail: recipient,
      })
    );
  });

  it.each(['inbound.jov.ie', 'notify.jov.ie'])(
    'ignores leased proof mail on %s before routing',
    async domain => {
      const rawBody = JSON.stringify({
        type: 'email.received',
        data: {
          email_id: 'fixture',
          to: ['signup+synthetic-canary-' + 'a'.repeat(20) + '@' + domain],
        },
      });
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const { POST } = await import('@/app/api/webhooks/resend-inbound/route');
      const response = await POST(
        new NextRequest('http://localhost/api/webhooks/resend-inbound', {
          method: 'POST',
          headers: {
            'svix-timestamp': timestamp,
            'svix-signature': signPayload(
              rawBody,
              timestamp,
              TEST_WEBHOOK_SECRET
            ),
          },
          body: rawBody,
        })
      );
      expect(hoisted.selectMock).not.toHaveBeenCalled();
      expect(hoisted.findThreadMock).not.toHaveBeenCalled();
      expect(response.status).toBe(200);
    }
  );
});
