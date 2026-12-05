import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { ClientProviders } from '@/components/providers/ClientProviders';
import {
  isRenderFixtureEnabled,
  RENDER_FIXTURE_METADATA,
} from '@/lib/render-fixture-policy';
import { FounderFunnelRenderFixture } from '@/lib/screen-cert/FounderFunnelRenderFixture';

export const metadata = RENDER_FIXTURE_METADATA;

export default async function FounderFunnelRenderPage() {
  await connection();
  if (!isRenderFixtureEnabled()) notFound();

  return (
    <ClientProviders forceSignedOutDefaults>
      <FounderFunnelRenderFixture />
    </ClientProviders>
  );
}
