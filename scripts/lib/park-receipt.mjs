// A park keeps a PR out of the merge queue. Like every hold
// (scripts/hold-contract.mjs) it names an owner, a reason and the event that
// ends it. `pnpm pr:open --park` writes this line beside the park marker:
//
//   <!-- jovie-park/v1 {"owner":"JOVI-723","reason":"needs the new tables","since":"2026-12-27T00:00:00Z","after":29923} -->
//
// `after` ends the park when that PR merges or closes. `until` ends it at a
// time. One of them is required, and no park outlives MAX_PARK_MS. On Dec 26
// 2026, 19 of 35 open PRs were parked and several were green with no reason
// anyone could name, because nothing ever ended a park.
import {
  hasParkMarker,
  ON_GREEN_MARKER,
  UNDRAFT_HOLD_LABELS,
} from './auto-ready-provenance.mjs';

export const PARK_SCHEMA = 'jovie-park/v1';
export const PARK_NOTICE = 'jovie-park-notice/v1';
export const PARK_RELEASE = 'jovie-park-release/v1';
export const MAX_PARK_MS = 7 * 24 * 3600 * 1000;
export const PARK_GRACE_MS = 24 * 3600 * 1000;

const RECEIPT_RE = /<!--\s*jovie-park\/v1\s+(\{[^\n]*?\})\s*-->/g;
const PARK_LINE_RE = /[ \t]*<!--\s*jovie-auto-ready:\s*park\s*-->[ \t]*/gi;

const text = value => (typeof value === 'string' ? value.trim() : '');
const time = value =>
  typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? Date.parse(value)
    : null;

/** @returns {{ owner: string, reason: string, since: number, until: number | null, after: number | null } | null} */
export function readParkReceipt(body) {
  let latest = null;
  for (const [, json] of String(body ?? '').matchAll(RECEIPT_RE)) {
    let raw;
    try {
      raw = JSON.parse(json);
    } catch {
      continue;
    }
    const receipt = {
      owner: text(raw?.owner),
      reason: text(raw?.reason),
      since: time(raw?.since),
      until: time(raw?.until),
      after:
        Number.isSafeInteger(raw?.after) && raw.after > 0 ? raw.after : null,
    };
    if (!receipt.owner || !receipt.reason || receipt.since === null) continue;
    if (receipt.until === null && receipt.after === null) continue;
    latest = receipt;
  }
  return latest;
}

/** Put a receipt line right under the last park marker, wherever it stands. */
function underMarker(body, line) {
  const bare = withoutParkReceipt(body);
  const at = [...bare.matchAll(PARK_LINE_RE)].at(-1);
  const end = at.index + at[0].length;
  return `${bare.slice(0, end)}\n${line}${bare.slice(end)}`;
}

export function withoutParkReceipt(body) {
  return String(body ?? '').replace(
    new RegExp(`\\n?[ \\t]*${RECEIPT_RE.source}[ \\t]*`, 'g'),
    ''
  );
}

/**
 * What `--park` still needs before it may write a hold.
 * @param {{ park?: boolean, parkReason?: string, parkUntil?: string, parkAfter?: string }} flags
 * @returns {string | undefined}
 */
