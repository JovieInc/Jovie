import { buttonVariants } from '@jovie/ui';

export const profilePrimaryPillClassName = buttonVariants({
  variant: 'primary',
  size: 'marketing',
});
export const profileSecondaryPillClassName = buttonVariants({
  variant: 'secondary',
  size: 'marketing',
});
export const subscriptionMutedActionClassName =
  profileSecondaryPillClassName + ' shrink-0 px-4';
