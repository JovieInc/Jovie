import {
  type BottomTabKey,
  getPermittedPublicProfileNavigation,
} from '@/lib/profile/route-config';

/** A tab that holds content and swipes: every destination but Home. */
export type ProfileContentTab = Exclude<BottomTabKey, 'profile'>;

/** The destinations a profile shows, in strip order (JOV-14241, JOV-17936). */
export function getVisibleProfileTabs({
  hasTourDates,
  hasMusic = true,
}: Readonly<{ hasTourDates: boolean; hasMusic?: boolean }>) {
  return getPermittedPublicProfileNavigation().filter(
    tab =>
      (tab.id !== 'tour' || hasTourDates) && (tab.id !== 'listen' || hasMusic)
  );
}

/** The swipeable tabs in strip order: every visible tab but Home. */
export function getProfileContentTabs(
  options: Readonly<{ hasTourDates: boolean; hasMusic?: boolean }>
): ProfileContentTab[] {
  return getVisibleProfileTabs(options)
    .map(tab => tab.id)
    .filter((id): id is ProfileContentTab => id !== 'profile');
}