export function parkFlagError({ park, parkReason, parkUntil, parkAfter }) {
  if (!park)
    return [parkReason, parkUntil, parkAfter].some(v => v !== undefined)
      ? 'ship-intent: --park-reason, --park-until and --park-after go with --park.'
      : undefined;
  const usage =
    'ship-intent: a park needs a reason and an end. Pass --park-reason "<why>" with --park-after <PR it waits for> or --park-until <ISO time, at most 7 days away>.';
  if (!text(parkReason)) return usage;
  if (parkUntil === undefined && parkAfter === undefined) return usage;
  if (parkUntil !== undefined && time(parkUntil) === null) return usage;
  if (parkAfter !== undefined && !/^#?[1-9]\d*$/.test(parkAfter)) return usage;
  return undefined;
}

/**
 * The body with the park receipt its marker needs, and none without a park.
 * @param {string} body
 * @param {{ park?: boolean, parkReason?: string, parkUntil?: string, parkAfter?: string }} a
 * @param {{ env?: Record<string, string | undefined>, now?: number, prior?: string }} [options]
 * @returns {string}
 */
export function withParkReceipt(
  body,
  a,
  { env = process.env, now = Date.now(), prior } = {}
) {
  if (!hasParkMarker(body)) return withoutParkReceipt(body);
  if (!a.park) {
    // A plain update redrafts the body and inherits the park: keep its receipt.
    const kept = [...String(prior ?? '').matchAll(RECEIPT_RE)].at(-1)?.[0];
    return kept && !readParkReceipt(body) ? underMarker(body, kept) : body;
  }
  const receipt = {
    owner:
      text(env.AGENT_SESSION_ID) ||
      text(/<!--\s*agent-session:\s*([^\s>]+)\s*-->/.exec(body)?.[1]) ||
      text(env.JOVIE_AGENT_PROFILE) ||
      'unknown-writer',
    // `--` would end the HTML comment early.
    reason: text(a.parkReason)
      .replace(/\s+/g, ' ')
      .replace(/-{2,}/g, '-')
      .slice(0, 200),
    since: new Date(now).toISOString(),
    ...(a.parkUntil && { until: new Date(time(a.parkUntil)).toISOString() }),
    ...(a.parkAfter && { after: Number(String(a.parkAfter).replace('#', '')) }),
  };
  return underMarker(
    body,
    `<!-- ${PARK_SCHEMA} ${JSON.stringify(receipt)} -->`
  );
}

/** The body once a park ends: no park, no receipt, ships on green. */
export function releasedBody(body) {
  return `${withoutParkReceipt(body).replace(PARK_LINE_RE, '').trimEnd()}\n\n<!-- ${ON_GREEN_MARKER} -->\n`;
}

/**
 * @param {{ body: string, labels?: string[], now: number, afterState?: string | null,
 *   comments?: { body: string, createdAt: string, viewerDidAuthor?: boolean }[],
 *   completeComments?: boolean }} input
 * @returns {{ action: 'keep' | 'ask' | 'release', reason: string, owner?: string }}
 */
export function evaluatePark({
  body,
  labels = [],
  now,
  afterState = null,
  comments = [],
  completeComments = true,
}) {
  const own = marker =>
    comments
      .filter(c => c?.viewerDidAuthor === true && c.body?.includes(marker))
      .map(c => ({ at: time(c.createdAt), body: c.body }))
      .filter(c => c.at !== null)
      .sort((a, b) => a.at - b.at);
  const receipt = readParkReceipt(body);
  const releasedAt = own(PARK_RELEASE).at(-1)?.at ?? 0;
  const notices = own(PARK_NOTICE).filter(c => c.at > releasedAt);
  const pinned = labels.some(label => UNDRAFT_HOLD_LABELS.includes(label));

  if (!receipt || receipt.since > now + PARK_GRACE_MS) {
    const asked = notices.find(c => c.body.includes('"missing"'));
    if (!asked)
      return completeComments
        ? { action: 'ask', reason: 'missing' }
        : { action: 'keep', reason: 'incomplete-evidence' };
    if (pinned || now - asked.at < PARK_GRACE_MS)
      return { action: 'keep', reason: pinned ? 'pinned-by-label' : 'grace' };
    return { action: 'release', reason: 'missing' };
  }
  const { owner } = receipt;
  const cap = receipt.since + MAX_PARK_MS;
  const over =
    receipt.after !== null && ['MERGED', 'CLOSED'].includes(afterState ?? '')
      ? 'event'
      : now >= Math.min(receipt.until ?? cap, cap)
        ? 'expired'
        : '';
  if (!over) return { action: 'keep', reason: 'receipt-valid', owner };
  if (!pinned) return { action: 'release', reason: over, owner };
  // A `do-not-ready` pin has no machine releaser: tell the owner once instead.
  return !completeComments ||
    notices.some(c => c.at > receipt.since && c.body.includes(`"${over}"`))
    ? { action: 'keep', reason: 'pinned-by-label', owner }
    : { action: 'ask', reason: over, owner };
}

/** @param {{ action: string, reason: string, owner?: string }} verdict */
export function parkComment({ action, reason, owner }, number) {
  const why = {
    missing: 'it has no owner, reason and end',
    event: 'the pull request it waited for is finished',
    expired: 'its time is up',
  }[reason];
  const again = `pnpm pr:open update ${number} --park --park-reason "<why>" --park-after <PR> (or --park-until <time>)`;
  const who = owner ? `${owner}: ` : '';
  return action === 'release'
    ? `<!-- ${PARK_RELEASE} {"reason":"${reason}"} -->\n${who}This park is over because ${why}. The pull request now ships once its required checks pass. To hold it again: \`${again}\``
    : reason === 'missing'
      ? `<!-- ${PARK_NOTICE} {"reason":"missing"} -->\nThis pull request is parked, but ${why}. Say why and what ends it: \`${again}\`\nOtherwise it is released in ${PARK_GRACE_MS / 3600000} hours and ships once its required checks pass.`
      : `<!-- ${PARK_NOTICE} {"reason":"${reason}"} -->\n${who}This park is over because ${why}, but a label still pins the pull request. Finish it and remove the label, or park it again: \`${again}\``;
}
