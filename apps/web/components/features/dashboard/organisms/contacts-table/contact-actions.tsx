'use client';

import { Mail, Phone, Trash2 } from 'lucide-react';
import type { ContextMenuItemType } from '@/components/organisms/table';
import type { EditableContact } from '@/features/dashboard/hooks/useContactsManager';
import { buildCopyMenuItems } from '@/features/ui/CopyableField';

export interface BuildContactActionsCallbacks {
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

  const items: ContextMenuItemType[] = [...copyItems];

  if (contact.email) {
    const email = contact.email;
    items.push({
      id: 'open-email',
      label: 'Open Email',
      icon: <Mail />,
      onClick: () => window.location.assign('mailto:' + email),
    });
  }
  if (contact.phone) {
    const phone = contact.phone;
    items.push({
      id: 'open-phone',
      label: 'Call Phone Number',
      icon: <Phone />,
      onClick: () => window.location.assign('tel:' + phone),
    });
  }

  // ── Destructive group ──
  if (copyItems.length > 0) {
    items.push({ type: 'separator' });
  }

  items.push({
    id: 'delete',
    label: 'Delete Contact',
    icon: <Trash2 className='h-3.5 w-3.5' />,
    destructive: true,
    onClick: () => callbacks.onDelete(contact),
  });

  return items;
}
