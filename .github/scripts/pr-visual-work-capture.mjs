import {
  FACE_APPROVALS_CAPTURE_FILES,
  FACE_APPROVALS_CAPTURE_ROUTE,
} from './pr-visual-face-approvals.mjs';
import {
  isKitArtboardCaptureFile,
  KIT_ARTBOARD_CAPTURE_ROUTE,
} from './pr-visual-kit-artboard.mjs';
/**
 * Work page capture: /app/library reads a database the secretless capture
 * runs without, so the Work page's own source renders the real LibrarySurface
 * over fixture assets at /renders/surfaces/library-work
 * (lib/screen-cert/LibraryWorkRenderFixture.tsx). The capture opens the
 * inspector's Files tab on a release, so the toolbar, every row state and the
 * Files panel are all in the screenshot.
 */
export const APPROVED_PHOTOS_CAPTURE_ROUTE =
  '/renders/surfaces/library-approved-photos';
export const LIBRARY_WORK_CAPTURE_ROUTE = '/renders/surfaces/library-work';
export const LIBRARY_DOCUMENTS_CAPTURE_ROUTE =
  '/renders/surfaces/library-documents';

const LIBRARY_DOCUMENTS_FILES = new Set([
  'apps/web/app/api/library/documents/route.ts',
  'apps/web/app/app/(shell)/library/CreatorDocumentList.tsx',
  'apps/web/app/app/(shell)/library/CreatorDocumentsWorkspace.stories.tsx',
  'apps/web/app/app/(shell)/library/CreatorDocumentsWorkspace.tsx',
  'apps/web/lib/creator-documents/types.ts',
  'apps/web/lib/db/creator-documents/document-cursor.ts',
  'apps/web/lib/db/creator-documents/library-page.ts',
  'apps/web/lib/db/creator-documents/store.ts',
  'apps/web/lib/screen-cert/LibraryDocumentsRenderFixture.tsx',
]);

export const RELEASE_AUDIO_CAPTURE_ROUTE = `${LIBRARY_WORK_CAPTURE_ROUTE}?capture=audio-upload`;

export const LIBRARY_WORK_AUDIO_CAPTURE_ROUTE = `${LIBRARY_WORK_CAPTURE_ROUTE}?capture=audio`;

export const LIBRARY_WORK_SHARE_CAPTURE_ROUTE = `${LIBRARY_WORK_CAPTURE_ROUTE}?capture=share`;

// The row Share menu: which assets it offers and the channel → placement
// picker. They paint only with the menu open, so the Files screenshot cannot
// show them; the share capture right-clicks a release and opens the picker.
// presets.ts is the preset library the picker's placements are read from.
const WORK_SHARE_MENU_FILES = new Set([
  'apps/web/app/app/(shell)/library/library-share-action.ts',
  'apps/web/lib/utm/presets.ts',
  'apps/web/lib/utm/placement-tree.ts',
  'apps/web/lib/utm/share-menu-items.ts',
]);

// These paths contribute to the audio detail shown by the Work inspector.
const WORK_AUDIO_FILES = new Set([
  'apps/web/app/api/library/audio/confirm/route.ts',
  'apps/web/app/api/library/audio/snippet/route.ts',
  'apps/web/components/features/release/ReleaseAudioAssetPanel.stories.tsx',
  'apps/web/components/features/release/ReleaseAudioAssetPanel.tsx',
  'apps/web/lib/audio/match-release-audio.ts',
  'apps/web/lib/audio/resolve-release-recording.ts',
]);

// Direct children of the Work route folder. Stories keep their own story
// surface; library-catalog-columns keeps the catalog fixture (exact routes
// match first).
const WORK_ROUTE_SOURCE =
  /^apps\/web\/app\/app\/\(shell\)\/library\/[\w-]+(?:\.[\w-]+)*\.(?:tsx?|css)$/;
// Not painted inside the Work fixture: the server loader and other App Router
// files, server actions and *.server modules, the documents workspace opened
// by ?document=, the client wrapper that owns YouTube import requests, and
// the rules sheet that settings renders. They stay unsupported until a
// producer renders them.
const NOT_PAINTED_BY_WORK =
  /\/(?:(?:page|layout|loading|error|not-found|template|default|route|actions)\.tsx?|[^/]+\.server\.tsx?|[^/]+\.stories\.tsx?|CreatorDocumentsWorkspace\.tsx|creator-document[\w-]*\.ts|ArtistRulesSheet\.tsx|LibraryPageClient\.tsx)$/;

// Shared Work components LibrarySurface paints in the captured state.
const WORK_COMPONENT_FILES = new Set([
  'apps/web/app/api/library/approval-status/route.ts',
  // The real Work toolbar renders this search, including its URL lifecycle.
  'apps/web/components/organisms/table/molecules/PageToolbarSlots.tsx',
  // The Files tab Versions section: its component and stories here, and its
  // row labels, stack read and the fixture's seeded stack further down. The
  // Add Version row paints at the foot of that section.
  'apps/web/components/features/library/LibraryAddVersion.stories.tsx',
  'apps/web/components/features/library/LibraryAddVersion.tsx',
  'apps/web/components/features/library/LibraryFileVersions.stories.tsx',
  'apps/web/components/features/library/LibraryFileVersions.tsx',
  'apps/web/components/features/library/LibraryFilesPanel.stories.tsx',
  'apps/web/components/features/library/LibraryFilesPanel.tsx',
  // These stories mount the real LibrarySurface that the Work fixture paints.
  'apps/web/components/features/library/LibraryInspector.stories.tsx',
  'apps/web/components/features/library/WorkInspector.stories.tsx',
  'apps/web/components/features/library/library-file-versions.ts',
  'apps/web/components/features/library/resolve-library-status-glyph.ts',
  'apps/web/lib/queries/useWorkVersionsQuery.ts',
  'apps/web/lib/screen-cert/LibraryWorkRenderFixture.tsx',
  'apps/web/lib/screen-cert/library-work-versions-fixture.ts',
]);

