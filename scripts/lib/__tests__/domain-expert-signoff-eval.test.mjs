import { describe, expect, it } from 'vitest';
import { runDomainExpertSignoffEval } from '../domain-expert-signoff-eval.mjs';
import { isRatchetPath } from '../factory-ratchet-paths.mjs';

describe('domain-expert-signoff-eval harness', () => {
  it('passes all fixtures and meets ratchet floor', () => {
    const result = runDomainExpertSignoffEval();
    expect(result.failures).toEqual([]);
    expect(result.passed).toBeGreaterThanOrEqual(result.minPassingFixtures);
    expect(result.ok).toBe(true);
  });

  it('ratchet lockfile is registered in factory discovery', () => {
    expect(
      isRatchetPath('scripts/lib/domain-expert-signoff-eval.ratchet.json')
    ).toBe(true);
  });
});
