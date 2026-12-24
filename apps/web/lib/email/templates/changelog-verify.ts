/**
 * Changelog Subscription Verification Email Template
 *
 * Sent to non-user subscribers to confirm their email address.
 */

import { APP_NAME, BASE_URL } from '@/constants/app';
import {
  emailButton,
  emailFooterLine,
  emailParagraph,
  renderEmailLayout,
} from '../layout';
import { escapeHtml } from '../utils';

export interface ChangelogVerifyTemplateData {
  verificationToken: string;
}

export function getChangelogVerifySubject(): string {
  return `Confirm your subscription to ${APP_NAME} product updates`;
}

export function getChangelogVerifyText(
  data: ChangelogVerifyTemplateData
): string {
  const verifyUrl = `${BASE_URL}/api/changelog/verify?token=${data.verificationToken}`;
  return `Confirm your subscription to ${APP_NAME} product updates

Click the link below to confirm:
${verifyUrl}

If you didn't subscribe, you can safely ignore this email.`;
}

export function getChangelogVerifyHtml(
  data: ChangelogVerifyTemplateData
): string {
  const verifyUrl = `${BASE_URL}/api/changelog/verify?token=${encodeURIComponent(data.verificationToken)}`;

  return renderEmailLayout({
    title: 'Confirm your subscription',
    heading: 'Confirm your subscription',
    bodyHtml: [
      emailParagraph(
        `You\'re subscribing to product updates from ${escapeHtml(APP_NAME)}. Click below to confirm.`
      ),
      emailButton(verifyUrl, 'Confirm subscription'),
    ].join(''),
    footerHtml: [
      emailFooterLine(
        "If you didn't subscribe, you can safely ignore this email."
      ),
    ],
  });
}

export function getChangelogVerifyEmail(data: ChangelogVerifyTemplateData) {
  return {
    subject: getChangelogVerifySubject(),
    text: getChangelogVerifyText(data),
    html: getChangelogVerifyHtml(data),
  };
}
