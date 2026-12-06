import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { AdminConversionFunnelSection } from '@/app/app/(shell)/admin/_components/AdminConversionFunnelSection';
import { ClientProviders } from '@/components/providers/ClientProviders';
import {
  isRenderFixtureEnabled,
  RENDER_FIXTURE_METADATA,
} from '@/lib/render-fixture-policy';
import { FounderFunnelRenderFixture } from '@/lib/screen-cert/FounderFunnelRenderFixture';
import { founderFunnelFixture } from '@/lib/screen-cert/founder-funnel-data';

export const metadata = RENDER_FIXTURE_METADATA;

export default async function FounderFunnelRenderPage() {
  await connection();
  if (!isRenderFixtureEnabled()) notFound();

  const adminFunnel = await AdminConversionFunnelSection({
    initialFunnel: { ...founderFunnelFixture, timeRange: 'all' },
  });

  return (
    <ClientProviders forceSignedOutDefaults>
      <FounderFunnelRenderFixture funnel={founderFunnelFixture}>
        {adminFunnel}
      </FounderFunnelRenderFixture>
    </ClientProviders>
  );
}
