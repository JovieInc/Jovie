import Link from 'next/link';
import type { ComponentProps } from 'react';
import { ArtworkThumb } from '@/components/shell/ArtworkThumb';
import { APP_ROUTES } from '@/constants/routes';
import { FaceReviewForm } from './FaceReviewForm';

interface FaceReviewPanelProps {
  readonly release: {
    readonly title: string;
    readonly artworkUrl: string | null;
    readonly artworkKey: string | null;
    readonly faces: ReadonlyArray<{
      readonly number: number;
      readonly status: 'approved' | 'unapproved';
    }>;
  };
  readonly save: ComponentProps<typeof FaceReviewForm>['save'];
}

export function FaceReviewPanel({ release, save }: FaceReviewPanelProps) {
  return (
    <div className='mx-auto w-full max-w-2xl space-y-6 px-4 py-6 sm:px-6'>
      <header className='space-y-2'>
        <Link
          href={`${APP_ROUTES.LIBRARY}?view=releases`}
          className='text-app text-secondary-token hover:text-primary-token'
        >
          Back to releases
        </Link>
        <h1 className='line-clamp-2 text-balance text-xl font-semibold text-primary-token'>
          Face Approvals
        </h1>
        <p className='break-words text-app text-secondary-token'>
          {release.title}
        </p>
      </header>
      {release.artworkUrl && release.artworkKey ? (
        <>
          <ArtworkThumb
            src={release.artworkUrl}
            title={release.title}
            size={240}
          />
          <p className='text-pretty text-app text-secondary-token'>
            Number the faces from left to right. Mark a face approved only after
            you have permission to use it in this artwork.
          </p>
          {release.faces.length === 0 ? (
            <p className='text-pretty text-app text-secondary-token'>
              No faces recorded.
            </p>
          ) : (
            <ul className='divide-y divide-subtle border-y border-subtle'>
              {release.faces.map(face => (
                <li
                  key={face.number}
                  className='flex flex-wrap justify-between gap-x-4 py-2 text-app'
                >
                  <span>Face {face.number}</span>
                  <span>
                    {face.status === 'approved' ? 'Approved' : 'Unapproved'}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <FaceReviewForm
            key={release.artworkKey}
            artworkKey={release.artworkKey}
            save={save}
          />
        </>
      ) : (
        <p className='text-pretty text-app text-secondary-token'>
          Add artwork to this release before recording face approvals.
        </p>
      )}
    </div>
  );
}
