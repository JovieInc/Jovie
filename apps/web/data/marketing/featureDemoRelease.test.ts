import { describe, expect, it } from 'vitest';
import { DEMO_ARTIST_RELEASES } from '@/lib/demo-artist-releases';
import { FEATURE_DEMO_RELEASE } from './featureDemoRelease';

describe('FEATURE_DEMO_RELEASE', () => {
  it('takes its slug, type and year from the demo release record', () => {
    const record = DEMO_ARTIST_RELEASES.find(
      release => release.title === FEATURE_DEMO_RELEASE.title
    );
    expect(record).toBeDefined();
    expect(FEATURE_DEMO_RELEASE.slug).toBe(record?.slug);
    expect(FEATURE_DEMO_RELEASE.details).toBe(
      `Album, ${record?.releaseDate.slice(0, 4)}`
    );
    expect(record?.releaseType).toBe('album');
  });
});
