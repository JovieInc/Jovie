'use client';

import {
  Copy,
  Download,
  Eye,
  MessageCircle,
  Phone,
  UserMinus,
} from 'lucide-react';
import type { ContextMenuItemType } from '@/components/organisms/table';
import { redactUnsharedContact } from '@/lib/audience/share-gate';
import type { AudienceMember } from '@/types';
import { messageRequest } from '../audience-member-sidebar/FanMessageComposer';

// Module-level icon constants — allocated once, reused across all rows and renders.
const ICON_EYE = <Eye className='h-3.5 w-3.5' />;
const ICON_COPY = <Copy className='h-3.5 w-3.5' />;
const ICON_PHONE = <Phone className='h-3.5 w-3.5' />;
const ICON_DOWNLOAD = <Download className='h-3.5 w-3.5' />;
const ICON_USER_MINUS = <UserMinus className='h-3.5 w-3.5' />;

export interface BuildAudienceActionsCallbacks {
  readonly onViewDetails: (member: AudienceMember) => void;
  readonly onCopyEmail: (member: AudienceMember) => void;
  readonly onCopyPhone: (member: AudienceMember) => void;
  readonly onExportVCard: (member: AudienceMember) => void;
  readonly onBlock: (member: AudienceMember) => void;
  /** Whether removing a member is available (requires profileId or adapter). */
  readonly canBlock?: boolean;
}

/**
 * Canonical builder for audience member action menus.
 *
 * Returns `ContextMenuItemType[]` that works with:
 * - Right-click context menus (via `TableContextMenu`)
 * - Sidebar overflow menus (via `convertToCommonDropdownItems`)
 */
export function buildAudienceActions(
  rawMember: AudienceMember,
  callbacks: BuildAudienceActionsCallbacks
): ContextMenuItemType[] {
  const member = redactUnsharedContact(rawMember);

  const items: ContextMenuItemType[] = [
    // ── View group ──
    {
      id: 'view-details',
      label: 'View Details',
      icon: ICON_EYE,
      onClick: () => callbacks.onViewDetails(member),
    },
    ...(member.email || member.phone
      ? [
          {
            id: 'message',
            label: 'Message',
            icon: <MessageCircle className='h-3.5 w-3.5' />,
            onClick: () => {
              const request = {
                ...member,
                [messageRequest]: crypto.randomUUID(),
              };
              callbacks.onViewDetails(request);
            },
          },
        ]
      : []),
    // ── Copy group ──
    {
      id: 'copy-email',
      label: 'Copy Email',
      icon: ICON_COPY,
      onClick: () => callbacks.onCopyEmail(member),
      disabled: !member.email,
    },
    {
      id: 'copy-phone',
      label: 'Copy Phone',
      icon: ICON_PHONE,
      onClick: () => callbacks.onCopyPhone(member),
      disabled: !member.phone,
    },
  ];

  return [
    ...items,
    // ── Export group ──
    { type: 'separator' as const },
    {
      id: 'export-contact',
      label: 'Export As vCard',
      icon: ICON_DOWNLOAD,
      onClick: () => callbacks.onExportVCard(member),
    },
    // ── Destructive group ──
    ...((callbacks.canBlock ?? true)
      ? [
          { type: 'separator' as const },
          {
            id: 'remove-member',
            label: 'Remove Member',
            icon: ICON_USER_MINUS,
            onClick: () => callbacks.onBlock(member),
            destructive: true,
          },
        ]
      : []),
  ];
}
