/**
 * Fan subscription emails, sent from the artist when a fan turns on
 * notifications on an artist page.
 */

import { EMAIL_OTP_TTL_MINUTES } from '@/lib/notifications/email-otp';
import {
  emailButton,
  emailCode,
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
  const subject = `Notifications on for ${artistName} on Jovie`;

  return {
    subject,
    text: `Thanks for turning on notifications. We'll email you when ${artistName} releases new music.\n\nManage your notification settings anytime: ${profileUrl}/notifications`,
    html: renderEmailLayout({
      title: subject,
      sender: { kind: 'artist', name: artistName },
      bodyHtml: [
        emailParagraph(
          `Thanks for turning on notifications for <strong>${safeArtistName}</strong>.`
        ),
        emailParagraph(
          `We'll email you when ${safeArtistName} releases new music or updates their profile.`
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
  otpCode: string;
}

export function getFanSubscriptionVerifyEmail(
  data: FanSubscriptionVerifyTemplateData
) {
  const { artistName, otpCode } = data;
  const subject = `Your verification code for ${artistName}`;

  return {
    subject,
    text: `Use this code to confirm notifications for ${artistName}: ${otpCode}. This code expires in ${EMAIL_OTP_TTL_MINUTES} minutes.`,
    html: renderEmailLayout({
      title: subject,
      sender: { kind: 'artist', name: artistName },
      bodyHtml: [
        emailParagraph(
          `Use this code to confirm notifications for <strong>${escapeHtml(artistName)}</strong>.`
        ),
        emailCode(otpCode),
      ].join(''),
      footerHtml: [
        emailFooterLine(
          `This code expires in ${EMAIL_OTP_TTL_MINUTES} minutes. If this wasn't you, you can ignore this email.`
        ),
      ],
    }),
  };
}
