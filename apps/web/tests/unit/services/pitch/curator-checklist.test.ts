import { describe, expect, it } from 'vitest';
import {
  formatPitchChecklistForPrompt,
  getPitchChecklistStatus,
  PITCH_PROCEDURE,
} from '@/lib/services/pitch/curator-checklist';

const BASE = {
  artistName: 'Luna Waves',
  title: 'Neon Reef',
  genres: ['dream pop'],
  releaseDate: new Date('2026-06-19'),
  targetPlaylists: null,
  whyText: null,
  instructions: null,
};
const missingIds = (input: Parameters<typeof getPitchChecklistStatus>[0]) =>
  getPitchChecklistStatus(input).missing.map(item => item.id);

describe('getPitchChecklistStatus', () => {
  it('names what the catalog does not hold, and never invents it', () => {
    const status = getPitchChecklistStatus(BASE);
    expect(status.missing.map(item => item.id)).toEqual([
      'whyTwoSentences',
      'listenLink',
      'whyThisPlaylist',
    ]);
    expect(status.missing.every(item => item.value === null)).toBe(true);
  });

  it('uses the listen link from the catalog, and the artist’s own first', () => {
    const catalog = 'https://open.spotify.com/album/catalog';
    const link = (instructions: string | null) =>
      getPitchChecklistStatus({
        ...BASE,
        listenLink: catalog,
        instructions,
      }).items.find(item => item.id === 'listenLink')?.value;
    expect(link(null)).toBe(catalog);
    expect(link('Use https://soundcloud.com/luna/private')).toBe(
      'https://soundcloud.com/luna/private'
    );
    expect(link('{"body":"https://a.example/x\\nThanks"}')).toBe(
      'https://a.example/x'
    );
  });

  it('resolves the story and the playlist fit from instructions', () => {
    expect(
      missingIds({
        ...BASE,
        listenLink: 'https://open.spotify.com/album/catalog',
        instructions: 'I wrote it after a night swim. It belongs on Pollen.',
      })
    ).toEqual([]);
  });
});

describe('formatPitchChecklistForPrompt', () => {
  it('tells the writer to go around a gap, with nothing to copy for it', () => {
    const prompt = formatPitchChecklistForPrompt(getPitchChecklistStatus(BASE));
    expect(prompt).toContain('- Release date: 2026-06-19');
    expect(prompt).toContain('Spotify or private listen link');
    expect(prompt).toContain('do not mention them: ');
    expect(prompt).not.toContain('UNKNOWN');
    expect(prompt).not.toContain('Do not draft');
  });
});

describe('PITCH_PROCEDURE', () => {
  it('drafts first, asks at most one thing after, and shows the pitch once', () => {
    expect(PITCH_PROCEDURE).toContain('Write the pitch in this turn');
    expect(PITCH_PROCEDURE).toContain('never ask for a missing field before');
    expect(PITCH_PROCEDURE).toContain('never repeat its text');
    expect(PITCH_PROCEDURE).toContain('The card above your reply');
    expect(PITCH_PROCEDURE).toContain('one question');
    expect(PITCH_PROCEDURE).toContain('Dear Curator');
    expect(PITCH_PROCEDURE).toContain('never invent a listen URL');
  });
});
