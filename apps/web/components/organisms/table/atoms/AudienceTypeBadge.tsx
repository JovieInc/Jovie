'use client';

import { StackableBadgeGroup } from '@jovie/ui';
import { Ghost, Mail, MessageSquare, ShoppingBag } from 'lucide-react';
import type { ReactNode } from 'react';
import { ProviderIcon } from '@/components/atoms/ProviderIcon';
import type { AudienceMemberType } from '@/types';

export interface AudienceTypeBadgeProps {
  readonly type: AudienceMemberType;
  readonly className?: string;
}

const TYPE_MARKS: Record<AudienceMemberType, ReactNode> = {
  anonymous: <Ghost className='size-3' />,
  email: <Mail className='size-3' />,
  sms: <MessageSquare className='size-3' />,
  spotify: <ProviderIcon provider='spotify' className='size-3' />,
  customer: <ShoppingBag className='size-3' />,
};

const TYPE_LABELS: Record<AudienceMemberType, string> = {
  anonymous: 'Anonymous',
  email: 'Email',
  sms: 'SMS',
  spotify: 'Spotify',
  customer: 'Customer',
};

export function AudienceTypeBadge({ type, className }: AudienceTypeBadgeProps) {
  return (
    <StackableBadgeGroup
      items={[{ id: type, label: TYPE_LABELS[type], icon: TYPE_MARKS[type] }]}
      width='auto'
      className={className}
    />
  );
}
