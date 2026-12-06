'use client';

import '@/styles/system-b-app.css';
import type { ReactNode } from 'react';
import { FounderFunnelBand } from '@/components/features/admin/hud/FounderFunnelBand';
import type { FounderFunnelData } from '@/lib/admin/types';

// Controlled presentation suppresses the band's admin query and retry.
const fixtureGrowth = {
  pending: false,
  urlSearchParams: '',
  onChange: () => {},
  onRetry: () => {},
};

export function FounderFunnelRenderFixture({
  funnel,
  children,
}: Readonly<{ funnel: FounderFunnelData; children: ReactNode }>) {
  return (
    <main
      data-testid='founder-funnel-render-fixture'
      className='mx-auto min-h-screen w-full max-w-4xl bg-base p-4 text-primary-token'
    >
      <FounderFunnelBand initialFunnel={funnel} growth={fixtureGrowth} />
      {children}
    </main>
  );
}
