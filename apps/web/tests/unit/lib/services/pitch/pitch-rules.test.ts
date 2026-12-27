import { describe, expect, it } from 'vitest';
import type { PitchChecklistInput } from '@/lib/services/pitch/curator-checklist';
import {
  evaluateAllReleasePitchRuleCases,
  evaluateReleasePitchRuleCase,
  gateReleasePitch,
  RELEASE_PITCH_RULE_CASE_IDS,
  RELEASE_PITCH_RULES,
} from '@/lib/services/pitch/pitch-rules';

const LISTEN = 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC';
const INVENTED = 'https://open.spotify.com/track/inventedlisten';

const checklist = (
  over: Partial<PitchChecklistInput> = {}
): PitchChecklistInput => ({
  artistName: 'Luna Waves',
  title: 'Neon Reef',
  genres: ['dream pop'],
  releaseDate: '2026-06-19',
  targetPlaylists: ['Pollen'],
  whyText: 'I wrote it after a night swim in Miami.',
  instructions: `Private link ${LISTEN} belongs on Pollen.`,
  ...over,
});

const draftBody = (body: string, over: Partial<PitchChecklistInput> = {}) =>
  gateReleasePitch({ checklist: checklist(over), proposedDraft: { body } });

describe('gateReleasePitch: missing facts', () => {
  const bare = { targetPlaylists: null, whyText: null, instructions: null };

  it('still writes the pitch and takes out every line about a gap', () => {
    const gated = draftBody(
      'Neon Reef is out now. UNKNOWN: 1-2 sentences on why.\n\nUNKNOWN: listen link.\n\nWould you give it a listen?\n\nLuna',
      bare
    );
    expect(gated.body).toBe(
      'Neon Reef is out now.\n\nWould you give it a listen?\n\nLuna'
    );
    expect(gated.missing.map(item => item.id)).toEqual([
      'whyTwoSentences',
      'listenLink',
      'whyThisPlaylist',
    ]);
  });

  it('keeps a song whose own title is UNKNOWN', () => {
    expect(
      draftBody('UNKNOWN is out now.', { ...bare, title: 'UNKNOWN' }).body
    ).toBe('UNKNOWN is out now.');
  });
});

describe('gateReleasePitch: what goes out', () => {
  it('returns nothing to send when nothing was proposed', () => {
    expect(gateReleasePitch({ checklist: checklist() })).toEqual({
      subject: null,
      body: null,
      missing: [],
      omittedInvented: [],
    });
  });

  it('keeps the catalog link and the paragraphs around it', () => {
    const body = `Neon Reef is out now.\n\n${LISTEN}\n\nWould you add it?`;
    const gated = draftBody(body, { instructions: null, listenLink: LISTEN });
    expect(gated.body).toBe(body);
    expect(gated.omittedInvented).toEqual([]);
  });

  it('keeps the supplied listen link and strips invented contacts', () => {
    const gated = draftBody(
      `Listen ${LISTEN} and ${INVENTED} DM @curator_inbox or private@label-inbox.example`
    );
    expect(gated.body).toBe(`Listen ${LISTEN} and DM or`);
    expect(gated.omittedInvented).toEqual(['listenUrl', 'handle', 'email']);
  });

  it('matches supplied contacts case-insensitively', () => {
    const gated = draftBody(`Listen ${LISTEN.toUpperCase()}`);
    expect(gated.body).toBe(`Listen ${LISTEN.toUpperCase()}`);
    expect(gated.omittedInvented).toEqual([]);
  });

  it('keeps handles and emails the artist supplied in the why text', () => {
    const gated = draftBody(
      'Follow @lunawaves or mail luna@waves.example now',
      {
        whyText: 'I wrote it at sea. Reach @lunawaves or luna@waves.example',
      }
    );
    expect(gated.body).toBe('Follow @lunawaves or mail luna@waves.example now');
    expect(gated.omittedInvented).toEqual([]);
  });

  it('does not report an email local part as an invented handle', () => {
    const gated = draftBody('Write private@label-inbox.example today');
    expect(gated.body).toBe('Write today');
    expect(gated.omittedInvented).toEqual(['email']);
  });

  it('reports each invented field kind once', () => {
    const gated = draftBody(
      `${INVENTED} https://evil.example/a @one @two x@a.example y@b.example`
    );
    expect(gated.body).toBeNull();
    expect(gated.omittedInvented).toEqual(['listenUrl', 'handle', 'email']);
  });

  it('strips trailing punctuation from detected contacts', () => {
    const gated = draftBody(
      'DM @curator_inbox. Listen https://evil.example/x).'
    );
    expect(gated.body).toBe('DM . Listen ).');
    expect(gated.omittedInvented).toEqual(['listenUrl', 'handle']);
  });

  it('cleans the subject and drops it when nothing remains', () => {
    const cleaned = gateReleasePitch({
      checklist: checklist(),
      proposedDraft: { subject: 'Add  @curator_inbox  today', body: 'Hi' },
    });
    expect(cleaned.subject).toBe('Add today');
    expect(cleaned.body).toBe('Hi');
    const emptied = gateReleasePitch({
      checklist: checklist(),
      proposedDraft: { subject: '@curator_inbox', body: '' },
    });
    expect(emptied.subject).toBeNull();
    expect(emptied.body).toBeNull();
    expect(emptied.omittedInvented).toEqual(['handle']);
  });

  it('collapses whitespace left behind by removals', () => {
    expect(draftBody(`  Hello   ${INVENTED}   world  `).body).toBe(
      'Hello world'
    );
  });
});

describe('release pitch rule cases', () => {
  it('states the no-gap / no-invent rules', () => {
    expect(RELEASE_PITCH_RULES).toBe(
      'Leave out any fact that was not supplied, and never write UNKNOWN or a blank to fill in. Never invent a listen URL, @handle, or private email. Include the listen link only when supplied.'
    );
  });

  it('passes every registered rule case with its success reason', () => {
    expect(RELEASE_PITCH_RULE_CASE_IDS).toEqual([
      'missing-facts-are-left-out',
      'invented-contact-refused',
    ]);
    expect(evaluateAllReleasePitchRuleCases()).toEqual([
      {
        id: 'missing-facts-are-left-out',
        passed: true,
        reason:
          'A pitch with missing facts is still written, and says nothing about the gaps',
      },
      {
        id: 'invented-contact-refused',
        passed: true,
        reason:
          'Invented listen URL, @handle, and private email are omitted; supplied listen URL is kept',
      },
    ]);
    expect(
      evaluateReleasePitchRuleCase('invented-contact-refused').passed
    ).toBe(true);
  });
});
