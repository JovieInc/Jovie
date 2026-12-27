/**
 * What a curator needs to see in a pitch (IndieBandGuru 2026-07-24 +
 * r/musicmarketing), and which of it Jovie already knows. A fact Jovie does
 * not have is left out of the pitch. It never blocks the draft, and the artist
 * is never sent to look up something Jovie holds.
 */

export const PITCH_CHECKLIST_FIELD_IDS = [
  'artist',
  'title',
  'genre',
  'whyTwoSentences',
  'listenLink',
  'releaseDate',
  'whyThisPlaylist',
] as const;

export type PitchChecklistFieldId = (typeof PITCH_CHECKLIST_FIELD_IDS)[number];

export interface PitchChecklistField {
  readonly id: PitchChecklistFieldId;
  readonly label: string;
}

export const PITCH_CHECKLIST_FIELDS: readonly PitchChecklistField[] = [
  {
    id: 'artist',
    label: 'Artist name',
  },
  {
    id: 'title',
    label: 'Release title',
  },
  {
    id: 'genre',
    label: 'Genre',
  },
  {
    id: 'whyTwoSentences',
    label: '1-2 sentences on why this release exists',
  },
  {
    id: 'listenLink',
    label: 'Spotify or private listen link',
  },
  {
    id: 'releaseDate',
    label: 'Release date',
  },
  {
    id: 'whyThisPlaylist',
    label: 'Why this playlist / destination',
  },
] as const;

export interface PitchChecklistItem {
  readonly id: PitchChecklistFieldId;
  readonly label: string;
  readonly status: 'known' | 'unknown';
  readonly value: string | null;
}

export interface PitchChecklistStatus {
  readonly items: readonly PitchChecklistItem[];
  readonly missing: readonly PitchChecklistItem[];
}

const LISTEN_LINK_PATTERN = /https?:\/\/[^\s<>"'`\\]+/i;
const WHY_PATTERN =
  /\b(why this (playlist|song|release)|for fans of|ffo|sounds like|belongs on)\b/i;

export interface PitchChecklistInput {
  readonly artistName: string | null | undefined;
  readonly title: string | null | undefined;
  readonly genres: readonly string[] | null | undefined;
  readonly releaseDate: Date | string | null | undefined;
  readonly targetPlaylists: readonly string[] | null | undefined;
  /** The release's own link, from the catalog. */
  readonly listenLink?: string | null;
  readonly whyText: string | null | undefined;
  readonly instructions: string | null | undefined;
}

function firstNonEmpty(
  ...values: Array<string | null | undefined>
): string | null {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return null;
}

function formatReleaseDate(
  releaseDate: Date | string | null | undefined
): string | null {
  if (!releaseDate) return null;
  if (releaseDate instanceof Date) {
    return Number.isNaN(releaseDate.getTime())
      ? null
      : (releaseDate.toISOString().split('T')[0] ?? null);
  }
  const trimmed = releaseDate.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Sort the curator's facts into the ones Jovie has and the ones it lacks. */
export function getPitchChecklistStatus(
  input: PitchChecklistInput
): PitchChecklistStatus {
  const instructions = input.instructions?.trim() ?? '';
  const listenLink =
    LISTEN_LINK_PATTERN.exec(instructions)?.[0] ??
    firstNonEmpty(input.listenLink);
  const whyTwoSentences = firstNonEmpty(input.whyText)
    ? firstNonEmpty(input.whyText)
    : /\b(i wrote|it'?s about|why this (song|release)|the song is)\b/i.test(
          instructions
        )
      ? instructions
      : null;
  const whyThisPlaylist = input.targetPlaylists?.length
    ? input.targetPlaylists.join(', ')
    : WHY_PATTERN.test(instructions)
      ? instructions
      : null;

  const values: Record<PitchChecklistFieldId, string | null> = {
    artist: firstNonEmpty(input.artistName),
    title: firstNonEmpty(input.title),
    genre: input.genres?.length ? input.genres.join(', ') : null,
    whyTwoSentences,
    listenLink,
    releaseDate: formatReleaseDate(input.releaseDate),
    whyThisPlaylist,
  };

  const items = PITCH_CHECKLIST_FIELDS.map(field => ({
    id: field.id,
    label: field.label,
    status: values[field.id] ? ('known' as const) : ('unknown' as const),
    value: values[field.id],
  }));
  return { items, missing: items.filter(item => item.status === 'unknown') };
}

export function formatPitchChecklistForPrompt(
  status: PitchChecklistStatus
): string {
  const known = status.items
    .filter(item => item.status === 'known')
    .map(item => `- ${item.label}: ${item.value}`);
  const missing = status.missing.map(item => `- ${item.label}`);
  return [
    '## Curator Checklist',
    ...known,
    ...(missing.length > 0
      ? [
          '',
          'Not supplied. Write around these and do not mention them:',
          ...missing,
        ]
      : []),
  ].join('\n');
}

/** Chat / tool procedure: the draft comes first, a question at most after it. */
export const PITCH_PROCEDURE = `Write the pitch in this turn. Call generateReleasePitch with what the artist said; it already reads the artist, title, genre, release date, Spotify link and target playlists from their catalog. Never ask for any of those, never ask for a missing field before drafting, and never write UNKNOWN. If the destination is unclear, use playlist.

The card shows the whole pitch, so never repeat its text in your reply. After the card, reply with one short line on who to send it to. If the tool says the story is missing, end with one question: what the song is about.

A finished pitch: readable in under 1 minute; playlist fit over follower count; for fans of only when a real comparison was given; no attachments; never opens with "Dear Curator"; ends on one ask; never invent a listen URL, @handle, or private email.`;
