import {
  CalendarDays,
  House,
  type LucideIcon,
  Music2,
  UserRound,
} from 'lucide-react';
import type { BottomTabKey } from '@/lib/profile/route-config';

export const DESKTOP_PROFILE_DESTINATION_ICONS: Readonly<
  Record<BottomTabKey, LucideIcon>
> = {
  profile: House,
  listen: Music2,
  tour: CalendarDays,
  about: UserRound,
};

interface ProfileActivationEvent {
  readonly button: number;
  readonly defaultPrevented: boolean;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  preventDefault(): void;
}

export function desktopProfileDestinationActivation(
  href: string | undefined,
  select: () => void
) {
  return {
    href,
    onClick(event: ProfileActivationEvent) {
      // Keep the surface's existing in-page history only for ordinary activation.
      if (
        href &&
        (event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey)
      ) {
        return;
      }
      if (href) event.preventDefault();
      select();
    },
  };
}
