/**
 * Payment Recovered Email Template
 *
 * Sent to users when their subscription payment succeeds after previous failures.
 * Confirms their Pro access has been restored.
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

export interface PaymentRecoveredTemplateData {
  /** User's display name or email */
  userName: string;
  /** Amount that was successfully charged (in cents) */
  amountPaid: number;
  /** Currency code (e.g., 'usd') */
  currency: string;
  /** Plan name (e.g., 'Pro Monthly') */
  planName: string;
}

/**
 * Generate the email subject line
 */
export function getPaymentRecoveredSubject(): string {
  return `Payment received - Your ${APP_NAME} Pro access is restored`;
}

/**
 * Generate plain text email body
 */
export function getPaymentRecoveredText(
  data: PaymentRecoveredTemplateData
): string {
  const { userName, amountPaid, currency, planName } = data;
  const dashboardUrl = getAppUrl('/');
  const amount = formatAmount(amountPaid, currency);

  return `Hi ${userName},

Great news! Your payment of ${amount} for ${planName} was successful.

Your ${planName} access has been fully restored. All your ${planName} features are available again:

✓ Advanced analytics enabled
✓ Release results available

Continue to your dashboard: ${dashboardUrl}

Thanks for being a ${APP_NAME} Pro member!

The ${APP_NAME} Team
`;
}

/**
 * Generate HTML email body
 */
export function getPaymentRecoveredHtml(
  data: PaymentRecoveredTemplateData
): string {
  const { userName, amountPaid, currency, planName } = data;
  const dashboardUrl = getAppUrl('/');
  const amount = formatAmount(amountPaid, currency);
  const safeName = escapeHtml(userName);

  return renderEmailLayout({
    title: `Payment Received - ${APP_NAME}`,
    heading: 'Payment successful!',
    bodyHtml: [
      emailParagraph(`Hi ${safeName},`),
      emailParagraph(
        `Great news! Your payment of <strong>${amount}</strong> for <strong>${escapeHtml(planName)}</strong> was successful.`
      ),
      emailParagraph('<strong>Your Pro access is fully restored:</strong>'),
      emailList(['Advanced analytics enabled', 'Release results available']),
      emailButton(dashboardUrl, 'Go to Dashboard'),
      emailParagraph(`Thanks for being a ${APP_NAME} Pro member!`, {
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
