/**
 * You can leave any step and come back (JOV-18361). Keeps which step someone
 * is on, and what they typed to get there, for this tab only. A phone often
 * drops the page while they fetch a code from their mail.
 *
 * Never keep the code or a token itself here.
 */
export const SIGN_IN_CODE_STEP = 'sign-in-code';

const KEY_PREFIX = 'jovie:kept-step:';

export function keepStep(
  flow: string,
  step: Readonly<Record<string, string>>,
  forMs: number
): void {
  try {
    sessionStorage.setItem(
      KEY_PREFIX + flow,
      JSON.stringify({ ...step, until: Date.now() + forMs })
    );
  } catch {
    // Private tabs can block storage. The step still works in memory.
  }
}

export function keptStep(flow: string): Record<string, string> | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY_PREFIX + flow) ?? '');
    if (typeof kept?.until !== 'number' || kept.until < Date.now()) return null;
    return Object.fromEntries(
      Object.entries(kept).filter(([, value]) => typeof value === 'string')
    ) as Record<string, string>;
  } catch {
    return null;
  }
}

export function forgetStep(flow: string): void {
  try {
    sessionStorage.removeItem(KEY_PREFIX + flow);
  } catch {
    // Nothing was kept.
  }
}
