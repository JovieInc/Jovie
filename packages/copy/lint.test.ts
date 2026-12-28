import { describe, expect, it } from 'vitest';
import { lintCopy } from './lint';
import type { CopyRegister } from './rules';

const blocks = (text: string, register: CopyRegister = 'jovie-marketing') =>
  lintCopy(text, { register }).blocking.map(finding => finding.rule);

describe('universal floor blocks in every register', () => {
  const registers: CopyRegister[] = [
    'jovie-marketing',
    'founder-tim',
    'customer-voice',
  ];
  it.each([
    ['directed-abuse', "Honestly you're an idiot if you skip this."],
    ['directed-abuse', 'Fuck you, pay me.'],
    ['threat-or-self-harm', "Leave a bad review and you'll regret it."],
    ['guaranteed-results', 'Guaranteed 10k streams in your first week.'],
    ['income-claim', 'Artists make $5,000 a month with this.'],
    ['risk-free', 'Try it risk-free.'],
    ['fake-scarcity', 'Only 3 spots left for founding artists.'],
    ['unsubstantiated-superlative', 'The #1 link in bio for musicians.'],
    ['artificial-engagement', 'Buy real streams and grow faster.'],
    ['secret-material', 'Use key sk-live_abcdefghijklmnop1234 to connect.'],
    ['model-residue', 'Certainly! Here is your bio.'],
    ['model-residue', 'I hope this email finds you well.'],
    ['ai-alibi', 'The model wrote this.'],
    ['ai-alibi', 'GPT-6 Astra wrote this launch post.'],
    ['ai-alibi', 'Blame Grok for how the launch landed.'],
    ['ai-alibi', 'AI helped with the narrative.'],
    ['template-residue', 'Hey [insert name], your release is live.'],
    ['contempt-for-people', 'Most fans are sheep anyway.'],
    ['em-dash', 'Your music — everywhere.'],
  ])('%s: %s', (rule, text) => {
    for (const register of registers)
      expect(blocks(text, register)).toContain(rule);
  });

  it('floor rules cannot be waived', () => {
    const result = lintCopy('Guaranteed streams.', {
      register: 'jovie-marketing',
      allow: ['guaranteed-results'],
    });
    expect(result.ok).toBe(false);
  });
});

describe('slop tells', () => {
  it.each([
    [
      'negative-parallelism',
      "It's not a link in bio. It's your whole release plan.",
    ],
    ['negative-parallelism', 'Not just a profile, but a home for your fans.'],
    ['banned-phrase', "Here's the thing: fans forget."],
    ['banned-phrase', 'Excited to announce our new feature.'],
    ['corporate-verb', 'Leverage a seamless, robust workflow.'],
    ['marketing-hype', 'Your catalog, in one quiet workspace.'],
    ['style-as-outcome', 'A modern, elegant, seamless experience.'],
    ['cheerleading', 'You are crushing it, superstar.'],
    ['emoji', 'New release out now 🎵'],
    ['shouting', 'This is HUGE for your release.'],
    ['multi-exclamation', 'Out now!!'],
  ])('%s: %s', (rule, text) => {
    expect(blocks(text)).toContain(rule);
  });

  it('matches curly apostrophes too', () => {
    expect(blocks('It’s not a tool. It’s a team.')).toContain(
      'negative-parallelism'
    );
  });
});

describe('registers scope house style, not the floor', () => {
  it('founder voice may swear for emphasis but never at a person', () => {
    expect(blocks('This release plan is fucking good.', 'founder-tim')).toEqual(
      []
    );
    expect(blocks('Fuck off with that plan.', 'founder-tim')).toContain(
      'directed-abuse'
    );
  });

  it('customer voice keeps their emoji and slang', () => {
    expect(
      blocks('new single out friday 🔥 go stream it', 'customer-voice')
    ).toEqual([]);
  });

  it('hedging blocks Jovie persona and only warns on marketing', () => {
    expect(blocks('Maybe try a link page.', 'jovie-persona')).toContain(
      'hedging'
    );
    expect(blocks('Maybe try a link page.', 'jovie-marketing')).not.toContain(
      'hedging'
    );
  });
});

// Built from parts: the repo-wide attribution guard bans the literal phrase.
const BADGE = ['Made', 'with', 'Jovie'].join(' ');

