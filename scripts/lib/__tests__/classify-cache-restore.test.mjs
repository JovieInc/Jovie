// ci-lane: script-contract-vitest group=classify-cache-restore
import { describe, expect, it } from 'vitest';
import { classifyNodeModulesCacheRestore } from '../../../.github/actions/setup-node-pnpm/classify-cache-restore.mjs';

describe('classifyNodeModulesCacheRestore', () => {
  it('classifies exact restores as hits that must not re-save', () => {
    expect(
      classifyNodeModulesCacheRestore({
        lookupHit: 'true',
        lookupMatched: 'primary',
        restoreHit: 'true',
        restoreMatched: 'primary',
        lookupOutcome: 'success',
        restoreOutcome: 'success',
      })
    ).toEqual({
      class: 'hit',
      saveEligible: false,
      reason: 'exact_primary_restore',
    });
  });

  it('classifies lookup-found + empty restore as interrupted (egress/quota)', () => {
    // Hosted #27458: Cache hit for primary, download stalled, Cache not found.
    expect(
      classifyNodeModulesCacheRestore({
        lookupHit: 'true',
        lookupMatched: 'primary',
        restoreHit: 'false',
        restoreMatched: '',
        lookupOutcome: 'success',
        restoreOutcome: 'success',
      })
    ).toEqual({
      class: 'interrupted',
      saveEligible: false,
      reason: 'lookup_found_restore_empty',
    });
  });

  it('keeps true misses save-eligible for bounded cold path seeding', () => {
    expect(
      classifyNodeModulesCacheRestore({
        lookupHit: 'false',
        lookupMatched: '',
        restoreHit: 'false',
        restoreMatched: '',
        lookupOutcome: 'success',
        restoreOutcome: 'success',
      })
    ).toEqual({
      class: 'miss',
      saveEligible: true,
      reason: 'lookup_and_restore_empty',
    });
  });

  it('classifies restore-keys trees as partial and save-eligible', () => {
    expect(
      classifyNodeModulesCacheRestore({
        lookupHit: 'false',
        lookupMatched: 'prior',
        restoreHit: 'false',
        restoreMatched: 'prior',
        lookupOutcome: 'success',
        restoreOutcome: 'success',
      })
    ).toEqual({
      class: 'partial',
      saveEligible: true,
      reason: 'restore_keys_tree',
    });
  });
});
