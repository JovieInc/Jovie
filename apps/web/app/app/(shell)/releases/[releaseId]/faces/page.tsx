import { refresh } from 'next/cache';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { loadAppShellRouteContext } from '@/app/app/(shell)/app-shell-route-context';
import { ArtworkThumb } from '@/components/shell/ArtworkThumb';
import { APP_ROUTES, buildReleaseFacesRoute } from '@/constants/routes';
import { captureError } from '@/lib/error-tracking';
import {
  loadReleaseFaceReview,
  saveReleaseFaceReview,
} from '@/lib/releases/face-review.server';
import { uuidSchema } from '@/lib/validation/schemas/base';
import { FaceReviewForm, type FaceReviewResult } from './FaceReviewForm';

export default async function ReleaseFacesPage({
  params,
}: Readonly<{ params: Promise<{ releaseId: string }> }>) {
  const { releaseId } = await params;
  if (!uuidSchema.safeParse(releaseId).success) notFound();

  const route = buildReleaseFacesRoute(releaseId);
  const context = await loadAppShellRouteContext({
    route,
    dashboardErrorMessage:
      'Could not load face approvals. Refresh to try again.',
  });
  if (!context.ok) return context.error;

  const { profileId } = context;
  if (!profileId) notFound();

  const reviewProfileId = profileId;
  const release = await loadReleaseFaceReview(reviewProfileId, releaseId);
  if (!release) notFound();

  async function save(
    _previous: FaceReviewResult,
    formData: FormData
  ): Promise<FaceReviewResult> {
    'use server';
    try {
      const result = await saveReleaseFaceReview(reviewProfileId, releaseId, {
        faceNumber: formData.get('faceNumber'),
        status: formData.get('status'),
        artworkKey: formData.get('artworkKey'),
      });
      if (result === 'saved') refresh();
      return result;
    } catch (error) {
      void captureError('Could not save release face approval', error, {
        releaseId,
      });
      return 'failed';
    }
  }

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
