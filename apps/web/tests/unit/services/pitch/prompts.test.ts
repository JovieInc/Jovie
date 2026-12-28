import { describe, expect, it } from 'vitest';
import {
  buildPitchDraftSystemPrompt,
  buildPitchDraftUserPrompt,
  buildSystemPrompt,
  buildUserPrompt,
} from '@/lib/services/pitch/prompts';
import { resolvePitchDestination } from '@/lib/services/pitch/targets';
import type { PitchInput } from '@/lib/services/pitch/types';

const FULL_INPUT = {
  artist: {
    displayName: 'Test Artist',
    bio: 'An electronic music producer from LA',
    genres: ['electronic', 'house'],
    location: 'Los Angeles, CA',
    activeSinceYear: 2018,
    spotifyFollowers: 15000,
    spotifyPopularity: 45,
    careerHighlights:
      '500K+ streams on Spotify. Featured on New Music Friday twice. Recent radio play on KCRW.',
    targetPlaylists: ['Pollen', 'mint'],
  },
  release: {
    title: 'Midnight Drive',
    releaseDate: new Date('2026-04-15'),
    releaseType: 'single',
    genres: ['deep house', 'melodic techno'],
    totalTracks: 1,
    label: 'Indie Records',
    distributor: 'DistroKid',
  },
  tracks: [
    {
      title: 'Midnight Drive',
      durationMs: 240000,
      creditNames: ['Test Artist', 'Featured Singer'],
    },
  ],
};

const MINIMAL_INPUT: PitchInput = {
  artist: {
    displayName: 'Solo Act',
    bio: null,
    genres: null,
    location: null,
    activeSinceYear: null,
    careerHighlights: null,
    targetPlaylists: null,
  },
  release: {
    title: 'Untitled',
    releaseDate: null,
    releaseType: 'single',
    genres: null,
    totalTracks: 1,
    label: null,
    distributor: null,
  },
  tracks: [],
};

describe('buildSystemPrompt', () => {
  it('returns a non-empty string with platform limits', () => {
    const prompt = buildSystemPrompt();
    expect(prompt).toBeTruthy();
    expect(prompt).toContain('500');
    expect(prompt).toContain('300');
    expect(prompt).toContain('Spotify');
    expect(prompt).toContain('Apple Music');
    expect(prompt).toContain('Amazon');
  });

  it('instructs not to fabricate stats', () => {
    const prompt = buildSystemPrompt();
    expect(prompt.toLowerCase()).toContain('never fabricate');
  });

  it('instructs first-person voice', () => {
    const prompt = buildSystemPrompt();
    expect(prompt.toLowerCase()).toContain('first person');
  });

  it('includes the 3-beat formula', () => {
    const prompt = buildSystemPrompt();
    expect(prompt).toContain('EMOTIONAL CORE');
    expect(prompt).toContain('SONIC PLACEMENT');
    expect(prompt).toContain('CONTEXT + FIT');
  });

  it('includes anti-pattern rules', () => {
    const prompt = buildSystemPrompt();
    expect(prompt.toLowerCase()).toContain('never use hype words');
    expect(prompt.toLowerCase()).toContain('never invent links');
    expect(prompt.toLowerCase()).toContain('never include streaming stats');
    expect(prompt.toLowerCase()).toContain('never copy-paste');
    expect(prompt).toContain('CURATOR CHECKLIST');
    expect(prompt).toContain('Dear Curator');
  });

  it('includes an example pitch', () => {
    const prompt = buildSystemPrompt();
    expect(prompt).toContain('EXAMPLE');
    expect(prompt).toContain('4AM Mercy');
  });
});

