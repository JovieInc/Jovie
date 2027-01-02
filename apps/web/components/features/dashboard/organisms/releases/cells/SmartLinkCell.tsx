'use client';

import { memo, useCallback } from 'react';
import { Icon } from '@/components/atoms/Icon';
import { toast } from '@/components/feedback';
import { CopyableUrlRow } from '@/components/molecules/CopyableUrlRow';
import { VisitorNotice } from '@/components/molecules/VisitorNotice';
import { SCHEDULED_SMART_LINK_LOCK_LABEL } from '@/features/dashboard/organisms/release-provider-matrix/smart-link-gating';
import { copyReleaseLink } from '@/features/dashboard/organisms/releases/release-actions';
import { PRO_PLAN_DISPLAY_NAME } from '@/lib/config/plan-prices';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { cn } from '@/lib/utils';
import { getBaseUrl } from '@/lib/utils/platform-detection';

interface SmartLinkCellProps {
  readonly release: ReleaseViewModel;
  /** When true, shows a locked state instead of the copyable link */
  readonly locked?: boolean;
  /** Reason the smartlink is locked — determines icon and label */
  readonly lockReason?: 'scheduled' | 'cap' | null;
}

export const SmartLinkCell = memo(function SmartLinkCell({
  release,
  locked = false,
  lockReason,
}: SmartLinkCellProps) {
  const smartLinkUrl = `${getBaseUrl()}${release.smartLinkPath}`;

  const handleCopySuccess = useCallback(() => {
    toast.success(`${release.title} smart link copied`, {
      id: `smart-link-copy-${release.id}`,
    });
  }, [release.title, release.id]);

  if (release.visitorBlocker)
    return <VisitorNotice blocker={release.visitorBlocker} />;
  if (locked) {
    const isScheduled = lockReason === 'scheduled';
    return (
      <div
        className={cn(
          'flex h-7 items-center gap-1.5 rounded-full border border-subtle bg-surface-0 px-2.5',
          'text-2xs font-[430] tracking-tight text-tertiary-token select-none transition-[background-color,border-color,color] duration-subtle'
        )}
        title={
          isScheduled
            ? SCHEDULED_SMART_LINK_LOCK_LABEL
            : `Upgrade to ${PRO_PLAN_DISPLAY_NAME} to unlock this smart link`
        }
        data-testid={`smart-link-locked-${release.id}`}
      >
        <Icon
          name={isScheduled ? 'Clock' : 'Lock'}
          className='h-3.5 w-3.5 shrink-0'
          aria-hidden='true'
        />
        <span className='truncate'>
          {isScheduled ? SCHEDULED_SMART_LINK_LOCK_LABEL : 'Smart link (Pro)'}
        </span>
      </div>
    );
  }

  return (
    <CopyableUrlRow
      url={smartLinkUrl}
      displayValue={release.smartLinkPath}
      size='sm'
      surface='flat'
      actionsVisibility='hover'
      className='w-full min-w-0'
      onCopy={() => copyReleaseLink(release)}
      onCopyError={() => toast.error('Unable to copy link')}
      onCopySuccess={handleCopySuccess}
      copyButtonTitle='Copy smart link'
      openButtonTitle='Open smart link'
    />
  );
});
