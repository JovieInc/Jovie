import {
  Calendar,
  Layers,
  type LucideIcon,
  Music2,
  UserCircle,
} from 'lucide-react';
import type { EntityKind } from '@/lib/chat/tokens';

/**
 * Entity accent groups. Greys carry every chip; the group accent shows only as
 * a thin glyph, thumbnail ring or hover edge. People, work and events are a
 * peer set, so each gets one accent from the first three in the accent pack.
 */
export type EntityAccentGroup = 'people' | 'work' | 'events';

/** Every kind must be assigned; a new EntityKind fails typecheck here. */
export const ENTITY_KIND_ACCENT_GROUP: Record<EntityKind, EntityAccentGroup> = {
  artist: 'people',
  profile: 'people',
  release: 'work',
  track: 'work',
  event: 'events',
};

/** Per-kind System B accent aliases for entity chips and inline mention spans. */
export const ENTITY_KIND_ACCENT_VAR: Record<EntityKind, string> = {
  release: '--system-b-entity-chip-release-accent',
  artist: '--system-b-entity-chip-artist-accent',
  track: '--system-b-entity-chip-track-accent',
  event: '--system-b-entity-chip-event-accent',
  profile: '--system-b-entity-chip-profile-accent',
};

/** Kind glyph shown when a chip has no thumbnail, or its image fails. */
export const ENTITY_KIND_ICON: Record<EntityKind, LucideIcon> = {
  release: Layers,
  artist: UserCircle,
  track: Music2,
  event: Calendar,
  profile: UserCircle,
};

export function entityAccentCssVar(kind: EntityKind): string {
  return `var(${ENTITY_KIND_ACCENT_VAR[kind]})`;
}
