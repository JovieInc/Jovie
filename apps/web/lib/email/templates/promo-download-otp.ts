/**
 * Promo Download OTP Email Template
 *
 * Sent when a DJ enters their email to download promo tracks.
 * Contains a 6-digit OTP code for verification.
 */

import { EMAIL_OTP_TTL_MINUTES } from '@/lib/notifications/email-otp';
import {
  emailCode,
  emailFooterLine,
  emailParagraph,
  renderEmailLayout,
} from '../layout';
import { escapeHtml } from '../utils';

export interface PromoDownloadOtpTemplateData {
  /** Release/track title */
  title: string;
  /** Artist display name */
  artistName: string;
  /** 6-digit OTP code */
  otpCode: string;
  /** Release artwork URL (optional) */
  artworkUrl?: string | null;
}

export function getPromoDownloadOtpSubject(
  data: PromoDownloadOtpTemplateData
): string {
  return `Your code to download "${data.title}" from ${data.artistName}`;
}

export function getPromoDownloadOtpText(
  data: PromoDownloadOtpTemplateData
): string {
  return `Your verification code: ${data.otpCode}

Use this code to download "${data.title}" from ${data.artistName}.
This code expires in ${EMAIL_OTP_TTL_MINUTES} minutes.

If you didn't request this, you can ignore this email.`;
}

export function getPromoDownloadOtpHtml(
  data: PromoDownloadOtpTemplateData
): string {
  const safeTitle = escapeHtml(data.title);
  const safeArtist = escapeHtml(data.artistName);

  return renderEmailLayout({
    title: getPromoDownloadOtpSubject(data),
    sender: {
      kind: 'artist',
      name: data.artistName,
      imageUrl: data.artworkUrl,
      imageShape: 'square',
    },
    bodyHtml: [
      emailParagraph(
        `Your code to download <strong>${safeTitle}</strong> from <strong>${safeArtist}</strong>`
      ),
      emailCode(data.otpCode),
    ].join(''),
    footerHtml: [
      emailFooterLine(
        `This code expires in ${EMAIL_OTP_TTL_MINUTES} minutes. If you didn\'t request this, you can ignore this email.`
      ),
    ],
  });
}
