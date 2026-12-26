import 'server-only';
import { customerVoiceSignatureHeaders } from '../customer-voice/signature';
import { env } from '../env-server';
import { fetchSummerShadow } from '../ovie/summer-shadow-client';
import type { copy } from './contract';

type Alert = ReturnType<typeof copy>;

export async function text(alert: Alert) {
  const body = JSON.stringify(alert);
  const headers = customerVoiceSignatureHeaders(body, undefined, alert.schema);
  if (!headers['x-jovie-customer-voice-signature']) return false;
  const response = await fetchSummerShadow('/ovie/v1/customer-voice/alerts', {
    method: 'POST',
    body,
    headers,
    signal: AbortSignal.timeout(10000),
  });
  if (response.status !== 202) return false;
  const result = await response.json();
  return (
    result?.ok === true &&
    (result.result?.status === 'texted' || result.result?.status === 'replay')
  );
}
export async function push(alert: Alert) {
  const userId = env.OVIE_SUMMER_FOUNDER_APP_USER_ID;
  if (!userId) return false;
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
  return result.status === 'sent';
}