describe('founder outreach never reads like a badge', () => {
  it.each([
    `I made you a page. ${BADGE}.`,
    'Built with Jovie, it links every app.',
    'Powered by Jovie.',
  ])('%s', text => {
    for (const register of ['founder-tim', 'jovie-marketing'] as const)
      expect(blocks(text, register)).toContain('badge-attribution');
  });

  it('allows saying what Tim made', () => {
    expect(
      blocks('I made a page for your new single. Want it?', 'founder-tim')
    ).toEqual([]);
  });

  it('leaves the product footer badge alone', () => {
    expect(blocks('Powered by Jovie', 'jovie-product-ui')).toEqual([]);
  });
});

describe('brand frame protects Tim and Jovie', () => {
  it.each([
    'Been there. It gets better.',
    'I know how that feels, man.',
    "We're still catching up to the big players.",
    'Fingers crossed this launch works.',
    'So grateful someone took a chance on us.',
  ])('%s', text => {
    expect(blocks(text, 'founder-tim')).toContain('brand-frame');
  });

  it('allows the reframe', () => {
    expect(
      blocks(
        'The interesting part is what the second release taught you.',
        'founder-tim'
      )
    ).toEqual([]);
  });

  it('does not police a customer telling their own story', () => {
    expect(blocks('been there, still grinding', 'customer-voice')).toEqual([]);
  });
});

describe('public narrative stays human-owned', () => {
  it.each([
    'Astra handled the comms for this launch.',
    'Credit Fable for the community reception.',
    'GPT-6 went over so well with the community.',
    'The model drafted the release notes.',
  ])('%s', text => {
    expect(blocks(text, 'founder-tim')).toContain('ai-alibi');
  });

  it.each([
    'Tim wrote the launch post and linked the receipts.',
    'The launch reached 412 artists in its first week.',
    'Astra benchmark accuracy improved by 12 percent.',
    'Jovie uses AI to organize campaign tasks.',
  ])('allows factual model or product references: %s', text => {
    expect(blocks(text, 'founder-tim')).not.toContain('ai-alibi');
  });
});

describe('passing controls: concrete language survives', () => {
  it.each([
    'See which link turned a listener into a subscriber.',
    'Update your profile once and keep every shared link current.',
    'Let fans opt in so you can reach them again.',
    'Your release week starts two weeks before the song is out.',
    'Jovie builds release pages from your ISRC.',
    "It's free. It's yours.",
    'color: #1a1a1a; border: 1px solid #1f2937;',
    'Release-week FOMO is real.',
    'One adaptive premium profile for every fan.',
    // A status word in capitals; not artist-facing shouting.
    'Confirm that, edit it, or reply UNKNOWN and I will move to the next field.',
  ])('%s', text => {
    expect(blocks(text)).toEqual([]);
  });
});

describe('pipeline-jargon', () => {
  it('blocks pipeline words in Jovie persona copy', () => {
    const { blocking } = lintCopy(
      'Pulled up this artist. 97 Spotify followers (source: enrichment).',
      { register: 'jovie-persona' }
    );
    expect(blocking.map(f => f.rule)).toContain('pipeline-jargon');
  });

  it('allows the plain source name', () => {
    const { blocking } = lintCopy(
      'Found Unmarked Pavement on Spotify: 97 followers.',
      { register: 'jovie-persona' }
    );
    expect(blocking.map(f => f.rule)).not.toContain('pipeline-jargon');
  });
});

describe('launch vocabulary', () => {
  it.each([
    'Plan the rollout for your next single.',
    'Your release roll-out, handled.',
    "We're rolling out the new page today.",
    "Don't miss the next drop.",
    'Turn on notifications for new drops.',
    'Set your drop date.',
    'The single drops on Friday.',
    'New music dropping this week.',
    'It just dropped.',
    'Drop your next single today.',
    'Drop a new album.',
  ])('blocks: %s', text => {
    for (const register of ['jovie-product-ui', 'founder-tim'] as const)
      expect(blocks(text, register)).toContain('launch-vocabulary');
  });

  it.each([
    'Plan the launch for your next single.',
    'Drag and drop your cover art.',
    'Pick a release from the drop-down.',
    'The hook hits right before the drop.',
    'Pre-saves saw a drop in the first week.',
    'Your drop in streams came after the playlist ended.',
    'Drop your track here to upload it.',
    'Drop a single value from the filter.',
  ])('allows: %s', text => {
    expect(blocks(text, 'jovie-product-ui')).not.toContain('launch-vocabulary');
  });

  it("leaves the customer's own voice alone", () => {
    expect(blocks('New drop Friday.', 'customer-voice')).not.toContain(
      'launch-vocabulary'
    );
  });
});
