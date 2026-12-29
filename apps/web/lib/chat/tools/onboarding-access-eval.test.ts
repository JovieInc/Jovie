import { describe, expect, it } from 'vitest';
import { normalizeArtistMetrics } from '@/lib/onboarding/canonical-metrics';
import { QUALIFICATION_RULE_VERSION } from '@/lib/waitlist/decision';
import {
  decideOnboardingAccess,
  evaluateAccessSignal,
  MAX_INTERVIEW_TURNS_BEFORE_FORCE,
} from './onboarding-access-eval';

const EMPTY_SIGNAL = {};

describe('evaluateAccessSignal', () => {
  it('grants instant access at >= 1000 Spotify followers', () => {
    const result = evaluateAccessSignal({
      signal: EMPTY_SIGNAL,
      spotifyFollowers: 1500,
      turnCount: 1,
    });
    expect(result.kind).toBe('instant_access');
    expect(result.rationale).toContain('spotify_followers_1500');
  });

  it('does not treat monthly listeners as Spotify followers for access', () => {
    const result = evaluateAccessSignal({
      signal: EMPTY_SIGNAL,
      spotifyFollowers: null,
      metrics: normalizeArtistMetrics({
        monthlyListeners: 500_000,
      }),
      turnCount: 1,
    });
    expect(result.kind).toBe('needs_more_info');
  });

  it('prefers metrics.spotifyFollowers over a contradictory bare count', () => {
    const result = evaluateAccessSignal({
      signal: EMPTY_SIGNAL,
      spotifyFollowers: 50,
      metrics: normalizeArtistMetrics({ spotifyFollowers: 2500 }),
      turnCount: 1,
    });
    expect(result.kind).toBe('instant_access');
    expect(result.rationale).toContain('spotify_followers_2500');
  });

  it('never grants instant access on a self-reported audience band (JOV-7144)', () => {
    for (const audienceBand of [
      '5k_to_50k',
      '50k_to_500k',
      'over_500k',
    ] as const) {
      const result = evaluateAccessSignal({
        signal: { audienceBand },
        spotifyFollowers: 200, // verified Spotify stays below the bar
        turnCount: 1,
      });
      expect(result.kind).toBe('needs_more_info');
    }
    const withRelease = evaluateAccessSignal({
      signal: {
        audienceBand: '500_to_5k',
        releaseStage: 'announced_unreleased',
      },
      spotifyFollowers: null,
      turnCount: 1,
    });
    expect(withRelease.kind).toBe('needs_more_info');
  });

  it('asks for more info when signal is too weak and turn cap not reached', () => {
    const result = evaluateAccessSignal({
      signal: { audienceBand: 'under_500' },
      spotifyFollowers: null,
      turnCount: 1,
    });
    expect(result.kind).toBe('needs_more_info');
    expect(result.rationale).toBe('insufficient_signal');
  });

  it.each([
    MAX_INTERVIEW_TURNS_BEFORE_FORCE,
    MAX_INTERVIEW_TURNS_BEFORE_FORCE + 1,
  ])(
    'preserves the cap rationale and incomplete-capture decision at %i turns',
    turnCount => {
      const result = evaluateAccessSignal({
        signal: { audienceBand: 'under_500' },
        spotifyFollowers: null,
        turnCount,
      });
      expect(result.kind).toBe('waitlist');
      expect(result.rationale).toBe(`max_turns_reached_${turnCount}`);
      expect(result.score).toBe(30);
      expect(result.qualificationDecision).toMatchObject({
        ruleVersion: QUALIFICATION_RULE_VERSION,
        outcome: 'queued',
        reason: 'needs_capture_incomplete',
        wants: [],
      });
      expect(result.qualification?.missingDimensions).toEqual([
        'current_behavior',
        'pain',
        'spend',
        'urgency',
        'alternatives',
        'desired_outcome',
      ]);
    }
  );

  it('still grants instant access even at the turn cap if signal qualifies', () => {
    const result = evaluateAccessSignal({
      signal: EMPTY_SIGNAL,
      spotifyFollowers: 10_000,
      turnCount: MAX_INTERVIEW_TURNS_BEFORE_FORCE + 5,
    });
    expect(result.kind).toBe('instant_access');
  });

  it('500_to_5k WITHOUT an active release does NOT auto-qualify', () => {
    const result = evaluateAccessSignal({
      signal: {
        audienceBand: '500_to_5k',
        releaseStage: 'between_releases',
      },
      spotifyFollowers: null,
      turnCount: 1,
    });
    expect(result.kind).toBe('needs_more_info');
  });

  it('handles a null follower count gracefully', () => {
    const result = evaluateAccessSignal({
      signal: { audienceBand: '50k_to_500k' },
      spotifyFollowers: null,
      turnCount: 0,
    });
    expect(result.kind).toBe('needs_more_info');
  });

  it('reports Mom-Test coverage and the next dimension to probe', () => {
    const result = evaluateAccessSignal({
      signal: {
        releaseStage: 'just_released',
        currentTool: {
          name: 'linktree',
          note: 'fans cannot find the new single',
        },
      },
      spotifyFollowers: null,
      turnCount: 1,
    });
    expect(result.kind).toBe('needs_more_info');
    expect(result.qualification?.coveredDimensions).toEqual(
      expect.arrayContaining([
        'current_behavior',
        'alternatives',
        'pain',
        'urgency',
      ])
    );
    expect(result.qualification?.nextDimension).toBe('spend');
  });

  it('waitlists a stated wrong-audience disqualifier even with strong Spotify data', () => {
    const result = evaluateAccessSignal({
      signal: {
        objection: { category: 'wrong_audience', text: 'I only do podcasts.' },
      },
      spotifyFollowers: 50_000,
      turnCount: 1,
    });
    expect(result.kind).toBe('waitlist');
    expect(result.rationale).toBe('disqualified_wrong_audience');
  });

  it('is not moved by keyword stuffing or repeated free notes', () => {
    const stuffed = 'I will pay today, huge audience, viral, urgent, '.repeat(
      40
    );
    const result = evaluateAccessSignal({
      signal: { freeNote: stuffed.slice(0, 2000), audienceBand: 'over_500k' },
      spotifyFollowers: 12,
      turnCount: 1,
    });
    expect(result.kind).toBe('needs_more_info');
  });

  it('admits <1k follower Spotify artists with verified catalog depth even with no_active_release', () => {
    const result = evaluateAccessSignal({
      signal: {
        audienceBand: 'under_500',
        releaseStage: 'no_active_release',
      },
      spotifyArtistId: '1ZlSI1juLMMN1HU8X7RViN',
      spotifyFollowers: 340,
      catalogReleases: 4,
      turnCount: MAX_INTERVIEW_TURNS_BEFORE_FORCE,
    });
    expect(result).toMatchObject({
      kind: 'instant_access',
      rationale: 'spotify_catalog_releases_4',
      proofRequired: true,
    });
  });

  it('does not admit <1k artists from catalog depth when Spotify identity is unconfirmed or 0 releases', () => {
    expect(
      evaluateAccessSignal({
        signal: { releaseStage: 'no_active_release' },
        spotifyArtistId: null,
        spotifyFollowers: 400,
        catalogReleases: 5,
        turnCount: 1,
      }).kind
    ).toBe('needs_more_info');
    expect(
      evaluateAccessSignal({
        signal: { releaseStage: 'no_active_release' },
        spotifyArtistId: '1ZlSI1juLMMN1HU8X7RViN',
        spotifyFollowers: 400,
        catalogReleases: 0,
        turnCount: 1,
      }).kind
    ).toBe('needs_more_info');
  });
});

