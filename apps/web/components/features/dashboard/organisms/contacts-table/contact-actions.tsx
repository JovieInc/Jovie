'use client';

import { Mail, Pencil, Phone, Trash2 } from 'lucide-react';
import type { ContextMenuItemType } from '@/components/organisms/table';
import type { EditableContact } from '@/features/dashboard/hooks/useContactsManager';
import { buildCopyMenuItems } from '@/features/ui/CopyableField';

export interface BuildContactActionsCallbacks {
  readonly onEdit?: (contact: EditableContact) => void;
  readonly onDelete: (contact: EditableContact) => void;
}

/**
 * Canonical builder for contact action menus.
 *
 * Returns `ContextMenuItemType[]` that works with:
 * - Right-click context menus (via `TableContextMenu`)
 * - Ellipsis action button dropdowns (via `convertContextMenuItems`)
 * - Sidebar overflow menus (via `convertToCommonDropdownItems`)
 */
export function buildContactActions(
  contact: EditableContact,
  callbacks: BuildContactActionsCallbacks
): ContextMenuItemType[] {
  // ── Copy group ──
  const copyItems = buildCopyMenuItems([
    contact.email
      ? { id: 'email', label: 'Email', value: contact.email }
      : null,
    contact.phone
      ? { id: 'phone', label: 'Phone', value: contact.phone }
      : null,
  ]);

  const items: ContextMenuItemType[] = [];
  const { onEdit } = callbacks;
  if (onEdit)
    items.push({
      id: 'edit',
      label: 'Edit',
      icon: <Pencil />,
      onClick: () => onEdit(contact),
    });
  if (contact.email)
    items.push({
      id: 'email',
      label: 'Email',
      icon: <Mail />,
      onClick: () =>
        globalThis.location.assign(
          'mailto:' +
            encodeURIComponent(contact.email ?? '').replace('%40', '@')
        ),
    });
  if (contact.phone)
    items.push({
      id: 'call',
      label: 'Call',
      icon: <Phone />,
      onClick: () =>
        globalThis.location.assign(
          'tel:' + contact.phone?.replace(/[^+0-9*#,;]/g, '')
        ),
    });
  items.push(...copyItems);

  // ── Destructive group ──
  if (items.length > 0) {
    items.push({ type: 'separator' });
  }

  items.push({
    id: 'delete',
    label: 'Delete…',
    icon: <Trash2 className='h-3.5 w-3.5' />,
    destructive: true,
    onClick: () => callbacks.onDelete(contact),
  });

  return items.map(item =>
    'onClick' in item ? { ...item, kind: 'contact' } : item
  );
}
