import { notFound } from 'next/navigation';
import { ClientProviders } from '@/components/providers/ClientProviders';
import {
  isRenderFixtureEnabled,
  RENDER_FIXTURE_METADATA,
} from '@/lib/render-fixture-policy';
import { FounderFunnelRenderFixture } from '@/lib/screen-cert/FounderFunnelRenderFixture';

export const metadata = RENDER_FIXTURE_METADATA;

export default async function FounderFunnelEvidencePage({
  searchParams,
}: {
  readonly searchParams: Promise<{ capture?: string | string[] }>;
}) {
  if (!isRenderFixtureEnabled()) notFound();
  const { capture = 'observed' } = await searchParams;
  if (capture !== 'observed' && capture !== 'unknown') notFound();
  return (
    <ClientProviders forceSignedOutDefaults>
      <FounderFunnelRenderFixture
        observedAt={new Date().toISOString()}
        captureState={capture}
      />
    </ClientProviders>
  );
}
