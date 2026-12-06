import { ApprovedPhotoGrid } from '@/app/app/(shell)/library/approved-photos/ApprovedPhotoGrid';

const DEMO_ART = '/img/demo-artists/ivo-lindqvist';

export function ApprovedPhotosRenderFixture() {
  return (
    <ApprovedPhotoGrid
      addedToday={2}
      nextCursor={null}
      photos={['first-frost', 'glass-coast', 'slow-weather', 'low-sun'].map(
        (name, index) => ({
          assetId: name,
          capturedAt: `2026-12-0${5 - index}T09:00:00Z`,
          editedUrl: `${DEMO_ART}/${name}.webp`,
          originalUrl: `${DEMO_ART}/${name}.webp`,
        })
      )}
    />
  );
}
