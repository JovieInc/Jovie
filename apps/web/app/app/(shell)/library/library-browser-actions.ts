import { toast } from '@/components/feedback';
import { copyToClipboard } from '@/hooks/useClipboard';

export function defaultOpenUrl(url: string): void {
  globalThis.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * Copy a value. With a `label` the copy is confirmed or its failure named, so
 * a share pick from a nested menu never leaves the creator guessing.
 */
export function defaultCopyText(value: string, label?: string): void {
  if (!label) {
    void globalThis.navigator?.clipboard?.writeText(value);
    return;
  }
  void copyToClipboard(value).then(copied => {
    if (copied) {
      toast.success(`Copied ${label}`);
    } else {
      toast.error(`Could not copy ${label}`, {
        description: 'Try again or copy it from the row.',
      });
    }
  });
}
