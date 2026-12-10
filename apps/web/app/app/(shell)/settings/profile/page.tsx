import { APP_ROUTES } from '@/constants/routes';
import { PreviewDataHydrator } from '@/features/dashboard/organisms/PreviewDataHydrator';
import { listArtistRulesForProfile } from '@/lib/artist-rules/store';
import type { ArtistRuleView } from '@/lib/artist-rules/types';
import { getCanonicalProfileDSPs } from '@/lib/profile-dsps';
import { loadAppShellRouteContext } from '../../app-shell-route-context';
import { getProfileSocialLinks } from '../../dashboard/actions';
import { ProfilePreviewOpener } from '../../dashboard/profile/ProfilePreviewOpener';
import { getVisibilityOwnerProfileId } from './_lib/owner-profile-visibility';
import { ArtistProfileContent } from './ArtistProfileContent';

export const runtime = 'nodejs';

export default async function SettingsProfilePage({
  searchParams,
}: {
  readonly searchParams: Promise<{ readonly rules?: string }>;
}) {
  const params = await searchParams;
  const routeContext = await loadAppShellRouteContext({
    route: APP_ROUTES.SETTINGS_PROFILE,
    dashboardErrorLogMessage:
      'Dashboard data load failed on settings profile page',
    dashboardErrorMessage:
      'Failed to load profile settings. Please refresh the page.',
  });
  if (!routeContext.ok) {
    return routeContext.error;
  }

  const dashboardData = routeContext.dashboardData;
  const selectedProfile = dashboardData.selectedProfile;
  const profileId = selectedProfile?.id;
  const [initialLinks, initialArtistRules, publicationProfileId] =
    await Promise.all([
      profileId ? getProfileSocialLinks(profileId).catch(() => []) : [],
      profileId
        ? listArtistRulesForProfile(profileId).catch(
            (): readonly ArtistRuleView[] => []
          )
        : [],
      getVisibilityOwnerProfileId(routeContext.userId, selectedProfile).catch(
        () => undefined
      ),
    ]);

  const connectedDSPs = dashboardData.selectedProfile
    ? getCanonicalProfileDSPs(dashboardData.selectedProfile, initialLinks)
    : [];

  return (
    <>
      <ProfilePreviewOpener />
      <PreviewDataHydrator
        initialLinks={initialLinks}
        connectedDSPs={connectedDSPs}
      />
      <ArtistProfileContent
        creatorProfileId={profileId ?? 'unavailable'}
        publicationProfileId={publicationProfileId}
        initialArtistRules={initialArtistRules}
        defaultRulesOpen={params.rules === '1'}
      />
    </>
  );
}
