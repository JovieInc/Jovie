export interface HomeLeadRelease {
  readonly id: string;
  readonly title: string;
  readonly artworkUrl: string | null;
  readonly releaseDate: string | null;
  /** True when the release date is still ahead. */
  readonly upcoming: boolean;
  /** The first open step the artist owns on this release, if any. */
  readonly nextStepTitle: string | null;
}

export interface HomeReleaseLead {
  /** Unknown means the read failed: Home must not claim there are no releases. */
  readonly availability: 'available' | 'unknown';
  readonly release: HomeLeadRelease | null;
}

export const UNKNOWN_HOME_RELEASE_LEAD: HomeReleaseLead = {
  availability: 'unknown',
  release: null,
};
