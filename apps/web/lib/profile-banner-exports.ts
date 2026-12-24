import { OG_SIZE } from '@/lib/share/og-image-metadata';

/**
 * Platform banner exports: one approved ultra-wide master, cropped (never
 * stretched) into each platform's header. Every number carries its basis so
 * an unverified figure is never presented as a platform rule.
 *
 * - official: read on the platform's own help page on SPECS_READ_ON.
 * - observed: seen on live clients or the platform's older templates; not
 *   published as a rule, so it can change without notice.
 * - proposed: a Jovie choice, reviewable and reversible.
 *
 * Spec: docs/product/specs/platform-banner-exports.md
 */

export const SPECS_READ_ON = '2026-12-24';

export type SpecBasis = 'official' | 'observed' | 'proposed';

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface SpecZone {
  readonly rect: Rect;
  readonly basis: SpecBasis;
  readonly note: string;
}

export type BannerTargetId =
  | 'spotify-header'
  | 'youtube-banner'
  | 'x-header'
  | 'jovie-header'
  | 'jovie-share';

export type BannerFileFormat = 'jpeg' | 'png' | 'gif';

export interface BannerTarget {
  readonly id: BannerTargetId;
  readonly label: string;
  readonly exportSize: Size;
  readonly minimumUpload: Size | null;
  readonly maxBytes: { readonly value: number; readonly basis: SpecBasis };
  readonly acceptedFormats: {
    readonly value: readonly BannerFileFormat[];
    readonly basis: SpecBasis;
  };
  readonly exportFormat: BannerFileFormat;
  /** Where the whole face must sit, in export pixels. */
  readonly faceSafe: SpecZone;
  /** Regions the platform covers with its own UI, in export pixels. */
  readonly avoid: readonly SpecZone[];
  /** Regions each device actually shows, in export pixels. */
  readonly deviceCrops: readonly (SpecZone & { readonly device: string })[];
  readonly contentRules: readonly string[];
  readonly sources: readonly string[];
}

const MB = 1024 * 1024;

const YOUTUBE_MIN = { width: 2048, height: 1152 } as const;
const YOUTUBE_EXPORT = { width: 2560, height: 1440 } as const;
const YOUTUBE_SAFE_AT_MIN = { width: 1235, height: 338 } as const;
const youtubeScale = YOUTUBE_EXPORT.width / YOUTUBE_MIN.width;
const youtubeSafe = {
  width: Math.ceil(YOUTUBE_SAFE_AT_MIN.width * youtubeScale),
  height: Math.ceil(YOUTUBE_SAFE_AT_MIN.height * youtubeScale),
};
const youtubeSafeRect: Rect = {
  x: Math.floor((YOUTUBE_EXPORT.width - youtubeSafe.width) / 2),
  y: Math.floor((YOUTUBE_EXPORT.height - youtubeSafe.height) / 2),
  ...youtubeSafe,
};

