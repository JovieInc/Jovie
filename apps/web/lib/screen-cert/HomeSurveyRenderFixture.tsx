'use client';

import '@/styles/system-b-app.css';
import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import type { DashboardData } from '@/app/app/(shell)/dashboard/actions/dashboard-data';
import { DashboardDataProvider } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { PreviewPanelProvider } from '@/app/app/(shell)/dashboard/PreviewPanelContext';
import { LiquidGlassMenu } from '@/components/features/dashboard/organisms/LiquidGlassMenu';
import { OpportunityInboxPageClient } from '@/components/features/opportunity-inbox/OpportunityInboxPageClient';
import { PmfSurveyCard } from '@/components/features/pmf-survey/PmfSurveyCard';
import { AppShellFrame } from '@/components/organisms/AppShellFrame';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import { RightPanelProvider } from '@/contexts/RightPanelContext';
import { primaryNavigation } from '@/features/dashboard/dashboard-nav';

// Navigation paints the real menu without prefetching authenticated routes.
// This fixture proves scrolling and the survey UI, never a saved answer.
const navigation = primaryNavigation.map(item => ({
  id: item.id,
  label: item.name,
  href: `#${item.id}`,
  icon: item.icon,
}));

// The inbox's deferred preview hydrator reads the real dashboard contexts.
// No selected profile means its profile queries stay disabled in this fixture.
const dashboardData: DashboardData = {
  user: null,
  creatorProfiles: [],
  selectedProfile: null,
  needsOnboarding: false,
  sidebarCollapsed: false,
  hasSocialLinks: false,
  hasMusicLinks: false,
  isAdmin: false,
  tippingStats: {
    tipClicks: 0,
    qrTipClicks: 0,
    linkTipClicks: 0,
    tipsSubmitted: 0,
    totalReceivedCents: 0,
    monthReceivedCents: 0,
  },
  profileCompletion: {
    percentage: 0,
    completedCount: 0,
    totalCount: 0,
    steps: [],
    profileIsLive: false,
  },
};

export function HomeSurveyRenderFixture() {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <div data-testid='home-survey-render-fixture' className='h-dvh'>
      <QueryClientProvider client={queryClient}>
        <DashboardDataProvider value={dashboardData}>
          <PreviewPanelProvider>
            <TooltipProvider>
              <HeaderActionsProvider>
                <RightPanelProvider>
                  <AppShellFrame
                    sidebar={null}
                    header={
                      <header className='flex h-12 items-center px-4 font-semibold'>
                        Home
                      </header>
                    }
                    mobileBottomNav={
                      <LiquidGlassMenu
                        inFlow
                        primaryItems={navigation.slice(0, 3)}
                        expandedItems={navigation.slice(3)}
                      />
                    }
                    main={
                      <OpportunityInboxPageClient
                        inbox={{
                          cards: [],
                          emptyActionCards: [],
                          availability: {
                            suggestedActions: 'available',
                            tourDates: 'not_requested',
                          },
                        }}
                        notices={
                          <div className='shrink-0 px-6 pt-3'>
                            <div className='max-w-xl'>
                              <PmfSurveyCard
                                onDismiss={async () => ({ ok: true })}
                                onSubmit={async () => ({ ok: true })}
                              />
                            </div>
                          </div>
                        }
                      />
                    }
                  />
                </RightPanelProvider>
              </HeaderActionsProvider>
            </TooltipProvider>
          </PreviewPanelProvider>
        </DashboardDataProvider>
      </QueryClientProvider>
    </div>
  );
}
