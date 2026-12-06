import Link from 'next/link';
import type { ComponentProps } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import { ApprovedPhotoCard } from './ApprovedPhotoCard';

export function ApprovedPhotoGrid({
  photos,
  addedToday,
  nextCursor,
}: {
  readonly photos: ReadonlyArray<ComponentProps<typeof ApprovedPhotoCard>>;
  readonly addedToday: number;
  readonly nextCursor: string | null;
}) {
  return (
    <section className='mx-auto w-full max-w-6xl space-y-5 px-4 py-5 sm:px-6'>
      <header className='space-y-1'>
        <Link
          className='text-sm text-secondary-token hover:underline'
          href={APP_ROUTES.LIBRARY}
        >
          Work
        </Link>
        <h1 className='line-clamp-2 text-xl font-semibold text-primary-token'>
          Approved Photos
        </h1>
        <p className='text-sm text-secondary-token'>{addedToday} added today</p>
      </header>
      {photos.length ? (
        <ul className='grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4'>
          {photos.map(photo => (
            <li key={photo.assetId}>
              <ApprovedPhotoCard {...photo} />
            </li>
          ))}
        </ul>
      ) : (
        <p className='text-sm text-secondary-token'>No approved photos.</p>
      )}
      {nextCursor && (
        <Link
          className='inline-flex rounded-md px-3 py-2 text-sm text-primary-token hover:bg-surface-1'
          href={`?view=approved-photos&cursor=${nextCursor}`}
          prefetch={false}
        >
          Older photos
        </Link>
      )}
    </section>
  );
}