export const BANNER_TARGETS: readonly BannerTarget[] = [
  {
    id: 'spotify-header',
    label: 'Spotify artist header',
    exportSize: { width: 2660, height: 1140 },
    minimumUpload: { width: 2660, height: 1140 },
    maxBytes: { value: 20 * MB, basis: 'official' },
    acceptedFormats: { value: ['jpeg', 'png', 'gif'], basis: 'official' },
    exportFormat: 'jpeg',
    faceSafe: {
      rect: { x: 665, y: 114, width: 1330, height: 684 },
      basis: 'proposed',
      note: 'Spotify publishes no safe area. Centre half of the width, above the lower band Spotify covers, until a reviewed capture of each client replaces it.',
    },
    avoid: [
      {
        rect: { x: 0, y: 798, width: 1330, height: 342 },
        basis: 'observed',
        note: 'Artist name and follow controls sit over the lower-left band on the mobile app.',
      },
    ],
    deviceCrops: [
      {
        device: 'upload',
        rect: { x: 0, y: 0, width: 2660, height: 1140 },
        basis: 'official',
        note: 'Minimum header size. Spotify publishes no per-device crop.',
      },
    ],
    contentRules: [
      'No text, advertising or busy backgrounds.',
      'No tour or release promotion.',
      'Consent of every person shown (personal image rights).',
    ],
    sources: [
      'https://support.spotify.com/us/artists/article/artist-image-guidelines/',
    ],
  },
  {
    id: 'youtube-banner',
    label: 'YouTube channel banner',
    exportSize: YOUTUBE_EXPORT,
    minimumUpload: YOUTUBE_MIN,
    maxBytes: { value: 6 * MB, basis: 'official' },
    acceptedFormats: { value: ['jpeg', 'png'], basis: 'observed' },
    exportFormat: 'jpeg',
    faceSafe: {
      rect: youtubeSafeRect,
      basis: 'official',
      note: 'Official 1235 x 338 safe area at 2048 x 1152, scaled to the 2560 x 1440 export and centred.',
    },
    avoid: [],
    deviceCrops: [
      {
        device: 'tv',
        rect: { x: 0, y: 0, ...YOUTUBE_EXPORT },
        basis: 'observed',
        note: 'TV shows the full 16:9 canvas.',
      },
      {
        device: 'desktop',
        rect: {
          x: 0,
          y: youtubeSafeRect.y,
          width: YOUTUBE_EXPORT.width,
          height: youtubeSafeRect.height,
        },
        basis: 'observed',
        note: 'Desktop shows a full-width strip at the safe-area height.',
      },
      {
        device: 'mobile',
        rect: youtubeSafeRect,
        basis: 'official',
        note: 'The safe area is the only region YouTube says every device shows.',
      },
    ],
    contentRules: [
      'Text and logos stay inside the safe area.',
      'YouTube lists no banner file types; JPEG and PNG are accepted in practice.',
    ],
    sources: [
      'https://support.google.com/youtube/answer/10456525?co=GENIE.Platform%3DDesktop',
    ],
  },
  {
    id: 'x-header',
    label: 'X header photo',
    exportSize: { width: 1500, height: 500 },
    minimumUpload: null,
    maxBytes: { value: 2 * MB, basis: 'proposed' },
    acceptedFormats: { value: ['jpeg', 'png', 'gif'], basis: 'official' },
    exportFormat: 'jpeg',
    faceSafe: {
      rect: { x: 375, y: 60, width: 750, height: 380 },
      basis: 'proposed',
      note: 'Centre half of the width, inside the official 60 px top and bottom crop.',
    },
    avoid: [
      {
        rect: { x: 30, y: 275, width: 225, height: 225 },
        basis: 'observed',
        note: 'The circular profile photo covers the lower-left corner on desktop.',
      },
    ],
    deviceCrops: [
      {
        device: 'any',
        rect: { x: 0, y: 60, width: 1500, height: 380 },
        basis: 'official',
        note: 'X says 60 px at the top and bottom can be cropped by monitor and browser.',
      },
    ],
    contentRules: [
      'Animated GIFs are not supported for headers.',
      'X states no header file-size limit; 2 MB matches its profile-photo limit.',
    ],
    sources: [
      'https://help.x.com/en/managing-your-account/how-to-customize-your-profile',
      'https://help.x.com/en/managing-your-account/common-issues-when-uploading-profile-photo',
    ],
  },
  {
    id: 'jovie-header',
    label: 'Jovie profile header',
    exportSize: { width: 2800, height: 1200 },
    minimumUpload: null,
    maxBytes: { value: 4 * MB, basis: 'proposed' },
    acceptedFormats: { value: ['jpeg', 'png'], basis: 'proposed' },
    exportFormat: 'jpeg',
    faceSafe: {
      rect: { x: 700, y: 120, width: 1400, height: 780 },
      basis: 'proposed',
      note: 'Same 7:3 composition as Spotify so one approval covers both. The profile slot itself belongs to JOV-17937.',
    },
    avoid: [
      {
        rect: { x: 0, y: 900, width: 1400, height: 300 },
        basis: 'proposed',
        note: 'Name, verified mark and action row sit over the lower-left edge in the desktop Pen frame.',
      },
    ],
    deviceCrops: [],
    contentRules: ['No text on the image; the page sets the name.'],
    sources: [],
  },
  {
    id: 'jovie-share',
    label: 'Jovie share image',
    exportSize: OG_SIZE,
    minimumUpload: null,
    maxBytes: { value: 1 * MB, basis: 'proposed' },
    acceptedFormats: { value: ['png', 'jpeg'], basis: 'proposed' },
    exportFormat: 'jpeg',
    faceSafe: {
      rect: { x: 285, y: 0, width: 630, height: 630 },
      basis: 'proposed',
      note: 'Centre square, because some chat apps crop unfurls to a square.',
    },
    avoid: [],
    deviceCrops: [],
    contentRules: [
      'Unfurl serving belongs to JOV-17188; this is the asset only.',
    ],
    sources: [],
  },
];

