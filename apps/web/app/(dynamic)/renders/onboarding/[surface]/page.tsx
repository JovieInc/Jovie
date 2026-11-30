import { notFound } from 'next/navigation';
import { ClientProviders } from '@/components/providers/ClientProviders';
import {
  isRenderFixtureEnabled,
  RENDER_FIXTURE_METADATA,
} from '@/lib/render-fixture-policy';
import { OnboardingRenderFixture } from '@/lib/screen-cert/OnboardingRenderFixture';

export const metadata = RENDER_FIXTURE_METADATA;
const ONBOARDING_RENDER_STATES = ['picker', 'recovery', 'waitlist-reserved'];

export default async function OnboardingRenderPage({
  params,
}: Readonly<{ params: Promise<{ surface: string }> }>) {
  if (!isRenderFixtureEnabled()) notFound();
  const { surface } = await params;
  if (!ONBOARDING_RENDER_STATES.includes(surface)) notFound();
  return (
    <ClientProviders forceSignedOutDefaults skipCoreProviders>
      <OnboardingRenderFixture surfaceId={`onboarding-${surface}`} />
    </ClientProviders>
  );
}
