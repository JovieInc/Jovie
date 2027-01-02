import { globSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { expect, it } from 'vitest';

// Inventory artist-shell address construction and outgoing actions, including
// callbacks and copy controls. An extra use even in a reviewed file needs review.
const roots = [
  'app/app/(shell)',
  'components/shell',
  'components/features/dashboard',
  'components/features/opportunity-inbox',
  'components/features/library-asset-share',
  'components/organisms/release-sidebar',
  'components/organisms/user-button',
  'components/organisms/sidebar-identity-group',
  'hooks',
];
const sinks =
  /(?:href\s*[:=]|url=\{|\.open\(|\.writeText\(|\bcopy\()[^\n]*(?:smartLink|profileUrl|profilePath|profileHref|shopPageUrl|tipUrl|visitorUrl|artist\.handle|usernameNormalized)|getProfileUrl\(|BASE_URL\}\/\$\{|\x60\/\$\{(?:username|artist\.handle|handle)\}|buildSmartLinkPath\(|\.smartLinkPath\b/g;
const surfaces = roots.flatMap(root =>
  globSync('**/*.{ts,tsx}', { cwd: root })
    .filter(
      file =>
        !/(?:^|\/)(?:admin|onboarding[^/]*|__tests__)\/|\.(?:test|spec|stories|fixtures)\.|fixture/.test(
          file
        )
    )
    .flatMap(file => {
      const source = readFileSync(root + '/' + file, 'utf8');
      const count = source.match(sinks)?.length ?? 0;
      return count ? [{ file: basename(file), count, source }] : [];
    })
);
it('requires review of every new public address or action', () => {
  expect(
    surfaces.find(entry => entry.file === 'ArtistProfileContent.tsx')?.source
  ).toContain('profileVisitorBlocker(artist)');
  expect(
    surfaces.map(({ file, count }) => file + ' ' + count).sort()
  ).toMatchInlineSnapshot(`
   [
     "ArtistProfileContent.tsx 1",
     "ChatEntityRightPanelHost.tsx 2",
     "DashboardMobileTabs.tsx 1",
     "EarningsTab.tsx 2",
     "HomeCatalogOverview.tsx 2",
     "LibraryAssetShareSurface.tsx 1",
     "LibrarySurface.tsx 1",
     "ProfileSmartLinkAnalytics.tsx 1",
     "ReleaseEditDialog.tsx 1",
     "ReleaseSmartLinkAnalytics.tsx 7",
     "ReleaseTrackList.tsx 1",
     "ShellReleaseRow.tsx 2",
     "ShopifyStoreCard.tsx 2",
     "SidebarIdentityGroup.tsx 1",
     "SmartLinkCell.tsx 3",
     "TrackDetailPanel.tsx 2",
     "TrackSidebar.tsx 4",
     "exportReleases.ts 2",
     "header-search-client.ts 2",
     "header-search-results.ts 1",
     "home-catalog.ts 1",
     "library-data.ts 1",
     "library-entity-actions.ts 1",
     "links-data.ts 1",
     "links-model.ts 3",
     "release-actions.tsx 3",
     "useProfileData.ts 1",
     "useReleaseSidebar.ts 1",
     "useUserButton.ts 1",
   ]
 `);
});

// These leaves consume addresses checked at their owning boundary. All other
// producers must use the decision directly. An extra sink still fails above.
const boundaries: Record<string, string> = {
  'DashboardMobileTabs.tsx': 'hooks/useProfileData.ts',
  'SidebarIdentityGroup.tsx': 'hooks/useProfileData.ts',
  'ProfileSmartLinkAnalytics.tsx':
    'components/features/dashboard/organisms/profile-contact-sidebar/ProfileContactSidebarSections.tsx',
  'links-model.ts': 'app/app/(shell)/links/links-data.ts',
  'header-search-client.ts': 'app/api/search/header/route.ts',
  'useReleaseSidebar.ts':
    'components/features/dashboard/organisms/releases/release-actions.tsx',
};
it.each(
  surfaces.filter(
    ({ file }) =>
      !['ReleaseEditDialog.tsx', 'LibraryAssetShareSurface.tsx'].includes(file)
  )
)('$file checks publication at its owning boundary', ({ file, source }) => {
  const owner = boundaries[file];
  const code = owner ? readFileSync(owner, 'utf8') : source;
  expect(code).toMatch(
    /profileVisitorBlocker|visitorBlocker|isPublicLink|visitorReleasePath|<VisitorNotice/
  );
});
