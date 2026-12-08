import { refresh } from 'next/cache';
import { notFound } from 'next/navigation';
import { loadAppShellRouteContext } from '@/app/app/(shell)/app-shell-route-context';
import { buildReleaseFacesRoute } from '@/constants/routes';
import { captureError } from '@/lib/error-tracking';
import {
  loadReleaseFaceReview,
  saveReleaseFaceReview,
} from '@/lib/releases/face-review.server';
import { uuidSchema } from '@/lib/validation/schemas/base';
import type { FaceReviewResult } from './FaceReviewForm';
import { FaceReviewPanel } from './FaceReviewPanel';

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

  return <FaceReviewPanel release={release} save={save} />;
}
