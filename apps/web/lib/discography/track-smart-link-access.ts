export function trackSmartLinkRequiresFutureAccess(
  releaseDate: Date | string | null | undefined,
  canAccessFutureReleases: boolean,
  now = Date.now()
): boolean {
  return (
    !canAccessFutureReleases &&
    releaseDate != null &&
    new Date(releaseDate).getTime() > now
  );
}
