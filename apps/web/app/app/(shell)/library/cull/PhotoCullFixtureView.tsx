'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { MediaCanvasViewer } from '@/components/organisms/media-canvas/MediaCanvasViewer';
import type { MediaCanvasItem } from '@/components/organisms/media-canvas/media-canvas-types';
import fixtureManifest from './cull-v1.fixture.json';
import { cullManifestSchema } from './cull-v1-manifest';

const FIXTURE_IMAGE_BY_ID: Readonly<Record<string, string>> = {
  'fixture-photo-01': '/img/demo-artists/ivo-lindqvist/first-frost.webp',
  'fixture-photo-02': '/img/demo-artists/ivo-lindqvist/glass-coast.webp',
  'fixture-photo-03': '/img/demo-artists/ivo-lindqvist/low-sun.webp',
  'fixture-photo-04': '/img/demo-artists/ivo-lindqvist/night-ferry.webp',
  'fixture-photo-05': '/img/demo-artists/ivo-lindqvist/paper-satellites.webp',
  'fixture-photo-06': '/img/demo-artists/ivo-lindqvist/slow-weather.webp',
};

function CullFixtureState({
  title,
  message,
}: {
  readonly title: string;
  readonly message: string;
}) {
  const router = useRouter();

  return (
    <main className='mx-auto flex min-h-96 max-w-2xl flex-col items-center justify-center gap-3 px-6 text-center'>
      <p className='text-xs font-medium uppercase tracking-widest text-muted-foreground'>
        Synthetic fixture only
      </p>
      <h1 className='line-clamp-2 text-balance text-2xl font-semibold text-foreground'>
        {title}
      </h1>
      <p className='max-w-prose text-pretty text-sm text-muted-foreground'>
        {message}
      </p>
      <button
        type='button'
        onClick={() => router.push('/app/library')}
        className='mt-2 min-h-11 rounded-md border border-border px-4 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'
      >
        Back to Work
      </button>
    </main>
  );
}

export function PhotoCullFixtureView({
  manifest = fixtureManifest,
}: {
  readonly manifest?: unknown;
}) {
  const parsed = cullManifestSchema.safeParse(manifest);

  if (!parsed.success)
    return (
      <CullFixtureState
        title='This photo set is not valid'
        message='The synthetic preview could not read its manifest. Return to Work and try again.'
      />
    );

  if (parsed.data.photos.length === 0)
    return (
      <CullFixtureState
        title='No photos to review'
        message='This synthetic set is empty. Real cull sessions are not connected yet.'
      />
    );

  const unmapped = parsed.data.photos.some(
    photo => !FIXTURE_IMAGE_BY_ID[photo.id]
  );

  if (unmapped)
    return (
      <CullFixtureState
        title='A photo is not linked to this fixture'
        message='This preview only shows known synthetic images. Source paths are never opened as files or fetched as URLs.'
      />
    );

  return <ValidatedPhotoCullFixture photos={parsed.data.photos} />;
}

function ValidatedPhotoCullFixture({
  photos,
}: {
  readonly photos: readonly { readonly id: string }[];
}) {
  const router = useRouter();
  const [index, setIndex] = useState<number | null>(0);
  const items = useMemo<readonly MediaCanvasItem[]>(
    () =>
      photos.map((photo, photoIndex) => ({
        kind: 'image',
        src: FIXTURE_IMAGE_BY_ID[photo.id]!,
        alt: `Synthetic landscape ${photoIndex + 1}`,
        label: `Synthetic fixture · Photo ${photoIndex + 1}`,
      })),
    [photos]
  );

  return (
    <main aria-label='Synthetic Photo Culling Preview'>
      <MediaCanvasViewer
        items={items}
        index={index}
        onIndexChange={setIndex}
        onClose={() => router.push('/app/library')}
        filmstripPlacement='bottom'
        filmstripThumbnailSize='large'
        imageZoomShortcuts
      />
    </main>
  );
}
