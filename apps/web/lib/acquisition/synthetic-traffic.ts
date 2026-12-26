import type { SQL } from 'drizzle-orm';
import { sql as drizzleSql } from 'drizzle-orm';
import { cloudNetwork } from '@/lib/utils/cloud-network';
import { extractClientIP } from '@/lib/utils/ip-extraction';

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
  /(?:Claude|ChatGPT|OpenAI|Codex|Gemini)-Agent|ChatGPT-User|Claude-User|SyntheticMonitoring|Headless|Lighthouse|Playwright|Puppeteer|PhantomJS|Pingdom|UptimeRobot|vercel-screenshot|(?<!cu)bot|crawler|spider/i;

export function isAutomationUserAgent(userAgent: string): boolean {
  return AUTOMATION_UA.test(userAgent);
}

// Conservative bot detection - only block obvious crawlers on sensitive endpoints
const META_USER_AGENTS = [
  'facebookexternalhit',
  'Facebot',
  'facebook',
  'Instagram',
  'WhatsApp',
];

const META_CRAWLER_SIGNATURE = /facebookexternalhit|facebot/i;
const META_IN_APP_BROWSER = /^Mozilla\/5\.0 .*\b(?:Instagram|WhatsApp)\b/i;

/**
 * Fans who open a link inside Instagram or WhatsApp send a full browser user
 * agent that also names the app. Meta's own fetchers send the bare app name.
 */
function isMetaInAppBrowser(userAgent: string): boolean {
  return (
    META_IN_APP_BROWSER.test(userAgent) &&
    !META_CRAWLER_SIGNATURE.test(userAgent)
  );
}

/**
 * Meta's link-preview fetchers, not fans browsing inside a Meta app. The proxy
 * and `detectBot` both use this to decide who is refused a sensitive link.
 */
export function isMetaCrawlerUserAgent(userAgent: string): boolean {
  const normalized = userAgent.toLowerCase();
  return (
    META_USER_AGENTS.some(agent => normalized.includes(agent.toLowerCase())) &&
    !isMetaInAppBrowser(userAgent)
  );
}

// Other crawlers to monitor (but not necessarily block)
const KNOWN_CRAWLERS = [
  'googlebot',
  'bingbot',
  'slurp',
  'duckduckbot',
  'baiduspider',
  'yandexbot',
  'applebot',
  'twitterbot',
  'linkedinbot',
  'pinterestbot',
  'discordbot',
  'telegrambot',
  'skypebot',
];

export type VisitorKind = 'machine' | 'person' | 'unsure';
type HeaderReader = Pick<Headers, 'get'>;
export const OPT_OUT_COOKIE = 'jovie_synthetic';

// Reduced Chrome versions end in .0.0.0. A full Windows Chrome build is
// characteristic of Desktop Chrome emulation. Lighthouse emulates Android 11.
// Neither signature is sufficient outside a published cloud range.
const PRESET =
  /Windows NT 10\.0; Win64; x64\).* Chrome\/\d+\.0\.[1-9]\d+\.\d+ Safari\/537\.36$|Android 11; moto g power \(2022\)\).* Chrome\/\d+\.0\.0\.0 Mobile Safari\/537\.36$/i;

export function classifyVisitor(
  headers: HeaderReader,
  userAgent = headers.get('user-agent') ?? '',
  velocity = false
): { visitor: VisitorKind; reason: string; isMeta: boolean; network?: string } {
  const agents = [userAgent, headers.get('user-agent') ?? ''];
  const isMeta = agents.some(ua =>
    META_USER_AGENTS.some(agent =>
      ua.toLowerCase().includes(agent.toLowerCase())
    )
  );
  const network = cloudNetwork(extractClientIP(headers));
  const machine = { visitor: 'machine', isMeta, network } as const;
  if (agents.some(isMetaCrawlerUserAgent))
    return { ...machine, reason: 'Meta crawler detected' };
  if (
    agents.some(ua =>
      KNOWN_CRAWLERS.some(bot => ua.toLowerCase().includes(bot))
    )
  )
    return { ...machine, reason: 'Known crawler detected' };
  if (
    headers.get(SYNTHETIC_TRAFFIC_HEADER) ||
    headers
      .get('cookie')
      ?.split(';')
      .some(pair => pair.trim() === OPT_OUT_COOKIE + '=1')
  )
    return { ...machine, reason: 'self_declared_synthetic' };
  if (agents.some(isAutomationUserAgent))
    return { ...machine, reason: 'automated_browser' };
  if (network && (velocity || agents.some(ua => PRESET.test(ua))))
    return {
      ...machine,
      network,
      reason: velocity ? 'high_velocity_zero_click' : 'cloud_browser_preset',
    };
  if (network || velocity)
    return {
      visitor: 'unsure',
      isMeta,
      network,
      reason: network ? 'cloud_network' : 'high_velocity_zero_click',
    };
  return {
    visitor: 'person',
    isMeta,
    reason: isMetaInAppBrowser(userAgent) ? 'meta_in_app_browser' : '',
  };
}

export function isSyntheticTraffic(headers: HeaderReader): boolean {
  return classifyVisitor(headers).visitor === 'machine';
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
