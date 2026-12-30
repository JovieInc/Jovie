export interface ArtistVideo {
  readonly id: string;
  readonly title: string;
  readonly thumbnail: string | null;
  readonly durationSeconds: number | null;
  readonly publishedAt: string | null;
}
