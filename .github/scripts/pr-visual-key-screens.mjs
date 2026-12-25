import {
  AUTHENTICATED_CHAT_CAPTURE_ROUTE,
  PUBLIC_HOME_CAPTURE_ROUTE,
  PUBLIC_PROFILE_CAPTURE_ROUTE,
} from './pr-visual-capture-surfaces.mjs';

/** When initiative I-14, which fixes the router's gaps, runs out of time. */
export const FALLBACK_AT = '2026-12-24T21:00:00Z';
const KEY_SCREENS = [
  PUBLIC_HOME_CAPTURE_ROUTE,
  AUTHENTICATED_CHAT_CAPTURE_ROUTE,
  PUBLIC_PROFILE_CAPTURE_ROUTE,
];

/**
 * From FALLBACK_AT on, a web file the router can't place is checked on the key
 * screens instead of failing its PR. The capture stays required. Native files
 * still fail, because these screens can't show them.
 */
export function withKeyScreens(plan, now = Date.now()) {
  const gaps = plan.missingCoverage ?? [];
  const placed = gaps.filter(
    gap =>
      gap.reason === 'unsupported-surface' &&
      /^(?:apps\/web|packages\/ui)\//u.test(gap.file)
  );
  if (now < Date.parse(FALLBACK_AT) || !placed.length) return plan;
  const { missingCoverage: _, ...rest } = plan;
  const left = gaps.filter(gap => !placed.includes(gap));
  return {
    ...rest,
    routes: [...new Set([...plan.routes, ...KEY_SCREENS])].sort(),
    review_status: left.length ? plan.review_status : 'advisory',
    keyScreenFiles: placed.map(gap => gap.file),
    ...(left.length ? { missingCoverage: left } : {}),
  };
}
