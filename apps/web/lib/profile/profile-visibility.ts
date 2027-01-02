import {
  isPublicationPending,
  readClaimVerification,
} from '@/lib/claim/claim-verification';

/** Who can open the page right now, and why when nobody can. */
export type ProfileVisibility = 'public' | 'pending' | 'private';

export function profileVisibility(profile: {
  readonly isPublic?: boolean | null;
  readonly settings?: unknown;
}): ProfileVisibility {
  if (profile.isPublic) return 'public';
  // Verifying again does not bring back a page that was taken down.
  if (readClaimVerification(profile.settings)?.status === 'taken_down') {
    return 'private';
  }
  return isPublicationPending(profile.settings) ? 'pending' : 'private';
}

/** One wording for the same state in chat, the side panel and save receipts. */
export const PROFILE_VISIBILITY_LABEL: Record<ProfileVisibility, string> = {
  public: 'Public',
  pending: 'Private until we confirm it’s you',
  private: 'Private',
};
