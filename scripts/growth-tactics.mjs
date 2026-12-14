#!/usr/bin/env node
/**
 *   node scripts/growth-tactics.mjs [--check | --write]
 *   node scripts/growth-tactics.mjs search <words> [--channel <c>] [--stage <s>] [--json]
 *   node scripts/growth-tactics.mjs coverage [--pending]
 *
 * Validates the growth tactic registry and its coverage ledger, checks that
 * docs/growth/TACTICS.md is the rendered index (--write regenerates it),
 * searches tactics, and reports coverage (--pending lists videos still to extract).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  coverage,
  INDEX_PATH,
  loadSources,
  loadTactics,
  renderIndex,
  searchTactics,
  validateRegistry,
  videoIndex,
} from './lib/growth-tactics.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = name => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const tactics = loadTactics(root);
const sources = loadSources(root);

if (args[0] === 'search') {
  const words = [];
  for (let i = 1; i < args.length; i += 1) {
    if (args[i].startsWith('--')) {
      if (args[i] !== '--json') i += 1;
      continue;
    }
    words.push(args[i]);
  }
  const hits = searchTactics(tactics.entries, words.join(' '), {
    channel: flag('--channel'),
    stage: flag('--stage'),
  });
  if (args.includes('--json')) console.log(JSON.stringify(hits, null, 1));
  else
    for (const t of hits)
      console.log(
        `${t.id} [${t.channel}/${t.funnelStage}, ${t.effort}, fit ${t.jovieFit.score}/5]\n  ${t.mechanism}\n  Jovie: ${t.jovieFit.note}\n`
      );
  process.exit(0);
}

if (args[0] === 'coverage') {
  console.log(JSON.stringify(coverage(sources)));
  if (args.includes('--pending'))
    for (const v of videoIndex(sources).values())
      if (v.status === 'pending')
        console.log(`${v.videoId}\t${v.duration}\t${v.title}`);
  process.exit(0);
}

const problems = validateRegistry(tactics, sources);
const rendered = renderIndex(tactics, sources);
const docPath = resolve(root, INDEX_PATH);
if (args.includes('--write')) writeFileSync(docPath, rendered);
else {
  let current = '';
  try {
    current = readFileSync(docPath, 'utf8');
  } catch {}
  if (current !== rendered)
    problems.push(
      `${INDEX_PATH} is stale: run node scripts/growth-tactics.mjs --write`
    );
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(
  `growth tactics ok: ${tactics.entries.length} tactics, ${JSON.stringify(coverage(sources))}`
);
