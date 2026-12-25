import { parseTaskDate } from '@/lib/tasks/task-due-date';

export interface ReleaseTimingInput {
  readonly releaseDate: Date | string | null | undefined;
  readonly status?: string | null;
}

/**
 * Whether the music is already out. A release date decides when there is
 * one. Without a date, only a release marked `released` counts as out, so a
 * draft or scheduled plan still gets its launch work.
 */
export function isReleaseOut(
  release: ReleaseTimingInput,
  options?: { readonly now?: Date }
): boolean {
  const releaseDate = parseTaskDate(release.releaseDate);
  if (releaseDate) {
    return releaseDate.getTime() <= (options?.now ?? new Date()).getTime();
  }
  return release.status === 'released';
}
