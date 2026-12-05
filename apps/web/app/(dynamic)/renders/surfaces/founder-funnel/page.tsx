import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { ClientProviders } from '@/components/providers/ClientProviders';
import {
  isRenderFixtureEnabled,
  RENDER_FIXTURE_METADATA,
} from '@/lib/render-fixture-policy';
import { FounderFunnelRenderFixture } from '@/lib/screen-cert/FounderFunnelRenderFixture';
import { LazyOvieDiscussionRenderFixture } from '@/lib/screen-cert/LazyOvieDiscussionRenderFixture';

export const metadata = RENDER_FIXTURE_METADATA;

export default async function FounderFunnelRenderPage({
  searchParams,
}: {
  searchParams: Promise<{ capture?: string | string[] }>;
}) {
  await connection();
  if (!isRenderFixtureEnabled()) notFound();

  const { capture } = await searchParams;
  const Fixture =
    capture === 'ovie-discussion'
      ? LazyOvieDiscussionRenderFixture
      : FounderFunnelRenderFixture;

  return (
    <ClientProviders forceSignedOutDefaults>
      <Fixture />
    </ClientProviders>
  );
}
