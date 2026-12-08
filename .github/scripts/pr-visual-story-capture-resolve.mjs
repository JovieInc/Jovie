import { storyCaptureRoute } from './pr-visual-story-capture.mjs';
import { libraryLaunchStoryCaptureRoute } from './pr-visual-story-capture-library-launch.mjs';

export function resolveStoryCaptureRoute(file) {
  const component = file.replace(/\.stories\.tsx$/, '.tsx');
  return (
    libraryLaunchStoryCaptureRoute(file) ??
    libraryLaunchStoryCaptureRoute(component) ??
    storyCaptureRoute(file) ??
    storyCaptureRoute(component)
  );
}
