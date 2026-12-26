/**
 * Release Day Notification Email Template
 *
 * Sent to fans when an artist's release is now available.
 */

import { BASE_URL } from '@/constants/domains';
import { PROVIDER_CONFIG } from '@/lib/discography/config';
import type { ProviderKey } from '@/lib/discography/types';
import {
  emailButton,
  emailCover,
  emailFooterLine,
  emailFooterLink,
  emailHeading,
  emailLink,
  emailParagraph,
  renderEmailLayout,
} from '../layout';
import { getEmailPostalFooterText } from '../legal-footer';
import { escapeHtml } from '../utils';

export interface ReleaseDayNotificationData {
  unsubscribeUrl?: string;
  /** Artist's display name */
  artistName: string;
  /** Release title */
  releaseTitle: string;
  /** Release artwork URL */
  artworkUrl: string | null;
  /** Artist's username/handle */
  username: string;
  /** Release slug */
  slug: string;
  /** Streaming links for the release */
  streamingLinks: Array<{ providerId: string; url: string }>;
  /** Subscriber's name for personalized greeting */
  subscriberName?: string | null;
  /** Optional campaign context for campaign-aware fan notifications (JOV-2211) */
  campaignId?: string | null;
  campaignName?: string | null;
}

/**
 * Build the release page URL with encoded path segments
 */
function buildReleaseUrl(username: string, slug: string): string {
  return `${BASE_URL}/${encodeURIComponent(username)}/${encodeURIComponent(slug)}`;
}

/**
 * Build the manage notifications URL with encoded path segments
 */
function buildManageNotificationsUrl(username: string): string {
  return `${BASE_URL}/${encodeURIComponent(username)}`;
}

/**
 * Get provider label from config
 */
function getProviderLabel(providerId: string): string {
  const config = PROVIDER_CONFIG[providerId as ProviderKey];
  return config?.label ?? providerId;
}

/**
 * Generate the email subject line
 */
export function getReleaseDayNotificationSubject(
  data: ReleaseDayNotificationData
): string {
  if (data.campaignName) {
    return `${data.artistName}: ${data.campaignName}`;
  }
  return `${data.artistName} just launched new music`;
}

/**
 * Generate plain text email body
 */
export function getReleaseDayNotificationText(
  data: ReleaseDayNotificationData
): string {
  const {
    artistName,
    releaseTitle,
    username,
    slug,
    streamingLinks,
    subscriberName,
  } = data;
  const releaseUrl = buildReleaseUrl(username, slug);
  const safeName = subscriberName?.replaceAll(/[\r\n\t]/g, '').trim();
  const greeting = safeName ? `Hey ${safeName}, ` : '';

  const linksList = streamingLinks
    .slice(0, 4)
    .map(link => `- ${getProviderLabel(link.providerId)}: ${link.url}`)
    .join('\n');

  const campaignLine = data.campaignName
    ? `Part of: ${data.campaignName}\n\n`
    : '';
  return `${greeting}${artistName} just launched new music

"${releaseTitle}" is out now.
${campaignLine}Listen here:
${linksList}

Or view all platforms: ${releaseUrl}

---
You're getting this because you asked to be notified.
To unsubscribe, visit: ${data.unsubscribeUrl ?? buildManageNotificationsUrl(username)}${getEmailPostalFooterText()}`;
}

/**
 * Generate HTML email body
 */
export function getReleaseDayNotificationHtml(
  data: ReleaseDayNotificationData
): string {
  const {
    artistName,
    releaseTitle,
    artworkUrl,
    username,
    slug,
    streamingLinks,
    subscriberName,
  } = data;
  const releaseUrl = buildReleaseUrl(username, slug);
  const safeReleaseTitle = escapeHtml(releaseTitle);
  const safeSubscriberName = subscriberName ? escapeHtml(subscriberName) : null;
  const serviceLinks = streamingLinks
    .slice(0, 4)
    .map(link => emailLink(link.url, getProviderLabel(link.providerId)))
    .join(' &middot; ');

  return renderEmailLayout({
    title: `${artistName} just launched new music`,
    sender: { kind: 'artist', name: artistName },
    bodyHtml: [
      artworkUrl ? emailCover(artworkUrl, releaseTitle) : '',
      safeSubscriberName
        ? emailParagraph(`Hey ${safeSubscriberName},`, { tone: 'secondary' })
        : '',
      emailHeading(`${artistName} just launched new music`),
      emailParagraph(`"<strong>${safeReleaseTitle}</strong>" is out now.`),
      emailButton(releaseUrl, 'View all platforms'),
      serviceLinks
        ? emailParagraph(`Listen here: ${serviceLinks}`, { tone: 'secondary' })
        : '',
    ].join(''),
    footerHtml: [
      emailFooterLine("You're getting this because you asked to be notified."),
      emailFooterLink(
        data.unsubscribeUrl ?? buildManageNotificationsUrl(username),
        data.unsubscribeUrl ? 'Unsubscribe' : 'Manage notifications'
      ),
    ],
    postalAddress: true,
  });
}

/**
 * Build List-Unsubscribe headers for release day notification emails.
 * Includes RFC 8058 one-click unsubscribe (required by Gmail/Yahoo for bulk senders).
 *
 * When subscriberId is provided, generates a signed one-click URL.
 * Falls back to profile manage-notifications URL when subscriber info is unavailable.
 */
export function getReleaseDayUnsubscribeHeaders(
  username: string,
  subscriberId?: string,
  email?: string
): Record<string, string> {
  const manageUrl = buildManageNotificationsUrl(username);

  if (subscriberId && email) {
    const {
      buildOneClickUnsubscribeUrl,
    } = require('@/lib/email/one-click-unsubscribe-token');
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://jov.ie';
    const oneClickUrl = buildOneClickUnsubscribeUrl(
      baseUrl,
      subscriberId,
      email
    );

    if (oneClickUrl) {
      return {
        'List-Unsubscribe': `<${oneClickUrl}>, <${manageUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      };
    }
  }

  return {
    'List-Unsubscribe': `<${manageUrl}>`,
  };
}

/**
 * Get complete email content for a release day notification
 */
export function getReleaseDayNotificationEmail(
  data: ReleaseDayNotificationData
) {
  return {
    subject: getReleaseDayNotificationSubject(data),
    text: getReleaseDayNotificationText(data),
    html: getReleaseDayNotificationHtml(data),
    headers: getReleaseDayUnsubscribeHeaders(data.username),
  };
}

/**
 * Build a preview for campaign-aware fan notification (draft -> preview step in JOV-2211).
 * Renders the template with campaign + fan context for the demo scheduling flow.
 */
export function buildFanNotificationPreview(data: ReleaseDayNotificationData): {
  subject: string;
  text: string;
  html: string;
} {
  return {
    subject: getReleaseDayNotificationSubject(data),
    text: getReleaseDayNotificationText(data),
    html: getReleaseDayNotificationHtml(data),
  };
}
