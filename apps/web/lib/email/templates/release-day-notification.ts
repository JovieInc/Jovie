import { BASE_URL } from '@/constants/domains';
import {
  emailButton,
  emailCover,
  emailFooterLine,
  emailLink,
  renderEmailLayout,
} from '../layout';
import { getEmailPostalFooterText } from '../legal-footer';
import { buildOneClickUnsubscribeUrl } from '../one-click-unsubscribe-token';
import { escapeHtml } from '../utils';

export interface ReleaseDayNotificationData {
  artistName: string;
  releaseTitle: string;
  releaseType?: string;
  artworkUrl: string | null;
  username: string;
  slug: string;
}

function kind(data: ReleaseDayNotificationData) {
  switch (data.releaseType?.toLowerCase()) {
    case 'ep':
      return 'EP';
    case 'album':
      return 'album';
    default:
      return 'single';
  }
}

export function getReleaseDayNotificationSubject(
  data: ReleaseDayNotificationData
) {
  return `New ${kind(data)} from ${data.artistName.replaceAll(/[\r\n]/g, ' ')}`;
}

export function buildFanNotificationPreview(
  data: ReleaseDayNotificationData,
  unsubscribe = '#unsubscribe'
) {
  const { artistName, releaseTitle, artworkUrl, username, slug } = data;
  const subject = getReleaseDayNotificationSubject(data);
  const heading = `${artistName} just released a new ${kind(data)}, ${releaseTitle}.`;
  const url = `${BASE_URL}/${encodeURIComponent(username)}/${encodeURIComponent(slug)}`;
  const footer = `You asked for ${artistName} alerts. Jovie sends them.`;
  return {
    subject,
    text: `${heading}\n\nListen: ${url}\n\n${footer} Unsubscribe anytime: ${unsubscribe}${getEmailPostalFooterText()}`,
    html: renderEmailLayout({
      title: subject,
      alert: true,
      heading,
      bodyHtml:
        (artworkUrl ? emailCover(artworkUrl, releaseTitle) : '') +
        emailButton(url, 'Listen', true),
      footerHtml: [
        emailFooterLine(
          `${escapeHtml(footer)} ${emailLink(unsubscribe, 'Unsubscribe')} anytime.`
        ),
      ],
      postalAddress: true,
    }),
  };
}

export function getReleaseDayUnsubscribeHeaders(
  subscriberId: string,
  email: string
) {
  const url =
    subscriberId &&
    email &&
    buildOneClickUnsubscribeUrl(BASE_URL, subscriberId, email);
  if (!url) throw new Error('Signed unsubscribe unavailable');
  return {
    'List-Unsubscribe': `<${url}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}

export function getReleaseDayNotificationEmail(
  data: ReleaseDayNotificationData & { subscriberId: string; email: string }
) {
  const headers = getReleaseDayUnsubscribeHeaders(
    data.subscriberId,
    data.email
  );
  const token = new URL(
    headers['List-Unsubscribe'].slice(1, -1)
  ).searchParams.get('token');
  if (!token) throw new Error('Missing unsubscribe token');
  return {
    ...buildFanNotificationPreview(
      data,
      `${BASE_URL}/api/notifications/unsubscribe/one-click#${encodeURIComponent(token)}`
    ),
    headers,
  };
}
