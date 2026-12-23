import { describe, expect, it } from 'vitest';
import { shouldShowAudienceFullList } from './contacts-workspace';

describe('shouldShowAudienceFullList', () => {
  it('opens the overview by default', () => {
    expect(shouldShowAudienceFullList({ tab: 'audience' })).toBe(false);
  });

  it('opens the full list for list=all', () => {
    expect(shouldShowAudienceFullList({ tab: 'audience', list: 'all' })).toBe(
      true
    );
  });

  it.each([
    'view',
    'segments',
    'sort',
    'direction',
    'page',
    'pageSize',
    'panel',
  ])('keeps historic %s deep links on the full list', key => {
    expect(shouldShowAudienceFullList({ tab: 'audience', [key]: 'x' })).toBe(
      true
    );
  });
});
