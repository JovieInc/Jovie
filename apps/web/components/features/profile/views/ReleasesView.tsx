'use client';

// @coverage-via apps/web/tests/unit/profile/ReleasesView.test.tsx

import { ProfileSongRows, type ProfileSongRowsProps } from './ProfileSongRows';

export type ReleasesViewProps = ProfileSongRowsProps;

export function ReleasesView({
  dataTestId = 'profile-mode-drawer-releases',
  ...props
}: ReleasesViewProps) {
  return <ProfileSongRows {...props} dataTestId={dataTestId} />;
}
