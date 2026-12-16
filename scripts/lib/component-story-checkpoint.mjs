import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { storyReceiptProblem } from './component-evidence.mjs';
import { mergeStoryCosts } from './component-story-budget.mjs';
import { reusableReceipts } from './component-story-evidence-lib.mjs';

export function readStoryCheckpointJson(dir, file) {
  try {
    return JSON.parse(readFileSync(join(dir, file), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    return null;
  }
}

function completePair(visual, a11y, storyIds) {
  if (!Array.isArray(visual?.stories)) return false;
  const expected = storyIds ?? visual.stories.map(s => s?.id);
  const ids = new Set(expected);
  if (ids.size !== expected.length) return false;
  const matches = receipt =>
    receipt?.status === 'pass' &&
    !receipt.retry &&
    !storyReceiptProblem(receipt) &&
    receipt.sourceHash === visual.sourceHash &&
    JSON.stringify(receipt.renderInputs) ===
      JSON.stringify(visual.renderInputs) &&
    receipt.stories.length === ids.size &&
    new Set(receipt.stories.map(s => s.id)).size === ids.size &&
    receipt.stories.every(s => ids.has(s.id));
  return matches(visual) && matches(a11y);
}

export function collectStoryCheckpoint(attempt, dirs, prior) {
  const pairs = new Map();
  const seen = new Set();
  for (const dir of dirs) {
    if (readStoryCheckpointJson(dir, 'attempt.json') !== attempt) continue;
    const visual = readStoryCheckpointJson(dir, 'visual.json')?.components;
    const a11y = readStoryCheckpointJson(dir, 'a11y.json')?.components;
    for (const path of Object.keys(visual ?? {})) {
      if (seen.has(path)) pairs.delete(path);
      else if (completePair(visual[path], a11y?.[path]))
        pairs.set(path, { visual: visual[path], a11y: a11y[path] });
      seen.add(path);
    }
  }
  if (!pairs.size) return null;
  for (const [path, visual] of Object.entries(prior.visual)) {
    const a11y = prior.a11y[path];
    if (!seen.has(path) && completePair(visual, a11y))
      pairs.set(path, { visual, a11y });
  }
  return Object.fromEntries(pairs);
}

export function prepareStoryReuse(prior, checkpoint, inputs, selected, dir) {
  const canonical = reusableReceipts(prior, inputs);
  const candidates = { visual: {}, a11y: {} };
  for (const [path, pair] of Object.entries(checkpoint ?? {})) {
    if (
      canonical.has(path) ||
      !selected.has(path) ||
      !completePair(pair?.visual, pair?.a11y, selected.get(path))
    )
      continue;
    candidates.visual[path] = pair.visual;
    candidates.a11y[path] = pair.a11y;
  }
  const recovered = reusableReceipts(candidates, inputs);
  for (const [path, pair] of recovered) {
    prior.visual[path] = pair.visual;
    prior.a11y[path] = pair.a11y;
  }
  mkdirSync(dir, { recursive: true });
  for (const type of ['visual', 'a11y'])
    writeFileSync(
      join(dir, `${type}.json`),
      JSON.stringify({ components: prior[type] })
    );
  return recovered.size;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [attempt, priorDir, outDir, ...shards] = process.argv.slice(2);
  const prior = {
    visual: readStoryCheckpointJson(priorDir, 'visual.json')?.components ?? {},
    a11y: readStoryCheckpointJson(priorDir, 'a11y.json')?.components ?? {},
  };
  const checkpoint = collectStoryCheckpoint(attempt, shards, prior);
  if (checkpoint) {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'receipts.json'), JSON.stringify(checkpoint));
    const current = shards.filter(
      dir => readStoryCheckpointJson(dir, 'attempt.json') === attempt
    );
    writeFileSync(
      join(outDir, 'timings.json'),
      JSON.stringify(
        mergeStoryCosts(
          ...[priorDir, ...current].map(dir =>
            readStoryCheckpointJson(dir, 'timings.json')
          )
        )
      )
    );
  }
  console.log(
    `Retry checkpoint: ${Object.keys(checkpoint ?? {}).length} paired components.`
  );
}
