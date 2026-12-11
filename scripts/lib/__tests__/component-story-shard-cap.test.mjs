import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'vitest';
import {
  budgetStoryShards,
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
