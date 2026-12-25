import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { attachFirstTouchReceipt } from '@/lib/acquisition/activation-receipt';
import { buildAgentHandoffDiscovery } from '@/lib/acquisition/agent-handoff';
import { AGENT_INTENT_QUERY } from '@/lib/acquisition/agent-intent';
import { isOfferLanding } from '@/lib/acquisition/artist-offer-funnel';
import {
  buildFirstTouch,
  sealFirstTouchEnvelope,
} from '@/lib/acquisition/first-touch-envelope';
import { supportedAgentDecision } from '@/tests/fixtures/agent-handoff';

const { mockCaptureError, mockInsert, mockReturning, mockCookies } = vi.hoisted(
  () => ({
    mockCaptureError: vi.fn(),
    mockInsert: vi.fn(),
    mockReturning: vi.fn(),
    mockCookies: vi.fn(),
  })
);

vi.mock('next/headers', () => ({
  cookies: mockCookies,
}));

vi.mock('@/lib/db', () => ({
  db: { insert: mockInsert },
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: mockCaptureError,
}));

const SECRET = 'b'.repeat(32);
const USER_ID = '11111111-2222-3333-4444-555555555555';

function cookieStoreWith(value?: string) {
  return Promise.resolve({
    get: (name: string) => (value ? { name, value } : undefined),
  });
}

function lastInsertValues() {
  return mockInsert.mock.results.at(-1)?.value.values.mock.calls[0][0];
}

