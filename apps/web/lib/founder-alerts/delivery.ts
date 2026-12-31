import 'server-only';
import { postCustomerEventToSummer } from '../actions/fleet/summer-transport';
import { customerVoiceSignatureHeaders } from '../customer-voice/signature';
import { getFounderAlertEmail } from '../email/templates/founder-alert';
import { env } from '../env-server';
import type { copy } from './contract';
import { founderEmail } from './data';
import { founderAlertMayText } from './sms-policy';

type Alert = ReturnType<typeof copy>;

/** `why` holds only fixed words and status codes, never a provider's message. */
export type Outcome = { sent: boolean; refused?: boolean; why?: string };

export async function text(
  alert: Alert,
  facts?: import('./contract').Facts
): Promise<Outcome> {
  if (
    !founderAlertMayText(
      alert.kind,
      {
        headline: alert.headline,
        lines: alert.lines,
      },
      facts
    )
  )
    return { sent: false, refused: true, why: 'text: sms class' };
  const body = JSON.stringify(alert);
  const headers = customerVoiceSignatureHeaders(body, undefined, alert.schema);
  if (!headers['x-jovie-customer-voice-signature'])
    return { sent: false, refused: true, why: 'text: no signing key' };
  let response: Response;
  try {
    response = await postCustomerEventToSummer(
      '/ovie/v1/customer-voice/alerts',
      body,
      headers,
      AbortSignal.timeout(10000)
    );
  } catch {
    // It may still go out, so the next run asks Summer again before any backup.
    return { sent: false, why: 'text: no answer' };
  }
  const result = await response.json().catch(() => null);
  const sent =
    response.status === 202 &&
    result?.ok === true &&
    (result.result?.status === 'texted' || result.result?.status === 'replay');
  return sent
    ? { sent }
    : { sent, refused: true, why: 'text: refused ' + response.status };
}
export async function push(alert: Alert): Promise<Outcome> {
  const userId = env.OVIE_SUMMER_FOUNDER_APP_USER_ID;
  if (!userId) return { sent: false, why: 'push: no founder account' };
  try {
    const { sendPushNotification } = await import('../notifications/push');
    const result = await sendPushNotification(
      {
        id: alert.id,
        category: 'transactional',
        subject: alert.headline,
        text: alert.lines.join('\n'),
      },
      { userId },
      { founderAlert: true }
    );
    return result.status === 'sent'
      ? { sent: true }
      : { sent: false, why: 'push: ' + (result.detail ?? result.status) };
  } catch {
    return { sent: false, why: 'push: error' };
  }
}
/** Last resort. The key makes a repeat after a crash the same email, not a second one. */
export async function email(alert: Alert): Promise<Outcome> {
  const userId = env.OVIE_SUMMER_FOUNDER_APP_USER_ID;
  if (!userId) return { sent: false, why: 'email: no founder account' };
  try {
    const to = await founderEmail(userId);
    if (!to) return { sent: false, why: 'email: no address' };
    const { sendStreamEmail } = await import('../email/gateway');
    const result = await sendStreamEmail({
      stream: 'transactional',
      purpose: 'founder-alert',
      consent: { basis: 'account-transaction' },
      to,
      idempotencyKey: 'founder-alert:' + alert.id,
      ...getFounderAlertEmail(alert),
    });
    return result.status === 'sent'
      ? { sent: true }
      : {
          sent: false,
          why: 'email: ' + ('code' in result ? result.code : result.status),
        };
  } catch {
    return { sent: false, why: 'email: error' };
  }
}
