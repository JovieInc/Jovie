'use client';

import { StackableBadgeGroup } from '@jovie/ui';
import { MapPin } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface AudienceTouringBadgeProps {
  readonly touringCity: string | null;
  readonly showDate: string | null;
  readonly className?: string;
}

export function AudienceTouringBadge({
  touringCity,
  showDate,
  className,
}: AudienceTouringBadgeProps) {
  if (!touringCity) return null;

  const formattedDate = showDate
    ? new Date(showDate).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      })
    : null;

  const dateSuffix = formattedDate ? ` on ${formattedDate}` : '';
  const title = `Upcoming show in ${touringCity}${dateSuffix}`;

  return (
    <StackableBadgeGroup
      ariaLabel={title}
      items={[
        {
          id: touringCity,
          label: touringCity,
          icon: <MapPin className='size-3' />,
        },
      ]}
      width='auto'
      className={cn('max-w-25', className)}
      title={title}
    />
  );
}
