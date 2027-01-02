import { APP_ROUTES } from '@/constants/routes';
import { COPY_FALLBACKS } from '@/data/copyFallbacks';
import { formatReleaseArtistLine } from '@/lib/discography/formatting';
import { profileVisitorBlocker } from '@/lib/profile/visitor-link';
import type { ChatConversation } from '@/lib/queries/useChatConversationsQuery';

export type HeaderSearchGroupKind = 'threads' | 'entities' | 'library-assets';

export interface HeaderSearchResultItem {
  readonly id: string;
  readonly kind: HeaderSearchGroupKind;
  readonly label: string;
  readonly description: string;
  readonly href: string;
  /** A known social or DSP provider key for a canonical result icon. */
  readonly provider?: string;
}

export interface HeaderSearchResultGroup {
  readonly kind: HeaderSearchGroupKind;
  readonly label: string;
  readonly items: readonly HeaderSearchResultItem[];
}

interface SearchableProfile {
  readonly isPublic: boolean;
  readonly settings?: unknown;
  readonly id: string;
  readonly displayName: string | null;
  readonly username: string;
  readonly usernameNormalized: string;
  readonly provider?: string;
}

export interface SearchableRelease {
  readonly id: string;
  readonly title: string;
  readonly artistNames?: readonly string[];
  readonly smartLinkPath: string;
  readonly provider?: string;
}

export interface HeaderSearchCatalog {
  readonly conversations: readonly ChatConversation[];
  readonly profiles: readonly SearchableProfile[];
  readonly releases: readonly SearchableRelease[];
}

const RESULT_LIMIT_PER_GROUP = 5;

function includesQuery(
  query: string,
  ...values: Array<string | null>
): boolean {
  return values.some(value => value?.toLowerCase().includes(query));
}

export function buildHeaderSearchGroups(
  rawQuery: string,
  catalog: HeaderSearchCatalog
): HeaderSearchResultGroup[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];

  const groups: HeaderSearchResultGroup[] = [];
  const threads = catalog.conversations
    .filter(conversation =>
      includesQuery(query, conversation.title ?? COPY_FALLBACKS.conversation)
    )
    .slice(0, RESULT_LIMIT_PER_GROUP)
    .map(conversation => ({
      id: `thread:${conversation.id}`,
      kind: 'threads' as const,
      label: conversation.title?.trim() || COPY_FALLBACKS.conversation,
      description: 'Chat thread',
      href: `${APP_ROUTES.CHAT}/${encodeURIComponent(conversation.id)}`,
    }));
  if (threads.length > 0) {
    groups.push({ kind: 'threads', label: 'Threads', items: threads });
  }

  const entities = catalog.profiles
    .filter(profile =>
      includesQuery(
        query,
        profile.displayName,
        profile.username,
        profile.usernameNormalized
      )
    )
    .slice(0, RESULT_LIMIT_PER_GROUP)
    .map(profile => {
      const blocker = profileVisitorBlocker(profile);
      return {
        id: `profile:${profile.id}`,
        kind: 'entities' as const,
        label: profile.displayName?.trim() || profile.username,
        description: blocker?.message ?? `@${profile.usernameNormalized}`,
        href:
          blocker?.href ?? `/${encodeURIComponent(profile.usernameNormalized)}`,
        provider: profile.provider,
      };
    });
  if (entities.length > 0) {
    groups.push({ kind: 'entities', label: 'Entities', items: entities });
  }

  const libraryAssets = catalog.releases
    .filter(release =>
      includesQuery(query, release.title, ...(release.artistNames ?? []))
    )
    .slice(0, RESULT_LIMIT_PER_GROUP)
    .map(release => ({
      id: `library:${release.id}`,
      kind: 'library-assets' as const,
      label: release.title,
      description:
        formatReleaseArtistLine(release.artistNames) ?? 'Work release',
      href: release.smartLinkPath,
      provider: release.provider,
    }));
  if (libraryAssets.length > 0) {
    groups.push({
      kind: 'library-assets',
      label: 'Work',
      items: libraryAssets,
    });
  }

  return groups;
}
