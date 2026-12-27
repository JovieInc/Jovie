'use client';

import { useEffect } from 'react';
import { useProfileNotifications } from '@/components/organisms/profile-shell/ProfileNotificationsContext';
import { useFanConfirmation } from '@/lib/notifications/fan-confirmation-client';

/** Follows this browser's sign-up and turns the page's alert state on once confirmed. */
export function useConfirmedAlerts(artistId: string) {
  const confirmation = useFanConfirmation(artistId);
  const { view, email } = confirmation;
  const { setSubscribedChannels, setState, setSubscriptionDetails } =
    useProfileNotifications();
  useEffect(() => {
    if (view !== 'confirmed' || !email) return;
    setSubscribedChannels(prev => ({ ...prev, email: true }));
    setSubscriptionDetails(prev => ({ ...prev, email }));
    setState('success');
  }, [view, email, setSubscribedChannels, setSubscriptionDetails, setState]);
  return confirmation;
}
