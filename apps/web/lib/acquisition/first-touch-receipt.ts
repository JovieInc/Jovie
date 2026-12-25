import type { AcquisitionFirstTouch } from '@/lib/db/schema/acquisition';
import type {
  FirstTouchEnvelope,
  FirstTouchRoute,
} from './first-touch-envelope';

/** First path segment only: deeper segments can hold claim tokens or link codes. */
function landingPathFor(route: FirstTouchRoute | undefined) {
  if (!route) return undefined;
  if (route.kind === 'home') return '/';
  if (route.kind === 'profile')
    return route.slug ? `/${route.slug}` : undefined;
  return `/${route.kind}`;
}

export function toReceiptFirstTouch(
  envelope: FirstTouchEnvelope | null
): AcquisitionFirstTouch {
  if (!envelope) return { channel: 'unknown', source: 'unknown' };
  const utm = envelope.utm ?? {};
  return {
    channel: envelope.channel,
    source:
      utm.utm_source ??
      (envelope.agentIntent
        ? 'agent-handoff'
        : envelope.ref
          ? 'referral'
          : 'direct'),
    medium: utm.utm_medium,
    campaign: utm.utm_campaign,
    term: utm.utm_term,
    content: utm.utm_content,
    referrer: envelope.ref,
    routeKind: envelope.route?.kind,
    landingPath: landingPathFor(envelope.route),
    ...(envelope.agentIntent ? { agentIntent: envelope.agentIntent } : {}),
  };
}
