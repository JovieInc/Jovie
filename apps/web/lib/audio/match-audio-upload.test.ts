import { describe, expect, it } from 'vitest';
import {
  type AudioMatchTags,
  type AudioMatchTrack,
  matchAudioUpload,
} from './match-audio-upload';

const spiders = {
  recordingId: 'spiders',
  releaseId: 'single',
  releaseTitle: 'Spiders',
  title: 'Spiders',
  durationMs: 180_000,
  artist: 'Lola',
  isrc: 'USABC2600001',
  explicit: false,
} satisfies AudioMatchTrack;

const albumTrack = {
  ...spiders,
  recordingId: 'album-spiders',
  releaseId: 'album',
  releaseTitle: 'The Album',
  durationMs: 193_000,
  isrc: 'USABC2600002',
};

const sharedMaster = [
  spiders,
  { ...spiders, releaseId: 'album', releaseTitle: 'The Album' },
  { ...spiders, releaseId: 'compilation', releaseTitle: 'The Compilation' },
];

const album = [
  ...Array.from({ length: 13 }, (_, index) => ({
    ...albumTrack,
    recordingId: `other-${index}`,
    title: `Other track ${index}`,
    isrc: null,
  })),
  albumTrack,
];

interface GoldenCase {
  readonly name: string;
  readonly fileName?: string;
  readonly tags?: AudioMatchTags;
  readonly catalog?: readonly AudioMatchTrack[];
  readonly target?: string;
  readonly releaseId?: string;
  readonly targetRelease?: string;
  readonly unplacedRecording?: string;
  readonly kind?: 'review' | 'reference' | 'draft';
}

const golden: readonly GoldenCase[] = [
  {
    name: 'ISRC beats working title',
    tags: { title: 'song v3 FINAL', isrc: spiders.isrc },
    target: 'spiders',
  },
  {
    name: 'hyphenated lowercase ISRC',
    tags: { isrc: 'us-abc-26-00001' },
    target: 'spiders',
  },
  {
    name: 'same ISRC on single, album and compilation retains an unplaced recording',
    catalog: sharedMaster,
    tags: { isrc: spiders.isrc },
    unplacedRecording: 'spiders',
    kind: 'review',
  },
  {
    name: 'release context selects an appearance of the same master',
    catalog: sharedMaster,
    tags: { isrc: spiders.isrc },
    releaseId: 'compilation',
    target: 'spiders',
    targetRelease: 'compilation',
  },
  {
    name: 'incompatible release context cannot select the master',
    catalog: sharedMaster,
    tags: { isrc: spiders.isrc },
    releaseId: 'another-release',
    unplacedRecording: 'spiders',
    kind: 'review',
  },
  {
    name: 'same title and duration across three plausible catalog tracks',
    catalog: [
      spiders,
      { ...albumTrack, durationMs: 180_000 },
      { ...spiders, recordingId: 'other-artist', releaseId: 'other-release' },
    ],
    tags: { title: 'Spiders', durationMs: 180_000 },
    kind: 'review',
  },
  {
    name: 'title and duration',
    tags: { title: 'Spiders', durationMs: 181_000 },
    target: 'spiders',
  },
  {
    name: 'extended mix',
    fileName: 'Spiders.wav',
    tags: { title: 'Spiders', durationMs: 220_000 },
    kind: 'review',
  },
  {
    name: 'last track on a 14-track release',
    catalog: [spiders, ...album],
    tags: { title: 'Spiders', durationMs: 193_000 },
    target: 'album-spiders',
  },
  {
    name: 'equal title and duration across releases',
    catalog: [spiders, { ...albumTrack, durationMs: 180_000 }],
    tags: { title: 'Spiders', durationMs: 180_000 },
    kind: 'review',
  },
  {
    name: 'same title without duration',
    catalog: [spiders, albumTrack],
    tags: { title: 'Spiders' },
    kind: 'review',
  },
  {
    name: 'remix and original',
    fileName: 'Spiders (Artist Remix).wav',
    tags: { title: 'Spiders (Artist Remix)', durationMs: 180_000 },
    kind: 'review',
  },
  {
    name: 'featured artists',
    catalog: [{ ...spiders, title: 'Spiders feat. Eve', artist: 'Lola & Eve' }],
    tags: {
      title: 'Spiders ft. Eve',
      artist: 'Lola featuring Eve',
      durationMs: 180_000,
    },
    target: 'spiders',
  },
  {
    name: 'Japanese title',
    catalog: [{ ...spiders, title: 'スパイダーズ' }],
    tags: { title: 'スパイダーズ', durationMs: 180_000 },
    target: 'spiders',
  },
  {
    name: 'Cyrillic title',
    catalog: [{ ...spiders, title: 'Пауки' }],
    tags: { title: 'пауки', durationMs: 180_000 },
    target: 'spiders',
  },
  {
    name: 'accented Latin title',
    catalog: [{ ...spiders, title: 'Arañas' }],
    tags: { title: 'Aranas', durationMs: 180_000 },
    target: 'spiders',
  },
  {
    name: 'numbered filename',
    fileName: '02 - Spiders.wav',
    target: 'spiders',
  },
  { name: 'junk filename', fileName: 'Bounce 4.wav', kind: 'draft' },
  {
    name: 'foreign ISRC blocks title and filename fallback',
    fileName: 'Spiders.wav',
    tags: { title: 'Spiders', isrc: 'GBABC2600001', durationMs: 180_000 },
    kind: 'draft',
  },
  {
    name: 'different artist',
    tags: { title: 'Spiders', artist: 'Someone Else', durationMs: 180_000 },
    kind: 'draft',
  },
  {
    name: 'instrumental',
    fileName: 'Spiders Instrumental.wav',
    kind: 'review',
  },
  { name: 'acapella', fileName: 'Spiders Acapella.wav', kind: 'review' },
  { name: 'clean mix', fileName: 'Spiders Clean.wav', kind: 'review' },
  {
    name: 'advisory chooses explicit variant',
    catalog: [spiders, { ...spiders, recordingId: 'explicit', explicit: true }],
    tags: { title: 'Spiders', explicit: true, durationMs: 180_000 },
    target: 'explicit',
  },
  {
    name: 'drum stem with copied ISRC',
    fileName: 'Spiders - Drums.wav',
    tags: { isrc: spiders.isrc },
    kind: 'reference',
  },
];

