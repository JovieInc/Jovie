import { Icon } from '@/components/atoms/Icon';
import type { ContextMenuItemType } from '@/components/organisms/table';
import type { TourDateViewModel } from '@/lib/tour-dates/types';

export interface BuildTourDateActionsCallbacks {
  readonly onEdit: (tourDate: TourDateViewModel) => void;
  readonly save?: { run: () => void; disabled: boolean; pending: boolean };
  readonly onDelete: (id: string) => void;
}

/**
 * Canonical builder for tour date action menus.
 *
 * Returns `ContextMenuItemType[]` that works with:
 * - Right-click context menus (via `TableContextMenu`)
 * - Ellipsis action button dropdowns (via `convertContextMenuItems`)
 * - Sidebar overflow menus (via `convertToCommonDropdownItems`)
 *
 * Note: Save is available only while the editor owns a draft.
 */
export function buildTourDateActions(
  tourDate: TourDateViewModel,
  callbacks: BuildTourDateActionsCallbacks
): ContextMenuItemType[] {
  const items: ContextMenuItemType[] = [
    {
      id: 'edit',
      label: 'Edit',
      icon: <Icon name='PencilLine' className='h-4 w-4' />,
      onClick: () => callbacks.onEdit(tourDate),
    },
  ];

  if (callbacks.save) {
    items.push({
      id: 'save',
      label: callbacks.save.pending ? 'Saving…' : 'Save Changes',
      onClick: callbacks.save.run,
      disabled: callbacks.save.disabled,
    });
  }

  // ── Navigation group ──
  if (tourDate.ticketUrl) {
    items.push({
      id: 'open-tickets',
      label: 'Open Ticket Link',
      icon: <Icon name='ExternalLink' className='h-4 w-4' />,
      onClick: () =>
        globalThis.open(tourDate.ticketUrl!, '_blank', 'noopener,noreferrer'),
    });
  }

  // ── Destructive group ──
  items.push(
    { type: 'separator' },
    {
      id: 'delete',
      label: 'Delete',
      icon: <Icon name='Trash2' className='h-4 w-4' />,
      onClick: () => callbacks.onDelete(tourDate.id),
      destructive: true,
    }
  );

  return items;
}
