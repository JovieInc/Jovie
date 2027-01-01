import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { CheckoutSuccessClient } from '@/app/billing/success/CheckoutSuccessClient';
import { OnboardingCheckoutClient } from '@/app/onboarding/checkout/OnboardingCheckoutClient';
import { HomepageStoryHero } from '@/components/homepage/HomepageEditorial';
import { OnboardingLiveStep } from '@/features/onboarding/OnboardingLiveStep';
import { OnboardingSessionBoundary } from '@/features/onboarding/OnboardingSessionBoundary';
import { WaitlistSuccessView } from '@/features/waitlist/WaitlistSuccessView';
import { JovieAuthValuesProvider } from '@/hooks/useJovieAuth';
import { DEMO_UPGRADE_PREVIEW } from '@/lib/billing/upgrade-preview';
import { ONBOARDING_WELCOME_CHAT_HREF } from '@/lib/onboarding/return-to';
import { resolveStartEntryHandoff } from '@/lib/onboarding/start-entry-handoff';
import { readStartEntryHandle } from '@/lib/onboarding/start-entry-profile';
import { handle as reservedHandle } from './stubs';
import '@/app/globals.css';
import '@/styles/system-b-app.css';

function route() {
  const params = Object.fromEntries(new URLSearchParams(location.search));
  const handle = readStartEntryHandle(params);
  switch (location.pathname) {
    case '/':
      return <HomepageStoryHero />;
    case '/start':
      if (
        new URLSearchParams(location.search).get('resume') === 'profile-ready'
      )
        return (
          <OnboardingLiveStep
            preview={DEMO_UPGRADE_PREVIEW}
            live
            doneHref={ONBOARDING_WELCOME_CHAT_HREF}
          />
        );
      return (
        <OnboardingSessionBoundary
          sessionLabel='signup'
          requiresTurnstile={false}
          entryProfile={handle ? { status: 'available', handle } : null}
          starterHandoff={resolveStartEntryHandoff(params)}
        />
      );
    case '/waitlist':
      return (
        <WaitlistSuccessView
          outcome='pending'
          reservedHandle={reservedHandle}
          recheckAdmission={false}
          email='lumen@example.test'
        />
      );
    case '/onboarding/checkout':
      return (
        <OnboardingCheckoutClient
          plan='pro'
          profileId={null}
          monthlyPriceId='price_fixture'
          annualPriceId={null}
          monthlyAmount={2000}
          annualAmount={null}
          spotifyFollowers={1200}
          isDefaultUpsell
          profileLive
        />
      );
    case '/billing/success':
      return <CheckoutSuccessClient />;
    default:
      throw Error(location.pathname);
  }
}
const root = document.getElementById('root');
if (!root) throw new Error('Signup fixture is missing its root element');
createRoot(root).render(
  <QueryClientProvider client={new QueryClient()}>
    <TooltipProvider>
      <JovieAuthValuesProvider>{route()}</JovieAuthValuesProvider>
    </TooltipProvider>
  </QueryClientProvider>
);
