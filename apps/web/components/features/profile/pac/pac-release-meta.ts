export interface PacReleaseMetaInput {
  readonly releaseType?: string | null;
  readonly releaseDate?: Date | string | null;
}

export function formatPacReleaseMeta(
  release: PacReleaseMetaInput | null | undefined,
  fallback: string
): string {
  if (!release) return fallback;
  const typeRaw = release.releaseType?.replaceAll('_', ' ').trim();
  const typeLabel = typeRaw
    ? typeRaw === 'ep'
      ? 'EP'
      : typeRaw.charAt(0).toUpperCase() + typeRaw.slice(1)
    : null;
  let year: number | null = null;
  if (release.releaseDate) {
    const date =
      release.releaseDate instanceof Date
        ? release.releaseDate
        : new Date(release.releaseDate);
    if (!Number.isNaN(date.getTime())) {
      year = date.getUTCFullYear();
    }
  }
  const meta = [typeLabel, year ? String(year) : null]
    .filter(Boolean)
    .join(' · ');
  return meta || fallback;
}
