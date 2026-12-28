import { describe, expect, it, vi } from 'vitest';

const { mockGenerateObject } = vi.hoisted(() => ({
  mockGenerateObject: vi.fn(),
}));

vi.mock('@/lib/ai/sdk', () => ({
  gateway: vi.fn(() => 'mock-model'),
  generateObject: mockGenerateObject,
}));

vi.mock('@/lib/ai/telemetry', () => ({
  buildAiTelemetry: vi.fn(() => ({})),
}));

vi.mock('@/lib/services/pitch/prompts', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/services/pitch/prompts')>()),
  buildSystemPrompt: vi.fn(() => 'system'),
  buildUserPrompt: vi.fn(() => 'user'),
  buildPitchDraftSystemPrompt: vi.fn(() => 'system'),
  buildPitchDraftUserPrompt: vi.fn(() => 'user'),
}));

import { CopyFloorViolationError } from '@/lib/copy/outbound-floor';
import {
  generatePitchDraft,
  generatePitches,
} from '@/lib/services/pitch/pitch-generator';
import type { PitchInput } from '@/lib/services/pitch/types';

const INPUT: PitchInput = {
  artist: {
    displayName: 'Test Artist',
    bio: null,
    genres: null,
    location: null,
    activeSinceYear: null,
    spotifyFollowers: null,
    spotifyPopularity: null,
    careerHighlights: null,
    targetPlaylists: null,
  },
  release: {
    title: 'Neon Sky',
    releaseDate: null,
    releaseType: 'single',
    genres: null,
    totalTracks: 1,
    label: null,
    distributor: null,
  },
  tracks: [],
};

describe('pitch generator copy floor (JOV-6616)', () => {
  it('returns pitches that pass the customer-voice floor', async () => {
    mockGenerateObject.mockResolvedValue({
      object: {
        spotify: 'A new single from an emerging LA producer.',
        appleMusic: 'Fresh melodic techno for late-night playlists.',
        amazon: 'A debut single with a strong hook.',
        generic: 'A debut single with a strong hook.',
      },
      usage: { inputTokens: 10, outputTokens: 20 },
    });

    const result = await generatePitches(INPUT);
    expect(result.pitches.spotify).toContain('emerging LA producer');
  });

  it('throws CopyFloorViolationError when a pitch breaks the floor', async () => {
    mockGenerateObject.mockResolvedValue({
      object: {
        spotify: 'We guarantee playlist placements for this track.',
        appleMusic: 'ok',
        amazon: 'ok',
        generic: 'ok',
      },
      usage: { inputTokens: 10, outputTokens: 20 },
    });

    await expect(generatePitches(INPUT)).rejects.toBeInstanceOf(
      CopyFloorViolationError
    );
  });

  it('corrects a dash in a draft instead of throwing the pitch away', async () => {
    mockGenerateObject.mockResolvedValue({
      object: {
        subjectLine: 'Neon Sky — melodic techno',
        body: 'I wrote it at 4 AM — on a borrowed synth.',
      },
      usage: { inputTokens: 10, outputTokens: 20 },
    });
    const { pitch } = await generatePitchDraft({
      input: INPUT,
      destination: {
        target: 'playlist',
        platform: null,
        label: 'Playlist',
        audience: 'curators',
        guidance: '',
        characterLimit: 500,
      },
    });
    expect(pitch.subjectLine).toBe('Neon Sky, melodic techno');
    expect(pitch.body).toBe('I wrote it at 4 AM, on a borrowed synth.');
  });

  const LONG = `A night drive song. ${'It keeps moving. '.repeat(40)}`.trim();
  const SHORT = 'A night drive song. Would you give it a listen?';
  const draft = (body: string) => ({
    object: { subjectLine: null, body },
    usage: { inputTokens: 10, outputTokens: 20 },
  });
  const playlistDraft = () =>
    generatePitchDraft({
      input: INPUT,
      destination: {
        target: 'playlist',
        platform: null,
        label: 'Playlist',
        audience: 'curators',
        guidance: '',
        characterLimit: 500,
      },
    });

  it('sends a draft over its limit back once, with the number it ran to', async () => {
    mockGenerateObject.mockReset();
    mockGenerateObject
      .mockResolvedValueOnce(draft(LONG))
      .mockResolvedValueOnce(draft(SHORT));
    const result = await playlistDraft();
    expect(result.pitch.body).toBe(SHORT);
    expect(mockGenerateObject).toHaveBeenCalledTimes(2);
    expect(mockGenerateObject.mock.calls[1]?.[0].prompt).toContain(
      `It is ${LONG.length} characters and the limit is 500.`
    );
    expect(result.completionTokens).toBe(40);
  });

  it('asks once only when the draft fits, and keeps it when the retry fails', async () => {
    mockGenerateObject.mockReset();
    mockGenerateObject.mockResolvedValueOnce(draft(SHORT));
    expect((await playlistDraft()).pitch.body).toBe(SHORT);
    expect(mockGenerateObject).toHaveBeenCalledTimes(1);

    mockGenerateObject
      .mockResolvedValueOnce(draft(LONG))
      .mockRejectedValueOnce(new Error('timeout'));
    expect((await playlistDraft()).pitch.body).toBe(LONG);
  });

  it('refuses a pitch draft that names someone the artist keeps out', async () => {
    mockGenerateObject.mockResolvedValue({
      object: { subjectLine: 'Neon Sky', body: 'Produced with Sammy Lane.' },
      usage: { inputTokens: 10, outputTokens: 20 },
    });
    const draft = generatePitchDraft({
      input: INPUT,
      destination: {
        target: 'playlist',
        platform: null,
        label: 'Playlist',
        audience: 'curators',
        guidance: '',
        characterLimit: 500,
      },
      artistRules: [
        {
          id: 'rule-1',
          category: 'people',
          ruleKey: 'Sammy Lane',
          instruction: 'Keep them out of anything public.',
          strength: 'hard_constraint',
        },
      ],
    });
    await expect(draft).rejects.toMatchObject({
      rules: ['artist-rule:people'],
    });
  });
});
