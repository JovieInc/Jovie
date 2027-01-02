/**
 * Fan subscription emails, sent from the artist when a fan turns on
 * notifications on an artist page.
 */

import { CONFIRM_HOURS } from '../fan-confirmation-policy';
import {
  emailButton,
  emailFooterLine,
  emailParagraph,
  renderEmailLayout,
} from '../layout';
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
  const subject = `Jovie Alerts are on for ${artistName}`;

  return {
    subject,
    text: `Thanks for turning on Jovie Alerts. You’re on ${artistName}’s list.\n\nManage your notification settings anytime: ${profileUrl}/notifications`,
    html: renderEmailLayout({
      title: subject,
      sender: { kind: 'artist', name: artistName },
      bodyHtml: [
        emailParagraph(
          `Thanks for turning on Jovie Alerts for <strong>${safeArtistName}</strong>.`
        ),
        emailButton(`${profileUrl}/notifications`, 'Manage alerts'),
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
  const subject = `Turn on Jovie Alerts for ${artistName}`;

  return {
    subject,
    text: `Open the page and tap Turn On Alerts for ${artistName}.\n\n${confirmUrl}\n\nThis link expires in ${CONFIRM_HOURS} hours.`,
    html: renderEmailLayout({
      title: subject,
      sender: { kind: 'artist', name: artistName },
      bodyHtml: [
        emailParagraph(
          `Open the page and tap Turn On Alerts for <strong>${escapeHtml(artistName)}</strong>.`
        ),
        emailButton(confirmUrl, 'Open Artist Page'),
      ].join(''),
      footerHtml: [
        emailFooterLine(
          `This link expires in ${CONFIRM_HOURS} hours. If this wasn't you, you can ignore this email.`
        ),
      ],
    }),
  };
}
