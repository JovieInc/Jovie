/** Shared item, props and playback types for the media canvas viewer. */
export interface MediaCanvasItem {
  readonly kind: 'image' | 'video';
  readonly src: string;
  readonly poster?: string;
  readonly alt: string;
  readonly label?: string;
}

export interface MediaCanvasViewerProps {
  readonly items: readonly MediaCanvasItem[];
  /** Index of the open item, or null when the viewer is closed. */
  readonly index: number | null;
  readonly onIndexChange: (index: number) => void;
  readonly onClose: () => void;
  readonly filmstripPlacement?: 'side' | 'bottom';
  readonly filmstripThumbnailSize?: 'default' | 'large';
  readonly imageZoomShortcuts?: boolean;
}

export interface VideoPlaybackState {
  readonly isPlaying: boolean;
  readonly currentTime: number;
  readonly duration: number;
}

export const IDLE_VIDEO_STATE: VideoPlaybackState = {
  isPlaying: false,
  currentTime: 0,
  duration: 0,
};
