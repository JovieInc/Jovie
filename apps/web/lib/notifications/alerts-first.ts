import { postJsonBeacon } from '@/lib/tracking/json-beacon';

/**
 * A fan with a remembered music service normally skips the song page. Once per
 * artist they see it instead, so Get Alerts reaches them at all. Everything
 * here is remembered in this browser only; the visit id exists just to tie a
 * Listen tap to the visit it ended (see returning-fan.server.ts).
 */
export const alertsOfferedKey = (artistId: string) =>
  `jovie:alerts-offered:${artistId}`;
const heldKey = () => `jovie:alerts-first:${globalThis.location.pathname}`;
/** A held visit that is not being counted carries no id. */
const UNCOUNTED = 'uncounted';

/**
 * True when this visit should show the song page before the fan's service.
 * Without working storage it is always false: a page we cannot remember
 * showing would come back on every visit.
 */
export function holdForAlerts(artistId: string, counted: boolean): boolean {
  try {
    const { localStorage, sessionStorage } = globalThis;
    if (sessionStorage.getItem(heldKey())) return true;
    const offered = alertsOfferedKey(artistId);
    if (localStorage.getItem(offered)) return false;
    // Prove the "offered" note can be written before relying on it.
    localStorage.setItem(offered, '1');
    localStorage.removeItem(offered);
    sessionStorage.setItem(
      heldKey(),
      counted ? crypto.randomUUID() : UNCOUNTED
    );
    return true;
  } catch {
    return false;
  }
}

function report(step: 'seen' | 'listened'): void {
  try {
    const visit = globalThis.sessionStorage.getItem(heldKey());
    if (!visit || visit === UNCOUNTED) return;
    postJsonBeacon('/api/journey/step', { returningFan: step, visit });
  } catch {
    // Counting never gets between a fan and the music.
  }
}

/** Get Alerts is on the fan's screen, or their alerts are already on. */
export function rememberAlertsOffered(artistId: string): void {
  try {
    globalThis.localStorage.setItem(alertsOfferedKey(artistId), '1');
  } catch {
    // holdForAlerts never holds a visit it cannot remember.
  }
}

export function reportAlertsSeen(): void {
  report('seen');
}

export function reportHeldListen(): void {
  report('listened');
}
