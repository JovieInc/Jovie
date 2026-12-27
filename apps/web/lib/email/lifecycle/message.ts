import { APP_ROUTES } from '@/constants/routes';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import { PRODUCTION_PUBLIC_ORIGIN } from '@/lib/outbound/claim-url';
import type { StreamEmailRequest } from '../gateway/policy';
import { isNote } from './purposes';
import {
  type Content,
  founderNote,
  lifecycleEmail,
  type Purpose,
} from './templates';

export function message(
  id: Purpose,
  data: Content & { email: string; handle: string },
  noteText: string | undefined,
  unsubscribe: string,
  cardId?: string
): StreamEmailRequest {
  const paths = {
    confirm: CLAIM_STATUS_HREF,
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
  if (isNote(id) && !noteText?.trim()) throw new Error('Missing founder note');
  if (isNote(id))
    return {
      ...common,
      stream: 'founder',
      consent: { basis: 'existing-relationship' },
      ...founderNote(id, data),
      text: noteText ?? founderNote(id, data).text,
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
