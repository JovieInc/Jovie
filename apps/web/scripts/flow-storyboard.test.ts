import { describe, expect, it } from 'vitest';
import { approvedFlow, diffFlow } from './flow-storyboard.mts';

describe('signup to first paid plan', () => {
  it('detects the retired free screen on only the returning paid mobile branch', () => {
    const stale = approvedFlow.map(frame =>
      frame.id === 'returning-paid-mobile'
        ? { ...frame, screen: 'upgrade' }
        : frame
    );
    for (let run = 0; run < 5; run++) {
      expect(diffFlow(approvedFlow)).toEqual([]);
      expect(diffFlow(stale)).toEqual([
        { id: 'returning-paid-mobile', kind: 'stale', known: false },
      ]);
    }
  });

  it('distinguishes missing, duplicated and extra frames from changed routes', () => {
    const [first, second, third, ...rest] = approvedFlow;
    expect(
      diffFlow([
        first,
        first,
        { ...second, route: '/waitlist' },
        { ...third, id: 'legacy' },
        ...rest,
      ])
    ).toEqual([
      { id: first.id, kind: 'extra', known: false },
      { id: second.id, kind: 'stale', known: false },
      { id: 'legacy', kind: 'extra', known: false },
      { id: third.id, kind: 'missing', known: false },
    ]);
  });

  it('flags reordering without cascading after a missing frame', () => {
    const [first, second, ...rest] = approvedFlow;
    expect(diffFlow([second, first, ...rest])).toEqual([
      { id: first.id, kind: 'order', known: false },
    ]);
  });
});