const baseline = { falseAttaches: 0 };

describe('audio auto-link golden set', () => {
  const outcomes = golden.map(example => ({
    example,
    match: matchAudioUpload({
      fileName: example.fileName ?? 'upload.wav',
      tags: example.tags,
      catalog: example.catalog ?? [spiders],
      releaseId: example.releaseId,
    }),
  }));

  it.each(outcomes)('$example.name', ({ example, match }) => {
    if (example.kind) expect(match.kind).toBe(example.kind);
    if (example.unplacedRecording) {
      expect(match.track).toBeNull();
      expect(match.recordingId).toBe(example.unplacedRecording);
    }
    if (match.kind === 'attach') {
      expect(example.target).toBeDefined();
      expect(match.track?.recordingId).toBe(example.target);
      if (example.targetRelease)
        expect(match.track?.releaseId).toBe(example.targetRelease);
    }
  });

  it('reports quality metrics and ratchets false attaches', () => {
    const attaches = outcomes.filter(({ match }) => match.kind === 'attach');
    const trueAttaches = attaches.filter(
      ({ example, match }) =>
        example.target !== undefined &&
        example.target === match.track?.recordingId &&
        (!example.targetRelease ||
          example.targetRelease === match.track?.releaseId)
    ).length;
    const falseAttaches = attaches.length - trueAttaches;
    const labeledMatches = golden.filter(example => example.target).length;
    console.info('Audio auto-link evaluation', {
      cases: golden.length,
      precision: attaches.length ? trueAttaches / attaches.length : null,
      recall: trueAttaches / labeledMatches,
      falseAttachRate: falseAttaches / golden.length,
    });
    expect(falseAttaches).toBeLessThanOrEqual(baseline.falseAttaches);
  });
});
