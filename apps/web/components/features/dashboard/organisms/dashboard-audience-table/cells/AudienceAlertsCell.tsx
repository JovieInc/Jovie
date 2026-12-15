'use client';

// @coverage-via apps/web/components/features/dashboard/organisms/dashboard-audience-table/cells/AudienceAlertsCell.test.tsx

import { StackableBadgeGroup } from '@jovie/ui';
import { Bell, Mail, MessageSquare } from 'lucide-react';
import { memo } from 'react';
import type { AudienceAlertChannel, AudienceMember } from '@/types';

export interface AudienceAlertsCellProps {
  readonly member: AudienceMember;
}

const CHANNEL_LABEL: Record<AudienceAlertChannel, string> = {
  sms: 'SMS',
  email: 'Email',
  push: 'Web push',
};

const CHANNEL_MARK = {
  sms: MessageSquare,
  email: Mail,
  push: Bell,
} satisfies Record<AudienceAlertChannel, typeof Bell>;

/**
 * Renders the audience member's alert state, sourced from denormalized
 * columns on `audience_members` (JOV-1842). Hidden when no confirmed
 * subscriptions exist — phone/email presence alone no longer implies SMS/
 * email status.
 */
export const AudienceAlertsCell = memo(function AudienceAlertsCell({
  member,
}: AudienceAlertsCellProps) {
  const channels = member.activeAlertChannels ?? [];
  const isActive = Boolean(member.hasActiveAlerts) && channels.length > 0;

  if (!isActive) {
    return <span className='sr-only'>No alerts</span>;
  }

  const label = `Alerts on: ${channels.map(channel => CHANNEL_LABEL[channel]).join(', ')}`;

  return (
    <StackableBadgeGroup
      ariaLabel={label}
      title={label}
      maxVisible={2}
      onClick={event => {
        if (
          event.target instanceof Element &&
          event.target.closest('button, [role="dialog"]')
        ) {
          event.stopPropagation();
        }
      }}
      onKeyDown={event => event.stopPropagation()}
      className='w-full'
      items={channels.map(channel => {
        const Mark = CHANNEL_MARK[channel];
        return {
          id: channel,
          label: CHANNEL_LABEL[channel],
          icon: <Mark className='size-3' />,
        };
      })}
    />
  );
});
