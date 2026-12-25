/**
 * Fan subscription emails, sent from the artist when a fan turns on
 * notifications on an artist page.
 */

import {
  emailButton,
  emailFooterLine,
  emailParagraph,
  renderEmailLayout,
} from '../layout';
import { CONFIRM_HOURS } from '../subscribe-confirm-token';
import { escapeHtml } from '../utils';

export interface FanSubscriptionConfirmedTemplateData {
  artistName: string;
  /** Artist profile URL, without a trailing slash */
  profileUrl: string;
}

export function getFanSubscriptionConfirmedEmail(
  data: FanSubscriptionConfirmedTemplateData
) {
  const { artistName, profileUrl } = data;
  const safeArtistName = escapeHtml(artistName);
  const subject = `Notifications on for ${artistName} on Jovie`;

  return {
    subject,
    text: `Thanks for turning on notifications. You’re on ${artistName}’s list.\n\nManage your notification settings anytime: ${profileUrl}/notifications`,
    html: renderEmailLayout({
      title: subject,
      sender: { kind: 'artist', name: artistName },
      bodyHtml: [
        emailParagraph(
          `Thanks for turning on notifications for <strong>${safeArtistName}</strong>.`
        ),
        emailButton(`${profileUrl}/notifications`, 'Manage notifications'),
      ].join(''),
      footerHtml: [
        emailFooterLine(
          "If you didn't request this, you can ignore this email or unsubscribe from the artist page."
        ),
      ],
    }),
  };
}

export interface FanSubscriptionVerifyTemplateData {
  artistName: string;
  confirmUrl: string;
}

export function getFanSubscriptionVerifyEmail(
  data: FanSubscriptionVerifyTemplateData
) {
  const { artistName, confirmUrl } = data;
  const subject = `Confirm email updates from ${artistName}`;

  return {
    subject,
    text: `Open ${artistName}’s page and tap Confirm to get email updates.\n\n${confirmUrl}\n\nThis link expires in ${CONFIRM_HOURS} hours.`,
    html: renderEmailLayout({
      title: subject,
      sender: { kind: 'artist', name: artistName },
      bodyHtml: [
        emailParagraph(
          `Open <strong>${escapeHtml(artistName)}</strong>’s page and tap Confirm to get email updates.`
        ),
        emailButton(confirmUrl, 'Confirm Email'),
      ].join(''),
      footerHtml: [
        emailFooterLine(
          `This link expires in ${CONFIRM_HOURS} hours. If this wasn't you, you can ignore this email.`
        ),
      ],
    }),
  };
}
