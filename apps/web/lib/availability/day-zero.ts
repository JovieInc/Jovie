/**
 * The immutable day-zero door set (JOV-17788): every door production's served
 * build c72bf3f could reach when the availability baseline was cut.
 *
 * Verified 2026-12-22 by regenerating with scripts/availability-baseline.ts on
 * a checkout of c72bf3f (63 doors, identical to the committed baseline), while
 * https://jov.ie/api/version still reported buildId c72bf3f. DAY_ZERO_SHA256
 * pins the sorted list, newline-joined. Never edit this file: the baseline may
 * only shrink from it. A certified door is exposed by its certification
 * evidence in resolveAvailability, never by adding it to the baseline.
 */
export const DAY_ZERO_SERVED_BUILD = 'c72bf3f';
export const DAY_ZERO_SHA256 =
  'ca0df8be7177c7ad05ea37fd7267d40457d0ed8a30793e6355767327656891b0';
export const DAY_ZERO_DOORS: readonly string[] = Object.freeze([
  'capability:ab-testing',
  'capability:ad-pixels',
  'capability:agent-readable-profile-summary',
  'capability:ai-assistant',
  'capability:ai-retouching',
  'capability:album-art-generation',
  'capability:analytics',
  'capability:app-download',
  'capability:artist-notifications',
  'capability:artist-profiles',
  'capability:automatic-links',
  'capability:cli',
  'capability:developer-api',
  'capability:email-campaigns',
  'capability:fan-crm',
  'capability:fan-subscriptions',
  'capability:inbox',
  'capability:instant-merch',
  'capability:jovie-card',
  'capability:pay',
  'capability:priority-support',
  'capability:profile-monitoring',
  'capability:public-ask',
  'capability:public-profile',
  'capability:release-launch',
  'capability:selective-reach',
  'capability:smart-links',
  'capability:team-management',
  'capability:verified-badge',
  'capability:voice',
  'capability:white-label',
  'capability:youtube-thumbnails',
  'nav:account',
  'nav:analytics',
  'nav:artist-profile',
  'nav:audience',
  'nav:audience-tracking',
  'nav:billing',
  'nav:connections',
  'nav:contacts',
  'nav:data-privacy',
  'nav:home',
  'nav:library',
  'nav:payments',
  'nav:presence',
  'nav:referral',
  'nav:settings',
  'nav:tasks',
  'nav:touring',
  'nav:usage',
  'route:/artist-notifications',
  'route:/artist-profiles',
  'route:/card',
  'route:/cli',
  'route:/download',
  'route:/instant-merch',
  'route:/launch',
  'route:/new',
  'route:/pay',
  'route:/product',
  'route:/smart-links',
  'route:/voice',
  'route:/youtube-thumbnails',
]);

/** Baseline entries that were never in the day-zero set: growth or a swap. */
export function dayZeroViolations(
  grandfathered: readonly string[],
  dayZero: readonly string[] = DAY_ZERO_DOORS
): string[] {
  const allowed = new Set(dayZero);
  return grandfathered.filter(door => !allowed.has(door));
}
