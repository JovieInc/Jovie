import type Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';
import { newlyCancelled, onNotice } from '@/lib/email/notice-events';
import { noticeEnabled } from '@/lib/email/notice-policy';
import registry from '@/lib/email/stream-registry.json';
import {
  headings,
  type NoticePurpose,
  renderNotice,
} from '@/lib/email/templates/billing-identity';
import {
  runYearlyReminders,
  yearlyReminder,
} from '@/lib/email/yearly-reminder';

describe('transactional event selection', () => {
  it.each(Object.keys(headings) as NoticePurpose[])(
    'enables %s from the event cutoff and supports independent holds',
    async purpose => {
      const start = new Date('2026-12-27T03:00:00Z');
      const run = vi.fn();
      vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(start);
      const original = registry.purposes[purpose];
      try {
        expect(noticeEnabled(purpose, start)).toBe(true);
        expect(noticeEnabled(purpose, new Date(NaN))).toBe(false);
        expect(noticeEnabled(purpose, new Date(+start + 1))).toBe(false);
        await onNotice(purpose, new Date(+start - 1), run);
        registry.purposes[purpose] = 'held';
        await onNotice(purpose, start, run);
        expect(run).not.toHaveBeenCalled();
        expect(
          noticeEnabled(purpose === 'failed' ? 'more' : 'failed', start)
        ).toBe(true);
      } finally {
        registry.purposes[purpose] = original;
        vi.useRealTimers();
      }
    }
  );
  it('requires the transition to cancellation', () => {
    const sub = { cancel_at_period_end: true } as Stripe.Subscription;
    const event = (previous_attributes: object) =>
      ({ livemode: true, data: { previous_attributes } }) as Stripe.Event;
    expect(newlyCancelled(event({ cancel_at_period_end: false }), sub)).toBe(
      true
    );
    expect(newlyCancelled(event({ status: 'active' }), sub)).toBeFalsy();
  });
  it('checks the anniversary month and seven-day lead, skipping inactive or cancelling subscriptions', async () => {
    const due = new Date('2031-03-19T00:00:00Z');
    const sub = {
      livemode: true,
      status: 'active',
      start_date: Date.parse('2030-03-26') / 1000,
      items: {
        data: [
          {
            price: {
              unit_amount: 1234,
              recurring: { interval: 'month', interval_count: 1 },
            },
            current_period_end: Date.parse('2031-03-26') / 1000,
          },
        ],
      },
    } as Stripe.Subscription;
    expect(yearlyReminder(sub, due)?.due).toEqual(due);
    expect(yearlyReminder(sub, new Date(+due - 1))).toBeNull();
    expect(yearlyReminder(sub, new Date(+due + 60_000))?.due).toEqual(due);
    const twoDays = 48 * 3600_000;
    expect(yearlyReminder(sub, new Date(+due + twoDays - 1))?.due).toEqual(due);
    expect(yearlyReminder(sub, new Date(+due + twoDays))).toBeNull();
    expect(yearlyReminder(sub, new Date(+due + 86400000))?.due).toEqual(due);
    for (const patch of [
      { cancel_at_period_end: true },
      { start_date: Date.parse('2030-04-26') / 1000 },
      { status: 'past_due' as const },
      { livemode: false },
    ])
      expect(yearlyReminder({ ...sub, ...patch }, due)).toBeNull();
    expect(await runYearlyReminders(new Date(0))).toEqual({ sent: 0 });
  });
  it('omits unsupported facts and escapes interpolated names', () => {
    const failed = renderNotice(
      { purpose: 'failed', amount: '$12.34' },
      '<tag>'
    );
    expect(failed.html).not.toContain('<tag>');
    expect(failed.text).not.toContain('stays online');
    expect(
      renderNotice({ purpose: 'turned-down', artist: 'Demo' }).text
    ).not.toContain('sent your');
    const refund = renderNotice({
      purpose: 'subscription_refund',
      amount: '$12.34',
      date: new Date(1000),
      ended: false,
    });
    expect(refund.text).not.toMatch(/Pro is off|ending|Receipt|undefined/);
    const page = renderNotice({
      purpose: 'public',
      url: 'https://example.test/demo',
    });
    expect(page.text).toContain(
      "We confirmed it's you. Swap the code in your bio"
    );
  });
});

it('points failed renewals to billing and only promises visibility for public pages', () => {
  for (const publicPage of [true, false]) {
    const email = renderNotice({
      purpose: 'failed',
      amount: '$12.34',
      publicPage,
    });
    for (const body of [email.text, email.html]) {
      expect(body).toContain('Pro is off until it goes through.');
      expect(body.includes('Your page stays online either way.')).toBe(
        publicPage
      );
      expect(body).toContain('/app/settings/billing');
    }
  }
});