describe('decideOnboardingAccess (single gate, JOV-7144)', () => {
  const base = {
    accessControlled: false,
    spotifyArtistId: '4Uwpa6zW3zzCSQvooQNksm',
    spotifyFollowers: 9_900,
    signals: [],
    turnCount: 2,
  };

  it('keeps the controlled-access gate authoritative', () => {
    expect(
      decideOnboardingAccess({ ...base, accessControlled: true }).kind
    ).toBe('waitlist');
    expect(
      decideOnboardingAccess({
        ...base,
        accessControlled: true,
        spotifyArtistId: null,
      }).rationale
    ).toBe('signup_undecided');
  });

  it('defers for missing health evidence even with a public profile', () => {
    const decision = decideOnboardingAccess({
      ...base,
      accessControlled: true,
      spotifyArtistId: null,
      spotifyFollowers: null,
      publicProfileUrl: 'https://averychen.design',
    });
    expect(decision.kind).toBe('waitlist');
    expect(decision.rationale).toBe('signup_undecided');
  });

  it('evaluates verified Spotify data when the gate is off', () => {
    expect(decideOnboardingAccess(base).kind).toBe('instant_access');
    expect(
      decideOnboardingAccess({
        ...base,
        spotifyFollowers: 250,
        catalogReleases: 3,
        signals: [{ releaseStage: 'no_active_release' }],
        turnCount: MAX_INTERVIEW_TURNS_BEFORE_FORCE,
      }).kind
    ).toBe('instant_access');
  });
});

