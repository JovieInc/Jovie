/**
 * Claim Invite Email Template
 *
 * Sent to creators when an admin invites them to claim their pre-built profile.
 */

import { APP_NAME } from '@/constants/app';
import { BASE_URL, getProfileUrl } from '@/constants/domains';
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
  emailLink,
  emailParagraph,
  emailTrackingPixel,
  renderEmailLayout,
} from '../layout';
import { resolveSafeFirstName } from './personalization';

export interface ClaimInviteTemplateData {
  /** Creator's display name or username */
  creatorName: string;
  /** Creator's username/handle */
  username: string;
  /** The claim token for the profile */
  claimToken: string;
  /** Optional profile avatar URL */
  avatarUrl?: string | null;
  /** Optional fit score for personalization */
  fitScore?: number | null;
  /** Recipient email address (used for unsubscribe link) */
  recipientEmail?: string;
  /** Invite ID for tracking (optional, enables tracking when provided) */
  inviteId?: string;
  /** Provider message ID for tracking attribution */
  providerMessageId?: string;
}

/**
 * Build the claim URL with token
 */
export function buildClaimUrl(username: string, claimToken: string): string {
  return `${BASE_URL}/claim/${encodeURIComponent(claimToken)}`;
}

/**
 * Build the preview URL (public profile)
 */
export function buildPreviewUrl(username: string): string {
  return getProfileUrl(username);
}

/**
 * Generate the email subject line
 */
export function getClaimInviteSubject(_data: ClaimInviteTemplateData): string {
  return `Your ${APP_NAME} profile is ready`;
}

/**
 * Generate plain text email body
 */
export function getClaimInviteText(data: ClaimInviteTemplateData): string {
  const { creatorName, username, claimToken, recipientEmail } = data;
  const claimUrl = buildClaimUrl(username, claimToken);
  const previewUrl = buildPreviewUrl(username);
  const greetingName = resolveSafeFirstName(creatorName, username);
  const unsubscribeUrl = recipientEmail
    ? buildClaimInviteUnsubscribeUrl(recipientEmail)
    : null;

  const unsubscribeSection = unsubscribeUrl
    ? `\n\nDon't want to receive these emails? Unsubscribe: ${unsubscribeUrl}`
    : '';

  const greeting = greetingName ? `${greetingName}!` : 'Ayyy!';

  return `${greeting}

We created a free ${APP_NAME} profile for you based on your public music presence.

${previewUrl}

Claim it here: ${claimUrl}

The claim link expires in 30 days.

The ${APP_NAME} team

---
You received this because we created a profile for you based on your public music presence.
If this wasn't you, you can ignore this email.${unsubscribeSection}${getEmailPostalFooterText()}`;
}

/**
 * Build tracking payload for this email
 */
function buildTrackingPayload(
  data: ClaimInviteTemplateData
): TrackingTokenPayload | null {
  if (!data.inviteId || !data.recipientEmail) {
    return null;
  }
  return {
    emailType: 'claim_invite',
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
 * Generate HTML email body
 */
export function getClaimInviteHtml(data: ClaimInviteTemplateData): string {
  const { creatorName, username, claimToken, avatarUrl, recipientEmail } = data;
  const claimUrl = buildClaimUrl(username, claimToken);
  const previewUrl = buildPreviewUrl(username);
  const greetingName = resolveSafeFirstName(creatorName, username);
  const unsubscribeUrl = recipientEmail
    ? buildClaimInviteUnsubscribeUrl(recipientEmail)
    : null;

  const trackingPayload = buildTrackingPayload(data);
  const trackedClaimUrl = wrapWithClickTracking(
    claimUrl,
    trackingPayload,
    'claim_cta'
  );
  const trackedPreviewUrl = wrapWithClickTracking(
    previewUrl,
    trackingPayload,
    'profile_preview'
  );
  const openTrackingPixel = trackingPayload
    ? buildOpenTrackingUrl(trackingPayload)
    : null;

  const footerHtml = [
    emailFooterLine('This link expires in 30 days.'),
    emailFooterLine(
      "You received this because we created a profile for you based on your public music presence.<br>If this wasn't you, you can ignore this email."
    ),
  ];
  if (unsubscribeUrl) {
    footerHtml.push(
      emailFooterLink(unsubscribeUrl, 'Unsubscribe from these emails')
    );
  }

  return renderEmailLayout({
    title: `Claim your ${APP_NAME} profile`,
    bodyHtml: [
      avatarUrl ? emailAvatar(avatarUrl, creatorName) : '',
      emailHeading(greetingName ? `${greetingName}!` : 'Ayyy!'),
      emailParagraph(
        `We created a free ${APP_NAME} profile for you based on your public music presence.`
      ),
      emailParagraph(
        `Your profile URL: ${emailLink(trackedPreviewUrl, `${BASE_URL}/${username}`)}`,
        { tone: 'secondary' }
      ),
      emailButton(trackedClaimUrl, 'Claim Your Profile'),
      emailParagraph(`The ${APP_NAME} team`, { tone: 'secondary' }),
    ].join(''),
    footerHtml,
    postalAddress: true,
    trailingHtml: openTrackingPixel
      ? emailTrackingPixel(openTrackingPixel)
      : undefined,
  });
}

/**
 * Get complete email content for a claim invite
 */
export function getClaimInviteEmail(data: ClaimInviteTemplateData) {
  return {
    subject: getClaimInviteSubject(data),
    text: getClaimInviteText(data),
    html: getClaimInviteHtml(data),
  };
}
