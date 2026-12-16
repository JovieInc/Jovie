import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { estimateSpeechCues, parseSubtitles } from './cues.ts';
import { defaultFixes, ffmpegArgs, planAudioFixes } from './fix.ts';
import { GOLDEN, SYNTHETIC_SLUR } from './golden.ts';
import { formatTime, maskTerm, renderReport, runPreflight } from './lint.ts';
import {
  LANGUAGE_TERMS,
  loadSlurTerms,
  parseSlurTerms,
  privateRulesFile,
} from './lists.ts';
import type { Cue } from './types.ts';

/** Public lists plus a made-up slur: no real slur in public tests. */
const TERMS = [...LANGUAGE_TERMS, SYNTHETIC_SLUR];

const timed = (text: string, track: Cue['track'] = 'speech'): Cue => ({
  track,
  text,
  start: 10,
  end: 12,
});

describe('golden eval set', () => {
  it('holds precision and recall at 1.0', () => {
    let truePositive = 0;
    let falsePositive = 0;
    let falseNegative = 0;
    const misses: string[] = [];
    for (const golden of GOLDEN) {
      const result = runPreflight({
        cues: [timed(golden.text, golden.track)],
        destinations: ['youtube'],
        terms: TERMS,
      });
      const fired = new Set(result.findings.map(f => f.rule));
      for (const rule of golden.expect) {
        if (fired.has(rule)) truePositive += 1;
        else {
          falseNegative += 1;
          misses.push(`missed ${rule}: ${golden.text}`);
        }
      }
      for (const rule of fired) {
        if (!golden.expect.includes(rule)) {
          falsePositive += 1;
          misses.push(`false ${rule}: ${golden.text}`);
        }
      }
    }
    expect(misses).toEqual([]);
    expect(truePositive / (truePositive + falsePositive)).toBe(1);
    expect(truePositive / (truePositive + falseNegative)).toBe(1);
  });
});

describe('runPreflight', () => {
  it('times a word inside a cue and offers bleep first', () => {
    const result = runPreflight({
      cues: [{ track: 'speech', text: 'oh shit wow', start: 0, end: 1.1 }],
      destinations: ['youtube'],
    });
    const [finding] = result.findings;
    expect(finding?.rule).toBe('language.profanity');
    expect(finding?.match).toBe('s***');
    expect(finding?.start).toBeCloseTo(0.25, 2);
    expect(finding?.end).toBeCloseTo(0.75, 2);
    expect(finding?.fixes.map(f => f.kind)).toEqual(['bleep', 'mute', 'cut']);
  });

  it('sets severity per destination', () => {
    const result = runPreflight({
      cues: [timed('this is fucking great')],
      destinations: ['youtube', 'broadcast', 'brand-deal'],
    });
    expect(result.destinations.youtube).toEqual({
      ok: true,
      blocking: 0,
      warnings: 1,
    });
    expect(result.destinations.broadcast?.ok).toBe(false);
    expect(result.destinations['brand-deal']?.ok).toBe(false);
    expect(result.ok).toBe(false);
  });

  it('blocks slurs everywhere and never repeats them whole', () => {
    const result = runPreflight({
      cues: [timed('such a zarkwort move', 'caption')],
      destinations: ['tiktok'],
      terms: TERMS,
    });
    const [finding] = result.findings;
    expect(result.ok).toBe(false);
    expect(finding?.rule).toBe('language.slur');
    expect(finding?.match).toBe('z*******');
    expect(finding?.fixes[0]).toMatchObject({
      kind: 'mask-caption',
      replacement: 'such a z******* move',
    });
  });

  it('blocks contact details on screen but only warns when spoken', () => {
    const screen = runPreflight({
      cues: [timed('dm me 310-555-0147', 'onscreen')],
      destinations: ['instagram'],
    });
    expect(screen.ok).toBe(false);
    expect(screen.findings[0]?.match).toBe('***-***-**47');
    expect(screen.findings[0]?.fixes[0]).toMatchObject({
      kind: 'blur',
      needsRegion: true,
    });
    const spoken = runPreflight({
      cues: [timed('email me at tim@example.com')],
      destinations: ['instagram'],
    });
    expect(spoken.ok).toBe(true);
    expect(spoken.findings[0]?.match).toBe('t***@example.com');
  });

  it('leaves booking emails in the description alone', () => {
    const result = runPreflight({
      cues: [{ track: 'description', text: 'Bookings: tim@example.com' }],
      destinations: ['youtube'],
    });
    expect(result.findings).toEqual([]);
  });

  it('requires a visible disclosure on sponsored videos', () => {
    const missing = runPreflight({
      cues: [
        { track: 'description', text: 'New mix out now' },
        timed('this video is sponsored by Acme'),
      ],
      destinations: ['youtube'],
      sponsored: true,
    });
    expect(missing.ok).toBe(false);
    expect(missing.findings[0]).toMatchObject({
      rule: 'brand.missing-disclosure',
      fixes: [{ kind: 'add-disclosure', replacement: '#ad' }],
    });
    const present = runPreflight({
      cues: [{ track: 'description', text: 'New mix out now #ad' }],
      destinations: ['youtube'],
      sponsored: true,
    });
    expect(present.ok).toBe(true);
  });

  it('runs the shared copy floor on titles', () => {
    const result = runPreflight({
      cues: [{ track: 'title', text: 'How I got guaranteed streams' }],
      destinations: ['youtube'],
    });
    expect(result.findings[0]).toMatchObject({
      rule: 'copy.guaranteed-results',
      pack: 'copy-floor',
      fixes: [{ kind: 'edit-text', track: 'title' }],
    });
  });

  it('sorts metadata first, then by time', () => {
    const result = runPreflight({
      cues: [
        { track: 'speech', text: 'shit', start: 30, end: 31 },
        { track: 'speech', text: 'fuck', start: 5, end: 6 },
        { track: 'title', text: 'shit happens' },
      ],
      destinations: ['youtube'],
    });
    expect(result.findings.map(f => f.start)).toEqual([undefined, 5, 30]);
  });

  it('refuses malformed input instead of passing it', () => {
    expect(() =>
      runPreflight({
        cues: [{ track: 'speech', text: 'hi' }],
        destinations: ['youtube'],
      })
    ).toThrow(/start\/end/);
    expect(() =>
      runPreflight({
        cues: [{ track: 'caption', text: 'hi', start: 5, end: 2 }],
        destinations: ['youtube'],
      })
    ).toThrow(/start <= end/);
    expect(() => runPreflight({ cues: [], destinations: [] })).toThrow(
      /destination/
    );
    expect(() =>
      // @ts-expect-error unknown destination
      runPreflight({ cues: [], destinations: ['myspace'] })
    ).toThrow(/Unknown/);
  });
});

