'use client';

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useProfileNotifications } from '@/components/organisms/profile-shell/ProfileNotificationsContext';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { ProfileInlineNotificationsCTA } from '@/features/profile/artist-notifications-cta/ProfileInlineNotificationsCTA';
import type { NotificationSourceContext } from '@/features/profile/artist-notifications-cta/types';
import { useConfirmedAlerts } from '@/features/profile/useConfirmedAlerts';
import type { Artist } from '@/types/db';
import type { ReleaseAlertsStatus } from './ReleaseAlerts';
import { ReleaseNotificationsProvider } from './ReleaseNotificationsProvider';

export interface ReleaseAlertsPanelProps {
  readonly artist: Artist;
  readonly releaseId?: string;
  /** Rises by one each time the fan asks for the sheet. */
  readonly openRequest: number;
  readonly onStatusChange: (status: ReleaseAlertsStatus) => void;
  readonly onClosed: () => void;
}

/**
 * The fan alerts sheet on a release page. Loaded only when a fan reaches for
 * the button or has joined from this browser before, so the page stays light.
 */
export function ReleaseAlertsPanel(props: ReleaseAlertsPanelProps) {
  return (
    <QueryProvider>
      <ReleaseNotificationsProvider artist={props.artist}>
        <ReleaseAlertsSheet {...props} />
      </ReleaseNotificationsProvider>
    </QueryProvider>
  );
}

function ReleaseAlertsSheet({
  artist,
  releaseId,
  openRequest,
  onStatusChange,
  onClosed,
}: ReleaseAlertsPanelProps) {
  const { hydrationStatus, subscribedChannels } = useProfileNotifications();
  const { view } = useConfirmedAlerts(artist.id);
  const reveal = useRef<(() => void) | null>(null);
  const wasOpen = useRef(false);
  const joined = Boolean(
    subscribedChannels.email || subscribedChannels.sms || view === 'confirmed'
  );
  const settled = joined ? 'on' : 'off';
  const status = hydrationStatus === 'checking' ? 'checking' : settled;

  useEffect(() => onStatusChange(status), [onStatusChange, status]);
  useEffect(() => {
    if (openRequest > 0) reveal.current?.();
  }, [openRequest]);

  const registerReveal = useCallback((next: () => void) => {
    reveal.current = next;
  }, []);
  const handleOpenChange = useCallback(
    (open: boolean) => {
      if (wasOpen.current && !open) onClosed();
      wasOpen.current = open;
    },
    [onClosed]
  );
  const sourceContext = useMemo<NotificationSourceContext>(
    () => ({
      currentTab: 'music',
      ctaLocation: 'release_page',
      intent: 'music_alerts',
      releaseId,
    }),
    [releaseId]
  );

  return (
    <ProfileInlineNotificationsCTA
      artist={artist}
      presentation='drawer'
      hideTrigger
      source='release_page'
      sourceContext={sourceContext}
      onRegisterReveal={registerReveal}
      onFlowOpenChange={handleOpenChange}
    />
  );
}
