'use client';

import { useState } from 'react';
import '@/styles/system-b-app.css';
import { FounderFunnelBand } from '@/components/features/admin/hud/FounderFunnelBand';
import { HudBottlenecksCard } from '@/components/features/admin/hud/HudBottlenecksCard';
import { ChatOpsDataCard } from '@/components/jovie/components/ChatOpsDataCard';
import type { FounderFunnelData, FounderFunnelStage } from '@/lib/admin/types';
import { founderFunnelView } from '@/lib/analytics/funnel-view';
import { buildFunnelOpsCard } from '@/lib/ovie/ops-card';
import { cockpitMetrics } from '@/tests/fixtures/hud-cockpit';

function stage(
  key: string,
  label: string,
  count: number,
  claim?: { readonly conversionRate: number; readonly dropOff: number }
): FounderFunnelStage {
  return {
    key,
    label,
    description: label,
    count,
    conversionRate: claim?.conversionRate ?? null,
    dropOff: claim?.dropOff ?? null,
    identifiable: key !== 'onboarding_chats',
    drillDownHref: null,
  };
}

/** Synthetic read-only evidence: real renderers and projections, no live data. */
export function FounderFunnelEvidenceRenderFixture({
  observedAt,
  captureState,
}: Readonly<{
  observedAt?: string;
  captureState: 'observed' | 'unknown';
}>) {
  const [captureTime] = useState(() => observedAt ?? new Date().toISOString());
  const fresh: FounderFunnelData = {
    observedAt: captureTime,
    definitionVersion: 'founder-funnel.v3',
    timeRange: '30d',
    biggestDropOffKey: 'profile_claimed',
    errors: [],
    stages: [
      stage('onboarding_chats', 'Onboarding chats', 3255),
      {
        ...stage('accounts_created', 'Accounts created', 100),
        onboardingSignupLinkage: {
          linkedAccounts: 60,
          accountsWithoutRecordedLink: 40,
        },
      },
      stage('profile_claimed', 'Profile claimed', 75, {
        conversionRate: 0.75,
        dropOff: 25,
      }),
      stage('onboarding_complete', 'Onboarding complete', 50),
      stage('paid', 'Subscription reference', 40),
    ],
  };

  const unknown: FounderFunnelData = {
    ...fresh,
    observedAt: undefined,
    biggestDropOffKey: null,
  };
  const card = (funnel: FounderFunnelData) =>
    buildFunnelOpsCard(founderFunnelView(funnel));
  return (
    <main
      className='system-b-app mx-auto grid w-full max-w-3xl min-w-0 gap-4 bg-surface-0 p-4 text-primary-token'
      data-testid='founder-funnel-render-fixture'
    >
      {captureState === 'observed' ? (
        <>
          <div className='min-w-0' data-testid='founder-funnel-growth'>
            <FounderFunnelBand
              initialFunnel={fresh}
              growth={{
                pending: false,
                urlSearchParams: '',
                onChange: () => {},
                onRetry: () => {},
              }}
            />
          </div>
          <HudBottlenecksCard metrics={cockpitMetrics()} funnel={fresh} />
          <div className='min-w-0' data-testid='founder-funnel-chat-observed'>
            <ChatOpsDataCard card={card(fresh)} />
          </div>
        </>
      ) : (
        <>
          <HudBottlenecksCard metrics={cockpitMetrics()} funnel={unknown} />
          <div className='min-w-0' data-testid='founder-funnel-chat-unknown'>
            <ChatOpsDataCard card={card(unknown)} />
          </div>
        </>
      )}
    </main>
  );
}
