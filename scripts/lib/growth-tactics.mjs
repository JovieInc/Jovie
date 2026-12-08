/**
 * Growth tactic registry (canon/growth-tactics.jsonl) and its coverage ledger
 * (canon/growth-tactic-sources.json).
 *
 * Tim, 2026-12-05: extract every Growth Hacker TV transcript into "a growth
 * tactic registry our agents can always pull from" and "flag any ideas we
 * should ship fast".
 *
 * One tactic per line, deduped across videos: a second video that teaches the
 * same tactic adds a source to the existing line instead of a new line. The
 * coverage ledger lists every video on each source channel with its status, so
 * "how much is done" is always one count away.
 *
 * Pure module: load, validate, search and render. CLI: scripts/growth-tactics.mjs.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const TACTICS_SCHEMA = 'jovie-growth-tactics/v1';
export const SOURCES_SCHEMA = 'jovie-growth-tactic-sources/v1';
export const TACTICS_PATH = 'canon/growth-tactics.jsonl';
export const SOURCES_PATH = 'canon/growth-tactic-sources.json';
export const INDEX_PATH = 'docs/growth/TACTICS.md';

export const CHANNELS = Object.freeze([
  'seo',
  'referral',
  'content',
  'email',
  'community',
  'product-led',
  'paid',
  'partnerships',
  'marketplace',
  'pricing',
  'social',
  'pr',
  'outreach',
  'support',
  'analytics',
  'research',
]);
export const FUNNEL_STAGES = Object.freeze([
  'acquisition',
  'activation',
  'conversion',
  'retention',
  'referral',
  'revenue',
]);
export const EFFORTS = Object.freeze(['low', 'medium', 'high']);
export const COSTS = Object.freeze(['free', 'low', 'medium', 'high']);
export const VIDEO_STATUSES = Object.freeze([
  'extracted',
  'pending',
  'no-transcript',
  'no-tactics',
]);

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/u;
const TIMESTAMP = /^\d{1,2}:\d{2}(?::\d{2})?(?:-\d{1,2}:\d{2}(?::\d{2})?)?$/u;

export function parseJsonl(text) {
  const lines = text.split('\n').filter(l => l.trim());
  const [header, ...entries] = lines.map(l => JSON.parse(l));
  return { header, entries };
}

export function loadTactics(root) {
  return parseJsonl(readFileSync(join(root, TACTICS_PATH), 'utf8'));
}

export function loadSources(root) {
  return JSON.parse(readFileSync(join(root, SOURCES_PATH), 'utf8'));
}

/** Every video id across all source channels, mapped to its ledger entry. */
export function videoIndex(sources) {
  const index = new Map();
  for (const channel of sources.sources ?? [])
    for (const video of channel.videos ?? [])
      index.set(video.videoId, { ...video, channel: channel.id });
  return index;
}

const str = v => typeof v === 'string' && v.trim().length > 0;

export function validateTactic(t) {
  const problems = [];
  const at = `tactic ${t?.id ?? '?'}`;
  if (!str(t?.id) || !ID.test(t.id))
    problems.push(`${at}: id must be kebab-case`);
  for (const field of ['name', 'mechanism', 'evidence'])
    if (!str(t?.[field])) problems.push(`${at}: ${field} is required`);
  if (!CHANNELS.includes(t?.channel))
    problems.push(`${at}: unknown channel ${t?.channel}`);
  if (!FUNNEL_STAGES.includes(t?.funnelStage))
    problems.push(`${at}: unknown funnelStage ${t?.funnelStage}`);
  if (!EFFORTS.includes(t?.effort))
    problems.push(`${at}: unknown effort ${t?.effort}`);
  if (!COSTS.includes(t?.cost)) problems.push(`${at}: unknown cost ${t?.cost}`);
  if (!Array.isArray(t?.sources) || t.sources.length === 0)
    problems.push(`${at}: needs at least one source`);
  for (const s of t?.sources ?? []) {
    if (!VIDEO_ID.test(s?.videoId ?? ''))
      problems.push(`${at}: bad source videoId ${s?.videoId}`);
    if (!TIMESTAMP.test(s?.timestamp ?? ''))
      problems.push(`${at}: source timestamp must look like 3:53 or 3:53-4:43`);
  }
  const fit = t?.jovieFit;
  if (!Number.isInteger(fit?.score) || fit.score < 1 || fit.score > 5)
    problems.push(`${at}: jovieFit.score must be 1-5`);
  if (!str(fit?.note)) problems.push(`${at}: jovieFit.note is required`);
  const rank = t?.fastShipRank;
  if (
    rank !== null &&
    rank !== undefined &&
    (!Number.isInteger(rank) || rank < 1)
  )
    problems.push(`${at}: fastShipRank must be a positive integer or null`);
  return problems;
}

