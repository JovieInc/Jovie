'use client';

// @coverage-via apps/web/tests/unit/dashboard/audience-table/AudienceActionCell.test.tsx

import { IconButton, SimpleTooltip } from '@jovie/ui';
import { type MouseEvent, memo, useCallback } from 'react';
import { Icon } from '@/components/atoms/Icon';
import type { AudienceMember } from '@/types';
import { useAudienceTableStableContext } from '../AudienceTableContext';
import {
  canMessageAudienceMember,
  getAudienceDisplayName,
} from '../row-contract';

export interface AudienceActionCellProps {
  readonly member: AudienceMember;
}

export const AudienceActionCell = memo(function AudienceActionCell({
  member,
}: AudienceActionCellProps) {
  const { onSendNotification } = useAudienceTableStableContext();
  const canCopyContact = canMessageAudienceMember(member);

  const handleClick = useCallback(
    (event: MouseEvent) => {
      // A row action never also activates the row.
      event.stopPropagation();
      if (!canCopyContact) {
        return;
      }
      onSendNotification(member);
    },
    [member, onSendNotification, canCopyContact]
  );

  if (!canCopyContact) {
    return <span className='sr-only'>No shared contact details to copy</span>;
  }

  const displayName = getAudienceDisplayName(member);

  return (
    <div className='flex justify-end'>
      <SimpleTooltip content='Copy contact'>
        <IconButton
          variant='secondary'
          size='xs'
          ariaLabel={`Copy contact for ${displayName}`}
          onClick={handleClick}
        >
          {/* size=xs owns [&_svg] 12px — dense TableIconButton already did. */}
          <Icon name='Copy' aria-hidden />
        </IconButton>
      </SimpleTooltip>
    </div>
  );
});
