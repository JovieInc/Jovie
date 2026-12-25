import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ClientProviders } from '@/components/providers/ClientProviders';
import {
  isRenderFixtureEnabled,
  RENDER_FIXTURE_METADATA,
} from '@/lib/render-fixture-policy';
import { OnboardingRenderFixture } from '@/lib/screen-cert/OnboardingRenderFixture';

export const metadata = RENDER_FIXTURE_METADATA;
export const dynamicParams = false;
const ONBOARDING_RENDER_STATES = [
  'picker',
  'music',
  'address',
  'live',
  'recovery',
  'waitlist-reserved',
  'waitlist-artist-search',
];

export function generateStaticParams() {
  return ONBOARDING_RENDER_STATES.map(surface => ({ surface }));
}

export default async function OnboardingRenderPage({
  params,
}: Readonly<{ params: Promise<{ surface: string }> }>) {
  if (!isRenderFixtureEnabled()) notFound();
  const { surface } = await params;
  if (!ONBOARDING_RENDER_STATES.includes(surface)) notFound();
  return (
    <Suspense fallback={null}>
      <ClientProviders forceSignedOutDefaults skipCoreProviders>
        <OnboardingRenderFixture surfaceId={`onboarding-${surface}`} />
      </ClientProviders>
    </Suspense>
  );
}
