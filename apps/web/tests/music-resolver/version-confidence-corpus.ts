import type {
  CatalogAlbum,
  CatalogTrack,
  InHouseSources,
} from '@/lib/music-resolver/in-house-contracts';
import type { CatalogVersionInput } from '@/lib/music-resolver/version-classifier';

const recordings = [
  ['Paper Satellites', 'Northbound'],
  ['Sinal de Fumaça', 'João das Neves'],
  ['Björkfall', 'Ægir Løken'],
  ['遠い灯り', '青い海'],
  ['빈 정류장', '달빛 정원'],
  ['На тихой реке', 'Белая сова'],
  ['طريق الغيم', 'ليلى جابر'],
  ['बारिश की धुन', 'नीला राग'],
  ['Dòng Sông Lặng', 'Minh Phương'],
  ['Gözlerinde Gece', 'Elif Şahin'],
  ['Σκιά στο Φως', 'Δάφνη Αστήρ'],
  ['שקט כחול', 'אור ירח'],
] as const;

const versions = [
  ['remix', 'Seaside Remix'],
  ['live', 'Live at Union Hall'],
  ['acoustic', 'Acoustic Version'],
  ['cover', 'Cover Version'],
  ['karaoke', 'Karaoke Version'],
  ['instrumental', 'Instrumental'],
  ['sped_up', 'Sped Up'],
  ['slowed', 'Slowed + Reverb'],
  ['radio_edit', 'Radio Edit'],
  ['extended', 'Extended Mix'],
  ['remaster', '2024 Remaster'],
  ['demo', 'Demo Take'],
] as const;

export type SearchRow = (CatalogTrack | CatalogAlbum) & CatalogVersionInput;

export interface Trial {
  readonly name: string;
  readonly kind: 'track' | 'album';
  readonly artist: string;
  readonly title: string;
  readonly rows: readonly SearchRow[];
  readonly expected: readonly string[];
  readonly isrcRows?: readonly CatalogTrack[];
}

export function makeTrials(): Trial[] {
  return recordings.flatMap(([title, artist], index): Trial[] => {
    const original = {
      title,
      artist,
      provider: 'apple_music',
      url: `https://apple.example.test/track/${index}/original`,
      isrc: `USA0000000${String(index).padStart(2, '0')}`,
      upc: null,
      confidence: 0.72,
      provenance: 'exact_name',
      durationMs: 196_000,
    };
    const other = (
      suffix: string,
      row: Partial<CatalogTrack & CatalogVersionInput> = {}
    ) => ({
      ...original,
      url: `https://apple.example.test/track/${index}/${suffix}`,
      ...row,
    });
    const track = (
      name: string,
      rows: readonly CatalogTrack[],
      expected: readonly string[] = [],
      overrides: Partial<Trial> = {}
    ): Trial => ({
      name: `${index}:${name}`,
      kind: 'track',
      title,
      artist,
      rows,
      expected,
      ...overrides,
    });
    const release = {
      ...original,
      upc: `0123456789${String(index).padStart(2, '0')}`,
    };
    const deluxe = {
      ...release,
      title: `${title} – Deluxe Edition`,
      url: `https://apple.example.test/album/${index}/deluxe`,
    };
    const album = (
      name: string,
      row: CatalogAlbum,
      expected: readonly string[] = []
    ): Trial => ({
      name: `${index}:album-${name}`,
      kind: 'album',
      title,
      artist,
      rows: [row],
      expected,
    });
    const collaborations = other('guest-credit', {
      artist: `${artist} featuring Guest Voice`,
    });
    const explicit = other('explicit', { advisory: 'explicit' });
    const clean = other('clean', { advisory: 'clean' });
    const sameIsrc = other('same-isrc', {
      provider: 'deezer',
      url: `https://deezer.example.test/track/${index}/original`,
      durationMs: 195_300,
    });
    const badFanout = {
      ...sameIsrc,
      versionLabel: 'Live',
      url: `https://deezer.example.test/track/${index}/live`,
    };
    return [
      track('original', [original], [original.url]),
      track('unicode-canonical-equivalence', [original], [original.url], {
        title: title.normalize('NFD'),
        artist: artist.normalize('NFD'),
      }),
      track(
        'identical-recording-cross-dsp',
        [sameIsrc, original],
        [original.url, sameIsrc.url]
      ),
      track(
        'collaborator-title-credit',
        [collaborations],
        [collaborations.url],
        { title: `${title} (feat. Guest Voice)` }
      ),
      track('wrong-artist-homonym', [
        other('homonym', { artist: 'The Other Artist', isrc: null }),
      ]),
      track('same-title-same-credit-collision', [
        original,
        other('collision', { isrc: 'USXXX9753186' }),
      ]),
      track('same-provider-without-id', [
        { ...original, isrc: null },
        other('collision-no-id', { isrc: null }),
      ]),
      track('karaoke-artist-credit', [
        other('karaoke-artist', {
          artist: `${artist} Karaoke`,
          artists: [artist],
        }),
      ]),
      track('tribute-artist-credit', [
        other('tribute-artist', {
          artist: `Tribute to ${artist}`,
          artists: [artist],
        }),
      ]),
      track('requested-clean-tag', [explicit], [], {
        title: `${title} (Clean)`,
      }),
      track('requested-explicit-tag', [explicit], [explicit.url], {
        title: `${title} (Explicit)`,
      }),
      track('mixed-advisories', [explicit, clean]),
      track('false-isrc-propagation', [original], [original.url], {
        isrcRows: [badFanout],
      }),
      track('long-isrc-fanout', [original], [original.url], {
        isrcRows: [
          { ...badFanout, versionLabel: 'Studio', durationMs: 292_000 },
        ],
      }),
      track(
        'studio-with-decoys',
        [other('live-decoy', { versionLabel: 'Live' }), original],
        [original.url]
      ),
      ...versions.flatMap(([version, label]) => {
        const annotated = other(`${version}-title`, {
          title: `${title} (${label})`,
        });
        const tagged = other(`${version}-tag`, { versionLabel: label });
        return [
          track(`${version}-suffix-trap`, [annotated]),
          track(`${version}-metadata-trap`, [tagged]),
          track(`${version}-requested`, [tagged, original], [tagged.url], {
            title: annotated.title,
          }),
        ];
      }),
      album('original', release, [release.url]),
      album('deluxe-trap', deluxe),
      album('deluxe-requested', deluxe, [deluxe.url]),
      album('regional-trap', {
        ...release,
        title: `${title} (Japanese Edition)`,
      }),
    ].map(trial =>
      trial.name.endsWith('album-deluxe-requested')
        ? { ...trial, title: deluxe.title }
        : trial
    );
  });
}

export function withRows(trial: Trial): InHouseSources {
  const unexpected = () => {
    throw new Error('Unexpected provider operation in offline evaluation');
  };
  return {
    searchTracks: async () => trial.rows.filter(row => 'isrc' in row),
    searchAlbums: async () => trial.rows,
    trackByIsrc: async () => trial.isrcRows ?? [],
    urlRelsForIsrc: async () => [],
    albumByUpc: async () => null,
    trackByUrl: unexpected,
    albumByUrl: unexpected,
    artistCandidates: unexpected,
    artistByUrl: unexpected,
    artistByMbid: unexpected,
  };
}
