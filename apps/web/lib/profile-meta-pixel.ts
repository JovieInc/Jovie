import { TIM_WHITE_PROFILE } from '@/lib/tim-white';

/**
 * Public profile handles that Jovie itself owns and retargets with its own
 * Meta pixel (JOV-5078). Every other artist page loads only the artist's own
 * pixel. Exact, lowercase handles only.
 */
export const JOVIE_META_PIXEL_HANDLES: ReadonlySet<string> = new Set([
  TIM_WHITE_PROFILE.publicProfileHandle,
]);

export function isJovieMetaPixelHandle(handle: string): boolean {
  return JOVIE_META_PIXEL_HANDLES.has(handle.toLowerCase());
}

export function resolveProfileMetaPixelIds({
  handle,
  creatorMetaPixelId,
  joviePixelId,
}: {
  readonly handle: string;
  readonly creatorMetaPixelId: string | null | undefined;
  readonly joviePixelId: string | null | undefined;
}): string[] {
  const ids: string[] = [];
  if (creatorMetaPixelId) ids.push(creatorMetaPixelId);
  if (joviePixelId && isJovieMetaPixelHandle(handle)) ids.push(joviePixelId);
  return ids;
}
