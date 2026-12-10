'use client';

import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';
import type { ProfileUtilities } from './contracts';
import { ProfilePhoneTransferContext } from './profile-phone-transfer-context';

const AskJovieWidget = dynamic(() =>
  import('@/components/features/ask-jovie/AskJovieWidget').then(
    module => module.AskJovieWidget
  )
);
const DesktopQrOverlay = dynamic(() =>
  import('./DesktopQrOverlay').then(module => module.DesktopQrOverlay)
);

interface PublicProfileUtilitiesProps {
  readonly handle: string;
  readonly artistName: string;
  readonly utilities?: ProfileUtilities;
  readonly children: ReactNode;
}

export function PublicProfileUtilities({
  handle,
  artistName,
  utilities,
  children,
}: PublicProfileUtilitiesProps) {
  if (!utilities) return children;

  return (
    <ProfilePhoneTransferContext value={handle}>
      {children}
      <DesktopQrOverlay handle={handle} showLauncher={false} />
      {utilities === 'phone-and-ask' && (
        <AskJovieWidget username={handle} artistName={artistName} />
      )}
    </ProfilePhoneTransferContext>
  );
}
