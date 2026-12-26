'use client';

import { Download, UserMinus } from 'lucide-react';
import { TableRowActionBar } from '../molecules/TableRowActionBar';

export interface AudienceQuickActionsCellProps {
  readonly onExport: () => void;
  /** Legacy callback name for removing a member from the audience. */
  readonly onBlock: () => void;
  readonly className?: string;
}

export function AudienceQuickActionsCell({
  onExport,
  onBlock,
  className,
}: AudienceQuickActionsCellProps) {
  return (
    <TableRowActionBar
      className={className}
      visibility='hover'
      overflowAriaLabel='Audience member actions'
      // Both verbs fit the shared primary capacity — no overflow strip.
      maxPrimary={2}
      actions={[
        {
          id: 'export',
          label: 'Export Contact',
          icon: Download,
          priority: 10,
          placement: 'primary',
          onClick: onExport,
        },
        {
          id: 'remove',
          label: 'Remove From Audience…',
          icon: UserMinus,
          priority: 20,
          placement: 'primary',
          variant: 'destructive',
          onClick: onBlock,
        },
      ]}
    />
  );
}
