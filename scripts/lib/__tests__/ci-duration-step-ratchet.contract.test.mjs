import { describe, expect, it } from 'vitest';
import {
  checkStepRatchet,
  extractStepSamples,
  validateStepSeries,
} from '../ci-duration-step-ratchet.mjs';

const baseline = {
  steps: {
    install: { p95Seconds: 32, marginFraction: 0.2 },
    build: { p95Seconds: 68, marginFraction: 0.2 },
    coldStart: { p95Seconds: 45, marginFraction: 0.2 },
    structuralRemaining: { p95Seconds: 190, marginFraction: 0.2 },
  },
};

function job(name, started, completed, steps) {
  return {
    name,
    started_at: started,
    completed_at: completed,
    steps,
  };
}

function step(name, started, completed, conclusion = 'success') {
  return {
    name,
    started_at: started,
    completed_at: completed,
    conclusion,
  };
}

describe('extractStepSamples', () => {
  it('reads install, build, cold start, and the slowest remaining structural wall', () => {
    const samples = extractStepSamples([
      job(
        'Build + Layout (combined)',
        '2026-12-30T17:53:21Z',
        '2026-12-30T17:55:38Z',
        [
          step(
            'Run actions/checkout@abc',
            '2026-12-30T17:53:23Z',
            '2026-12-30T17:53:33Z'
          ),
          step(
            'Run ./.github/actions/setup-node-pnpm',
            '2026-12-30T17:53:33Z',
            '2026-12-30T17:53:55Z'
          ),
          step(
            'Build exact combined head',
            '2026-12-30T17:54:06Z',
            '2026-12-30T17:55:14Z'
          ),
        ]
      ),
      job(
        'ci-fast (remaining shard 1/3)',
        '2026-12-30T17:53:21Z',
        '2026-12-30T17:58:28Z',
        [
          step(
            'Run structural ci-fast lane',
            '2026-12-30T17:54:20Z',
            '2026-12-30T17:58:28Z'
          ),
        ]
      ),
      job(
        'ci-fast (remaining shard 2/3)',
        '2026-12-30T17:53:21Z',
        '2026-12-30T17:59:42Z',
        [
          step(
            'Run structural ci-fast lane',
            '2026-12-30T17:54:54Z',
            '2026-12-30T17:59:37Z'
          ),
        ]
      ),
    ]);
    expect(samples.install).toBe(22);
    expect(samples.build).toBe(68);
    expect(samples.coldStart).toBe(34);
    expect(samples.structuralRemaining).toBe(283);
  });
});

describe('checkStepRatchet', () => {
  it('accepts samples under the ceiling and rejects a regression', () => {
    const within = checkStepRatchet(
      {
        install: [22, 24],
        build: [68, 70],
        coldStart: [34, 40],
        structuralRemaining: [150, 160],
      },
      baseline
    );
    expect(within.ok).toBe(true);

    const over = checkStepRatchet(
      {
        install: [22],
        build: [68],
        coldStart: [34],
        structuralRemaining: [283],
      },
      baseline
    );
    expect(over.ok).toBe(false);
    expect(
      over.rows.find(row => row.name === 'structuralRemaining')?.reason
    ).toBe('exceeds ceiling');
  });

  it('requires every named series on the baseline', () => {
    expect(validateStepSeries({ slo: {} })).toContain(
      'missing required key: steps'
    );
  });
});
