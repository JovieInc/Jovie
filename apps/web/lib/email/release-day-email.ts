import { BASE_URL } from '@/constants/domains';
import { buildOneClickUnsubscribeUrl } from './one-click-unsubscribe-token';
import {
  buildFanNotificationPreview,
  type ReleaseDayNotificationData,
} from './templates/release-day-notification';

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
