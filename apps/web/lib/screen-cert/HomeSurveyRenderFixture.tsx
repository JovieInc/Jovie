'use client';

import '@/styles/system-b-app.css';
import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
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

export function HomeSurveyRenderFixture() {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <div data-testid='home-survey-render-fixture' className='h-dvh'>
      <QueryClientProvider client={queryClient}>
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
      </QueryClientProvider>
    </div>
  );
}