export function validateRegistry(tactics, sources) {
  const problems = [];
  if (tactics.header?.schema !== TACTICS_SCHEMA)
    problems.push(`${TACTICS_PATH}: header schema must be ${TACTICS_SCHEMA}`);
  if (sources?.schema !== SOURCES_SCHEMA)
    problems.push(`${SOURCES_PATH}: schema must be ${SOURCES_SCHEMA}`);
  const videos = videoIndex(sources);
  const ids = new Set();
  const names = new Set();
  const ranks = new Set();
  const cited = new Map();
  for (const t of tactics.entries) {
    problems.push(...validateTactic(t));
    if (ids.has(t.id)) problems.push(`tactic ${t.id}: duplicate id`);
    ids.add(t.id);
    const name = String(t.name ?? '').toLowerCase();
    if (names.has(name))
      problems.push(
        `tactic ${t.id}: duplicate name, merge the sources instead`
      );
    names.add(name);
    if (Number.isInteger(t.fastShipRank)) {
      if (ranks.has(t.fastShipRank))
        problems.push(
          `tactic ${t.id}: fastShipRank ${t.fastShipRank} is taken`
        );
      ranks.add(t.fastShipRank);
    }
    for (const s of t.sources ?? []) {
      const video = videos.get(s.videoId);
      if (!video)
        problems.push(
          `tactic ${t.id}: source ${s.videoId} is not in the coverage ledger`
        );
      else if (video.status !== 'extracted')
        problems.push(
          `tactic ${t.id}: source ${s.videoId} is not marked extracted`
        );
      if (!cited.has(s.videoId)) cited.set(s.videoId, new Set());
      cited.get(s.videoId).add(t.id);
    }
  }
  const seen = new Set();
  for (const channel of sources.sources ?? []) {
    for (const { videoId } of channel.videos ?? []) {
      if (seen.has(videoId)) problems.push(`video ${videoId}: listed twice`);
      seen.add(videoId);
    }
  }
  for (const [videoId, video] of videos) {
    if (!VIDEO_ID.test(videoId)) problems.push(`video ${videoId}: bad id`);
    if (!VIDEO_STATUSES.includes(video.status))
      problems.push(`video ${videoId}: unknown status ${video.status}`);
    const listed = [...(video.tactics ?? [])].sort();
    const actual = [...(cited.get(videoId) ?? [])].sort();
    if (video.status === 'extracted' && actual.length === 0)
      problems.push(
        `video ${videoId}: extracted but no tactic cites it (use no-tactics)`
      );
    if (JSON.stringify(listed) !== JSON.stringify(actual))
      problems.push(
        `video ${videoId}: tactics list must be ${JSON.stringify(actual)}`
      );
  }
  return problems;
}

export function coverage(sources) {
  const counts = { total: 0 };
  for (const status of VIDEO_STATUSES) counts[status] = 0;
  for (const video of videoIndex(sources).values()) {
    counts.total += 1;
    counts[video.status] += 1;
  }
  return counts;
}