describe('attachFirstTouchReceipt', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.LEAD_ATTRIBUTION_SECRET = SECRET;

    mockReturning.mockResolvedValue([{ id: 'receipt-id' }]);
    mockInsert.mockImplementation(() => ({
      values: vi.fn(() => ({
        onConflictDoUpdate: vi.fn(() => ({ returning: mockReturning })),
      })),
    }));
  });

  it('records an explicit unknown receipt when no envelope exists', async () => {
    mockCookies.mockReturnValue(cookieStoreWith());

    await expect(attachFirstTouchReceipt(USER_ID)).resolves.toBe(true);

    const values = lastInsertValues();
    expect(values.userId).toBe(USER_ID);
    expect(values.firstTouch).toEqual({
      channel: 'unknown',
      source: 'unknown',
    });
    expect(values.consentState).toBe('passive_attribution');
    expect(values.linkedAt).toBeInstanceOf(Date);
  });

  it('maps a signed AI-labelled UTM envelope onto the receipt', async () => {
    const capturedAt = Date.now() - 60_000;
    const envelope = buildFirstTouch(
      {
        url: new URL(
          'https://jov.ie/signup?utm_source=ChatGPT&utm_medium=ai&utm_campaign=launch'
        ),
        referer: 'https://chatgpt.com/c/abc',
      },
      capturedAt
    );
    const sealed = await sealFirstTouchEnvelope(envelope);
    mockCookies.mockReturnValue(cookieStoreWith(sealed ?? undefined));

    await expect(attachFirstTouchReceipt(USER_ID)).resolves.toBe(true);

    const values = lastInsertValues();
    expect(values.id).toBe(envelope.id);
    expect(values.userId).toBe(USER_ID);
    expect(values.firstTouch).toEqual({
      channel: 'campaign',
      source: 'chatgpt',
      medium: 'ai',
      campaign: 'launch',
      term: undefined,
      content: undefined,
      referrer: 'chatgpt.com',
      routeKind: 'signup',
      landingPath: '/signup',
    });
    expect(values.capturedAt).toEqual(new Date(capturedAt));
    expect(values.linkedAt).toBeInstanceOf(Date);
  });

  it.each([
    ['/', 'home', '/', true],
    ['/pricing', 'pricing', '/pricing', true],
    ['/claim/private-token', 'claim', '/claim', true],
    ['/you', 'you', '/you', true],
    ['/u', 'u', '/u', true],
    ['/YOU', 'you', '/you', true],
    ['/download', 'download', '/download', false],
    ['/support', 'support', '/support', false],
    ['/l/private-code', 'l', '/l', false],
    ['/someartist', 'profile', '/someartist', false],
  ])(
    'stores where a first visit to %s landed',
    async (path, routeKind, landingPath, offer) => {
      const sealed = await sealFirstTouchEnvelope(
        buildFirstTouch({ url: new URL(path, 'https://jov.ie') })
      );
      mockCookies.mockReturnValue(cookieStoreWith(sealed ?? undefined));

      await expect(attachFirstTouchReceipt(USER_ID)).resolves.toBe(true);

      const { firstTouch } = lastInsertValues();
      expect(firstTouch).toMatchObject({ routeKind, landingPath });
      expect(JSON.stringify(firstTouch)).not.toContain('private');
      expect(isOfferLanding(firstTouch.landingPath)).toBe(offer);
    }
  );

  it('retains signed agent fields and acquisition identity when claim completes', async () => {
    const discovery = await buildAgentHandoffDiscovery(
      supportedAgentDecision()
    );
    const token = new URL(discovery.handoffUrl as string).searchParams.get(
      AGENT_INTENT_QUERY
    );
    mockCookies.mockReturnValue(cookieStoreWith(token ?? undefined));
    await expect(attachFirstTouchReceipt(USER_ID)).resolves.toBe(true);
    const values = lastInsertValues();
    expect(values.userId).toBe(USER_ID);
    expect(values.firstTouch.agentIntent).toMatchObject({
      channel: 'agent-handoff',
      rail: 'ordinary-web-checkout',
      matrixRevision: 'matrix-r7',
    });
    const write =
      mockInsert.mock.results.at(-1)?.value.values.mock.results[0].value
        .onConflictDoUpdate.mock.calls[0][0];
    expect(write.set.firstTouch).toEqual(values.firstTouch);
    expect(write.set.userId).toBe(USER_ID);
    expect(new PgDialect().sqlToQuery(write.setWhere).sql).toContain('is null');
  });

  it('records unknown when the envelope is tampered with', async () => {
    const sealed = await sealFirstTouchEnvelope(
      buildFirstTouch({ url: new URL('https://jov.ie/?utm_source=chatgpt') })
    );
    const tampered = `${sealed?.slice(0, -4)}ffff`;
    mockCookies.mockReturnValue(cookieStoreWith(tampered));

    await attachFirstTouchReceipt(USER_ID);

    expect(lastInsertValues().firstTouch.channel).toBe('unknown');
  });

  it('is idempotent: a unique-index conflict means the receipt already exists', async () => {
    mockReturning.mockResolvedValue([]);
    mockCookies.mockReturnValue(cookieStoreWith());

    await expect(attachFirstTouchReceipt(USER_ID)).resolves.toBe(false);
    expect(mockCaptureError).not.toHaveBeenCalled();
  });

  it('no-ops without reporting when the user already has a receipt under another journey id', async () => {
    // Drizzle wraps the pg error: outer message is "Failed query: ...", the
    // 23505 from the partial unique index lives on .cause.
    const pgError = Object.assign(
      new Error(
        'duplicate key value violates unique constraint "acquisition_journeys_user_id_unique"'
      ),
      {
        code: '23505',
        constraint: 'acquisition_journeys_user_id_unique',
        detail: 'Key (user_id)=(...) already exists.',
      }
    );
    mockInsert.mockImplementation(() => {
      throw new Error(
        'Failed query: insert into "acquisition_journeys" ("id", "user_id", "first_touch", "consent_state", "captured_at", "linked_at") values (...) /*...*/',
        { cause: pgError }
      );
    });
    mockCookies.mockReturnValue(cookieStoreWith());

    await expect(attachFirstTouchReceipt(USER_ID)).resolves.toBe(false);
    expect(mockCaptureError).not.toHaveBeenCalled();
  });

  it('still reports persistence failures that are not unique violations', async () => {
    const pgError = Object.assign(new Error('permission denied for table'), {
      code: '42501',
    });
    mockInsert.mockImplementation(() => {
      throw new Error('Failed query: insert into "acquisition_journeys" ...', {
        cause: pgError,
      });
    });
    mockCookies.mockReturnValue(cookieStoreWith());

    await expect(attachFirstTouchReceipt(USER_ID)).resolves.toBe(false);
    expect(mockCaptureError).toHaveBeenCalledTimes(1);
  });

  it('swallows and reports persistence failures instead of failing activation', async () => {
    mockCookies.mockReturnValue(cookieStoreWith());
    mockInsert.mockImplementation(() => {
      throw new Error('db down');
    });

    await expect(attachFirstTouchReceipt(USER_ID)).resolves.toBe(false);
    expect(mockCaptureError).toHaveBeenCalled();
  });
});
