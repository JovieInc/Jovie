import { describe, expect, it } from 'vitest';
import {
  formatCompactAge,
  inboxRowPreview,
  linearIssueHref,
} from './inbox-row';

const now = Date.parse('2026-12-22T12:00:00Z');

describe('inbox row', () => {
  it.each([
    ['2026-12-22T11:59:50Z', '1m'],
    ['2026-12-22T07:00:00Z', '5h'],
    ['2026-12-19T12:00:00Z', '3d'],
    ['2026-11-17T12:00:00Z', '5w'],
    ['not a date', ''],
  ])('shows %s as %j', (createdAt, age) => {
    expect(formatCompactAge(createdAt, now)).toBe(age);
  });

  it('previews words, never image or link markup', () => {
    expect(
      inboxRowPreview({
        body: '![a](/x.png)\n\n## Ready\n- **Pick** [one](https://x.test)',
      })
    ).toBe('Ready Pick one');
  });

  it('links only Linear cases to their issue', () => {
    const evidence = ['https://linear.app/jovie/issue/JOV-1'];
    const source = { system: 'linear' as const, id: '1', revision: null };
    expect(linearIssueHref({ source, evidence })).toBe(evidence[0]);
    expect(
      linearIssueHref({ source: { ...source, system: 'summer' }, evidence })
    ).toBeNull();
  });
});
