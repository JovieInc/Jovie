import { describe, expect, it } from 'vitest';
import { resolveReleasePromotionEntry } from './release-promotion-entry.server';

describe('release promotion entry', () => {
  it.each([{ release: 'spotify:album:123' }, { release: ['one', 'two'] }])(
    'opens the releases view for an unusable source reference ($release)',
    ({ release }) => {
      expect(
        resolveReleasePromotionEntry({ job: 'release-promotion', release })
      ).toBe('/app/library?view=releases');
    }
  );

  it.each([
    { job: ['release-promotion', 'presence'] },
    { job: 'presence', release: 'invalid' },
    { job: 'release-promotion', handle: 'megaran' },
    { job: 'release-promotion', intent_id: 'saved-intent' },
    { job: 'release-promotion', starter_prompt: 'Help me with my release' },
    { job: 'release-promotion', resume: 'return' },
    { job: 'release-promotion', plan: 'pro' },
    { job: 'release-promotion', redirect_url: '/onboarding/checkout' },
  ])('leaves other entry flows in control for %o', params => {
    expect(resolveReleasePromotionEntry(params)).toBeNull();
  });
});
