import { expect, it, vi } from 'vitest';
import { buildAnalyticsActions } from './analytics-actions';

it('changes the live range and only offers sharing for an empty audience', () => {
  const change = vi.fn();
  const items = buildAnalyticsActions(false, change);
  for (const item of items) if (item.type === 'action') item.onClick();
  expect(change.mock.calls).toEqual([['7d'], ['30d']]);
  expect(buildAnalyticsActions(true)).toMatchObject([{ id: 'share' }]);
});
