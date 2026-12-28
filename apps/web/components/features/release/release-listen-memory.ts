import { reportHeldListen } from '@/lib/notifications/alerts-first';

/**
 * What this tab remembers about leaving a release page to listen. Read-only
 * towards the remembered-service hop, which owns its own flag.
 */
const listenedKey = () =>
  `jovie:smartlink:listened:${globalThis.location.pathname}`;
const skippedKey = () =>
  `jovie:smartlink:auto-redirected:${globalThis.location.pathname}`;

function readFlag(key: () => string): boolean {
  try {
    return globalThis.sessionStorage.getItem(key()) === '1';
  } catch {
    return false;
  }
}

/** Call when the fan taps Listen. */
export function rememberListen(): void {
  reportHeldListen();
  try {
    globalThis.sessionStorage.setItem(listenedKey(), '1');
  } catch {
    // Without storage the page simply never shows the return line.
  }
}

/** The remembered service has already opened from this page in this tab. */
export const hasSkippedToService = () => readFlag(skippedKey);

/** The fan has been out to a service from this page in this tab. */
export const hasListenedHere = () =>
  readFlag(listenedKey) || hasSkippedToService();

/** True while the page is about to be replaced by a service the fan chose. */
export function isLeavingForService(skippedBefore: boolean): boolean {
  return (
    (!skippedBefore && hasSkippedToService()) ||
    new URLSearchParams(globalThis.location.search).has('dsp')
  );
}
