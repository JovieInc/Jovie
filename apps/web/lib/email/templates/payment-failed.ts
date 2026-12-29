/**
 * Payment Failed Email Template
 *
 * Sent to users when their subscription payment fails.
 * Part of the dunning and recovery sequence.
 */

import { APP_NAME } from '@/constants/app';
import { BASE_URL } from '@/constants/domains';
import { APP_ROUTES } from '@/constants/routes';
import { formatAmount } from '@/lib/utils/format-number';
import { emailButton, emailParagraph, renderEmailLayout } from '../layout';
import { escapeHtml } from '../utils';

export interface PaymentFailedTemplateData {
  /** User's display name or email */
  userName: string;
  /** Amount that failed to charge (in cents) */
  amountDue: number;
  /** Currency code (e.g., 'usd') */
  currency: string;
  /** Number of payment attempts so far */
  attemptCount: number;
  /** Plan name (e.g., 'Pro Monthly') */
  planName: string;
  /** Invoice ID for reference */
  invoiceId: string;
  /** Stripe customer portal URL (for updating payment method) */
  portalUrl?: string;
}

export function buildBillingUrl(): string {
  return BASE_URL + APP_ROUTES.SETTINGS_BILLING;
}

export function getPaymentFailedSubject(_data: PaymentFailedTemplateData) {
  return `Your ${APP_NAME} payment didn't go through`;
}

function failureCopy(data: PaymentFailedTemplateData) {
  return {
    charge: `Your payment of ${formatAmount(data.amountDue, data.currency)} for ${data.planName} didn't go through.`,
    status:
      'Pro is paused until your payment goes through. Your page stays online.',
    url: data.portalUrl ?? buildBillingUrl(),
    action: 'Update payment method',
    questions: 'Questions? Reply to this email.',
  };
}

export function getPaymentFailedText(data: PaymentFailedTemplateData) {
  const { charge, status, url, action, questions } = failureCopy(data);
  return [charge, status, action + ': ' + url, questions].join('\n\n');
}

export function getPaymentFailedHtml(data: PaymentFailedTemplateData) {
  const { charge, status, url, action, questions } = failureCopy(data);
  return renderEmailLayout({
    title: getPaymentFailedSubject(data),
    heading: 'Payment failed',
    bodyHtml: [
      emailParagraph(escapeHtml(charge)),
      emailParagraph(status),
      emailButton(url, action),
      emailParagraph(questions, { tone: 'secondary', size: 'small' }),
    ].join(''),
  });
}
