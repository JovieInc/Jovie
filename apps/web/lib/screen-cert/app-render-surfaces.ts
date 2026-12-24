/**
 * App components that the secretless PR visual capture renders through
 * `/renders/surfaces/[surface]` with explicit fixture state (JOV-5459). The
 * real routes read a database the capture runs without, so each id renders
 * the actual source component with presentation-only inputs.
 */
export const APP_RENDER_SURFACE_IDS = [
  'chat-tool-result',
  'home-survey',
  'library-catalog',
  'library-work',
  'library-documents',
  'library-approved-photos',
  'library-kit-artboard',
  'metadata-agent',
  'referral-link',
  'presence-connections',
  'settings-connectors',
  'task-recording-takes',
] as const;

export type AppRenderSurfaceId = (typeof APP_RENDER_SURFACE_IDS)[number];

export function isAppRenderSurfaceId(
  value: string
): value is AppRenderSurfaceId {
  return (APP_RENDER_SURFACE_IDS as readonly string[]).includes(value);
}
