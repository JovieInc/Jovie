import { BASE_URL } from '@/constants/domains';
import { APP_ROUTES } from '@/constants/routes';
import {
  receiptBillingTerms,
  receiptRefundTerms,
} from '@/lib/billing/offer/claims';
import { SOLD_THROUGH } from '@/lib/billing/offer/paywall';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import {
  emailButton,
  emailDetails,
  emailFooterLine,
  emailLink,
  emailParagraph,
  renderEmailLayout,
} from '../layout';
import { escapeHtml } from '../utils';

export interface ReceiptFacts {
  first: boolean;
  firstName?: string | null;
  pending?: boolean;
  product?: string | null;
  interval?: 'day' | 'week' | 'month' | 'year';
  count?: number;
  amount: number;
  currency: string;
  tax?: number;
  paidAt?: number | null;
  card?: string | null;
  nextAt?: number | null;
  nextAmount?: number;
  nextCurrency?: string;
  endsAt?: number | null;
  ending?: boolean;
  number?: string | null;
  url?: string | null;
  /** Link sold it and sends the receipt, so this is only a confirmation. */
  soldByLink?: boolean;
}

function money(amount: number, currency: string, compact = false) {
  const options = { style: 'currency', currency } as const;
  const formatter = new Intl.NumberFormat('en-US', options);
  // Stripe uses two decimal places for the legacy ISK and UGX representations.
  const digits = ['isk', 'ugx'].includes(currency.toLowerCase())
    ? 2
    : (formatter.resolvedOptions().maximumFractionDigits ?? 2);
  const value = amount / 10 ** digits;
  return compact && Number.isInteger(value)
    ? new Intl.NumberFormat('en-US', {
        ...options,
        minimumFractionDigits: 0,
      }).format(value)
    : formatter.format(value);
}

function date(seconds: number, short = false) {
  return new Date(seconds * 1000).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: short ? undefined : 'numeric',
  });
}

export function getSubscriptionReceipt(f: ReceiptFacts) {
  const every =
    f.interval &&
    ((f.count ?? 1) > 1 ? `${f.count} ${f.interval}s` : f.interval);
  const cadence =
    f.interval &&
    ((f.count ?? 1) > 1
      ? `every ${every}`
      : { day: 'daily', week: 'weekly', month: 'monthly', year: 'yearly' }[
          f.interval
        ]);
  const welcome = f.product ? `You're on ${f.product}` : "You're on Jovie";
  const subject = f.first
    ? welcome
    : `Your ${f.product ?? 'Jovie'} ${f.soldByLink ? 'payment' : 'receipt'}${f.paidAt ? ', ' + date(f.paidAt, true) : ''}`;
  const heading = f.first ? welcome : 'Thanks, we got your payment';
  const greeting = f.first
    ? `Thanks${f.firstName ? ', ' + f.firstName : ''}. Your payment went through.`
    : '';
  const rows: { label: string; value: string }[] = [];
  if (f.product)
    rows.push({
      label: 'Plan',
      value: [f.product, cadence].filter(Boolean).join(', '),
    });
  rows.push({
    label: 'Paid',
    value:
      money(f.amount, f.currency) + (f.paidAt ? ' on ' + date(f.paidAt) : ''),
  });
  if (f.tax) rows.push({ label: 'Tax', value: money(f.tax, f.currency) });
  if (f.card) rows.push({ label: 'Paid with', value: f.card });
  const next =
    f.nextAmount !== undefined && f.nextCurrency
      ? money(f.nextAmount, f.nextCurrency)
      : null;
  if (f.endsAt) rows.push({ label: 'Ends', value: date(f.endsAt) });
  else if (!f.ending && f.nextAt)
    rows.push({
      label: 'Next payment',
      value: (next ? next + ' on ' : '') + date(f.nextAt),
    });
  if (f.soldByLink) rows.push({ label: 'Sold through', value: SOLD_THROUGH });
  else if (f.number) rows.push({ label: 'Receipt', value: f.number });
  const pending = f.first && f.pending;
  const prompt = pending
    ? "One thing left: confirm it's you, and your page goes public."
    : '';
  const billing = BASE_URL + APP_ROUTES.SETTINGS_BILLING;
  const invoice = f.url?.startsWith('https://invoice.stripe.com/')
    ? f.url
    : null;
  const [href, label] = pending
    ? [BASE_URL + CLAIM_STATUS_HREF, "Confirm it's you"]
    : f.first
      ? [BASE_URL + APP_ROUTES.DASHBOARD, 'Open Jovie']
      : invoice
        ? [invoice, 'View invoice']
        : [billing, 'Open Billing'];
  const renewing = !f.ending && !f.endsAt;
  const terms = receiptBillingTerms(
    renewing,
    every,
    f.nextAmount !== undefined && f.nextCurrency
      ? money(f.nextAmount, f.nextCurrency, true)
      : undefined
  );
  const refund = receiptRefundTerms(renewing);
  const questions = f.soldByLink
    ? 'Link sends your receipt, and your card statement says link.com. Questions? Reply to this email.'
    : 'Questions? Reply to this email.';
  const html = renderEmailLayout({
    title: subject,
    heading,
    bodyHtml: [
      greeting && emailParagraph(escapeHtml(greeting)),
      emailDetails(
        rows.map(({ label, value }) => ({
          label,
          valueHtml: escapeHtml(value),
        }))
      ),
      prompt && emailParagraph(escapeHtml(prompt)),
      emailButton(href, label),
    ].join(''),
    footerHtml: [
      emailFooterLine(
        escapeHtml(terms) +
          emailLink(billing, 'Billing') +
          (invoice ? ', or ' + emailLink(invoice, 'get your invoice') : '') +
          '.'
      ),
      ...(refund ? [emailFooterLine(escapeHtml(refund))] : []),
      emailFooterLine(questions),
    ],
  });
  const text = [
    heading,
    greeting,
    rows.map(r => r.label + ': ' + r.value).join('\n'),
    prompt,
    label + ': ' + href,
    terms +
      'Billing (' +
      billing +
      ')' +
      (invoice ? ', or get your invoice (' + invoice + ')' : '') +
      '.',
    refund,
    questions,
  ]
    .filter(Boolean)
    .join('\n\n');
  return { subject, html, text };
}
