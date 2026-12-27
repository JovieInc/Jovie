import { BASE_URL } from '@/constants/domains';
import { ARTIST_VISIBILITY_OFFER } from '@/lib/config/plan-prices';
import { isCompanyDomainEmail } from '@/lib/utils/email';
import { message } from './message';
import { type Content, subjects } from './templates';

export function internalInboxes(list: string) {
  const emails = [...new Set(list.split(',').map(s => s.trim().toLowerCase()))];
  if (
    emails.some(
      s => !/^[-a-z0-9._+]+@[a-z0-9.-]+$/u.test(s) || !isCompanyDomainEmail(s)
    )
  )
    throw new Error('Expected an internal inbox list');
  return emails;
}
export function previews(
  email: string,
  now: Date,
  url: string,
  cardId: string
) {
  const date = new Date(
    Date.UTC(now.getUTCFullYear() - (now.getUTCMonth() < 9 ? 1 : 0), 9, 1)
  );
  const data: Content & { email: string; handle: string } = {
    email,
    handle: 'noravale',
    name: 'Nora',
    artistId: 'sample',
    release: {
      title: 'Night Signal',
      date,
      artistIds: ['sample'],
      precision: 'day',
      artwork: BASE_URL + '/renders/featured-shelf-bright-cover.png',
    },
    code: 'NV7K42',
    price: '$' + ARTIST_VISIBILITY_OFFER.pro.monthlyUsd,
    visits: 48,
    taps: 19,
    fans: 3,
    source: 'Instagram',
    live: true,
    paid: false,
  };
  return [
    ...(Object.keys(subjects) as (keyof typeof subjects)[]).map(id =>
      message(id, data, now, url, cardId)
    ),
    ...[
      data,
      { ...data, release: undefined },
      { ...data, live: false },
      { ...data, paid: true },
    ].map(sample => message('founder', sample, now, url)),
  ];
}
