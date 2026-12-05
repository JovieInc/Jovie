import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { ClientProviders } from '@/components/providers/ClientProviders';
import {
  isRenderFixtureEnabled,
  RENDER_FIXTURE_METADATA,
} from '@/lib/render-fixture-policy';
import { FounderFunnelRenderFixture } from '@/lib/screen-cert/FounderFunnelRenderFixture';

export const metadata = RENDER_FIXTURE_METADATA;

export default async function FounderFunnelRenderPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ capture?: string | string[] }>;
}) {
  await connection();
  if (!isRenderFixtureEnabled()) notFound();

  const { capture } = await searchParams;
  if (
    capture !== undefined &&
    capture !== 'observed' &&
    capture !== 'unknown'
  ) {
    notFound();
  }

  return (
    <ClientProviders forceSignedOutDefaults>
      {capture ? (
        <FounderFunnelRenderFixture
          captureState={capture}
          observedAt={new Date().toISOString()}
        />
      ) : (
        <FounderFunnelRenderFixture />
      )}
    </ClientProviders>
  );
}