/** Fast-ship flags first (by rank), then by Jovie fit, effort and name. */
export function rankTactics(entries) {
  const effort = t => EFFORTS.indexOf(t.effort);
  return [...entries].sort((a, b) => {
    const ra = Number.isInteger(a.fastShipRank) ? a.fastShipRank : Infinity;
    const rb = Number.isInteger(b.fastShipRank) ? b.fastShipRank : Infinity;
    if (ra !== rb) return ra - rb;
    if (b.jovieFit.score !== a.jovieFit.score)
      return b.jovieFit.score - a.jovieFit.score;
    if (effort(a) !== effort(b)) return effort(a) - effort(b);
    return a.name.localeCompare(b.name);
  });
}

/**
 * Every query word must appear somewhere in the tactic (case-insensitive).
 * @param {Array<any>} entries
 * @param {string | undefined} query
 * @param {{ channel?: string, stage?: string }} filters
 */
export function searchTactics(entries, query, { channel, stage } = {}) {
  const words = String(query ?? '')
    .toLowerCase()
    .split(/\s+/u)
    .filter(Boolean);
  return rankTactics(
    entries.filter(t => {
      if (channel && t.channel !== channel) return false;
      if (stage && t.funnelStage !== stage) return false;
      const hay = JSON.stringify(t).toLowerCase();
      return words.every(w => hay.includes(w));
    })
  );
}

export const watchUrl = (videoId, timestamp) => {
  const start = String(timestamp ?? '').split('-')[0];
  const parts = start.split(':').map(Number);
  const seconds = parts.reduce((acc, n) => acc * 60 + n, 0);
  return `https://www.youtube.com/watch?v=${videoId}${seconds ? `&t=${seconds}s` : ''}`;
};

const cell = v =>
  String(v ?? '')
    .replaceAll('|', '\\|')
    .replaceAll('\n', ' ');

export function renderIndex(tactics, sources) {
  const videos = videoIndex(sources);
  const counts = coverage(sources);
  const ranked = rankTactics(tactics.entries);
  const fast = ranked.filter(t => Number.isInteger(t.fastShipRank));
  const sourceLine = s => {
    const v = videos.get(s.videoId);
    const who = v?.guest ?? v?.title ?? s.videoId;
    return `[${cell(who)} ${s.timestamp}](${watchUrl(s.videoId, s.timestamp)})`;
  };
  const out = [
    '# Growth tactics',
    '',
    `<!-- Generated by node scripts/growth-tactics.mjs --write from ${TACTICS_PATH} and ${SOURCES_PATH}. Do not edit by hand. -->`,
    '',
    `Registry: \`${TACTICS_PATH}\` (one deduped tactic per line). Coverage: \`${SOURCES_PATH}\`.`,
    'Search: `node scripts/growth-tactics.mjs search <words> [--channel seo] [--stage conversion]`.',
    "A tactic is an idea, not approval: outbound, spend, pricing and public posts still need Tim's yes.",
    '',
    `Coverage: ${counts.extracted} of ${counts.total} videos extracted, ${counts.pending} pending, ${counts['no-transcript']} without a transcript, ${counts['no-tactics']} with no tactic. ${tactics.entries.length} tactics.`,
    '',
    '## Ship fast',
    '',
    'Ranked by expected impact on the first paid signup against effort.',
    '',
  ];
  fast.forEach(t =>
    out.push(
      `${t.fastShipRank}. **${cell(t.name)}** (${t.effort} effort): ${cell(t.jovieFit.note)}`
    )
  );
  out.push(
    '',
    '## All tactics',
    '',
    '| Tactic | Channel | Stage | Effort / cost | Fit | Source |',
    '|---|---|---|---|---|---|'
  );
  for (const t of ranked)
    out.push(
      `| **${cell(t.name)}** (\`${t.id}\`): ${cell(t.mechanism)} | ${t.channel} | ${t.funnelStage} | ${t.effort} / ${t.cost} | ${t.jovieFit.score}/5 | ${t.sources.map(sourceLine).join('<br>')} |`
    );
  out.push('');
  return out.join('\n');
}
