/**
 * Release Day Notification Email Template
 *
 * Sent to fans when an artist's release is now available.
 */

import { APP_NAME } from '@/constants/app';
import { BASE_URL } from '@/constants/domains';
import { PROVIDER_CONFIG } from '@/lib/discography/config';
import type { ProviderKey } from '@/lib/discography/types';
import {
  getEmailPostalFooterHtml,
  getEmailPostalFooterText,
} from '../legal-footer';
import { escapeHtml } from '../utils';

export interface ReleaseDayNotificationData {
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
To unsubscribe, visit: ${buildManageNotificationsUrl(username)}${getEmailPostalFooterText()}`;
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

  // Escape user-provided values to prevent XSS
  const safeArtistName = escapeHtml(artistName);
  const safeReleaseTitle = escapeHtml(releaseTitle);
  const safeSubscriberName = subscriberName ? escapeHtml(subscriberName) : null;
  const safeArtworkUrl = artworkUrl ? escapeHtml(artworkUrl) : null;

  // Build streaming link buttons
  const streamingButtons = streamingLinks
    .slice(0, 4)
    .map(link => {
      const label = getProviderLabel(link.providerId);
      const config = PROVIDER_CONFIG[link.providerId as ProviderKey];
      const accent = config?.accent ?? '#000000';

      return `
        <a href="${escapeHtml(link.url)}" target="_blank" style="display: inline-block; margin: 4px; padding: 10px 20px; background-color: ${accent}; color: #fff; text-decoration: none; border-radius: 6px; font-weight: 500; font-size: 14px;">
          ${escapeHtml(label)}
        </a>
      `;
    })
    .join('');

  const artworkSection = safeArtworkUrl
    ? `
      <div style="text-align: center; margin-bottom: 24px;">
        <img src="${safeArtworkUrl}" alt="${safeReleaseTitle}" style="width: 200px; height: 200px; border-radius: 12px; object-fit: cover; box-shadow: 0 4px 12px rgba(0,0,0,0.15);" />
      </div>
    `
    : '';

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeArtistName} just launched new music</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f5f5f5;">
  <table role="presentation" style="width: 100%; border-collapse: collapse;">
    <tr>
      <td style="padding: 40px 20px;">
        <table role="presentation" style="max-width: 500px; margin: 0 auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.08);">
          <!-- Header -->
          <tr>
            <td style="padding: 32px 32px 16px; text-align: center;">
              <span style="font-size: 12px; font-weight: 600; color: #666; text-transform: uppercase; letter-spacing: 1px;">${APP_NAME}</span>
            </td>
          </tr>

          <!-- Artwork -->
          <tr>
            <td style="padding: 0 32px;">
              ${artworkSection}
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding: 16px 32px 24px;">
              ${safeSubscriberName ? `<p style="margin: 0 0 4px; font-size: 15px; color: #666; text-align: center;">Hey ${safeSubscriberName},</p>` : ''}
              <h1 style="margin: 0 0 8px; font-size: 20px; font-weight: 600; color: #000; text-align: center;">
                ${safeArtistName} just launched new music
              </h1>
              <p style="margin: 0 0 24px; font-size: 16px; line-height: 1.5; color: #333; text-align: center;">
                "<strong>${safeReleaseTitle}</strong>" is out now.
              </p>

              <!-- Streaming Buttons -->
              <div style="text-align: center; margin-bottom: 24px;">
                ${streamingButtons}
              </div>

              <!-- More Platforms Link -->
              <div style="text-align: center;">
                <a href="${escapeHtml(releaseUrl)}" style="font-size: 14px; color: #666; text-decoration: underline;">
                  View all platforms
                </a>
              </div>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 24px 32px; background-color: #f9f9f9; border-top: 1px solid #eee;">
              <p style="margin: 0; font-size: 12px; color: #999; text-align: center;">
                You're getting this because you asked to be notified.
              </p>
              <p style="margin: 8px 0 0; font-size: 12px; color: #999; text-align: center;">
                <a href="${escapeHtml(buildManageNotificationsUrl(username))}" style="color: #999; text-decoration: underline;">
                  Manage notifications
                </a>
              </p>
              ${getEmailPostalFooterHtml()}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;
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