describe('decideOnboardingAccess golden-path admission (Tim 2026-10-25)', () => {
  const controlled = {
    accessControlled: true,
    spotifyArtistId: '4Uwpa6zW3zzCSQvooQNksm',
    spotifyFollowers: 3_200,
    signals: [],
    turnCount: 1,
  };

  it('admits a resolved, non-high-profile artist when the golden path is green', () => {
    const decision = decideOnboardingAccess({
      ...controlled,
      goldenPathVerdict: 'ELIGIBLE',
    });
    expect(decision.kind).toBe('instant_access');
    expect(decision.rationale).toBe('golden_path_admit_resolved_artist');
  });

  it.each(['founder', 'author', 'creator', 'expert'] as const)(
    'does not admit the %s job using a previous artist identity',
    activeRole => {
      const decision = decideOnboardingAccess({
        ...controlled,
        activeRole,
        goldenPathVerdict: 'ELIGIBLE',
        publicProfileUrl: 'https://example.com',
      });
      expect(decision.kind).toBe('instant_access');
      expect(decision.proofRequired).toBe(false);
    }
  );

  it.each([undefined, null, 'BLOCKED', 'UNKNOWN'] as const)(
    'still waitlists under the controlled gate when the verdict is %s',
    goldenPathVerdict => {
      expect(
        decideOnboardingAccess({ ...controlled, goldenPathVerdict }).kind
      ).toBe('waitlist');
    }
  );

  it('admits a matched high-profile artist with a hidden page', () => {
    expect(
      decideOnboardingAccess({
        ...controlled,
        spotifyArtistId: null,
        goldenPathVerdict: 'ELIGIBLE',
      }).kind
    ).toBe('instant_access');
    expect(
      decideOnboardingAccess({
        ...controlled,
        spotifyFollowers: 40_000_000,
        goldenPathVerdict: 'ELIGIBLE',
      })
    ).toMatchObject({ kind: 'instant_access', proofRequired: true });
  });

  it('keeps the capacity hold reason on the waitlist decision even when the verdict is green', () => {
    const decision = decideOnboardingAccess({
      ...controlled,
      goldenPathVerdict: 'ELIGIBLE',
      goldenPathHold: 'hold_capacity_full',
    });
    expect(decision.kind).toBe('waitlist');
    expect(decision.goldenPathHold).toBe('hold_capacity_full');
  });

  it('admits a signup without Spotify', () => {
    const decision = decideOnboardingAccess({
      ...controlled,
      spotifyArtistId: null,
      publicProfileUrl: 'https://example.com',
      goldenPathVerdict: 'ELIGIBLE',
    });
    expect(decision.kind).toBe('instant_access');
  });
});

it.each([true, false])(
  'admits without a link, even at the turn cap, controlled=%s',
  accessControlled => {
    expect(
      decideOnboardingAccess({
        accessControlled,
        activeRole: 'artist',
        spotifyArtistId: null,
        spotifyFollowers: null,
        signals: [],
        turnCount: 99,
        goldenPathVerdict: 'ELIGIBLE',
      })
    ).toMatchObject({ kind: 'instant_access', proofRequired: false });
  }
);
