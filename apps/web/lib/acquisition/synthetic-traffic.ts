import type { SQL } from 'drizzle-orm';
import { sql as drizzleSql } from 'drizzle-orm';

/**
 * Synthetic probe traffic (Lighthouse, Playwright monitors, crawlers) must not
 * count as a visit in any funnel. Prod had ~22k probe journeys against ~100-240
 * real visits a day. Probes are tagged at source: every Playwright and
 * Lighthouse run against a deployed site sends SYNTHETIC_TRAFFIC_HEADER, and
 * automation user agents are recognised. `detectBot` applies the same check.
 * It only decides what is counted, never what a visitor may do. The journey's
 * first_touch gets `synthetic: true`, and funnel queries filter on it.
 */
export const SYNTHETIC_TRAFFIC_HEADER = 'x-synthetic-monitoring';

// Cubot is an Android phone brand whose model name appears in the user agent.
const AUTOMATION_UA =
  /SyntheticMonitoring|Headless|Lighthouse|Playwright|Puppeteer|PhantomJS|Pingdom|UptimeRobot|vercel-screenshot|(?<!cu)bot|crawler|spider/i;

export function isAutomationUserAgent(userAgent: string): boolean {
  return AUTOMATION_UA.test(userAgent);
}

export function isSyntheticTraffic(headers: {
  get(name: string): string | null;
}): boolean {
  if (headers.get(SYNTHETIC_TRAFFIC_HEADER)) return true;
  return isAutomationUserAgent(headers.get('user-agent') ?? '');
}

/**
 * Historic probe fixtures (landing paths hit thousands of times by automation
 * before the source tag existed). Real visitors never land on these.
 */
export const SYNTHETIC_FIXTURE_LANDING =
  '^/(dualipa|testartist|nonexistent-artist)(/|\\?|$)';

/**
 * SQL fragments are built lazily so importing this module (or anything that
 * re-exports it, like signup-funnel.server) does not evaluate `sql` at load
 * time. Partial `vi.mock('drizzle-orm')` suites that omit `sql` would otherwise
 * crash on every import that transitively pulls this file.
 */
let realJourneyFragment: SQL | undefined;
let realJourneyJFragment: SQL | undefined;

/** SQL predicate for single-table queries on acquisition_journeys. */
export function realJourney(): SQL {
  return (realJourneyFragment ??= drizzleSql`(
  COALESCE(first_touch ->> 'synthetic', '') <> 'true'
  AND COALESCE(first_touch ->> 'landingPath', '') !~ ${SYNTHETIC_FIXTURE_LANDING}
)`);
}

/** Same predicate for a query that aliases acquisition_journeys as j. */
export function realJourneyJ(): SQL {
  return (realJourneyJFragment ??= drizzleSql`(
  COALESCE(j.first_touch ->> 'synthetic', '') <> 'true'
  AND COALESCE(j.first_touch ->> 'landingPath', '') !~ ${SYNTHETIC_FIXTURE_LANDING}
)`);
}
