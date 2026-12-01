export const PROFILE_CLAIM_RELEASE_EMAILS_COPY =
  'Your profile is ready. Claim it to turn on release emails.';

export function buildProfileClaimHref(handle: string): string {
  return `/${encodeURIComponent(handle)}/claim?next=auth`;
}
