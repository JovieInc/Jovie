'use client';

import type { ProfileAlertOptInVariant } from '@/lib/flags/contracts';
import type { Artist } from '@/types/db';
import { ProfileInlineNotificationsCTA } from './ProfileInlineNotificationsCTA';
import type { NotificationSource, NotificationSourceContext } from './types';

interface TwoStepNotificationsCTAProps {
  readonly artist: Artist;
  readonly startExpanded?: boolean;
  readonly presentation?: 'overlay' | 'inline' | 'modal' | 'drawer';
  readonly portalContainer?: HTMLElement | null;
  readonly onFlowClosed?: () => void;
  readonly onSubscriptionActivated?: () => void;
  readonly experimentVariant?: ProfileAlertOptInVariant;
  readonly source?: NotificationSource;
  readonly sourceContext?: NotificationSourceContext;
}

export function TwoStepNotificationsCTA({
  artist,
  startExpanded = false,
  presentation,
  portalContainer,
  onFlowClosed,
  onSubscriptionActivated,
  experimentVariant,
  source,
  sourceContext,
}: TwoStepNotificationsCTAProps) {
  return (
    <ProfileInlineNotificationsCTA
      artist={artist}
      variant='button'
      presentation={presentation ?? (startExpanded ? 'inline' : 'overlay')}
      portalContainer={portalContainer}
      autoOpen={startExpanded}
      hideTrigger={presentation === 'drawer'}
      onFlowClosed={onFlowClosed}
      onSubscriptionActivated={onSubscriptionActivated}
      experimentVariant={experimentVariant}
      source={source}
      sourceContext={sourceContext}
    />
  );
}
