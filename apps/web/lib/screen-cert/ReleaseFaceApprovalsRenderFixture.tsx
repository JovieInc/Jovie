'use client';

import '@/styles/system-b-app.css';
import { FaceReviewPanel } from '@/app/app/(shell)/releases/[releaseId]/faces/FaceReviewPanel';

export function ReleaseFaceApprovalsRenderFixture() {
  return (
    <div
      data-testid='release-face-approvals-render-fixture'
      className='min-h-screen bg-base text-primary-token'
    >
      <FaceReviewPanel
        release={{
          title: 'Supernova Girl',
          artworkUrl: '/img/releases/supernova-girl.webp',
          artworkKey: 'a'.repeat(64),
          faces: [
            { number: 1, status: 'approved' },
            { number: 2, status: 'unapproved' },
          ],
        }}
        save={async () => 'failed'}
      />
    </div>
  );
}
