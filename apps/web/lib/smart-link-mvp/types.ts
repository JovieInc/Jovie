import type { LinkCandidate, LinkProvider, LinkResult } from './contract';

export interface StoredLink {
  readonly code: string;
  readonly query: string;
  readonly kind: 'track' | 'artist';
  readonly title: string | null;
  readonly artistName: string | null;
  readonly artworkUrl: string | null;
  readonly providers: readonly LinkProvider[];
  readonly isrc: string | null;
  readonly upc: string | null;
  readonly providerKey: string | null;
  readonly createdByUserId: string | null;
}

export interface CanonicalRelease {
  readonly pageUrl: string;
  readonly title: string | null;
  readonly artist: string | null;
  readonly artworkUrl: string | null;
  readonly providers: readonly LinkProvider[];
}

/** Identifiers that name one recording or release, for reuse lookups. */
export interface LinkIdentity {
  readonly isrc?: string | null;
  readonly upc?: string | null;
  readonly providerKeys?: readonly string[];
}

export interface NewStoredLink extends StoredLink {
  readonly anonymousSubjectHash: string | null;
  readonly createdAt: Date;
  readonly anonymousMonth: Date | null;
}

export interface SmartLinkStore {
  findByIsrc(isrc: string): Promise<StoredLink | null>;
  findByUpc(upc: string): Promise<StoredLink | null>;
  /**
   * The link whose own key, or any catalog URL it lists, matches one of these
   * keys. The earliest such link wins, so a later duplicate never splits it.
   */
  findByProviderKeys(keys: readonly string[]): Promise<StoredLink | null>;
  /**
   * A claimed public release or recording page for any of these ids, only
   * when the signed-out page reader serves that exact recording or release
   * with a playable provider. Selection is deterministic; null otherwise.
   */
  findCanonical(input: LinkIdentity): Promise<CanonicalRelease | null>;
  /** Diagnostic after a conflict; this read never grants permission to insert. */
  countAnonymousInMonth(subjectHash: string, month: Date): Promise<number>;
  /**
   * Atomically admit at most three rows per anonymous subject/UTC month while
   * enforcing code/recording uniqueness. A conflict writes nothing; actual
   * storage failures throw. Bind the month to createdAt, never to a later clock.
   */
  insertWithQuota(row: NewStoredLink): Promise<StoredLink | 'conflict'>;
}

export interface ResolvedRelease {
  readonly title: string | null;
  readonly artist: string | null;
  readonly artworkUrl: string | null;
  readonly isrc: string | null;
  readonly upc: string | null;
  readonly providerKey: string | null;
  readonly providers: readonly LinkProvider[];
}

/**
 * A song-search hit. `release` is set when the search already resolved the
 * recording (ISRC and every provider), so creating from it needs no second
 * lookup that could lose those identifiers.
 */
export interface TrackSearchHit extends LinkCandidate {
  readonly release?: ResolvedRelease;
}

export type ResolveFailureCode =
  | 'NOT_FOUND'
  | 'UNSUPPORTED_INPUT'
  | 'BUDGET_EXHAUSTED'
  | 'UPSTREAM_FAILURE';

export type ResolveResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly code: ResolveFailureCode;
      readonly retryable: boolean;
    };

export interface SmartLinkResolver {
  resolveTrackUrl(url: string): Promise<ResolveResult<ResolvedRelease>>;
  resolveIsrc(isrc: string): Promise<ResolveResult<ResolvedRelease>>;
  resolveAlbumUrl(url: string): Promise<ResolveResult<ResolvedRelease>>;
  resolveAlbumUpc(upc: string): Promise<ResolveResult<ResolvedRelease>>;
  searchTracks(
    query: string
  ): Promise<ResolveResult<readonly TrackSearchHit[]>>;
  resolveArtist(query: string): Promise<
    ResolveResult<
      | { readonly status: 'resolved'; readonly release: ResolvedRelease }
      | {
          readonly status: 'choices';
          readonly candidates: readonly LinkCandidate[];
        }
    >
  >;
}

export interface LinkActor {
  readonly userId: string | null;
  readonly anonymousSubjectHash: string | null;
}

export interface CreateLinkInput {
  readonly query: string;
  readonly kind?: 'track' | 'artist';
  readonly origin: string;
  readonly actor: LinkActor;
  readonly store: SmartLinkStore;
  readonly resolver: SmartLinkResolver;
  readonly now?: Date;
  readonly allocateCode?: () => string;
}

export type { LinkResult };
