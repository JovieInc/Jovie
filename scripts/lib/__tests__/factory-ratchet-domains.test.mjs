import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  boardRows,
  checkCandidates,
  lockRuleFor,
  lockWin,
  missingLockRules,
  missingProtectedChecks,
  selfEditViolations,
  stampRegistry,
} from '../factory-ratchet-domains.mjs';
import {
  checkRegistry,
  emitRegistry,
  loadRegistry,
} from '../factory-ratchet-registry.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

describe('factory ratchet domains', () => {
  it('supports domain kinds, lock rules, and board fields', () => {
    const registry = loadRegistry(repoRoot);
    expect(registry.selfEdit).toBe('forbidden');
    expect(registry.swarm).toBe('held');
    expect(missingLockRules(registry)).toEqual([]);
    const kinds = new Set(registry.entries.map(entry => entry.kind));
    expect(kinds.has('performance')).toBe(true);
    expect(kinds.has('reliability')).toBe(true);
    expect(kinds.has('quality')).toBe(true);
    expect(kinds.has('cost')).toBe(true);
    expect(kinds.has('marketing')).toBe(false);
    const merges = registry.entries.find(
      entry => entry.id === 'merges-per-hour-24h'
    );
    expect(merges?.kind).toBe('performance');
    expect(merges?.lockRule).toBe('grow-only');
    expect(lockRuleFor('lower')).toBe('shrink-only');
    const emit = emitRegistry(registry, repoRoot);
    expect(emit.board.length).toBeGreaterThan(10);
    for (const row of emit.board) {
      expect(row).toEqual(
        expect.objectContaining({
          direction: expect.any(String),
          target: expect.anything(),
          freshness: expect.any(String),
          owner: expect.any(String),
        })
      );
      expect(row).toHaveProperty('value');
      expect(row).toHaveProperty('projection');
    }
    expect(checkRegistry(repoRoot)).toEqual([]);
  });

  it('keeps the weekly candidates file short, ranked, and Tim-relayed', () => {
    expect(checkCandidates(repoRoot)).toEqual([]);
  });

  it('locks a win and refuses a self-edit of ratchet checks', () => {
    expect(lockWin(0.1, 0.08, 'shrink-only')).toEqual({
      ok: true,
      locked: 0.08,
    });
    expect(lockWin(0.08, 0.09, 'shrink-only').ok).toBe(false);
    expect(lockWin(3.5, 3.6, 'grow-only').ok).toBe(true);
    expect(lockWin(3.6, 3.4, 'grow-only').ok).toBe(false);
    expect(
      selfEditViolations(['scripts/lib/factory-ratchet-registry.mjs'])
    ).toEqual(['scripts/lib/factory-ratchet-registry.mjs']);
    expect(missingProtectedChecks(repoRoot)).toEqual([]);
    const stamped = stampRegistry({
      entries: [{ id: 'x', direction: 'higher', kind: 'named-metric' }],
    });
    expect(stamped.entries[0].kind).toBe('quality');
    expect(stamped.entries[0].lockRule).toBe('grow-only');
    expect(boardRows(stamped)[0].projection).toBeNull();
  });
});
