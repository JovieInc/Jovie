/**
 * DSP Bio Update Request Email Template
 *
 * Sent to DSP artist support teams on behalf of an artist to request
 * an artist bio update. Professional format designed to maximize
 * acceptance by DSP support teams.
 */

import { APP_NAME } from '@/constants/app';
import { BASE_URL } from '@/constants/domains';
import {
  emailDetails,
  emailFooterLine,
  emailLink,
  emailParagraph,
  emailPreformatted,
  emailSubheading,
  renderEmailLayout,
} from '../layout';
import { escapeHtml } from '../utils';

export interface DspBioUpdateTemplateData {
  /** Artist's display name */
  artistName: string;
  /** Artist's Jovie username */
  username: string;
  /** The DSP's display name (e.g., "Spotify", "Apple Music") */
  dspDisplayName: string;
  /** The artist's external ID on this DSP (if known) */
  externalArtistId?: string | null;
  /** The artist's profile URL on this DSP (if known) */
  externalArtistUrl?: string | null;
  /** The new bio text to set */
  bioText: string;
  /** The artist's Spotify ID (for cross-reference) */
  spotifyId?: string | null;
  /** The artist's Spotify URL (for cross-reference) */
  spotifyUrl?: string | null;
  /** Reply-to email for the artist (their contact email) */
  artistContactEmail?: string | null;
}

/**
 * Generate the email subject line
 */
export function getDspBioUpdateSubject(data: DspBioUpdateTemplateData): string {
  return `Artist bio update request: ${data.artistName}`;
}

/**
 * Generate plain text email body
 */
export function getDspBioUpdateText(data: DspBioUpdateTemplateData): string {
  const {
    artistName,
    username,
    dspDisplayName,
    externalArtistId,
    externalArtistUrl,
    bioText,
    spotifyId,
    spotifyUrl,
  } = data;

  const profileUrl = `${BASE_URL}/${encodeURIComponent(username)}`;

  const identifierLines: string[] = [];
  if (externalArtistUrl) {
    identifierLines.push(`${dspDisplayName} Profile: ${externalArtistUrl}`);
  }
  if (externalArtistId) {
    identifierLines.push(`${dspDisplayName} Artist ID: ${externalArtistId}`);
  }
  if (spotifyUrl) {
    identifierLines.push(`Spotify Profile: ${spotifyUrl}`);
  } else if (spotifyId) {
    identifierLines.push(`Spotify Artist ID: ${spotifyId}`);
  }
  identifierLines.push(`${APP_NAME} Profile: ${profileUrl}`);

  return `Hello ${dspDisplayName} Artist Support,

I am writing on behalf of ${artistName} to request an update to their artist biography on ${dspDisplayName}.

ARTIST IDENTIFICATION
${identifierLines.join('\n')}

UPDATED BIOGRAPHY
${bioText}

---

Please update the artist biography with the text above at your earliest convenience. If you need any additional verification or information, please reply to this email.

Thank you for your support.

Best regards,
${APP_NAME} Artist Services
${BASE_URL}

---
This is an authorized request sent via ${APP_NAME} on behalf of the artist.
If you have questions about this service, visit ${BASE_URL} or reply to this email.`;
}

/**
 * Generate HTML email body
 */
export function getDspBioUpdateHtml(data: DspBioUpdateTemplateData): string {
  const {
    artistName,
    username,
    dspDisplayName,
    externalArtistId,
    externalArtistUrl,
    bioText,
    spotifyId,
    spotifyUrl,
  } = data;

  const profileUrl = `${BASE_URL}/${encodeURIComponent(username)}`;

  const safeArtistName = escapeHtml(artistName);
  const safeDspName = escapeHtml(dspDisplayName);

  const identifierRows: Array<{ label: string; valueHtml: string }> = [];
  if (externalArtistUrl) {
    identifierRows.push({
      label: `${dspDisplayName} Profile`,
      valueHtml: emailLink(externalArtistUrl, externalArtistUrl),
    });
  }
  if (externalArtistId) {
    identifierRows.push({
      label: `${dspDisplayName} Artist ID`,
      valueHtml: escapeHtml(externalArtistId),
    });
  }
  if (spotifyUrl) {
    identifierRows.push({
      label: 'Spotify Profile',
      valueHtml: emailLink(spotifyUrl, spotifyUrl),
    });
  } else if (spotifyId) {
    identifierRows.push({
      label: 'Spotify Artist ID',
      valueHtml: escapeHtml(spotifyId),
    });
  }
  identifierRows.push({
    label: `${APP_NAME} Profile`,
    valueHtml: emailLink(profileUrl, `${BASE_URL}/${username}`),
  });

  return renderEmailLayout({
    title: `Artist Bio Update Request – ${artistName}`,
    heading: 'Artist bio update request',
    bodyHtml: [
      emailParagraph(`On behalf of <strong>${safeArtistName}</strong>`, {
        tone: 'secondary',
      }),
      emailParagraph(`Hello ${safeDspName} Artist Support,`),
      emailParagraph(
        `I am writing on behalf of <strong>${safeArtistName}</strong> to request an update to their artist biography on ${safeDspName}.`
      ),
      emailSubheading('Artist identification'),
      emailDetails(identifierRows),
      emailSubheading('Updated biography'),
      emailPreformatted(bioText),
      emailParagraph(
        'Please update the artist biography with the text above at your earliest convenience. If you need any additional verification or information, please reply to this email.'
      ),
      emailParagraph(
        `Best regards,<br><strong>${APP_NAME} Artist Services</strong>`
      ),
    ].join(''),
    footerHtml: [
      emailFooterLine(
        `This is an authorized request sent via ${emailLink(BASE_URL, APP_NAME)} on behalf of the artist.`
      ),
    ],
  });
}

/**
 * Get complete email content for a DSP bio update request
 */
export function getDspBioUpdateEmail(data: DspBioUpdateTemplateData) {
  return {
    subject: getDspBioUpdateSubject(data),
    text: getDspBioUpdateText(data),
    html: getDspBioUpdateHtml(data),
  };
}
