import { describe, expect, it } from 'vitest';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import { getSubscriptionReceipt } from './subscription-receipt';

const facts = {
  first: true,
  product: 'Jovie Pro',
  amount: 1250,
  currency: 'eur',
  paidAt: Date.UTC(2026, 11, 26) / 1000,
  number: 'DEMO-01',
  url: 'https://invoice.stripe.com/demo',
  card: 'Visa ending 4242',
  tax: 100,
  nextAt: Date.UTC(2027, 0, 26) / 1000,
  nextAmount: 1499,
  nextCurrency: 'usd',
};
describe('invoice copy', () => {
  it('welcomes and links to claim proof', () => {
    const { subject, html, text } = getSubscriptionReceipt({
      ...facts,
      firstName: 'Nora',
      pending: true,
    });
    expect(subject).toBe("You're on Jovie Pro");
    for (const value of [
      'Thanks, Nora. Your payment went through.',
      '€12.50',
      'Dec 26, 2026',
      '€1.00',
      '4242',
      '$14.99',
      'Jan 26, 2027',
      'DEMO-01',
      facts.url,
      CLAIM_STATUS_HREF,
      'Cancel any time in ',
      'One full refund per person, if you ask within 30 days after your most recent charge.',
    ]) {
      expect(text).toContain(value);
      expect(html).toContain(value);
    }
  });
  it('omits missing fields and replaces renewal with the end date', () => {
    const { text } = getSubscriptionReceipt({
      ...facts,
      tax: 0,
      card: null,
      url: null,
      endsAt: facts.nextAt,
    });
    expect(text).toContain('Open Jovie');
    expect(text).toContain('Ends');
    expect(text).toContain('Thanks. Your payment went through.');
    expect(text).not.toMatch(
      /Paid with|Tax|Next payment|undefined|null|View invoice|refund/
    );
  });
  it('confirms a Link sale without calling itself the receipt', () => {
    const { subject, text, html } = getSubscriptionReceipt({
      ...facts,
      first: false,
      soldByLink: true,
    });
    expect(subject).toBe('Your Jovie Pro payment, Dec 26');
    for (const body of [text, html]) {
      expect(body).toContain('Sold through');
      expect(body).toContain('Link, by Stripe');
      expect(body).toContain('Link sends your receipt');
      expect(body).toContain('LINK.COM*');
      expect(body).toContain('Cancel any time in ');
      expect(body).not.toContain('DEMO-01');
    }
  });
  it('uses zero-decimal yen and renewal copy', () => {
    const { subject, text } = getSubscriptionReceipt({
      ...facts,
      first: false,
      currency: 'jpy',
      paidAt: facts.nextAt,
    });
    expect(subject).toBe('Your Jovie Pro receipt, Jan 26');
    expect(text).toContain('¥1,250');
    expect(text).toContain('View invoice');
  });
});
