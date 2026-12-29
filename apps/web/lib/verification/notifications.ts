import 'server-only';

import { BASE_URL } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import { sendEmail } from '@/lib/email/send';
import { getVerificationApprovedEmail } from '@/lib/email/templates/verification-approved';
import {
  type SlackNotificationResult,
  sendSlackMessage,
} from '@/lib/notifications/providers/slack';
import { logger } from '@/lib/utils/logger';

interface VerificationRequestPayload {
  name: string;
  email: string | null;
  username: string | null;
  profileId: string;
}

export async function notifyVerificationRequest(
  payload: VerificationRequestPayload
): Promise<SlackNotificationResult> {
  const profilePath = payload.username
    ? `/${payload.username}`
    : `${APP_ROUTES.ADMIN_CREATORS}?profileId=${payload.profileId}`;
  const profileUrl = `${BASE_URL}${profilePath}`;

  return sendSlackMessage({
    text: `${payload.name} requested profile verification`,
    blocks: [
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*Verification request*\n*User:* ${payload.name}\n*Email:* ${payload.email ?? 'Unavailable'}\n*Profile:* <${profileUrl}|Open profile>`,
        },
      },
    ],
  });
}

interface VerificationApprovedPayload {
  to: string;
  firstName: string;
}

function getSafeGreetingName(firstName: string): string | null {
  const trimmed = firstName.trim();
  if (trimmed.length < 2 || trimmed.length > 40) {
    return null;
  }

  if (!/^[A-Za-z][A-Za-z' -]*[A-Za-z]$/.test(trimmed)) {
    return null;
  }

  return trimmed;
}

export async function sendVerificationApprovedEmail(
  payload: VerificationApprovedPayload
): Promise<void> {
  const greetingName = getSafeGreetingName(payload.firstName) ?? 'Hey there';
  const email = getVerificationApprovedEmail({ greetingName });

  const result = await sendEmail({
    stream: 'founder',
    purpose: 'verification-decision',
    consent: 'existing-relationship',
    to: payload.to,
    subject: email.subject,
    text: email.text,
    html: email.html,
  });

  if (!result.success) {
    logger.warn('Verification approval email was not sent', {
      error: result.error,
      toDomain: payload.to.split('@')[1] ?? 'unknown',
    });
  }
}
