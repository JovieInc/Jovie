import type { ProfilePrimaryTab } from '@/features/profile/contracts';
import {
  type BottomTabKey,
  getPermittedPublicProfileNavigation,
} from '@/lib/profile/route-config';

/** A tab that holds content and swipes: every destination but Home. */
export type ProfileContentTab = Exclude<BottomTabKey, 'profile'>;

export type VisibleProfileTabOptions = Readonly<{
  hasTourDates: boolean;
  hasMusic?: boolean;
  /** Phone Home is the featured shelf. Hide it when there is no release. */
  hasHome?: boolean;
}>;

/** The destinations a profile shows, in strip order (JOV-14241, JOV-17936, JOV-17949). */
export function getVisibleProfileTabs({
  hasTourDates,
  hasMusic = true,
  hasHome = true,
}: VisibleProfileTabOptions) {
  return getPermittedPublicProfileNavigation().filter(
    tab =>
      (tab.id !== 'profile' || hasHome) &&
      (tab.id !== 'tour' || hasTourDates) &&
      (tab.id !== 'listen' || hasMusic)
  );
}

/** The swipeable tabs in strip order: every visible tab but Home. */
export function getProfileContentTabs(
  options: VisibleProfileTabOptions
): ProfileContentTab[] {
  return getVisibleProfileTabs(options)
    .map(tab => tab.id)
    .filter((id): id is ProfileContentTab => id !== 'profile');
}

/** First tab a person actually has, used when Home is not offered. */
export function getFirstVisibleProfileTab(
  options: VisibleProfileTabOptions
): BottomTabKey {
  return getVisibleProfileTabs(options)[0]?.id ?? 'about';
}

/** Phone Home and Music follow a real catalog, not streaming destinations. */
export function hasCompactCatalogReleases(
  releases: readonly unknown[],
  latestRelease: unknown
): boolean {
  return releases.length > 0 || Boolean(latestRelease);
}

export function compactCatalogTabVisibility(options: {
  readonly hasTourDates: boolean;
  readonly hasCatalogReleases: boolean;
  readonly catalogLoadFailed: boolean;
}): VisibleProfileTabOptions {
  return {
    hasTourDates: options.hasTourDates,
    hasHome: options.hasCatalogReleases,
    hasMusic: options.hasCatalogReleases || options.catalogLoadFailed,
  };
}

export function resolveCompactVisiblePrimaryTab(options: {
  readonly offeredPrimaryTab: ProfilePrimaryTab;
  readonly hasCatalogReleases: boolean;
  readonly catalogLoadFailed: boolean;
  readonly hasTourDates: boolean;
}): ProfilePrimaryTab {
  if (
    !options.hasCatalogReleases &&
    (options.offeredPrimaryTab === 'profile' ||
      (options.offeredPrimaryTab === 'listen' && !options.catalogLoadFailed))
  ) {
    return getFirstVisibleProfileTab(
      compactCatalogTabVisibility(options)
    ) as ProfilePrimaryTab;
  }
  return options.offeredPrimaryTab;
}

export function compactCatalogContentTabs(
  options: Parameters<typeof compactCatalogTabVisibility>[0]
) {
  return getProfileContentTabs(compactCatalogTabVisibility(options));
}

export function shouldHideEmptyCatalogTabs(options: {
  readonly isDesktopLayout: boolean;
  readonly catalogLoadFailed: boolean;
  readonly hasCatalogReleases: boolean;
}): boolean {
  return (
    !options.isDesktopLayout &&
    !options.catalogLoadFailed &&
    !options.hasCatalogReleases
  );
}
