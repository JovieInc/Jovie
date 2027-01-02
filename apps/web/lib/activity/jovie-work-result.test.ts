// @vitest-environment node
/** What Jovie refuses to call a win (JOV-16929). */
import { expect, it } from 'vitest';
import {
  day,
  entry,
  measured,
  NOW,
  proof,
  right,
  wrong,
} from '@/tests/fixtures/jovie-work-record';
import {
  decideJovieWorkResult,
  type JovieWorkRecordInput,
} from './jovie-work-record';

it.each([
  ['no before', { before: null }, 'cant_tell'],
  [
    'one baseline day',
    {
      winProof: { ...proof, beforeChecks: [wrong('05-02'), wrong('05-02')] },
    },
    'changed',
  ],
  [
    'a right try before',
    {
      winProof: {
        ...proof,
        beforeChecks: [
          wrong('05-02'),
          { ...wrong('05-03'), tries: [false, true, false] },
        ],
      },
    },
    'changed',
  ],
  [
    'a method written late',
    { winProof: { ...proof, methodWrittenAt: day('05-04') } },
    'changed',
  ],
  [
    'halves under two weeks apart',
    {
      winProof: {
        ...proof,
        split: { ...proof.split, secondHalfFixedAt: day('05-18') },
      },
    },
    'changed',
  ],
  [
    'no second check two weeks later',
    { winProof: { ...proof, afterChecks: [right('05-07'), right('05-20')] } },
    'changed',
  ],
  [
    'a wrong try after',
    {
      winProof: {
        ...proof,
        afterChecks: [
          right('05-07'),
          { ...right('05-21'), tries: [true, true, false] },
        ],
      },
    },
    'changed',
  ],
  [
    'an answer that quotes another page',
    {
      winProof: {
        ...proof,
        afterChecks: [
          right('05-07'),
          { ...right('05-21'), quotesFixedPage: false },
        ],
      },
    },
    'changed',
  ],
  [
    'a cause review before the last check',
    {
      winProof: {
        ...proof,
        nothingElseExplainsIt: {
          ...proof.nothingElseExplainsIt,
          checkedAt: day('05-20'),
        },
      },
    },
    'changed',
  ],
  [
    'no checks at all',
    { winProof: { ...proof, beforeChecks: [], afterChecks: [] } },
    'changed',
  ],
  ['a failed step', { stepStatus: 'failed', winProof: proof }, 'cant_tell'],
  [
    'proof that work ran, not what it did',
    {
      after: { ...measured(3, '05-21'), kind: 'execution' },
      winProof: proof,
    },
    'cant_tell',
  ],
  [
    'two different methods',
    {
      after: { ...measured(3, '05-21'), method: 'Another way' },
      winProof: proof,
    },
    'cant_tell',
  ],
] as [string, Partial<JovieWorkRecordInput>, string][])(
  'never calls %s a win',
  (_name, over, expected) => {
    expect(
      decideJovieWorkResult({ ...entry({ winProof: proof }), ...over }, NOW)
    ).toBe(expected);
  }
);