describe('cues', () => {
  it('parses SRT and WebVTT', () => {
    const srt = parseSubtitles(
      '1\n00:00:01,500 --> 00:00:03,000\n<i>Hello</i>\nthere\n\n2\n00:01:00,000 --> 00:01:02,250\nbye\n'
    );
    expect(srt).toEqual([
      { track: 'caption', start: 1.5, end: 3, text: 'Hello there' },
      { track: 'caption', start: 60, end: 62.25, text: 'bye' },
    ]);
    const vtt = parseSubtitles('WEBVTT\n\n00:05.000 --> 00:06.500\nhi\n');
    expect(vtt).toEqual([{ track: 'caption', start: 5, end: 6.5, text: 'hi' }]);
    expect(() => parseSubtitles('not a subtitle file')).toThrow(/No subtitle/);
  });

  it('estimates speech timing from a script', () => {
    expect(estimateSpeechCues(['one two three', 'four'], 60)).toEqual([
      { track: 'speech', start: 0, end: 3, text: 'one two three' },
      { track: 'speech', start: 3, end: 4, text: 'four' },
    ]);
    expect(() => estimateSpeechCues(['x'], 0)).toThrow();
  });
});

describe('fixes', () => {
  it('builds a mute-and-bleep ffmpeg graph and merges overlaps', () => {
    const plan = planAudioFixes([
      { kind: 'bleep', track: 'speech', start: 1, end: 1.5 },
      { kind: 'bleep', track: 'speech', start: 1.4, end: 1.8 },
      { kind: 'mute', track: 'speech', start: 4, end: 5 },
      { kind: 'blur', track: 'onscreen', start: 2, end: 3 },
    ]);
    expect(plan.applied).toHaveLength(2);
    expect(plan.filterComplex).toBe(
      "[0:a]volume=enable='between(t,4.000,5.000)+between(t,1.000,1.800)':volume=0[base];" +
        'sine=frequency=1000:sample_rate=48000:duration=0.800,volume=0.25,adelay=1000:all=1[bleep0];' +
        '[base][bleep0]amix=inputs=2:duration=first:normalize=0[aout]'
    );
    expect(ffmpegArgs('in.mp4', 'out.mp4', plan)).toContain('[aout]');
  });

  it('mutes without a mix when there is no bleep', () => {
    const plan = planAudioFixes([
      { kind: 'mute', track: 'speech', start: 0, end: 1 },
    ]);
    expect(plan.filterComplex).toBe(
      "[0:a]volume=enable='between(t,0.000,1.000)':volume=0[aout]"
    );
  });

  it('refuses an empty plan', () => {
    expect(() => planAudioFixes([])).toThrow(/No timed/);
  });

  it('picks the first fix of each finding for fix-all', () => {
    const result = runPreflight({
      cues: [timed('fuck')],
      destinations: ['youtube'],
    });
    expect(defaultFixes(result.findings).map(f => f.kind)).toEqual(['bleep']);
  });
});

