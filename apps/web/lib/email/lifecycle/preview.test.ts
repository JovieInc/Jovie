// @vitest-environment node
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/unsubscribe/recovery/route';
import { buildUnsubscribeUrl } from '@/lib/recovery/email';
import { type GatewayDeps, runGateway } from '../gateway/core';
import { streamPolicy } from '../streams';
import * as activation from './activation';
import { internalInboxes, previews } from './preview';
import { founderNote, lifecycleEmail } from './templates';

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
const now = new Date('2026-11-08T00:00Z');
const email = 'owner@example.org';
const sample = () =>
  previews(email, now, buildUnsubscribeUrl(email) ?? '', 'fixture');
const data = {
  name: 'Nora',
  artistId: 'picked',
  live: true,
  paid: false,
  visits: 3,
  taps: 0,
  fans: 0,
};
const release = {
  title: 'Night Signal',
  artistIds: ['picked'],
  date: new Date('2026-10-01'),
  precision: 'day',
  artwork: null,
};
afterEach(() => {
  blocked.clear();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
describe('in-memory previews', () => {
  it('renders all subjects, text alternatives, one-click headers and required postal footers', () => {
    vi.stubEnv('LEGAL_MAILING_ADDRESS', 'Sample postal footer');
    const messages = sample();
    expect(messages.map(m => m.subject)).toEqual([
      'Your page is ready. Is it you?',
      'Still want Jovie Pro?',
      'Your page is ready for visitors',
      'Your first fan just joined',
      'Your first week',
      'your Jovie page',
      'your Jovie page',
      'did something get in your way?',
      'thank you',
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
    expect(messages[4].text).toContain('Fans joined: 3');
    expect(messages[5].text).toContain('Night Signal came out in October');
    expect(messages[6].text).toContain('I saw your page went up yesterday.');
  });
  it('uses exact day and artist ID, never name or an inferred month', () => {
    expect(founderNote({ ...data, release }, now).text).toContain(
      'Night Signal'
    );
    for (const change of [
      { date: null },
      { precision: 'month' },
      { precision: 'year' },
      { precision: undefined },
      { artistIds: ['other'] },
      { date: new Date('2025-11-08') },
      { date: new Date('2027-01-01') },
    ]) {
      expect(
        founderNote({ ...data, release: { ...release, ...change } }, now).text
      ).toContain('I saw your page went up yesterday.');
    }
  });
  it('omits missing source, cover and price', () => {
    const buildSample = (id: 'week' | 'share' | 'checkout') =>
      lifecycleEmail(
        id,
        data,
        'https://example.org',
        'https://example.org/stop'
      );
    expect(buildSample('week').text).not.toContain('Most people');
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
  vi.spyOn(activation, 'activation').mockReturnValue({ founder: 1, week: 1 });
  vi.spyOn(activation, 'gates', 'get').mockReturnValue({
    ...activation.gates,
    week: { ...activation.gates.week, cardId: 'fixture' },
  });
}
describe('gateway', () => {
  it('rejects every held message even if sent directly', async () => {
    const { send, deps } = gateway();
    for (const m of sample())
      expect(await runGateway(m, deps)).toMatchObject({
        status: 'rejected',
        code: 'stream-closed',
      });
    expect(send).not.toHaveBeenCalled();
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
        for (const purpose of ['auth-otp', 'paid-welcome'])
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
