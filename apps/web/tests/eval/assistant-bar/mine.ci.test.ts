/** Hermetic tests for failure mining: selection, ids and paraphrase checks. */
import { describe, expect, it } from 'vitest';

import { minedId, selectFailures, usableParaphrase } from './mine';

const row = (
  id: string,
  score: number | null,
  vsReference: number | null,
  tells: string[] = []
) => ({
  id,
  score,
  vsReference,
  style: { tells },
});

describe('selectFailures', () => {
  it('keeps low scores, losses and tells, worst first, once per case', () => {
    const failures = selectFailures([
      row('ok', 85, 1),
      row('low', 50, 0.5),
      row('lost', 80, 0, ['permission-closer']),
      row('low', 40, 0),
    ]);
    expect(failures.map(f => f.id)).toEqual(['low', 'lost']);
    expect(failures[0].reasons).toEqual([
      'score 40',
      'lost to frontier reference',
    ]);
  });

  it('skips ungraded rows instead of mining noise', () => {
    expect(selectFailures([row('err', null, null)])).toEqual([]);
  });
});

describe('minedId', () => {
  it('takes the next free suffix', () => {
    expect(minedId('vague-hey', new Set(['vague-hey', 'vague-hey-m1']))).toBe(
      'vague-hey-m2'
    );
  });
});

describe('usableParaphrase', () => {
  it('trims quotes and keeps the first line', () => {
    expect(usableParaphrase('hey', '"yo what should I do today"\nextra')).toBe(
      'yo what should I do today'
    );
  });

  it('rejects echoes, blanks and essays', () => {
    expect(usableParaphrase('hey', ' Hey ')).toBeNull();
    expect(usableParaphrase('hey', '')).toBeNull();
    expect(usableParaphrase('hey', 'x'.repeat(300))).toBeNull();
  });
});
