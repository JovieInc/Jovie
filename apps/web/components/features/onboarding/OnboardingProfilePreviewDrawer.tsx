'use client';

import { IconButton } from '@jovie/ui';
import { X } from 'lucide-react';
import { useEffect } from 'react';
import { EntitySidebarShell } from '@/components/molecules/drawer/EntitySidebarShell';
import { OnboardingProfileRail } from './OnboardingProfileRail';
import type { OnboardingProfilePreviewControls } from './onboarding-profile-preview';
import type { OnboardingProfileBuilderState } from './onboardingProfileRailState';

/** The shell keeps this rail mounted after first use, retaining dismissal motion. */
export function OnboardingProfilePreviewDrawer({
  controls,
  state,
}: Readonly<{
  controls: OnboardingProfilePreviewControls;
  state: OnboardingProfileBuilderState;
}>) {
  const { id, isOpen, close, ready } = controls;
  useEffect(ready, [ready]);
  return (
    <EntitySidebarShell
      id={id}
      isOpen={isOpen}
      onClose={close}
      ariaLabel='Profile Preview'
      title='Profile Preview'
      headerMode='minimal'
      headerActions={
        <IconButton
          ariaLabel='Close'
          variant='ghost'
          size='sm'
          onClick={close}
          data-drawer-initial-focus
        >
          <X aria-hidden='true' />
        </IconButton>
      }
      contentBleed
      scrollStrategy='shell'
      drawerClassName='max-lg:pt-[env(safe-area-inset-top)]'
      data-testid='onboarding-mobile-profile-preview'
    >
      <OnboardingProfileRail state={state} placement='inline' />
    </EntitySidebarShell>
  );
}
