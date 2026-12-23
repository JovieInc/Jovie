/**
 * Payment Failed Email Template
 *
 * Sent to users when their subscription payment fails.
 * Part of the dunning and recovery sequence.
 */

import { APP_NAME } from '@/constants/app';
import { getAppUrl } from '@/constants/domains';
import { formatAmount } from '@/lib/utils/format-number';
import {
  emailButton,
  emailFooterLine,
  emailList,
  emailParagraph,
  renderEmailLayout,
} from '../layout';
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
  /** Days until subscription is cancelled (based on Stripe dunning settings) */
  daysRemaining?: number;
}

/**
 * Build the billing portal URL
 */
export function buildBillingUrl(): string {
  return getAppUrl('/billing');
}

/**
 * Generate the email subject line based on attempt count
 */
export function getPaymentFailedSubject(
  data: PaymentFailedTemplateData
): string {
  const { attemptCount } = data;

  if (attemptCount === 1) {
    return `Action needed: Your ${APP_NAME} payment didn't go through`;
  }

  if (attemptCount === 2) {
    return `Second notice: Update your payment method for ${APP_NAME}`;
  }

  return `Final notice: Your ${APP_NAME} Pro access expires soon`;
}

/**
 * Generate plain text email body
 */
export function getPaymentFailedText(data: PaymentFailedTemplateData): string {
  const {
    userName,
    amountDue,
    currency,
    attemptCount,
    planName,
    daysRemaining,
  } = data;
  const billingUrl = buildBillingUrl();
  const amount = formatAmount(amountDue, currency);

  let urgencyMessage = '';
  if (attemptCount >= 3 || (daysRemaining && daysRemaining <= 3)) {
    urgencyMessage =
      '\n\nFinal notice: Your Pro access will be cancelled if payment is not received soon.';
  }

  const daysMessage = daysRemaining
    ? `\n\nYou have ${daysRemaining} days to update your payment method before your ${planName} access is cancelled.`
    : '';

  return `Hi ${userName},

We tried to charge ${amount} for your ${planName} subscription, but the payment didn't go through.${urgencyMessage}${daysMessage}

Please update your payment method to keep your ${planName} features:

${billingUrl}

What happens if you don't update:
- Advanced analytics will be unavailable
- Contact export will be disabled

If you have any questions, just reply to this email.

Thanks,
The ${APP_NAME} Team
`;
}

/**
 * Generate HTML email body
 */
export function getPaymentFailedHtml(data: PaymentFailedTemplateData): string {
  const {
    userName,
    amountDue,
    currency,
    attemptCount,
    planName,
    daysRemaining,
  } = data;
  const billingUrl = buildBillingUrl();
  const amount = formatAmount(amountDue, currency);
  const safeName = escapeHtml(userName);
  const safePlanName = escapeHtml(planName);

  const urgencyNotice =
    attemptCount >= 3 || (daysRemaining && daysRemaining <= 3)
      ? emailParagraph(
          '<strong>⚠️ Final Notice: Your Pro access will be cancelled if payment is not received soon.</strong>'
        )
      : '';

  const daysMessage = daysRemaining
    ? emailParagraph(
        `You have <strong>${daysRemaining} days</strong> to update your payment method.`,
        { tone: 'secondary' }
      )
    : '';

  return renderEmailLayout({
    title: `Payment Failed - ${APP_NAME}`,
    heading: "Payment didn't go through",
    bodyHtml: [
      urgencyNotice,
      emailParagraph(`Hi ${safeName},`),
      emailParagraph(
        `We tried to charge <strong>${amount}</strong> for your <strong>${safePlanName}</strong> subscription, but the payment didn't go through.`
      ),
      daysMessage,
      emailParagraph(
        `Please update your payment method to keep your ${safePlanName} features:`
      ),
      emailButton(billingUrl, 'Update Payment Method'),
      emailParagraph("<strong>What happens if you don't update:</strong>", {
        tone: 'secondary',
      }),
      emailList([
        'Advanced analytics will be unavailable',
        'Contact export will be disabled',
      ]),
      emailParagraph('If you have any questions, just reply to this email.', {
        tone: 'secondary',
      }),
    ].join(''),
    footerHtml: [
      emailFooterLine(
        `© ${new Date().getFullYear()} ${APP_NAME}. All rights reserved.`
      ),
    ],
  });
}
