// Source-link codes come from a public query string; sanitize at the boundary
// to a tight charset so analytics/funnel parsers stay honest, no matter what
// a bot or paste accident sends.
const SOURCE_CODE_CHARSET = /[^a-zA-Z0-9_-]/g;
const SOURCE_CODE_MAX_LEN = 32;

// NANP: US area codes (and exchange codes) start with 2-9; treating
// anything that starts with 0 or 1 as US is how `+44 7700 ...` ends up
// becoming a malformed `+1447700...`. Enforce the 10-digit form here.
const US_NATIONAL_RE = /^[2-9]\d{9}$/;

/**
 * Build a US E.164 number from raw user input or return null.
 *
 * Strict: only accepts a 10-digit US national number whose first digit
 * is 2-9 (NANP), or 11 digits starting with `1`, or `+1` followed by a
 * valid 10-digit national number. Anything else (a `+44` paste, a
 * `0`-prefixed national number, an empty string, etc.) returns null so
 * the form rejects it instead of mangling it into a malformed
 * `+1<international-digits>` string that Twilio would reject — or
 * worse, route to the wrong country and bill the artist for it.
 */
export function buildUsPhoneE164(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  // For `+`-prefixed input, strip ALL non-digits before validating — the
  // browser's `type="tel"` plus the placeholder `(555) 555-1234` actively
  // encourage formatted entry (`+1 (555) 555-1234`, `+1-555-555-1234`),
  // and earlier this code only stripped spaces, falsely rejecting them.
  // Anything that's not exactly 11 digits starting with a NANP `1` after
  // formatting is stripped (so `+44 …` and `+33 …` are still rejected).
  if (trimmed.startsWith('+')) {
    const plusDigits = trimmed.replaceAll(/[^\d]/g, '');
    if (
      plusDigits.length !== 11 ||
      !plusDigits.startsWith('1') ||
      !US_NATIONAL_RE.test(plusDigits.slice(1))
    ) {
      return null;
    }
    return `+${plusDigits}`;
  }
  const digits = trimmed.replaceAll(/[^\d]/g, '');
  if (digits.length === 10 && US_NATIONAL_RE.test(digits)) {
    return `+1${digits}`;
  }
  if (
    digits.length === 11 &&
    digits.startsWith('1') &&
    US_NATIONAL_RE.test(digits.slice(1))
  ) {
    return `+${digits}`;
  }
  return null;
}

export function sanitizeSourceCode(
  raw: string | undefined
): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .replace(SOURCE_CODE_CHARSET, '')
    .slice(0, SOURCE_CODE_MAX_LEN);
  return cleaned || undefined;
}
