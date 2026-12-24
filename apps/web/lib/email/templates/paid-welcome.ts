/**
 * Paid Welcome / Fulfillment Confirmation Email
 *
 * Sent once after a verified paid subscription grants entitlement.
 * Confirms the purchased offer, activation, and how to get help.
 * JOV-6445 — gated by PAID_WELCOME_EMAIL (default off).
 */

import { APP_NAME } from '@/constants/app';
import { BASE_URL, getAppUrl, SUPPORT_EMAIL } from '@/constants/domains';
import { APP_ROUTES } from '@/constants/routes';
import {
  emailButton,
  emailFooterLine,
  emailLink,
  emailParagraph,
  renderEmailLayout,
} from '../layout';
import { escapeHtml } from '../utils';

export interface PaidWelcomeTemplateData {
  /** Safe first name only — omit for a generic greeting */
  firstName?: string | null;
  /** Purchased offer display name (e.g. "Pro") */
  offerName: string;
  /** Dashboard / activation URL */
  activationUrl?: string;
  /** Billing / recovery URL */
  billingUrl?: string;
  /** Support page URL */
  supportUrl?: string;
  /** Support inbox */
  supportEmail?: string;
}

export function buildPaidWelcomeActivationUrl(): string {
  return getAppUrl('/');
}

export function buildPaidWelcomeBillingUrl(): string {
  return `${BASE_URL}${APP_ROUTES.SETTINGS_BILLING}`;
}

export function buildPaidWelcomeSupportUrl(): string {
  return `${BASE_URL}${APP_ROUTES.SUPPORT}`;
}

export function getPaidWelcomeSubject(data: PaidWelcomeTemplateData): string {
  return `Your ${APP_NAME} ${data.offerName} plan is active`;
}

export function getPaidWelcomeText(data: PaidWelcomeTemplateData): string {
  const greeting = data.firstName ? `Hey ${data.firstName},` : 'Hey,';
  const activationUrl = data.activationUrl ?? buildPaidWelcomeActivationUrl();
  const billingUrl = data.billingUrl ?? buildPaidWelcomeBillingUrl();
  const supportUrl = data.supportUrl ?? buildPaidWelcomeSupportUrl();
  const supportEmail = data.supportEmail ?? SUPPORT_EMAIL;

  return `${greeting}

Your ${data.offerName} subscription is confirmed and your ${APP_NAME} account is active.

Open ${APP_NAME}: ${activationUrl}

Manage billing or recover access: ${billingUrl}

Questions or stuck getting set up? Email ${supportEmail} or visit ${supportUrl}.

— ${APP_NAME}
`;
}

export function getPaidWelcomeHtml(data: PaidWelcomeTemplateData): string {
  const greeting = data.firstName
    ? `Hey ${escapeHtml(data.firstName)},`
    : 'Hey,';
  const offerName = escapeHtml(data.offerName);
  const activationUrl = data.activationUrl ?? buildPaidWelcomeActivationUrl();
  const billingUrl = data.billingUrl ?? buildPaidWelcomeBillingUrl();
  const supportUrl = data.supportUrl ?? buildPaidWelcomeSupportUrl();
  const supportEmail = data.supportEmail ?? SUPPORT_EMAIL;

  return renderEmailLayout({
    title: getPaidWelcomeSubject(data),
    bodyHtml: [
      emailParagraph(greeting),
      emailParagraph(
        `Your <strong>${offerName}</strong> subscription is confirmed and your ${APP_NAME} account is active.`
      ),
      emailButton(activationUrl, `Open ${APP_NAME}`),
      emailParagraph(
        `Manage billing or recover access: ${emailLink(billingUrl, billingUrl)}`,
        { tone: 'secondary', size: 'small' }
      ),
      emailParagraph(
        `Questions or stuck getting set up? Email ${emailLink(`mailto:${supportEmail}`, supportEmail)} or visit ${emailLink(supportUrl, supportUrl)}.`,
        { tone: 'secondary', size: 'small' }
      ),
    ].join(''),
    footerHtml: [
      emailFooterLine(
        `© ${new Date().getFullYear()} ${APP_NAME}. All rights reserved.`
      ),
    ],
  });
}

export function getPaidWelcomeEmail(data: PaidWelcomeTemplateData) {
  return {
    subject: getPaidWelcomeSubject(data),
    text: getPaidWelcomeText(data),
    html: getPaidWelcomeHtml(data),
  };
}
