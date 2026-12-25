import { toast } from '@/components/feedback';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { requestReleaseCopy } from '@/lib/library/artist-copy';
import { resolveItemLink } from '@/lib/library/item-link';

// Only the clipboard receives the result. Keep it out of menu props,
// analytics, and clipboard fallbacks that put text into the DOM.
export async function copyReleaseLink(release: ReleaseViewModel) {
  const { profileId, id: releaseId, title, smartLinkPath: path } = release;
  const url =
    profileId === 'demo-profile' || profileId === 'demo-founder-profile'
      ? resolveItemLink(path)?.plain
      : await requestReleaseCopy({ profileId, releaseId, title, path });
  if (!url) throw new Error('Link unavailable');
  await navigator.clipboard.writeText(url);
}

export async function copyReleaseFromMenu(release: ReleaseViewModel) {
  try {
    await copyReleaseLink(release);
    toast.success(`${release.title} smart link copied`, {
      id: `smart-link-copy-${release.id}`,
    });
  } catch {
    toast.error('Unable to copy link');
  }
}
