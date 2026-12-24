/**
 * Tip Thank-You Email Template
 *
 * Sent to fans after they tip a creator, thanking them and sharing
 * the creator's music and social links.
 */

import { APP_NAME, LEGAL } from '@/constants/app';
import { BASE_URL, getProfileUrl } from '@/constants/domains';
import { buildOptInUrl } from '@/lib/email/opt-in-token';
import { formatAmount } from '@/lib/utils/format-number';
import {
  emailButton,
  emailFooterLine,
  emailFooterLink,
  emailLink,
  emailParagraph,
  renderEmailLayout,
} from '../layout';
import { escapeHtml } from '../utils';

export interface TipThankYouTemplateData {
  /** Fan's name (if known) */
  fanName?: string | null;
  /** Creator's display name */
  artistName: string;
  /** Creator's username/handle */
  profileHandle: string;
  /** Creator's avatar URL */
  artistPhoto?: string | null;
  /** Tip amount in cents */
  amountCents: number;
  /** Music streaming links */
  musicLinks?: {
    spotify?: string | null;
    appleMusic?: string | null;
    youtube?: string | null;
  };
  /** Social links (platform name -> URL) */
  socialLinks?: Array<{ platform: string; url: string }>;
  /** Unsubscribe token for the footer */
  unsubscribeToken?: string | null;
  /** Profile ID for opt-in CTA */
  profileId: string;
  /** Recipient email for signed opt-in URL */
  recipientEmail: string;
}

/**
 * Generate the email subject line
 */
export function getTipThankYouSubject(data: TipThankYouTemplateData): string {
  return `Thanks for supporting ${data.artistName}!`;
}

/**
 * Generate plain text email body
 */
export function getTipThankYouText(data: TipThankYouTemplateData): string {
  const { fanName, artistName, profileHandle, amountCents, musicLinks } = data;
  const greeting = fanName ? `Hey ${fanName},` : 'Hey there,';
  const profileUrl = getProfileUrl(profileHandle);
  const amount = formatAmount(amountCents);

  const musicSection = [];
  if (musicLinks?.spotify) musicSection.push(`Spotify: ${musicLinks.spotify}`);
  if (musicLinks?.appleMusic)
    musicSection.push(`Apple Music: ${musicLinks.appleMusic}`);
  if (musicLinks?.youtube) musicSection.push(`YouTube: ${musicLinks.youtube}`);

  const unsubscribeUrl = data.unsubscribeToken
    ? `${BASE_URL}/api/audience/unsubscribe?token=${encodeURIComponent(data.unsubscribeToken)}`
    : null;

  const optInUrl = buildOptInUrl(data.recipientEmail, data.profileId);

  return `${greeting}

Your ${amount} support means the world to ${artistName}. Thank you!

Check out more from ${artistName}: ${profileUrl}

${musicSection.length > 0 ? `Listen to ${artistName}:\n${musicSection.join('\n')}\n` : ''}
${optInUrl ? `Want to hear about upcoming shows and new releases? Stay updated: ${optInUrl}\n` : ''}- The ${APP_NAME} Team

---
${unsubscribeUrl ? `Unsubscribe: ${unsubscribeUrl}` : ''}
Privacy Policy: ${BASE_URL}${LEGAL.privacyPath}`;
}

/**
 * Generate HTML email body
 */
export function getTipThankYouHtml(data: TipThankYouTemplateData): string {
  const {
    fanName,
    artistName,
    profileHandle,
    artistPhoto,
    amountCents,
    musicLinks,
    socialLinks,
    profileId,
  } = data;

  const safeArtistName = escapeHtml(artistName);
  const safeFanName = fanName ? escapeHtml(fanName) : null;
  const amount = formatAmount(amountCents);
  const profileUrl = getProfileUrl(profileHandle);

  const greeting = safeFanName ? `Hey ${safeFanName},` : 'Hey there,';

  const musicLinkHtml: string[] = [];
  if (musicLinks?.spotify)
    musicLinkHtml.push(emailLink(musicLinks.spotify, 'Spotify'));
  if (musicLinks?.appleMusic)
    musicLinkHtml.push(emailLink(musicLinks.appleMusic, 'Apple Music'));
  if (musicLinks?.youtube)
    musicLinkHtml.push(emailLink(musicLinks.youtube, 'YouTube'));

  const musicSection =
    musicLinkHtml.length > 0
      ? emailParagraph(
          `Listen to ${safeArtistName}: ${musicLinkHtml.join(' &middot; ')}`,
          { tone: 'secondary' }
        )
      : '';

  const socialSection =
    socialLinks && socialLinks.length > 0
      ? emailParagraph(
          socialLinks
            .map(link => emailLink(link.url, link.platform))
            .join(' &middot; '),
          { tone: 'secondary', size: 'small' }
        )
      : '';

  const unsubscribeUrl = data.unsubscribeToken
    ? `${BASE_URL}/api/audience/unsubscribe?token=${encodeURIComponent(data.unsubscribeToken)}`
    : null;

  // Opt-in CTA URL (HMAC-signed to prevent URL forgery)
  const optInUrl = buildOptInUrl(data.recipientEmail, profileId);

  const footerHtml: string[] = [];
  if (optInUrl) {
    footerHtml.push(
      emailFooterLine(
        `Want to hear about upcoming shows and new releases? ${emailLink(optInUrl, 'Stay Updated')}`
      )
    );
  }
  if (unsubscribeUrl) {
    footerHtml.push(emailFooterLink(unsubscribeUrl, 'Unsubscribe'));
  }
  footerHtml.push(
    emailFooterLink(`${BASE_URL}${LEGAL.privacyPath}`, 'Privacy Policy')
  );

  return renderEmailLayout({
    title: `Thanks for supporting ${artistName}!`,
    sender: { kind: 'artist', name: artistName, imageUrl: artistPhoto },
    heading: `Thanks for supporting ${artistName}!`,
    bodyHtml: [
      emailParagraph(greeting),
      emailParagraph(
        `Your ${amount} support means the world to ${safeArtistName}. Thank you for your generous support.`
      ),
      emailButton(profileUrl, `See More from ${artistName}`),
      musicSection,
      socialSection,
    ].join(''),
    footerHtml,
  });
}

/**
 * Get complete email content for a tip thank-you
 */
export function getTipThankYouEmail(data: TipThankYouTemplateData) {
  return {
    subject: getTipThankYouSubject(data),
    text: getTipThankYouText(data),
    html: getTipThankYouHtml(data),
  };
}