// Work source that paints only in an inspector state the fixture does not
// open. Select the Work capture, but keep an explicit missing-state failure
// until a producer renders that state; the Files screenshot must not clear it.
const WORK_INSPECTOR_STATES = new Map([
  [
    'apps/web/app/app/(shell)/library/LibraryTakeActions.tsx',
    'work-take-inspector',
  ],
  [
    'apps/web/app/app/(shell)/library/PostReleasePanel.tsx',
    'work-post-release-activity',
  ],
  [
    'apps/web/app/app/(shell)/library/YouTubeLinkPanel.tsx',
    'work-youtube-video-inspector',
  ],
  [
    'apps/web/components/features/library/StatefulAssetSlot.tsx',
    'work-file-detail',
  ],
]);

/**
 * The Work capture for a changed file, or null when the file is not Work
 * source. `requiredState` names an inspector state the capture cannot show.
 */
export function workCaptureRouting(file, changedFiles = []) {
  if (
    file === 'apps/web/components/features/library/WorkInspectorActions.tsx'
  ) {
    if (changedFiles.some(path => FACE_APPROVALS_CAPTURE_FILES.has(path))) {
      return { route: FACE_APPROVALS_CAPTURE_ROUTE };
    }
    // Work opens Files. Render the actual overview actions in both sharing states too.
    return {
      route: LIBRARY_WORK_CAPTURE_ROUTE,
      additionalRoutes: [
        '/iframe.html?id=library-workinspectoractions--layout-private-hidden&viewMode=story',
        '/iframe.html?id=library-workinspectoractions--layout-public-visible&viewMode=story',
      ],
    };
  }

  if (
    file === 'apps/web/lib/screen-cert/ApprovedPhotosRenderFixture.tsx' ||
    // The shared loader is covered here when it ships together with the
    // Approved Photos view. Work loader changes alone still require proof.
    (file === 'apps/web/app/app/(shell)/library/page.tsx' &&
      changedFiles.includes(
        'apps/web/app/app/(shell)/library/approved-photos/ApprovedPhotosView.tsx'
      )) ||
    /^apps\/web\/app\/app\/\(shell\)\/library\/approved-photos\/(?:ApprovedPhotosView|ApprovedPhotoCard|ApprovedPhotoGrid)\.tsx$/.test(
      file
    )
  )
    return { route: APPROVED_PHOTOS_CAPTURE_ROUTE };
  if (
    LIBRARY_DOCUMENTS_FILES.has(file) ||
    (file === 'apps/web/app/app/(shell)/library/page.tsx' &&
      changedFiles.some(path => LIBRARY_DOCUMENTS_FILES.has(path)))
  )
    return { route: LIBRARY_DOCUMENTS_CAPTURE_ROUTE };
  if (WORK_AUDIO_FILES.has(file)) {
    if (
      file === 'apps/web/components/features/release/ReleaseAudioAssetPanel.tsx'
    )
      return {
        route: LIBRARY_WORK_AUDIO_CAPTURE_ROUTE,
        additionalRoutes: [RELEASE_AUDIO_CAPTURE_ROUTE],
      };
    return { route: LIBRARY_WORK_AUDIO_CAPTURE_ROUTE };
  }
  if (WORK_SHARE_MENU_FILES.has(file))
    return { route: LIBRARY_WORK_SHARE_CAPTURE_ROUTE };
  if (isKitArtboardCaptureFile(file, changedFiles))
    return { route: KIT_ARTBOARD_CAPTURE_ROUTE };
  // Files does not show the video inspector. Capture the real editor with
  // its searchable product menu open alongside the standard Work fixture.
  if (
    file === 'apps/web/app/app/(shell)/library/YouTubeAssetDrawerPanels.tsx' ||
    file === 'apps/web/.storybook/stories/VideoMerch.stories.tsx'
  ) {
    return {
      route: LIBRARY_WORK_CAPTURE_ROUTE,
      additionalRoutes: [
        '/iframe.html?id=app-library-video-merch--open-catalog&viewMode=story',
      ],
    };
  }
  const requiredState = WORK_INSPECTOR_STATES.get(file);
  if (requiredState)
    return { route: LIBRARY_WORK_CAPTURE_ROUTE, requiredState };
  if (
    WORK_COMPONENT_FILES.has(file) ||
    (WORK_ROUTE_SOURCE.test(file) && !NOT_PAINTED_BY_WORK.test(file))
  )
    return { route: LIBRARY_WORK_CAPTURE_ROUTE };
  return null;
}
