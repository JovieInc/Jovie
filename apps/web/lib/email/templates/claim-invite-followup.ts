/**
 * Claim Invite Follow-up Email Templates
 *
 * Follow-up emails for the claim invite drip campaign.
 * - Follow-up 1: Sent 3 days after initial invite (if not opened)
 * - Follow-up 2: Sent 7 days after initial invite
 * - Follow-up 3: Sent 14 days after initial invite (final reminder)
 */

import { APP_NAME } from '@/constants/app';
import { BASE_URL } from '@/constants/domains';
import { getEmailPostalFooterText } from '@/lib/email/legal-footer';
import {
  buildClickTrackingUrl,
  buildOpenTrackingUrl,
  type TrackingTokenPayload,
} from '@/lib/email/tracking';
import { buildClaimInviteUnsubscribeUrl } from '@/lib/email/unsubscribe-token';
import {
  emailAvatar,
  emailButton,
  emailFooterLine,
  emailFooterLink,
  emailHeading,
  emailParagraph,
  emailTrackingPixel,
  renderEmailLayout,
} from '../layout';
import { resolveSafeFirstName } from './personalization';

export interface FollowUpTemplateData {
  /** Creator's display name or username */
  creatorName: string;
  /** Creator's username/handle */
  username: string;
  /** The claim token for the profile */
  claimToken: string;
  /** Optional profile avatar URL */
  avatarUrl?: string | null;
  /** Recipient email address (used for unsubscribe link) */
  recipientEmail?: string;
  /** Invite ID for tracking */
  inviteId?: string;
  /** Provider message ID for tracking attribution */
  providerMessageId?: string;
  /** Follow-up number (1, 2, or 3) */
  followUpNumber: 1 | 2 | 3;
}

/**
 * Build the claim URL with token
 */
function buildClaimUrl(username: string, claimToken: string): string {
  return `${BASE_URL}/claim/${encodeURIComponent(claimToken)}`;
}

/**
 * Build tracking payload for this email
 */
function buildTrackingPayload(
  data: FollowUpTemplateData
): TrackingTokenPayload | null {
  if (!data.inviteId || !data.recipientEmail) {
    return null;
  }
  const emailType = `follow_up_${data.followUpNumber}` as
    | 'follow_up_1'
    | 'follow_up_2'
    | 'follow_up_3';
  return {
    emailType,
    referenceId: data.inviteId,
    email: data.recipientEmail,
    messageId: data.providerMessageId,
  };
}

/**
 * Wrap a URL with click tracking if tracking is enabled
 */
function wrapWithClickTracking(
  url: string,
  trackingPayload: TrackingTokenPayload | null,
  linkId?: string
): string {
  if (!trackingPayload) {
    return url;
  }
  return buildClickTrackingUrl(trackingPayload, url, linkId) ?? url;
}

/**
 * Get subject line based on follow-up number
 */
export function getFollowUpSubject(data: FollowUpTemplateData): string {
  switch (data.followUpNumber) {
    case 1:
      return `A reminder to claim your ${APP_NAME} profile`;
    case 2:
      return `Your ${APP_NAME} profile is still available`;
    case 3:
      return `Final reminder to claim your ${APP_NAME} profile`;
  }
}

/**
 * Get text content based on follow-up number
 */
export function getFollowUpText(data: FollowUpTemplateData): string {
  const { creatorName, username, claimToken, recipientEmail, followUpNumber } =
    data;
  const claimUrl = buildClaimUrl(username, claimToken);
  const greetingName = resolveSafeFirstName(creatorName, username);
  const salutation = greetingName ? `Hey ${greetingName},` : 'Hey,';
  const unsubscribeUrl = recipientEmail
    ? buildClaimInviteUnsubscribeUrl(recipientEmail)
    : null;

  const unsubscribeSection = unsubscribeUrl
    ? `\n\nDon't want to receive these emails? Unsubscribe: ${unsubscribeUrl}`
    : '';

  const messages = {
    1: `${salutation}

You can still claim the free ${APP_NAME} profile we created for you.

Claim it here: ${claimUrl}

If you try it, reply to let us know what you think.

The ${APP_NAME} team${unsubscribeSection}${getEmailPostalFooterText()}`,

    2: `${salutation}

Your ${APP_NAME} profile is still available to claim.

Claim it here: ${claimUrl}

If you decide to pass, you're welcome to reply with feedback.

The ${APP_NAME} team${unsubscribeSection}${getEmailPostalFooterText()}`,

    3: `${salutation}

This is the final reminder to claim your ${APP_NAME} profile.

Claim it here: ${claimUrl}

If you need help claiming your profile, reply to this email.

The ${APP_NAME} team${unsubscribeSection}${getEmailPostalFooterText()}`,
  };

  return messages[followUpNumber];
}

/**
 * Get HTML content based on follow-up number
 */
export function getFollowUpHtml(data: FollowUpTemplateData): string {
  const {
    creatorName,
    username,
    claimToken,
    avatarUrl,
    recipientEmail,
    followUpNumber,
  } = data;
  const claimUrl = buildClaimUrl(username, claimToken);
  const unsubscribeUrl = recipientEmail
    ? buildClaimInviteUnsubscribeUrl(recipientEmail)
    : null;

  const trackingPayload = buildTrackingPayload(data);
  const trackedClaimUrl = wrapWithClickTracking(
    claimUrl,
    trackingPayload,
    'claim_cta'
  );
  const openTrackingPixel = trackingPayload
    ? buildOpenTrackingUrl(trackingPayload)
    : null;

  const greetingName = resolveSafeFirstName(creatorName, username);
  const content = FOLLOW_UP_HTML_CONTENT[followUpNumber];

  const footerHtml = [
    emailFooterLine(
      'You received this because we created a profile for you based on your public music presence.'
    ),
  ];
  if (unsubscribeUrl) {
    footerHtml.push(
      emailFooterLink(unsubscribeUrl, 'Unsubscribe from these emails')
    );
  }

  return renderEmailLayout({
    title: getFollowUpSubject(data),
    bodyHtml: [
      avatarUrl ? emailAvatar(avatarUrl, creatorName) : '',
      emailHeading(greetingName ? `Hey ${greetingName},` : 'Hey,'),
      emailParagraph(content.lead),
      emailButton(trackedClaimUrl, 'Claim Your Profile'),
      emailParagraph(content.note, { tone: 'secondary' }),
      emailParagraph(`The ${APP_NAME} team`, { tone: 'secondary' }),
    ].join(''),
    footerHtml,
    postalAddress: true,
    trailingHtml: openTrackingPixel
      ? emailTrackingPixel(openTrackingPixel)
      : undefined,
  });
}

const FOLLOW_UP_HTML_CONTENT: Record<
  1 | 2 | 3,
  { lead: string; note: string }
> = {
  1: {
    lead: `You can still claim the free ${APP_NAME} profile we created for you.`,
    note: 'If you try it, reply to let us know what you think.',
  },
  2: {
    lead: `Your ${APP_NAME} profile is still available to claim.`,
    note: "If you decide to pass, you're welcome to reply with feedback.",
  },
  3: {
    lead: `This is the final reminder to claim your ${APP_NAME} profile.`,
    note: 'If you need help claiming your profile, reply to this email.',
  },
};

/**
 * Get complete follow-up email content
 */
export function getFollowUpEmail(data: FollowUpTemplateData) {
  return {
    subject: getFollowUpSubject(data),
    text: getFollowUpText(data),
    html: getFollowUpHtml(data),
  };
}
