import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { publicInquiryRecipients } from '@/lib/contacts/inquiry';
import type { CreatorContact } from '@/lib/db/schema/profiles';
import { inquirySchema, quotedText } from './request';
import { POST } from './route';

const f = vi.hoisted(() => ({
  send: vi.fn(),
  save: vi.fn(),
  previous: vi.fn(),
  update: vi.fn(),
  profile: vi.fn(),
  contacts: vi.fn(),
  suppression: vi.fn(),
  verify: vi.fn(),
  limit: vi.fn(),
  track: vi.fn(),
}));
vi.mock('@/lib/analytics/runtime-aware', () => ({ trackServerEvent: f.track }));
vi.mock('@/lib/db', () => ({
  db: {
    insert: () => ({
      values: (row: unknown) => ({
        onConflictDoNothing: () => ({ returning: () => f.save(row) }),
      }),
    }),
    select: () => ({ from: () => ({ where: () => ({ limit: f.previous }) }) }),
    update: () => ({ set: () => ({ where: f.update }) }),
  },
}));
vi.mock('@/lib/notifications/suppression', () => ({
  isEmailSuppressed: f.suppression,
}));
vi.mock('@/lib/email/gateway', () => ({ sendStreamEmail: f.send }));
vi.mock('@/lib/services/profile/queries', () => ({
  getProfileById: f.profile,
  getProfileContacts: f.contacts,
}));
vi.mock('@/lib/rate-limit/utils', () => ({ getClientIP: () => '192.0.2.1' }));
vi.mock('@/lib/rate-limit/rate-limiter', () => ({
  createRateLimiter: (config: { name: string }) => ({
    limit: (key: string) => f.limit(config.name, key),
  }),
}));
vi.mock('@/lib/turnstile/verify', () => ({
  verifyTurnstileToken: f.verify,
  isTurnstileConfigured: () => true,
  classifyTurnstileFailure: (r: { reason: string }) => r.reason,
}));
const agent = {
  id: 'agent',
  role: 'bookings',
  personName: 'Elin Strand',
  isActive: true,
  territories: [],
  email: 'agent@example.com',
} as unknown as CreatorContact;
const press = {
  ...agent,
  role: 'press_pr',
  personName: null,
  email: 'press@example.com',
} as const;
const common = {
  profileId: '1fcd171d-4c41-41be-816e-fc383e987769',
  requestId: '98de7680-b23e-4386-9808-87c05469b674',
  email: 'nora@example.com',
  website: '',
  token: 'proof',
};
const booking = {
  ...common,
  category: 'booking',
  date: '2027-03-06',
  city: 'Oslo',
  venue: 'Harbour Hall',
  details: 'Evening',
};
const media = {
  ...common,
  category: 'press',
  outlet: 'North Sound',
  need: 'Interview',
  deadline: '',
};
function submit(data: unknown = booking) {
  return POST(
    new NextRequest('https://example.com/api/profile/inquiry', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-vercel-ip-country': 'NO',
      },
      body: JSON.stringify(data),
    }),
    {}
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  f.profile.mockResolvedValue({
    isPublic: true,
    isClaimed: true,
    usernameNormalized: 'ivo',
  });
  f.contacts.mockResolvedValue([agent, press]);
  f.limit.mockResolvedValue({ success: true });
  f.verify.mockResolvedValue({ success: true });
  f.suppression.mockResolvedValue({ suppressed: false });
  f.save.mockResolvedValue([{ id: common.requestId }]);
  f.send.mockResolvedValue({ status: 'sent', messageId: 'receipt' });
});
describe('profile inquiries', () => {
  it('only publishes active claimed roles without addresses', () => {
    expect(publicInquiryRecipients(false, [agent])).toEqual([]);
    expect(publicInquiryRecipients(true, [])).toEqual([]);
    expect(
      publicInquiryRecipients(true, [agent, press]).map(r => r.category)
    ).toEqual(['booking', 'press']);
    expect(publicInquiryRecipients(true, [press])).toEqual([
      { category: 'press', territories: [], name: undefined },
    ]);
    expect(
      publicInquiryRecipients(true, [
        { ...agent, isActive: false },
        { ...agent, email: null },
        { ...agent, personName: 'TBF' },
        { ...agent, email: 'tbd@example.com' },
      ])
    ).toEqual([]);
  });
  it('resolves territory on the server and saves before sending', async () => {
    f.contacts.mockResolvedValue([
      agent,
      {
        ...agent,
        territories: ['Oslo'],
        email: 'local@example.com',
        personName: 'Lina Vale',
      },
    ]);
    expect(await (await submit()).json()).toEqual({
      sent: true,
      name: 'Lina Vale',
    });
    expect(f.save).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'booking',
        context: expect.objectContaining({
          city: 'Oslo',
          date: booking.date,
          venue: booking.venue,
        }),
      })
    );
    expect(f.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'local@example.com',
        replyTo: booking.email,
        stream: 'transactional',
      })
    );
    expect(f.save.mock.invocationCallOrder[0]).toBeLessThan(
      f.send.mock.invocationCallOrder[0]
    );
  });
  it('matches press to the country and withholds recipient email', async () => {
    f.contacts.mockResolvedValue([
      press,
      { ...press, territories: ['Norway'], email: 'local@example.com' },
    ]);
    expect(await (await submit(media)).json()).toEqual({ sent: true });
    expect(f.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'local@example.com' })
    );
  });
  it('does not write when durable limits are unavailable', async () => {
    f.limit.mockResolvedValue({ success: true, degraded: true });
    expect((await submit()).status).toBe(503);
    expect(f.save).not.toHaveBeenCalled();
  });
  it('refuses unclaimed pages and injected destinations', async () => {
    f.profile.mockResolvedValue({ isPublic: true, isClaimed: false });
    expect((await submit()).status).toBe(404);
    expect((await submit({ ...booking, to: 'other@example.com' })).status).toBe(
      400
    );
    expect(f.send).not.toHaveBeenCalled();
  });
  it('fails closed on save failure or suppression', async () => {
    f.save.mockRejectedValueOnce(new Error('write'));
    expect((await submit()).status).toBe(503);
    f.suppression.mockResolvedValue({
      suppressed: true,
      reason: 'hard_bounce',
    });
    expect((await submit()).status).toBe(422);
    expect(f.send).not.toHaveBeenCalled();
  });
  it('retries with the same provider key and never resends an accepted inquiry', async () => {
    f.send.mockResolvedValueOnce({ status: 'error', delivery: 'not-sent' });
    expect((await submit()).status).toBe(502);
    const saved = { ...f.save.mock.calls[0][0] };
    f.save.mockResolvedValue([]);
    saved.context.delivery = 'failed';
    f.update.mockReturnValue({ returning: () => [{ id: common.requestId }] });
    f.previous.mockResolvedValue([saved]);
    expect((await submit()).ok).toBe(true);
    saved.context.delivery = 'accepted';
    expect((await submit()).ok).toBe(true);
    expect(f.send).toHaveBeenCalledTimes(2);
    expect(f.send.mock.calls[0][0].idempotencyKey).toEqual(
      f.send.mock.calls[1][0].idempotencyKey
    );
    expect(f.update).toHaveBeenCalledTimes(3);
  });
  it('does not resend an uncertain or concurrent delivery', async () => {
    f.send.mockResolvedValueOnce({ status: 'error', delivery: 'unknown' });
    const response = await submit();
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ sent: false, unconfirmed: true });
    const saved = f.save.mock.calls[0][0];
    f.save.mockResolvedValue([]);
    f.previous.mockResolvedValue([saved]);
    for (const delivery of ['unknown', 'sending', 'failed']) {
      saved.context.delivery = delivery;
      f.update.mockReturnValue({ returning: () => [] });
      const retry = await submit();
      expect(retry.status).toBe(409);
      expect(await retry.json()).toEqual({ sent: false, unconfirmed: true });
    }
    expect(f.send).toHaveBeenCalledTimes(1);
  });
  it('distinguishes loss of confirmation from a definite rejection', async () => {
    f.send.mockRejectedValueOnce(new Error('transport'));
    expect(await (await submit()).json()).toEqual({
      sent: false,
      unconfirmed: true,
    });
    f.update.mockRejectedValueOnce(new Error('write'));
    expect(await (await submit()).json()).toEqual({
      sent: false,
      unconfirmed: true,
    });
    f.send.mockResolvedValueOnce({ status: 'error', delivery: 'not-sent' });
    expect(await (await submit()).json()).toEqual({ sent: false });
  });
  it('rejects bots and applies tighter outage quotas', async () => {
    f.verify.mockResolvedValueOnce({ success: false, reason: 'rejected' });
    expect((await submit()).status).toBe(403);
    expect((await submit({ ...booking, website: 'trap' })).status).toBe(400);
    expect(f.save).not.toHaveBeenCalled();
    f.verify.mockResolvedValue({ success: false, reason: 'unavailable' });
    expect((await submit()).ok).toBe(true);
    expect(f.limit.mock.calls.map(([key]) => key)).toContain(
      'profile-inquiry-outage-contact'
    );
  });
  it.each(['visitor', 'sender', 'contact'])('enforces %s limit', async key => {
    f.limit.mockImplementation(name => ({
      success: name !== 'profile-inquiry-' + key,
    }));
    expect((await submit()).status).toBe(429);
    expect(f.send).not.toHaveBeenCalled();
  });
  it('rejects hostile headers, dates and IDs and quotes visitor text without live links', async () => {
    const attack = '<b>https://host.example</b>';
    for (const key of [
      'email',
      'date',
      'profileId',
      'requestId',
      'category',
      'website',
      'city',
      'venue',
    ]) {
      expect(
        inquirySchema.safeParse({
          ...booking,
          [key]: 'x\r\nBcc: extra@example.com',
        }).success
      ).toBe(false);
    }
    expect(
      inquirySchema.safeParse({ ...media, deadline: attack }).success
    ).toBe(false);
    for (const input of [
      { ...media, need: attack, outlet: attack },
      { ...booking, city: attack, venue: attack, details: attack },
    ]) {
      expect((await submit(input)).ok).toBe(true);
      const mail = f.send.mock.calls.at(-1)?.[0];
      expect(mail.text).toContain(quotedText(attack).slice(2));
      expect(mail.text).not.toMatch(/<b>|https:|host\.example/);
      expect(mail.html).toBeUndefined();
    }
    expect(JSON.stringify(f.track.mock.calls)).not.toMatch(/@|host\.example/);
  });
});