export type BannerExportIssue =
  | 'upscale-required'
  | 'face-outside-safe-area'
  | 'face-under-platform-ui'
  | 'face-cropped-on-device';

export interface BannerExportPlan {
  readonly targetId: BannerTargetId;
  /** Region of the master to extract, in master pixels. */
  readonly crop: Rect;
  /** One scale for both axes: the face is never stretched. */
  readonly scale: number;
  readonly faceInExport: Rect;
  readonly issues: readonly BannerExportIssue[];
}

function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

function intersects(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Plans one crop per target from a master and the face box an identity check
 * found on it. The crop is the largest window of the target's aspect ratio,
 * placed so the face centre lands on the target's face-safe centre.
 */
export function planBannerExport(
  master: Size,
  face: Rect,
  target: BannerTarget
): BannerExportPlan {
  const { width: outW, height: outH } = target.exportSize;
  const aspect = outW / outH;
  const fitsHeight = master.width / master.height >= aspect;
  const cropW = fitsHeight ? master.height * aspect : master.width;
  const cropH = fitsHeight ? master.height : master.width / aspect;
  const scale = outW / cropW;

  const safe = target.faceSafe.rect;
  const faceCx = face.x + face.width / 2;
  const faceCy = face.y + face.height / 2;
  const cropX = clamp(
    faceCx - (safe.x + safe.width / 2) / scale,
    0,
    master.width - cropW
  );
  const cropY = clamp(
    faceCy - (safe.y + safe.height / 2) / scale,
    0,
    master.height - cropH
  );

  const faceInExport: Rect = {
    x: (face.x - cropX) * scale,
    y: (face.y - cropY) * scale,
    width: face.width * scale,
    height: face.height * scale,
  };

  const issues: BannerExportIssue[] = [];
  if (scale > 1) issues.push('upscale-required');
  if (!contains(safe, faceInExport)) issues.push('face-outside-safe-area');
  if (target.avoid.some(zone => intersects(zone.rect, faceInExport))) {
    issues.push('face-under-platform-ui');
  }
  if (target.deviceCrops.some(crop => !contains(crop.rect, faceInExport))) {
    issues.push('face-cropped-on-device');
  }

  return {
    targetId: target.id,
    crop: {
      x: Math.round(cropX),
      y: Math.round(cropY),
      width: Math.round(cropW),
      height: Math.round(cropH),
    },
    scale,
    faceInExport,
    issues,
  };
}

export function planBannerExports(
  master: Size,
  face: Rect,
  targets: readonly BannerTarget[] = BANNER_TARGETS
): readonly BannerExportPlan[] {
  return targets.map(target => planBannerExport(master, face, target));
}

/** Smallest master of the given aspect that needs no upscale for any target. */
export function minimumMasterSize(
  aspect: number,
  targets: readonly BannerTarget[] = BANNER_TARGETS
): Size {
  let width = 0;
  for (const { exportSize } of targets) {
    const targetAspect = exportSize.width / exportSize.height;
    const needed =
      aspect >= targetAspect ? exportSize.height * aspect : exportSize.width;
    width = Math.max(width, needed);
  }
  return { width: Math.ceil(width), height: Math.ceil(width / aspect) };
}
