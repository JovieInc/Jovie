import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('PR visual capture routing for brand glyph data (JOV-7140)', () => {
  it('routes brand glyph data to the public profile that renders it', () => {
    expect(
      routeChangedFiles([
        'apps/web/lib/social-icons/icon-data.ts',
        'apps/web/lib/social-icons/normalize.ts',
      ])
    ).toEqual({
      shouldReview: true,
      routes: ['/demo/showcase/public-profile'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });
});

describe('PR visual capture routing for DSP image sizing (JOV-8737)', () => {
  it('routes DSP image routing to the public profile that renders the art', () => {
    expect(routeChangedFiles(['apps/web/lib/utils/dsp-images.ts'])).toEqual({
      shouldReview: true,
      routes: ['/demo/showcase/public-profile'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });
});

describe('PR visual capture routing for Presence (JOV-7140)', () => {
  it('routes Presence workspace and surface logic to the Presence fixture', () => {
    expect(
      routeChangedFiles([
        'apps/web/app/app/(shell)/profiles/ProfilesWorkspace.tsx',
        'apps/web/lib/profile-surfaces/workspace.ts',
        'apps/web/lib/screen-cert/PresenceProfilesRenderFixture.tsx',
      ]).routes
    ).toEqual(['/renders/surfaces/presence-connections']);
  });

  it('routes Fix Photo sync rail stories to the Presence fixture', () => {
    expect(
      routeChangedFiles([
        'apps/web/components/features/presence/PresencePhotoSyncRail.stories.tsx',
      ])
    ).toEqual({
      shouldReview: true,
      routes: ['/renders/surfaces/presence-connections'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });

  it('keeps public profile files on the public profile capture', () => {
    expect(
      routeChangedFiles(['apps/web/components/profile/ProfileHeader.tsx'])
        .routes
    ).toEqual(['/demo/showcase/public-profile']);
  });
});
