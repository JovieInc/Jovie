import { APP_ROUTES } from '@/constants/routes';
import { PRODUCTION_PUBLIC_ORIGIN } from '@/lib/outbound/claim-url';
import type { StreamEmailRequest } from '../gateway/policy';
import {
  type Content,
  founderNote,
  lifecycleEmail,
  type Purpose,
} from './templates';

export function message(
  id: Purpose,
  data: Content & { email: string; handle: string },
  now: Date,
  unsubscribe: string,
  cardId?: string
): StreamEmailRequest {
  const paths = {
    confirm: APP_ROUTES.CLAIM,
    checkout: APP_ROUTES.ONBOARDING_CHECKOUT,
    share: '/' + encodeURIComponent(data.handle),
    week: APP_ROUTES.INSIGHTS,
    fan: APP_ROUTES.DASHBOARD_AUDIENCE,
  };
  const common = {
    purpose: id,
    to: data.email,
    headers: {
      'List-Unsubscribe': '<' + unsubscribe + '>',
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
  if (id === 'founder')
    return {
      ...common,
      stream: 'founder',
      consent: { basis: 'existing-relationship' },
      ...founderNote(data, now),
    };
  return {
    ...common,
    stream: 'lifecycle',
    consent: { basis: 'account-relationship' },
    ...lifecycleEmail(
      id,
      data,
      PRODUCTION_PUBLIC_ORIGIN + paths[id],
      unsubscribe
    ),
    ...(cardId ? { approval: { cardId } } : {}),
  };
}