describe('report', () => {
  it('renders one line per finding with the default fix', () => {
    const result = runPreflight({
      cues: [timed('well shit'), { track: 'title', text: 'clean title' }],
      destinations: ['youtube', 'broadcast'],
      terms: TERMS,
    });
    expect(renderReport(result, ['youtube', 'broadcast'])).toBe(
      [
        'Preflight: blocked · youtube pass (0 block, 1 warn) · broadcast blocked (1 block, 0 warn)',
        'x 0:11.1      speech      language.profanity "s***" -> bleep',
      ].join('\n')
    );
    expect(formatTime(undefined)).toBe('whole video');
    expect(maskTerm('jerk off')).toBe('j*** o**');
  });
});

const PRIVATE_TOML = `[[rules]]
id = "private-term"
regex = '''(?i)\\bnotthisone\\b'''

[[rules]]
id = "offensive-slur"
description = "Slur or hate phrase"
regex = '''(?i)(?<![A-Za-z])(?:zarkworts?|glimfrob)(?![A-Za-z])'''

[[rules.allowlists]]
paths = ['''^x$''']
`;

describe('private slur list', () => {
  it('reads the offensive-slur rule as one bounded slur term', () => {
    const terms = parseSlurTerms(PRIVATE_TOML);
    expect(terms).toHaveLength(1);
    const result = runPreflight({
      cues: [timed('Glimfrob and zarkworts, not glimfrobber')],
      destinations: ['youtube'],
      terms: [...LANGUAGE_TERMS, ...terms],
    });
    expect(result.findings.map(f => f.match)).toEqual([
      'G*******',
      'z********',
    ]);
    expect(result.slurListLoaded).toBe(true);
  });

  it('loads from JOVIE_PRIVATE_DIR and is empty without it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'preflight-private-'));
    expect(loadSlurTerms(dir)).toEqual([]);
    mkdirSync(join(dir, 'privacy'));
    writeFileSync(
      join(dir, 'privacy', 'betterleaks.private.toml'),
      PRIVATE_TOML
    );
    expect(loadSlurTerms(dir)).toHaveLength(1);
    expect(loadSlurTerms('')).toEqual([]);
  });

  it('fails loudly on a broken rule rather than passing slurs', () => {
    expect(() =>
      parseSlurTerms(
        "[[rules]]\nid = \"offensive-slur\"\nregex = '''(?i)('''\n"
      )
    ).toThrow();
    expect(() => parseSlurTerms('[[rules]]\nid = "offensive-slur"\n')).toThrow(
      /no regex/
    );
  });

  it('says so when slurs went unchecked', () => {
    const result = runPreflight({
      cues: [timed('all good here')],
      destinations: ['youtube'],
      terms: LANGUAGE_TERMS,
    });
    expect(result.slurListLoaded).toBe(false);
    expect(renderReport(result, ['youtube'])).toMatch(/slurs were not checked/);
  });

  // The private list's own eval cases (JovieInc/Ops), when CI mounts them.
  const rules = privateRulesFile();
  const casesFile = rules ? join(rules, '..', 'evals', 'cases.jsonl') : '';
  it.skipIf(!casesFile)(
    'flags every private slur case and no near miss',
    () => {
      const terms = [...LANGUAGE_TERMS, ...loadSlurTerms()];
      const wrong: string[] = [];
      for (const line of readFileSync(casesFile, 'utf8').trim().split('\n')) {
        const c = JSON.parse(line) as {
          id: string;
          expect: string;
          text?: string;
        };
        const slurCase = c.id.includes('slur');
        if (!slurCase && c.expect !== 'public') continue;
        const fired = runPreflight({
          cues: [timed(c.text ?? '')],
          destinations: ['youtube'],
          terms,
        }).findings.some(f => f.rule === 'language.slur');
        if (fired !== (c.expect === 'private' && slurCase)) wrong.push(c.id);
      }
      expect(wrong).toEqual([]);
    }
  );
});
