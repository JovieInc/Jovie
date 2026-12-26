import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const HOME_RAIL = readFileSync(
  join(process.cwd(), 'components/features/profile/ProfileHomeRail.tsx'),
  'utf8'
);

describe('public profile primary card width', () => {
  it('lets the home rail own the full canonical content width', () => {
    expect(HOME_RAIL).toContain(
      "className='flex min-w-0 shrink-0 flex-col gap-6 md:mx-auto md:w-full md:max-w-(--profile-featured-max-width)'"
    );
    expect(HOME_RAIL).not.toMatch(/profile-home-rail[\s\S]{0,220}max-w-80/);
  });

  // JOV-17949: the featured shelf replaces the large card. The rail must
  // not stack a carousel or the old PAC under Home.
  it('renders the featured shelf, never a PAC or a carousel', () => {
    expect(HOME_RAIL).toContain('ProfileFeaturedShelf');
    expect(HOME_RAIL).not.toContain('ProfilePacCard');
    expect(HOME_RAIL).not.toContain('ReleaseCatalogCarousel');
    expect(HOME_RAIL).not.toContain('EntityCarousel');
    expect(HOME_RAIL).not.toContain('profile-home-carousel');
  });
});
