import { BASE_URL } from '@/constants/domains';
import { OFFER } from '@/lib/billing/offer/offer';
import { isCompanyDomainEmail } from '@/lib/utils/email';
import { message } from './message';
import { notes } from './purposes';
import { type Content, founderNote, subjects } from './templates';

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

  url: string,
  cardId: string
) {
  const data: Content & { email: string; handle: string } = {
    email,
    handle: 'noravale',
    name: 'Nora',

    release: {
      title: 'Night Signal',

      artwork: BASE_URL + '/renders/featured-shelf-bright-cover.png',
    },
    code: 'NV7K42',
    price: '$' + OFFER.plans.pro.amountCents / 100,
    visits: 48,
    taps: 19,
    fans: 3,
    source: 'Instagram',
  };
  return [
    ...(Object.keys(subjects) as (keyof typeof subjects)[]).map(id =>
      message(id, data, undefined, url, cardId)
    ),
    ...notes.map(id =>
      message(
        id,
        data,
        founderNote(id, data, 'I liked the drums on Night Signal.').text,
        url
      )
    ),
  ];
}
