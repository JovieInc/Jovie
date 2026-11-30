import { notFound } from 'next/navigation';
import MarketingLayout from '@/app/(marketing)/layout';
import { ClientProviders } from '@/components/providers/ClientProviders';
import {
  isMarketingRenderRouteSurfaceId,
  MarketingRenderSurface,
} from '@/features/home/MarketingRenderSurface';
import {
  isRenderFixtureEnabled,
  RENDER_FIXTURE_METADATA,
} from '@/lib/render-fixture-policy';
import { AppRenderSurface } from '@/lib/screen-cert/AppRenderSurface';
import { isAppRenderSurfaceId } from '@/lib/screen-cert/app-render-surfaces';

export const revalidate = false;
export const metadata = RENDER_FIXTURE_METADATA;

function getSearchParam(
  value: string | string[] | undefined
): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SurfaceRenderPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ surface: string }>;
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!isRenderFixtureEnabled()) notFound();

  const { surface } = await params;
  if (isAppRenderSurfaceId(surface)) {
    return (
      <ClientProviders forceSignedOutDefaults>
        <AppRenderSurface surfaceId={surface} />
      </ClientProviders>
    );
  }

  const resolvedSearchParams = await searchParams;
  const hideChrome = getSearchParam(resolvedSearchParams.chrome) !== 'true';
  const width = Number.parseInt(
    getSearchParam(resolvedSearchParams.width) ?? '430',
    10
  );

  if (!isMarketingRenderRouteSurfaceId(surface)) {
    notFound();
  }

  return (
    <MarketingLayout>
      <div
        className='flex min-h-screen items-center justify-center bg-black dark:bg-black'
        style={{ padding: '2rem' }}
      >
        <div
          style={{
            width: `${Number.isFinite(width) ? width : 430}px`,
            maxWidth: '100%',
          }}
          data-testid='marketing-surface-render'
          data-hide-chrome={hideChrome}
        >
          <MarketingRenderSurface surfaceId={surface} hideChrome={hideChrome} />
        </div>
      </div>
    </MarketingLayout>
  );
}
