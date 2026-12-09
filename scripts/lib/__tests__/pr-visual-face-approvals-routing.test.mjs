import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

const faceApprovalsRoute =
  '/iframe.html?id=dashboard-release-tasks-releasefaceapprovals--release-workflow&viewMode=story';
const editor =
  'apps/web/components/features/dashboard/release-tasks/ReleaseFaceApprovals.tsx';
const inspector =
  'apps/web/components/features/library/WorkInspectorActions.tsx';

describe('face approvals visual evidence', () => {
  it('keeps both captures when the shared release workspace changes', () => {
    expect(
      routeChangedFiles([
        'apps/web/components/features/dashboard/release-tasks/ReleaseTaskPage.tsx',
      ]).routes
    ).toEqual([
      '/iframe.html?id=dashboard-release-tasks-releasefaceapprovals--release-workflow&viewMode=story',
      '/iframe.html?id=dashboard-release-tasks-releasetaskpage--artwork-face-review&viewMode=story',
    ]);
  });

  it('captures the roster and its Library link while retaining standalone inspector coverage', () => {
    expect(routeChangedFiles([editor, inspector])).toMatchObject({
      routes: [faceApprovalsRoute],
      review_status: 'advisory',
    });
    expect(routeChangedFiles([inspector])).toMatchObject({
      review_status: 'unavailable',
      missingCoverage: [
        { file: inspector, requiredState: 'work-inspector-overview' },
      ],
    });
  });
});
