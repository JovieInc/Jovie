import type { PlacementMatchKind } from './match';
import type { ThematicRejectReason } from './thematic-csv';

export interface PlacementImportPreview {
  readonly totalRowCount: number;
  readonly placementRowCount: number;
  readonly uniqueVideoCount: number;
  readonly duplicateRowCount: number;
  readonly rejected: Partial<Record<ThematicRejectReason, number>>;
  readonly songs: readonly {
    readonly songKey: string;
    readonly songTitle: string;
    readonly artist: string | null;
    readonly isrc: string | null;
    readonly rowCount: number;
    readonly uniqueVideoCount: number;
    readonly match: PlacementMatchKind;
    readonly suggestedRecordingId: string | null;
    readonly candidateRecordingIds: readonly string[];
  }[];
  readonly recordings: readonly {
    readonly id: string;
    readonly title: string;
    readonly isrc: string | null;
  }[];
}

export interface PlacementImportResult {
  readonly importId: string;
  readonly placementCount: number;
  readonly newSnapshotCount: number;
  readonly uniqueVideoCount: number;
  readonly unmatchedRowCount: number;
  readonly rejectedRowCount: number;
}

export interface RecordingVideoPlacementView {
  readonly id: string;
  readonly platformVideoId: string;
  readonly videoUrl: string;
  readonly videoTitle: string | null;
  readonly channelId: string | null;
  readonly channelName: string | null;
  readonly publishedAt: string | null;
  readonly availability: 'available' | 'unavailable';
  readonly source: string;
  readonly lastObservedAt: string;
  readonly viewCount: number | null;
  readonly viewCountObservedAt: string | null;
}

export interface RecordingVideoPlacements {
  readonly recordingId: string;
  readonly title: string;
  readonly placements: readonly RecordingVideoPlacementView[];
}

export interface ReleaseVideoPlacementsView {
  readonly recordings: readonly RecordingVideoPlacements[];
  readonly placementCount: number;
  readonly uniqueVideoCount: number;
  readonly uniqueChannelCount: number;
  readonly repeatChannelCount: number;
  readonly lastObservedAt: string | null;
}
