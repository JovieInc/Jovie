import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadRegistry } from '../automation-registry.mjs';
import {
  loadLedgerBaseline,
  staleLedgerExemptions,
  validateLedgerCoverage,
} from '../fleet-ledger-coverage.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const registry = loadRegistry(repoRoot);

describe('fleet run ledger coverage (JOV-17527)', () => {
  const baseline = loadLedgerBaseline(repoRoot);
  const empty = { ...baseline, grandfathered: [] };
  const live = overrides => ({
    id: 'gem:new-loop',
    status: 'live',
    ...overrides,
  });

  it('holds for the committed registry', () => {
    expect(validateLedgerCoverage(registry, baseline)).toEqual([]);
  });

  it('blocks a new automation with no ledger writes', () => {
    const errors = validateLedgerCoverage({ entries: [live()] }, empty);
    expect(errors.join('\n')).toMatch(/must write the fleet run ledger/);
  });

  it('accepts a new automation that declares its ledger agent', () => {
    const entry = live({ ledger: { agent: 'gem-new-loop' } });
    expect(validateLedgerCoverage({ entries: [entry] }, empty)).toEqual([]);
  });

  it('rejects a malformed or shared ledger agent', () => {
    const errors = validateLedgerCoverage(
      {
        entries: [
          live({ ledger: { agent: 'Bad Agent' } }),
          live({ id: 'a', ledger: { agent: 'same' } }),
          live({ id: 'b', ledger: { agent: 'same' } }),
        ],
      },
      empty
    );
    expect(errors.some(e => e.includes('lowercase slug'))).toBe(true);
    expect(errors.some(e => e.includes('already used by a'))).toBe(true);
  });

  it('is shrink-only: a paid-down or retired grandfathered id is a hint, not a failure', () => {
    const entry = live({ ledger: { agent: 'gem-new-loop' } });
    const list = {
      ...baseline,
      grandfathered: [entry.id, 'gone:id', 'gem:old'],
    };
    const entries = [entry, live({ id: 'gem:old' })];
    expect(validateLedgerCoverage({ entries }, list)).toEqual([]);
    expect(staleLedgerExemptions({ entries }, list)).toEqual([
      entry.id,
      'gone:id',
    ]);
  });
});
