import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { SmartLinksProofSurface } from '@/app/(marketing)/smart-links/SmartLinksProofs';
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
      <ShowcaseContent surface={surface} />
    </Suspense>
  );
}

function ShowcaseContent({
  surface,
}: {
  readonly surface: DemoShowcaseSurfaceId;
}) {
  if (surface === 'public-profile') {
    return <DemoPublicProfileSurface />;
  }

  if (surface === 'smart-links-proofs') {
    return <SmartLinksProofSurface />;
  }

  return <DemoShowcaseSurface surface={surface} />;
}
