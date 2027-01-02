import type { ChatRailContextKind } from '@/app/app/(shell)/chat/ChatEntityPanelContext';
import {
  PROFILE_VISIBILITY_LABEL,
  type ProfileVisibility,
} from '@/lib/profile/profile-visibility';

/** Wire-format / system-prompt placeholders that must never reach UI copy. */
const TEMPLATE_PLACEHOLDER_PATTERN = /^<[a-z][a-z0-9_]*>$/i;

const KIND_FALLBACK_LABELS: Record<ChatRailContextKind, string> = {
  profile: 'Profile',
  release: 'Release',
  artist: 'Artist',
  track: 'Track',
  event: 'Event',
  contact: 'Contact',
  'tour-date': 'Tour Date',
};

export function isChatContextTemplatePlaceholder(
  value: string | null | undefined
): boolean {
  const trimmed = value?.trim();
  if (!trimmed) {
    return false;
  }
  return TEMPLATE_PLACEHOLDER_PATTERN.test(trimmed);
}

/**
 * Resolve a chat right-rail context label for display.
 * Empty values and raw template tokens (`<title>`, `<name>`, …) fall back to a
 * kind-based label so entity cards never render wire-syntax placeholders.
 */
export function resolveChatRailContextLabel(
  kind: ChatRailContextKind,
  label: string | null | undefined
): string {
  const trimmed = label?.trim();
  if (!trimmed || isChatContextTemplatePlaceholder(trimmed)) {
    return KIND_FALLBACK_LABELS[kind];
  }
  return trimmed;
}

export interface ProfileContextFacts {
  /** Of the four basics: name, photo, handle and a listening link. */
  readonly basics?: { readonly done: number; readonly total: number };
  readonly visibility?: ProfileVisibility | null;
}

/**
 * "4 of 4 Basics · Private". The count covers four basics only, so it says so
 * and never reads as a finished or a public profile.
 */
export function profileContextMeta(
  profile: ProfileContextFacts | null | undefined,
  fallback: string
): string {
  const basics = profile?.basics
    ? `${profile.basics.done} of ${profile.basics.total} Basics`
    : fallback;
  return profile?.visibility
    ? `${basics} · ${PROFILE_VISIBILITY_LABEL[profile.visibility]}`
    : basics;
}
