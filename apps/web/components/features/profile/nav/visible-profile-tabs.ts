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

/** Phone Home and Music follow a real catalog, not streaming destinations. */
export function hasCompactCatalogReleases(
  releases: readonly unknown[] | undefined,
  latestRelease: unknown
): boolean {
  return Boolean(releases?.length || latestRelease);
}

export function compactCatalogContentTabs(options: {
  readonly hasTourDates: boolean;
  readonly hasCatalogReleases: boolean;
  readonly catalogLoadFailed: boolean;
}) {
  return getProfileContentTabs({
    hasTourDates: options.hasTourDates,
    hasHome: options.hasCatalogReleases,
    hasMusic: options.hasCatalogReleases || options.catalogLoadFailed,
  });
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
