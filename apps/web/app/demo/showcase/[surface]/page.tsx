import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import {
  DEMO_SHOWCASE_SURFACE_IDS,
  type DemoShowcaseSurfaceId,
} from '@/components/features/demo/showcase-surfaces';
import { DemoPublicProfileSurface } from '@/features/demo/DemoPublicProfileSurface';
import { DemoShowcaseSurface } from '@/features/demo/DemoShowcaseSurface';

interface DemoShowcasePageProps {
  readonly params: Promise<{ surface: string }>;
}

function isDemoShowcaseSurfaceId(
  value: string
): value is DemoShowcaseSurfaceId {
  return DEMO_SHOWCASE_SURFACE_IDS.includes(value as DemoShowcaseSurfaceId);
}

export const metadata: Metadata = {
  title: 'Jovie Demo Showcase',
};

export const revalidate = false;

export default async function DemoShowcasePage({
  params,
}: Readonly<DemoShowcasePageProps>) {
  const { surface } = await params;
  if (!isDemoShowcaseSurfaceId(surface)) {
    notFound();
  }

  return (
    <Suspense fallback={null}>
      {surface === 'public-profile' ? (
        <DemoPublicProfileSurface />
      ) : (
        <DemoShowcaseSurface surface={surface} />
      )}
    </Suspense>
  );
}
