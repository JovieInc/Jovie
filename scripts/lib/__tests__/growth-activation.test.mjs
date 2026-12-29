import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  isCanonicalActivationMetric,
  loadGrowthActivation,
  validateGrowthActivation,
} from '../growth-activation.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

describe('growth activation number', () => {
  const loaded = loadGrowthActivation(repoRoot);

  it('loads and validates the committed canon', () => {
    expect(validateGrowthActivation(loaded)).toEqual([]);
    expect(loaded.activation?.id).toBe('activated_creators');
  });

  it('rejects experiments that score on a different metric', () => {
    expect(isCanonicalActivationMetric('claimed within 14 days', loaded)).toBe(
      false
    );
    expect(isCanonicalActivationMetric('activated_creators', loaded)).toBe(
      true
    );
  });
});
