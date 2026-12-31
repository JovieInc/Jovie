#!/usr/bin/env node
// Per-task context pack: feature-map entries, files, invariants, related PRs,
// and GBrain cards. Bounded so agents do not reread the repo.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { featuresForPath, MAP_PATH, readJson } from '../feature-map/lib.mjs';

const TOKEN_BUDGET = 3500;

export function estimateTokens(text) {
  return Math.ceil(Buffer.byteLength(text, 'utf8') / 4);
}

function parseArgs(argv) {
  const out = { format: 'markdown', issue: '', title: '', body: '', files: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--issue') out.issue = argv[++i] ?? '';
    else if (arg === '--title') out.title = argv[++i] ?? '';
    else if (arg === '--body') out.body = argv[++i] ?? '';
    else if (arg === '--format') out.format = argv[++i] ?? 'markdown';
    else if (arg === '--file') out.files.push(argv[++i] ?? '');
  }
  return out;
}

function haystack(input) {
  return `${input.issue} ${input.title} ${input.body} ${input.files.join(' ')}`.toLowerCase();
}

const STOP = new Set([
  'token',
  'start',
  'page',
  'pages',
  'index',
  'route',
  'routes',
  'test',
  'tests',
  'spec',
  'admin',
  'user',
  'users',
  'file',
  'files',
  'data',
  'json',
  'http',
  'with',
  'from',
  'that',
  'this',
  'after',
  'before',
  'into',
  'over',
  'when',
  'then',
  'than',
  'have',
  'been',
  'were',
  'will',
  'more',
  'only',
  'also',
  'just',
  'like',
  'make',
  'made',
]);

function tokens(text) {
  return new Set(
    String(text)
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(token => token.length >= 4 && !STOP.has(token))
  );
}

function featureScore(feature, input, textTokens) {
  const fileHit = input.files.some(
    file => featuresForPath({ features: [feature] }, file).length > 0
  );
  if (fileHit) return 100;
  let score = 0;
  const idTokens = tokens(feature.id);
  const titleTokens = tokens(feature.title);
  for (const token of idTokens) if (textTokens.has(token)) score += 8;
  for (const token of titleTokens) if (textTokens.has(token)) score += 4;
  for (const route of [
    ...(feature.routePrefixes ?? []),
    ...(feature.routes ?? []),
  ]) {
    for (const token of tokens(route)) if (textTokens.has(token)) score += 3;
  }
  for (const prefix of feature.prefixes ?? []) {
    for (const token of tokens(prefix)) {
      if (token === 'apps' || token === 'web') continue;
      if (textTokens.has(token)) score += 2;
    }
  }
  return score;
}

export function selectFeatures(map, input) {
  const textTokens = tokens(haystack(input));
  return (map.features ?? [])
    .map(feature => ({
      feature,
      score: featureScore(feature, input, textTokens),
    }))
    .filter(row => row.score > 0)
    .sort(
      (a, b) => b.score - a.score || a.feature.id.localeCompare(b.feature.id)
    )
    .slice(0, 4)
    .map(row => row.feature);
}

/**
 * @param {string} root
 * @param {Record<string, any>} feature
 * @param {(command: string, args?: readonly string[], options?: object) => { status: number | null, stdout?: string, error?: Error }} [run]
 */
function recentPrs(root, feature, run = spawnSync) {
  const paths = [...(feature.prefixes ?? []), ...(feature.tests ?? [])].slice(
    0,
    6
  );
  if (paths.length === 0) return [];
  const result = run(
    'git',
    ['log', '-n', '8', '--pretty=%h %s', '--', ...paths],
    {
      cwd: root,
      encoding: 'utf8',
    }
  );
  if (result.status !== 0) return [];
  return (result.stdout || '')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .slice(0, 5);
}

/**
 * @param {string} query
 * @param {(command: string, args?: readonly string[], options?: object) => { status: number | null, stdout?: string, error?: Error }} [run]
 */
function gbrainCards(query, run = spawnSync) {
  const result = run('gbrain', ['search', query.slice(0, 200)], {
    encoding: 'utf8',
    timeout: 8000,
  });
  if (result.error || result.status !== 0) {
    return {
      status: 'unavailable',
      cards: [],
      reason: result.error?.message || 'gbrain search failed',
    };
  }
  const text = (result.stdout || '').trim();
  if (!text || /0 results/i.test(text)) return { status: 'empty', cards: [] };
  return { status: 'ok', cards: text.split('\n').filter(Boolean).slice(0, 8) };
}

