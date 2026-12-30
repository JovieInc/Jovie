import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CONTACTS_INSIGHTS_CAPTURE_ROUTE } from './pr-visual-contacts-insights-capture.mjs';

/**
 * Shell pages that only call `redirect()` must not be PR-visual capture targets:
 * navigation destroys the execution context mid-capture (Playwright evaluateAll).
 * Map each stub to the canonical screen that renders the same UI.
 */
export const REDIRECT_STUB_CAPTURE_ROUTES = new Map([
  ['/app/insights', CONTACTS_INSIGHTS_CAPTURE_ROUTE],
]);

const REDIRECT_IN_DEFAULT =
  /\bexport\s+default\s+(?:async\s+)?function[\s\S]*?\bredirect\s*\(/mu;

export function isRedirectOnlyPageSource(source) {
  if (!/\bredirect\s*\(/.test(source)) return false;
  if (/\breturn\s*\(?\s*(?:<>|<[A-Za-z])/.test(source)) return false;
  return REDIRECT_IN_DEFAULT.test(source);
}

/** Replace a redirect-stub URL with its capture destination when known. */
export function captureUrlForPage(file, url, root) {
  const mapped = REDIRECT_STUB_CAPTURE_ROUTES.get(url);
  if (mapped) return mapped;
  if (!/\/page\.tsx$/u.test(file)) return url;
  try {
    const source = readFileSync(path.join(root, file), 'utf8');
    if (!isRedirectOnlyPageSource(source)) return url;
    const stub = REDIRECT_STUB_CAPTURE_ROUTES.get(url);
    return stub ?? url;
  } catch {
    return url;
  }
}
