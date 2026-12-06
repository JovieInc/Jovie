import { APP_ROUTES, buildLibraryViewRoute } from '@/constants/routes';
import { isCanonicalUuid } from '@/lib/auth/profile-access';

// Existing claim, onboarding, win-back and explicit offer links keep their
// entry contract even if a campaign parameter is appended to the URL.
const EXISTING_ENTRY_PARAMS = [
  'handle',
  'intent_id',
  'starter_prompt',
  'resume',
  'plan',
  'redirect_url',
] as const;

export function resolveReleasePromotionEntry(
  params: Readonly<Record<string, string | string[] | undefined>>
): string | null {
  if (
    params.job !== 'release-promotion' ||
    EXISTING_ENTRY_PARAMS.some(key => params[key] !== undefined)
  ) {
    return null;
  }

  // The identifier is a selection hint. The composer checks admission and
  // ownership and looks it up within the selected profile's catalog.
  if (isCanonicalUuid(params.release)) {
    return `${APP_ROUTES.LIBRARY}?promotion=${params.release.toLowerCase()}`;
  }

  return buildLibraryViewRoute('releases');
}
