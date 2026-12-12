import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'vitest';
import {
  budgetStoryShards,
  MAX_CONCURRENT_SHARDS,
  STORY_TARGET_MS,
} from '../component-story-budget.mjs';
import {
  MAX_SHARDS,
  RENDERS_PER_SHARD,
} from '../component-story-evidence-lib.mjs';

describe('shard cap versus the real story inventory', () => {
  // The cap sat at 20 while the repository grew past 8,000 renders, so every
  // planned shard overran the capture deadline, was rejected, and the evidence
  // set was never saved. The next push then paid a full cold capture again.
  // Tie the cap to the inventory so that regression fails here instead of
  // burning runner minutes on every merge.
  const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
  const STORY_GLOB = [
    'packages/**/*.stories.{tsx,ts,jsx,js}',
    'apps/web/**/*.stories.{tsx,ts,jsx,js}',
  ];
  const EXPORT_RE = /^\s*export const [A-Za-z0-9_]+/gm;

  function coldInventory() {
    const files = globSync(STORY_GLOB, { cwd: REPO_ROOT });
    const components = new Map();
    for (const file of files) {
      const stories = (
        readFileSync(resolve(REPO_ROOT, file), 'utf8').match(EXPORT_RE) ?? []
      ).length;
      components.set(
        file,
        Array.from({ length: Math.max(1, stories) }, (_, i) => `s${i}`)
      );
    }
    return components;
  }

  it('plans every cold shard inside the target at the shipped cap', () => {
    const inventory = coldInventory();
    const renders = [...inventory.values()].reduce(
      (sum, ids) => sum + ids.length * 2,
      0
    );
    assert.ok(
      renders > RENDERS_PER_SHARD,
      'inventory fixture should span several shards'
    );
    const allocation = budgetStoryShards(inventory, {}, MAX_SHARDS);
    const worst = Math.max(...allocation.map(shard => shard.estimateMs));
    assert.ok(
      worst <= STORY_TARGET_MS,
      `cold capture needs ${allocation.length} shards and the worst is ${(worst / 60_000).toFixed(1)} min, over the ${STORY_TARGET_MS / 60_000} min target at a ${MAX_SHARDS} shard cap; every shard would be rejected at the capture deadline`
    );
    assert.ok(
      allocation.length < MAX_SHARDS,
      `the ${MAX_SHARDS} shard cap is saturated for ${renders} renders; leave headroom for inventory growth`
    );
  });
});

describe('story capture concurrency bound', () => {
  // The lane used a fixed 20 shard matrix before the cap was raised. Extra
  // shards must batch rather than widen peak runner demand, or the lane trades
  // a deadline failure for runner starvation elsewhere in the queue.
  const WORKFLOW = resolve(
    import.meta.dirname,
    '..',
    '..',
    '..',
    '.github',
    'workflows',
    'visual-a11y.yml'
  );

  it('batches capture shards at the matrix concurrency the planner assumes', () => {
    const text = readFileSync(WORKFLOW, 'utf8');
    const capture = text.slice(text.indexOf('story-evidence-capture:'));
    const job = capture.slice(
      0,
      capture.indexOf('\n  component-story-evidence:')
    );
    assert.match(
      job,
      new RegExp(`max-parallel:\\s*${MAX_CONCURRENT_SHARDS}\\b`),
      `visual-a11y.yml story-evidence-capture must set max-parallel: ${MAX_CONCURRENT_SHARDS} so a wider shard matrix batches instead of widening peak concurrency`
    );
  });
});
