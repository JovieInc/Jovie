import { storyCaptureRoute } from './pr-visual-story-capture.mjs';
import { libraryLaunchStoryCaptureRoute } from './pr-visual-story-capture-library-launch.mjs';

export function resolveStoryCaptureRoute(file, changedFiles = []) {
  // A track-tag change exercises TrackViewModel through the Library inspector.
  // Other edits to this shared catalog contract still capture the release demo.
  if (
    file === 'apps/web/lib/discography/types.ts' &&
    changedFiles.includes('apps/web/lib/discography/track-tags.ts')
  ) {
    return storyCaptureRoute(
      'apps/web/components/organisms/release-sidebar/TrackSidebar.tsx'
    );
  }
  const component = file.replace(/\.stories\.tsx$/, '.tsx');
  return (
    libraryLaunchStoryCaptureRoute(file) ??
    libraryLaunchStoryCaptureRoute(component) ??
    storyCaptureRoute(file) ??
    storyCaptureRoute(component)
  );
}
