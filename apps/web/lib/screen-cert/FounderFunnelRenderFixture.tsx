'use client';

import '@/styles/system-b-app.css';
import dynamic from 'next/dynamic';
import { FounderFunnelBand } from '@/components/features/admin/hud/FounderFunnelBand';
import { APP_ROUTES } from '@/constants/routes';
import type { FounderFunnelData } from '@/lib/admin/types';

const FounderFunnelEvidenceRenderFixture = dynamic(() =>
  import('./FounderFunnelEvidenceRenderFixture').then(
    module => module.FounderFunnelEvidenceRenderFixture
  )
);

const funnel: FounderFunnelData = {
  timeRange: '30d',
  biggestDropOffKey: null,
  errors: [],
  definitionVersion: 'founder-funnel.v2',
  stages: [
    {
      key: 'onboarding_chats',
      label: 'Onboarding chats',
      description: 'An anonymous onboarding observation',
      count: 120,
      conversionRate: null,
      dropOff: null,
      identifiable: false,
      drillDownHref: null,
    },
    {
      key: 'accounts_created',
      label: 'Accounts created',
      description: 'Accounts created during the fixture window',
      count: 42,
      conversionRate: 0.35,
      dropOff: 78,
      identifiable: true,
      drillDownHref: APP_ROUTES.ADMIN_GROWTH,
    },
  ],
};

// Controlled presentation suppresses the band's admin query and retry.
const fixtureGrowth = {
  pending: false,
  urlSearchParams: '',
  onChange: () => {},
  onRetry: () => {},
};

export function FounderFunnelRenderFixture({
  captureState,
  observedAt,
}: Readonly<{
  captureState?: 'observed' | 'unknown';
  observedAt?: string;
}>) {
  if (captureState) {
    return (
      <FounderFunnelEvidenceRenderFixture
        captureState={captureState}
        observedAt={observedAt}
      />
    );
  }

  return (
    <main
      data-testid='founder-funnel-render-fixture'
      className='mx-auto min-h-screen w-full max-w-4xl bg-base p-4 text-primary-token'
    >
      <FounderFunnelBand initialFunnel={funnel} growth={fixtureGrowth} />
    </main>
  );
}
