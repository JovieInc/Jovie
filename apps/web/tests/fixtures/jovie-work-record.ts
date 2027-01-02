/** Two made-up artists and their evidence for the Jovie Work record tests. */
import type { JovieWorkRecordInput } from '@/lib/activity/jovie-work-record';

export const NOW = new Date('2026-06-30T12:00:00.000Z');
export const ALMA = {
  userId: '00000000-0000-4000-8000-0000000000a1',
  profileId: '00000000-0000-4000-8000-0000000000a2',
};
export const BRAM = {
  userId: '00000000-0000-4000-8000-0000000000b1',
  profileId: '00000000-0000-4000-8000-0000000000b2',
};

export const day = (date: string) => `2026-${date}T09:00:00.000Z`;
export const measured = (value: number | string, date: string) => ({
  value,
  method: 'Ask the same question three times',
  source: 'https://example.com/check',
  measuredAt: day(date),
  kind: 'observation' as const,
});
export const wrong = (date: string) => ({
  checkedAt: day(date),
  source: 'https://example.com/check',
  tries: [false, false, false] as [boolean, boolean, boolean],
});
export const right = (date: string) => ({
  checkedAt: day(date),
  source: 'https://example.com/check',
  tries: [true, true, true] as [boolean, boolean, boolean],
  quotesFixedPage: true,
});
export const proof = {
  methodWrittenAt: day('05-01'),
  beforeChecks: [wrong('05-02'), wrong('05-03')],
  split: {
    pickedAtRandomAt: day('05-04'),
    firstHalfFixedAt: day('05-05'),
    secondHalfFixedAt: day('05-19'),
    half: 'first' as const,
  },
  afterChecks: [right('05-07'), right('05-21')],
  nothingElseExplainsIt: {
    kind: 'causal' as const,
    source: 'https://example.com/review',
    checkedAt: day('05-22'),
  },
};

export const entry = (
  over: Partial<JovieWorkRecordInput> = {}
): JovieWorkRecordInput => ({
  creatorProfileId: ALMA.profileId,
  workItemId: 'growth:song-page',
  title: 'Fixed a song page',
  stepStatus: 'done',
  why: 'The page named the wrong writer.',
  before: measured(0, '05-03'),
  after: measured(3, '05-21'),
  betterWhen: 'higher',
  ...over,
});

export const RESULT_CASES: Record<string, Partial<JovieWorkRecordInput>> = {
  win: { winProof: proof },
  changed: {},
  no_change: { after: measured(0, '05-21') },
  worse: { before: measured(3, '05-03'), after: measured(1, '05-21') },
  waiting: { after: null, measureDueAt: day('07-14') },
  cant_tell: { before: null },
};
