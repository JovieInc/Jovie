import { buildLibraryViewRoute } from '@/constants/routes';
import type { WorkAttachmentKind } from '@/lib/library/work-files';

const ATTACH_ELSEWHERE_LABELS: Record<
  Exclude<WorkAttachmentKind, 'audio' | 'unknown'>,
  string
> = {
  artwork: 'Artwork attaches to releases.',
  video: 'Videos attach from the Videos view.',
  document: 'Documents attach from the Documents view.',
  download: 'Stems and downloads attach from Downloads.',
};

export function attachElsewhereMessage(
  kind: WorkAttachmentKind,
  fileName: string
): string {
  if (kind === 'audio' || kind === 'unknown') {
    return `Jovie can't attach ${fileName} yet.`;
  }
  return `${fileName}: ${ATTACH_ELSEWHERE_LABELS[kind]}`;
}

export function attachElsewhereRoute(
  kind: WorkAttachmentKind,
  stemsHref: string | undefined
): { readonly label: string; readonly href: string } | null {
  if (kind === 'video') {
    return { label: 'Open Videos', href: buildLibraryViewRoute('videos') };
  }
  if (kind === 'document') {
    return {
      label: 'Open Documents',
      href: buildLibraryViewRoute('documents'),
    };
  }
  if (kind === 'download' && stemsHref) {
    return { label: 'Open Downloads', href: stemsHref };
  }
  return null;
}
