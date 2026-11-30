import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ClientProviders } from '@/components/providers/ClientProviders';
import {
  isRenderFixtureEnabled,
  RENDER_FIXTURE_METADATA,
} from '@/lib/render-fixture-policy';
import { AppRenderSurface } from '@/lib/screen-cert/AppRenderSurface';

export const metadata = RENDER_FIXTURE_METADATA;

/** The real app frame must own the viewport, without marketing chrome. */
export default function HomeSurveyRenderPage() {
  if (!isRenderFixtureEnabled()) notFound();
  return (
    <Suspense fallback={null}>
      <ClientProviders forceSignedOutDefaults skipCoreProviders>
        <AppRenderSurface surfaceId='home-survey' />
      </ClientProviders>
    </Suspense>
  );
}