describe('buildUserPrompt', () => {
  it('includes all artist data fields when provided', () => {
    const prompt = buildUserPrompt(FULL_INPUT);
    expect(prompt).toContain('Test Artist');
    expect(prompt).toContain('electronic');
    expect(prompt).toContain('Los Angeles');
    expect(prompt).not.toMatch(/15,?000/);
    expect(prompt).not.toContain('45/100');
    expect(prompt).not.toMatch(/Spotify (followers|popularity)/i);
    expect(prompt).toContain('2018');
  });

  it('includes career highlights when provided', () => {
    const prompt = buildUserPrompt(FULL_INPUT);
    expect(prompt).toContain('500K+ streams');
    expect(prompt).toContain('New Music Friday');
    expect(prompt).toContain('KCRW');
  });

  it('includes target playlists when provided', () => {
    const prompt = buildUserPrompt(FULL_INPUT);
    expect(prompt).toContain('Target Playlists');
    expect(prompt).toContain('Pollen');
    expect(prompt).toContain('mint');
  });

  it('shows fallback text when no target playlists', () => {
    const prompt = buildUserPrompt(MINIMAL_INPUT);
    expect(prompt).toContain('Target Playlists');
    expect(prompt).toContain('Describe the kind of playlist it fits');
  });

  it('includes release data', () => {
    const prompt = buildUserPrompt(FULL_INPUT);
    expect(prompt).toContain('Midnight Drive');
    expect(prompt).toContain('single');
    expect(prompt).toContain('2026-04-15');
    expect(prompt).toContain('Indie Records');
    expect(prompt).toContain('DistroKid');
  });

  it('includes track credits', () => {
    const prompt = buildUserPrompt(FULL_INPUT);
    expect(prompt).toContain('Featured Singer');
    expect(prompt).toContain('4:00');
  });

  it('handles minimal input without errors', () => {
    const prompt = buildUserPrompt(MINIMAL_INPUT);
    expect(prompt).toContain('Solo Act');
    expect(prompt).toContain('Untitled');
    expect(prompt).not.toContain('null');
    expect(prompt).toContain('Curator Checklist');
    expect(prompt).not.toContain('UNKNOWN');
    const generate =
      'Generate a playlist pitch for each platform. Stay strictly within character limits.';
    expect(prompt.indexOf(generate)).toBeGreaterThan(
      prompt.indexOf('Curator Checklist')
    );
  });

  it('keeps the destination pitch instruction after the checklist', () => {
    const destination = resolvePitchDestination({ target: 'playlist' });
    if (!destination) {
      throw new Error('playlist destination missing');
    }
    expect(destination.label).toBe('Playlist');
    expect(destination.characterLimit).toBe(500);
    const prompt = buildPitchDraftUserPrompt({
      input: MINIMAL_INPUT,
      destination,
    });
    const generate =
      'Generate one pitch for the requested destination. Return a concise subject line only when the pitch would naturally be sent as an email or DM.';
    expect(prompt).toContain('Character limit: 500');
    expect(prompt).not.toContain('UNKNOWN');
    expect(prompt.indexOf(generate)).toBeGreaterThan(
      prompt.indexOf('Curator Checklist')
    );
  });

  it('does not include career highlights section when empty', () => {
    const prompt = buildUserPrompt(MINIMAL_INPUT);
    expect(prompt).not.toContain('Career Highlights');
  });
});

describe('pitch prompts set the example', () => {
  it('tell the model not to use long dashes, and use none themselves', () => {
    for (const prompt of [
      buildSystemPrompt(),
      buildPitchDraftSystemPrompt(),
      buildUserPrompt(MINIMAL_INPUT),
    ]) {
      expect(prompt).not.toMatch(/[—–]/);
    }
    expect(buildPitchDraftSystemPrompt()).toContain('Never use an em dash');
  });
});

describe('a pitch the artist can send as it is', () => {
  const destination = resolvePitchDestination({
    target: 'playlist',
    platform: 'spotify',
  });
  const promptOn = (day: string, spotifyUrl: string | null = null) => {
    if (!destination) throw new Error('playlist destination missing');
    return buildPitchDraftUserPrompt({
      input: {
        ...FULL_INPUT,
        release: { ...FULL_INPUT.release, spotifyUrl },
      },
      destination,
      now: new Date(`${day}T18:00:00Z`),
    });
  };

  it('says whether the song is out, so it is never called upcoming late', () => {
    expect(promptOn('2026-04-01')).toContain('coming out in 14 days');
    expect(promptOn('2026-04-14')).toContain('coming out tomorrow');
    expect(promptOn('2026-04-15')).toContain('2026-04-15, out today');
    expect(promptOn('2026-05-01')).toContain('2026-04-15, already out');
    expect(promptOn('2026-05-01')).not.toContain('never call it new');
    expect(promptOn('2027-04-15')).toContain(
      'already out for 12 months, so never call it new'
    );
  });

  it('writes to an independent curator once editors no longer take the song', () => {
    expect(promptOn('2026-04-01')).not.toContain(
      'independent playlist curator.'
    );
    expect(promptOn('2026-05-01')).toContain(
      'Write to an independent playlist curator.'
    );
  });

  it('hands over the Spotify link the catalog already holds', () => {
    const url = 'https://open.spotify.com/album/midnight';
    expect(promptOn('2026-05-01', url)).toContain(`Listen link: ${url}`);
    expect(promptOn('2026-05-01')).not.toContain('Listen link:');
  });

  it('asks for no placeholder and no note to the artist', () => {
    expect(buildPitchDraftSystemPrompt()).toContain('READY TO SEND');
    expect(buildPitchDraftSystemPrompt()).toContain('Never write UNKNOWN');
    expect(buildPitchDraftSystemPrompt()).toContain('Never invent drops');
    expect(promptOn('2026-05-01')).toContain('Character limit: 500, about 71');
  });
});
