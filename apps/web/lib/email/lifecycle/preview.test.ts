// @vitest-environment node
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/unsubscribe/recovery/route';
import { buildUnsubscribeUrl } from '@/lib/recovery/email';
import { type GatewayDeps, runGateway } from '../gateway/core';
import * as streams from '../streams';
import { streamPolicy } from '../streams';
import * as activation from './activation';
import { internalInboxes, previews } from './preview';
import { lifecycleEmail } from './templates';

const blocked = vi.hoisted(() => new Set<string>());
vi.mock('@/lib/notifications/suppression', () => ({
  addSuppression: async (email: string) => {
    blocked.add(email);
    return { success: true };
  },
}));
vi.mock('@/lib/env-server', () => ({
  env: { RESEND_API_KEY: 'fake-key-for-local-token-test' },
}));

const email = 'owner@example.org';
const sample = () =>
  previews(email, buildUnsubscribeUrl(email) ?? '', 'fixture');
const data = {
  name: 'Nora',
  artistId: 'picked',
  live: true,
  paid: false,
  visits: 3,
  taps: 0,
  fans: 0,
};
afterEach(() => {
  blocked.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
describe('in-memory previews', () => {
  it('renders all subjects, text alternatives, one-click headers and required postal footers', () => {
    vi.stubEnv('LEGAL_MAILING_ADDRESS', 'Sample postal footer');
    const messages = sample();
    expect(messages.map(m => m.subject)).toEqual([
      'Paste one code to make your page public',
      'Still want Jovie Pro?',
      'Nobody has found your page yet',
      'Your first fan just joined',
      'Your page got 48 visits this week',
      'your Jovie page',
      'your Jovie page is almost public',
      'Jovie Pro',
      'Jovie Pro',
    ]);
    for (const m of messages) {
      expect(m.headers?.['List-Unsubscribe-Post']).toBe(
        'List-Unsubscribe=One-Click'
      );
      expect(m.headers?.['List-Unsubscribe']).toContain(
        '/api/unsubscribe/recovery?token='
      );
      if (m.purpose !== 'week') expect(m.text).toContain('Nora');
      if (m.stream === 'founder') {
        expect(m.html).toBeUndefined();
        expect(m.text.endsWith('\n\nTim')).toBe(true);
      } else {
        expect(m.html).toContain(m.subject);
        for (const body of [m.text, m.html]) {
          expect(body).toContain('Sample postal footer');
          expect(body).toContain('Unsubscribe');
        }
      }
    }
    expect(messages[0].html).toContain('NV7K42');
    // A plain /claim starts a new sign-up, so the artist could never say the
    // code is in place.
    for (const body of [messages[0].text, messages[0].html])
      expect(body).toContain('https://jov.ie/claim?state=status');
    expect(messages[4].text).toContain('Fans joined: 3');
    expect(messages[5].text).toContain('I liked the drums on Night Signal.');
    expect(messages[8].text).toContain('What made you go Pro?');
    expect(messages[2].html).not.toContain('class="jv-button"');
    expect(messages[4].text).toContain('Song links opened: 19');
  });
  it('omits missing source, cover and price', () => {
    const buildSample = (id: 'week' | 'share' | 'checkout') =>
      lifecycleEmail(
        id,
        data,
        'https://example.org',
        'https://example.org/stop'
      );
    expect(buildSample('week').text).not.toContain('Most visits');
    expect(buildSample('share').html).not.toContain('Night Signal');
    expect(buildSample('checkout').text).not.toContain('a month');
  });
  it('rejects mixed lists, header injection, tags on external domains and empty lists', () => {
    const own = streamPolicy('founder').replyTo ?? '';
    expect(internalInboxes(own)).toEqual([own]);
    for (const list of [
      '',
      own + ',other@example.org',
      'x+e2e@example.org',
      'other@example.org\n' + own,
    ])
      expect(() => internalInboxes(list)).toThrow();
  });
});

function gateway() {
  const send = vi.fn(async () => ({ ok: true as const, messageId: 'sample' }));
  const deps: GatewayDeps = {
    env: {},
    mailingAddress: 'Sample postal footer',
    entityName: 'Sample',
    transport: { name: 'resend', configured: () => true, send },
    readPause: async () => null,
    rateLimited: async () => false,
    cardStatus: async () => 'approved',
    testRecipientBlock: () => null,
    suppression: async to =>
      blocked.has(to)
        ? { suppressed: true, reason: 'user_request' }
        : { suppressed: false },
    record: vi.fn(),
    onViolation: vi.fn(),
  };
  return { send, deps };
}
function simulateOpen() {
  const registry = streams.EMAIL_STREAM_REGISTRY;
  vi.spyOn(streams, 'EMAIL_STREAM_REGISTRY', 'get').mockReturnValue({
    ...registry,
    purposes: {
      ...registry.purposes,
      'founder-live': 'active',
      week: 'active',
      confirm: 'active',
      share: 'active',
      fan: 'active',
    },
  });
  vi.spyOn(activation, 'activation').mockReturnValue({
    'founder-live': 1,
    week: 1,
    confirm: 1,
    share: 1,
    fan: 1,
  });
}
describe('gateway', () => {
  it('keeps checkout and founder sends held', async () => {
    const { send, deps } = gateway();
    for (const m of sample().filter(
      m => m.stream === 'founder' || m.purpose === 'checkout'
    ))
      expect(await runGateway(m, deps)).toMatchObject({
        status: 'skipped',
        code: 'purpose-held',
      });
    expect(send).not.toHaveBeenCalled();
  });
  it('limits standing approval to four lifecycle purposes and reports a missing address', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(activation.start);
    const { send, deps } = gateway();
    const messages = sample().filter(m =>
      activation.standing.some(id => id === m.purpose)
    );
    for (const m of messages) {
      const req = { ...m, approval: undefined };
      expect(
        await runGateway(req, { ...deps, mailingAddress: null })
      ).toMatchObject({ code: 'postal-address-missing' });
      expect(await runGateway(req, deps)).toMatchObject({ status: 'sent' });
    }
    expect(deps.onViolation).toHaveBeenCalledTimes(4);
    expect(
      await runGateway(
        { ...messages[0], approval: undefined, purpose: 'signup-recovery' },
        deps
      )
    ).toMatchObject({ code: 'approval-missing' });
    expect(send).toHaveBeenCalledTimes(4);
  });
  it('posts the real signed URL and suppresses subsequent mail on both streams', async () => {
    simulateOpen();
    const { send, deps } = gateway();
    const week = sample()[4];
    const founder = sample()[5];
    expect((await runGateway(week, deps)).status).toBe('sent');
    const url = week.headers?.['List-Unsubscribe'].slice(1, -1) ?? '';
    const response = await POST(
      new NextRequest(url, {
        method: 'POST',
        body: week.headers?.['List-Unsubscribe-Post'],
      })
    );
    expect(response.status).toBe(200);
    for (const m of [founder, week])
      expect(await runGateway(m, deps)).toMatchObject({ code: 'suppressed' });
    expect(send).toHaveBeenCalledTimes(1);
  });
  it.each(['founder', 'lifecycle'])(
    'isolates pauses and rate limits on %s from sign-in and receipts',
    async stream => {
      simulateOpen();
      const m = sample()[stream === 'founder' ? 5 : 4];
      for (const pause of [true, false]) {
        const { deps, send } = gateway();
        deps.readPause = async s =>
          s === stream && pause ? { reason: 'bounce threshold' } : null;
        deps.rateLimited = async s => s === stream && !pause;
        expect(await runGateway(m, deps)).toMatchObject({
          code: pause ? 'stream-paused' : 'rate-limited',
        });
        for (const purpose of ['auth-otp', 'subscription-receipt'])
          expect(
            (
              await runGateway(
                {
                  purpose,
                  stream: 'transactional',
                  to: email,
                  subject: 'sample',
                  text: 'sample',
                  consent: {
                    basis:
                      purpose === 'auth-otp'
                        ? 'auth-request'
                        : 'account-transaction',
                  },
                },
                deps
              )
            ).status
          ).toBe('sent');
        expect(send).toHaveBeenCalledTimes(2);
      }
    }
  );
});
