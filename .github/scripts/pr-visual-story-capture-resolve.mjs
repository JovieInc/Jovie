import { storyCaptureRoute } from './pr-visual-story-capture.mjs';

export function resolveStoryCaptureRoute(file) {
  return (
    storyCaptureRoute(file) ??
    storyCaptureRoute(file.replace(/\.stories\.tsx$/, '.tsx'))
  );
}
