export const BADGE_VARIANT_NAMES = [
  'default',
  'secondary',
  'destructive',
  'outline',
  'success',
  'warning',
  'permission-restricted',
  'primary',
  'error',
] as const;

export type BadgeVariant = (typeof BADGE_VARIANT_NAMES)[number];

export const BADGE_SIZE_NAMES = ['sm', 'md', 'lg', 'xl'] as const;
export type BadgeSize = (typeof BADGE_SIZE_NAMES)[number];

export const BADGE_TONE_NAMES = [
  'neutral',
  'info',
  'success',
  'accent',
  'warning',
  'error',
] as const;
export type BadgeTone = (typeof BADGE_TONE_NAMES)[number];
