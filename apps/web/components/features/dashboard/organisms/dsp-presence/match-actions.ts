import type { DspPresenceItem } from '@/app/app/(shell)/dashboard/presence/actions';
import type { ContextMenuItemType } from '@/components/organisms/table';
import { PROVIDER_LABELS } from '@/features/dashboard/atoms/DspProviderIcon';

interface Callbacks {
  enabled: boolean;
  busy: boolean;
  confirm: (id: string) => void;
  reject: (id: string) => void;
  remove: (match: DspPresenceItem) => void;
}
export function buildMatchActions(item: DspPresenceItem, callbacks: Callbacks) {
  const actions: ContextMenuItemType[] = [];
  const url = item.externalArtistUrl;
  if (url)
    actions.push({
      id: 'open',
      label: 'View On ' + PROVIDER_LABELS[item.providerId],
      onClick: () => {
        window.open(url, '_blank', 'noopener,noreferrer');
      },
    });
  if (!callbacks.enabled) return actions;
  const disabled = callbacks.busy;
  if (item.status === 'suggested') {
    actions.push(
      {
        id: 'confirm',
        label: 'Confirm',
        disabled,
        onClick: () => callbacks.confirm(item.matchId),
      },
      {
        id: 'reject',
        label: 'Reject',
        disabled,
        onClick: () => callbacks.reject(item.matchId),
      }
    );
  } else if (
    item.status === 'confirmed' ||
    item.status === 'auto_confirmed' ||
    item.matchSource === 'manual'
  ) {
    actions.push({
      id: 'remove',
      label: 'Remove Platform',
      destructive: true,
      disabled,
      onClick: () => callbacks.remove(item),
    });
  }
  return actions;
}
