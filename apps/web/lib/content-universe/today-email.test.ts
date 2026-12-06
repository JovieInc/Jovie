import { describe, expect, it, vi } from 'vitest';
import { prepareStreamEmail } from '@/lib/email/gateway/policy';
import { verifyTodayReview } from './review-token';
import { buildTodayEmail, todayDropDate } from './today-email';

vi.mock('@/lib/env-server', () => ({
  env: { RESEND_API_KEY: 'test-email-key' },
}));

describe('Today drop date', () => {
  it.each([
    ['2026-03-07T14:59:59Z', null],
    ['2026-03-07T15:00:00Z', '2026-03-07'],
    ['2026-03-08T13:59:59Z', null],
    ['2026-03-08T14:00:00Z', '2026-03-08'],
    ['2026-11-01T14:59:59Z', null],
    ['2026-11-01T15:00:00Z', '2026-11-01'],
    ['2026-11-02T00:00:00Z', '2026-11-01'],
  ])('uses the Los Angeles clock for %s', (timestamp, expected) => {
    expect(todayDropDate(new Date(timestamp))).toBe(expected);
  });
});

describe('Today email', () => {
  const recipient = { id: 'user-1', email: 'creator@example.com' };
  const idea = {
    title: '<A title>',
    hook: 'A spoken hook',
    whyNow: 'A timely reason',
    series: 'A series',
    documentId: 'ae69fd59-4ea2-4b5f-ad3d-a829eb9b74b1',
  };
  const input = {
    recipient,
    laDate: '2026-11-01',
    issuedAt: Date.UTC(2026, 10, 1, 15),
    confirmationUrl: new URL('https://jov.ie/review'),
    ideas: [idea, idea, idea, idea, idea] as const,
  };

  it('builds an artist-request email accepted by the transactional policy', () => {
    const message = buildTodayEmail(input);
    expect(message.to).toBe(recipient.email);
    expect(message.subject).toBe('Today: 5 ideas');
    const links = [
      ...message.text.matchAll(/^(Keep|Pass): (https:\/\/[^\n]+)$/gm),
    ];
    expect(links).toHaveLength(10);
    for (const [, label, link] of links) {
      const url = new URL(link);
      expect(url.origin + url.pathname).toBe(input.confirmationUrl.href);
      const token = url.searchParams.get('token') ?? '';
      expect(verifyTodayReview(token, input.issuedAt)).toMatchObject({
        documentId: idea.documentId,
        recipientId: recipient.id,
        verdict: label.toLowerCase(),
      });
    }
    expect(message.html).toContain('&lt;A title&gt;');
    expect(message.html).not.toContain('<A title>');
    expect(
      prepareStreamEmail(
        message,
        {},
        { mailingAddress: null, entityName: 'Jovie' }
      )
    ).toMatchObject({ ok: true });
  });

  it('keys retries by recipient and LA date', () => {
    const message = buildTodayEmail(input);
    expect(buildTodayEmail(input)).toEqual(message);
    const key = message.idempotencyKey;
    expect(key).toBe('content-universe-today:user-1:2026-11-01');
    expect(
      buildTodayEmail({ ...input, laDate: '2026-11-02' }).idempotencyKey
    ).not.toBe(key);
    expect(
      buildTodayEmail({ ...input, recipient: { ...recipient, id: 'user-2' } })
        .idempotencyKey
    ).not.toBe(key);
  });
});
