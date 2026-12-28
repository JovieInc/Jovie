export interface PublicRelease {
  readonly id: string;
  readonly title: string;
  readonly slug: string;
  readonly releaseType: string;
  readonly releaseDate: string | null;
  readonly songCountdown?: boolean;
  readonly releaseTimeZone?: string;
  readonly revealDate?: string | null;
  readonly artworkUrl: string | null;
  readonly artistNames: readonly string[];
  /** Primary track audio preview, when one exists (feeds PAC inline play). */
  readonly previewUrl?: string | null;
}