/**
 * @param {{
 *   root?: string,
 *   input?: { issue?: string, title?: string, body?: string, files?: string[] },
 *   map?: { features?: Array<Record<string, unknown>> },
 *   run?: (command: string, args?: readonly string[], options?: object) => { status: number | null, stdout?: string, error?: Error },
 *   now?: () => number,
 * }} [options]
 */
export function buildPack({
  root = process.cwd(),
  input = { issue: '', title: '', body: '', files: [] },
  map = existsSync(join(root, MAP_PATH))
    ? readJson(join(root, MAP_PATH))
    : { features: [] },
  run = spawnSync,
  now = () => Date.now(),
} = {}) {
  const started = now();
  const features = selectFeatures(map, input);
  const gbrain = gbrainCards(
    `${input.issue} ${input.title}`.trim() || 'jovie',
    run
  );
  const pack = {
    schema: 'jovie-context-pack/v1',
    issue: input.issue || null,
    title: input.title || null,
    features: features.map(feature => ({
      id: feature.id,
      title: feature.title,
      owner: feature.owner,
      routes: feature.routes,
      routePrefixes: feature.routePrefixes ?? [],
      prefixes: feature.prefixes,
      tests: feature.tests,
      invariants: feature.invariants ?? [],
      recent: recentPrs(root, feature, run),
    })),
    files: [
      ...new Set(
        features.flatMap(feature => [
          ...(feature.prefixes ?? []),
          ...(feature.tests ?? []),
        ])
      ),
    ].slice(0, 40),
    invariants: [
      ...new Set(features.flatMap(feature => feature.invariants ?? [])),
    ],
    gbrain,
  };
  const markdown = renderMarkdown(pack);
  const tokens = estimateTokens(markdown);
  const elapsedMs = Math.max(0, now() - started);
  return {
    ...pack,
    metrics: {
      tokens,
      elapsedMs,
      tokenBudget: TOKEN_BUDGET,
      truncated: tokens > TOKEN_BUDGET,
    },
    markdown:
      tokens > TOKEN_BUDGET ? markdown.slice(0, TOKEN_BUDGET * 4) : markdown,
  };
}

export function renderMarkdown(pack) {
  const lines = [
    `# Context pack ${pack.issue ?? ''}: ${pack.title ?? ''}`.trim(),
    '',
    'Use this pack first. Read source files it names; do not reread the repo.',
    '',
  ];
  if (pack.features.length === 0) {
    lines.push(
      'No feature-map entry matched. Fall back to targeted file search.'
    );
  }
  for (const feature of pack.features) {
    lines.push(`## ${feature.id} — ${feature.title}`);
    lines.push(`Owner: ${feature.owner}`);
    lines.push(
      `Routes: ${(feature.routePrefixes ?? feature.routes ?? []).join(', ') || '(none)'}`
    );
    lines.push(`Prefixes: ${(feature.prefixes ?? []).join(', ')}`);
    lines.push(
      `Tests: ${(feature.tests ?? []).slice(0, 8).join(', ') || '(none)'}`
    );
    if ((feature.invariants ?? []).length)
      lines.push(`Invariants: ${feature.invariants.join('; ')}`);
    if ((feature.recent ?? []).length) {
      lines.push('Recent related commits:');
      for (const row of feature.recent) lines.push(`- ${row}`);
    }
    lines.push('');
  }
  lines.push('## GBrain cards');
  if (pack.gbrain.status !== 'ok') {
    lines.push(
      `gbrain-${pack.gbrain.status}: ${pack.gbrain.reason ?? 'no cards'}`
    );
  } else {
    for (const card of pack.gbrain.cards) lines.push(`- ${card}`);
  }
  return `${lines.join('\n')}\n`;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const input = parseArgs(process.argv.slice(2));
  if (!input.title && input.issue) input.title = input.issue;
  const pack = buildPack({ input });
  if (input.format === 'json') {
    process.stdout.write(`${JSON.stringify(pack, null, 2)}\n`);
  } else {
    process.stdout.write(pack.markdown);
    process.stderr.write(
      `context-pack tokens=${pack.metrics.tokens} elapsedMs=${pack.metrics.elapsedMs}\n`
    );
  }
}
