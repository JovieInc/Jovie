import { toast } from '@/components/feedback';
import type { ContextMenuItemType } from '@/components/organisms/table';
import { track } from '@/lib/analytics';
import { downloadBlob } from '@/lib/utils/download';

export type WorkSurface = 'row' | 'sidebar' | 'overflow' | 'chat';
/** Only builder constants cross the analytics boundary. */
export function trackWorkMenu(
  items: ContextMenuItemType[],
  kind: string,
  surface: WorkSurface
): ContextMenuItemType[] {
  return items.map(item => {
    if ('items' in item)
      return { ...item, items: trackWorkMenu(item.items, kind, surface) };
    if (!('onClick' in item) || item.disabled) return item;
    return {
      ...item,
      onClick: () => {
        track('work_menu_action', { kind, action_id: item.id, surface });
        item.onClick();
      },
    };
  });
}

export async function downloadWorkQr(url: string) {
  try {
    const { generateQrCodeDataUrl, qrCodeDataUrlToBlob } = await import(
      '@/lib/utils/qr-code'
    );
    downloadBlob(
      qrCodeDataUrlToBlob(await generateQrCodeDataUrl(url, 1024)),
      'link-qr.png'
    );
  } catch {
    toast.error('Unable to download QR code');
  }
}

export async function downloadWorkFile(url: string, title: string) {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Download failed');
    downloadBlob(await response.blob(), title);
  } catch {
    toast.error('Unable to download file');
  }
}
