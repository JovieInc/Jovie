/**
 * Founder Welcome Email Template
 *
 * Sent to new users immediately after signup. Short, personal note from
 * the founder asking if they ran into any issues during onboarding.
 */

import { APP_NAME } from '@/constants/app';
import { emailParagraph, renderEmailLayout } from '../layout';
import { escapeHtml } from '../utils';

export interface FounderWelcomeTemplateData {
  /** New user's first name (optional - falls back to a generic greeting) */
  firstName?: string | null;
}

/**
 * Generate the email subject line
 */
export function getFounderWelcomeSubject(): string {
  return `Welcome to ${APP_NAME} - any questions?`;
}

/**
 * Generate plain text email body
 */
export function getFounderWelcomeText(
  data: FounderWelcomeTemplateData
): string {
  const greeting = data.firstName ? `Hey ${data.firstName},` : 'Hey,';

  return `${greeting}

Welcome to ${APP_NAME}! I'm Tim, one of the founders.

I wanted to personally reach out - did you run into any issues during signup or onboarding? Even small friction points are super useful for us to hear about.

Just hit reply if anything felt off. I read every response.

- Tim
${APP_NAME}`;
}

/**
 * Generate HTML email body
 */
export function getFounderWelcomeHtml(
  data: FounderWelcomeTemplateData
): string {
  const greeting = data.firstName
    ? `Hey ${escapeHtml(data.firstName)},`
    : 'Hey,';

  return renderEmailLayout({
    title: `Welcome to ${APP_NAME}`,
    bodyHtml: [
      emailParagraph(greeting),
      emailParagraph(`Welcome to ${APP_NAME}! I\'m Tim, one of the founders.`),
      emailParagraph(
        'I wanted to personally reach out - did you run into any issues during signup or onboarding? Even small friction points are super useful for us to hear about.'
      ),
      emailParagraph(
        'Just hit reply if anything felt off. I read every response.'
      ),
      emailParagraph(`- Tim<br>${APP_NAME}`),
    ].join(''),
  });
}

/**
 * Get complete email content for a founder welcome
 */
export function getFounderWelcomeEmail(data: FounderWelcomeTemplateData) {
  return {
    subject: getFounderWelcomeSubject(),
    text: getFounderWelcomeText(data),
    html: getFounderWelcomeHtml(data),
  };
}
