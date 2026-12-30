const STORAGE_KEY = 'jovie:pending-referral-code:v1';

/** Persists ?ref= across OAuth round-trips that land on /start without query. */
export function readPendingReferralCode(): string | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const code = raw?.trim();
    return code || null;
  } catch {
    return null;
  }
}

export function writePendingReferralCode(code: string): void {
  const trimmed = code.trim();
  if (!trimmed || typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(STORAGE_KEY, trimmed);
  } catch {
    // Private browsing / quota — apply will fall back to URL-only.
  }
}

export function clearPendingReferralCode(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
