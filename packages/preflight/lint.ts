import { lintCopy } from '../copy/lint.ts';
import {
  DISCLOSURE_PATTERN,
  LANGUAGE_TERMS,
  type LanguageKind,
  type LanguageTerm,
  loadSlurTerms,
} from './lists.ts';
import {
  type Cue,
  DESTINATIONS,
  type Destination,
  type DestinationVerdict,
  type Finding,
  type Fix,
  type Pack,
  type PreflightInput,
  type PreflightResult,
  type Severity,
  TIMED_TRACKS,
  type Track,
} from './types.ts';

type SeverityMap = Readonly<Record<Destination, Severity>>;

const every = (severity: Severity): SeverityMap => ({
  youtube: severity,
  tiktok: severity,
  instagram: severity,
  broadcast: severity,
  'brand-deal': severity,
});

/**
 * Per-destination severity. Broadcast and brand deals are the strictest:
 * FCC indecency and a sponsor's name on the video. Platforms mostly limit
 * ads rather than remove videos for swearing, so they warn.
 */
const LANGUAGE_SEVERITY: Readonly<Record<LanguageKind, SeverityMap>> = {
  profanity: {
    youtube: 'warn',
    tiktok: 'warn',
    instagram: 'warn',
    broadcast: 'block',
    'brand-deal': 'block',
  },
  sexual: {
    youtube: 'warn',
    tiktok: 'block',
    instagram: 'warn',
    broadcast: 'block',
    'brand-deal': 'block',
  },
  slur: every('block'),
};

/** Copy-floor categories that apply to anything said or shown in a video. */
const COPY_FLOOR = new Set(['harm', 'legal', 'platform', 'privacy']);

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE =
  /(?<![\w+])(?:\+\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}(?!\w)/g;

interface LanguageRegex {
  readonly kind: LanguageKind;
  readonly regex: RegExp;
}

const compiled = new WeakMap<readonly LanguageTerm[], LanguageRegex[]>();

function compile(terms: readonly LanguageTerm[]): LanguageRegex[] {
  let out = compiled.get(terms);
  if (!out) {
    out = terms.map(term => ({
      kind: term.kind,
      regex: new RegExp(
        term.bounded ? term.pattern : `(?<![\\w])(?:${term.pattern})(?![\\w])`,
        'gi'
      ),
    }));
    compiled.set(terms, out);
  }
  return out;
}

let defaultTerms: readonly LanguageTerm[] | undefined;

/** Our public lists plus the private slur list when JOVIE_PRIVATE_DIR has it. */
export function defaultLanguageTerms(): readonly LanguageTerm[] {
  defaultTerms ??= [...LANGUAGE_TERMS, ...loadSlurTerms()];
  return defaultTerms;
}

function normalize(text: string): string {
  return text.replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"');
}

/** First letter kept, the rest starred: reports never repeat a slur whole. */
export function maskTerm(term: string): string {
  return term.replace(
    /\S+/g,
    word => word.slice(0, 1) + '*'.repeat(word.length - 1)
  );
}

function maskContact(value: string): string {
  if (value.includes('@')) {
    const [local = '', domain = ''] = value.split('@');
    return `${local.slice(0, 1)}***@${domain}`;
  }
  const digits = value.replace(/\D/g, '');
  return `***-***-${digits.slice(-2).padStart(4, '*')}`;
}

function validateCue(cue: Cue, index: number): void {
  if (!TIMED_TRACKS.has(cue.track)) return;
  const { start, end } = cue;
  if (
    typeof start !== 'number' ||
    typeof end !== 'number' ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end < start
  )
    throw new Error(
      `Preflight cue ${index} (${cue.track}) needs finite start/end seconds with start <= end.`
    );
}

/** Interpolates a match's time inside a cue by its character position. */
function locate(
  cue: Cue,
  index: number,
  length: number
): { start?: number; end?: number } {
  if (!TIMED_TRACKS.has(cue.track)) return {};
  const start = cue.start ?? 0;
  const end = cue.end ?? start;
  const span = end - start;
  const size = Math.max(cue.text.length, 1);
  const round = (value: number) => Math.round(value * 1000) / 1000;
  // Pad a little so a bleep covers the whole spoken word.
  const pad = cue.track === 'speech' ? 0.05 : 0;
  return {
    start: round(Math.max(start, start + (span * index) / size - pad)),
    end: round(Math.min(end, start + (span * (index + length)) / size + pad)),
  };
}

function textFixes(
  cue: Cue,
  at: { start?: number; end?: number },
  masked: string,
  speechKinds: readonly ('bleep' | 'mute' | 'cut')[]
): Fix[] {
  switch (cue.track) {
    case 'speech':
      return speechKinds.map(kind => ({ kind, track: 'speech', ...at }));
    case 'caption':
      return [
        {
          kind: 'mask-caption',
          track: 'caption',
          ...at,
          replacement: masked,
        },
      ];
    case 'onscreen':
      return [
        { kind: 'blur', track: 'onscreen', ...at, needsRegion: true },
        { kind: 'cut', track: 'onscreen', ...at },
      ];
    default:
      return [{ kind: 'edit-text', track: cue.track, replacement: masked }];
  }
}

function lintCue(cue: Cue, languageRegex: readonly LanguageRegex[]): Finding[] {
  const source = normalize(cue.text);
  const findings: Finding[] = [];
  const push = (
    rule: string,
    pack: Pack,
    index: number,
    raw: string,
    match: string,
    message: string,
    severity: SeverityMap,
    fixes: (at: { start?: number; end?: number }) => Fix[]
  ) => {
    const at = locate(cue, index, raw.length);
    findings.push({
      rule,
      pack,
      track: cue.track,
      ...at,
      match,
      message,
      severity,
      fixes: fixes(at),
    });
  };

  for (const { kind, regex } of languageRegex) {
    for (const hit of source.matchAll(regex)) {
      const index = hit.index ?? 0;
      const masked =
        source.slice(0, index) +
        maskTerm(hit[0]) +
        source.slice(index + hit[0].length);
      push(
        `language.${kind}`,
        'language',
        index,
        hit[0],
        maskTerm(hit[0]),
        kind === 'slur'
          ? 'Slur. Blocks every destination.'
          : kind === 'sexual'
            ? 'Sexual language. Blocks broadcast, brand deals and TikTok.'
            : 'Profanity. Blocks broadcast and brand deals; limits ads elsewhere.',
        LANGUAGE_SEVERITY[kind],
        at => textFixes(cue, at, masked, ['bleep', 'mute', 'cut'])
      );
    }
  }

  // Contact details: someone's email or number in a frame or caption is a
  // leak. Spoken aloud it is usually the creator's own, so it only warns.
  // Descriptions carry booking emails on purpose, so metadata is skipped.
  if (TIMED_TRACKS.has(cue.track)) {
    for (const regex of [EMAIL, PHONE]) {
      for (const hit of source.matchAll(regex)) {
        const index = hit.index ?? 0;
        const masked =
          source.slice(0, index) +
          maskContact(hit[0]) +
          source.slice(index + hit[0].length);
        push(
          'privacy.contact-details',
          'privacy',
          index,
          hit[0],
          maskContact(hit[0]),
          cue.track === 'speech'
            ? 'Email or phone number said aloud. Check it is yours to share.'
            : 'Email or phone number visible. Blur it unless it is yours to share.',
          every(cue.track === 'speech' ? 'warn' : 'block'),
          at => textFixes(cue, at, masked, ['mute', 'cut'])
        );
      }
    }
  }

  // Shared copy floor (threats, guarantees, bought engagement, secrets).
  // One canonical rule set: packages/copy/rules.ts.
  const copy = lintCopy(source, { register: 'customer-voice' });
  for (const hit of copy.findings) {
    if (!COPY_FLOOR.has(hit.category)) continue;
    push(
      `copy.${hit.rule}`,
      'copy-floor',
      hit.index,
      hit.match,
      maskTerm(hit.match),
      hit.message,
      every(hit.severity),
      at =>
        cue.track === 'speech'
          ? [
              { kind: 'cut', track: 'speech', ...at },
              { kind: 'mute', track: 'speech', ...at },
            ]
          : [{ kind: 'edit-text', track: cue.track, ...at }]
    );
  }
  return findings;
}

function disclosureFinding(cues: readonly Cue[]): Finding | null {
  const visible = cues.some(
    cue =>
      cue.track !== 'speech' && DISCLOSURE_PATTERN.test(normalize(cue.text))
  );
  if (visible) return null;
  return {
    rule: 'brand.missing-disclosure',
    pack: 'brand',
    track: 'description',
    match: '',
    message:
      'Sponsored, but no #ad or paid partnership label where viewers can see it.',
    severity: every('block'),
    fixes: [
      { kind: 'add-disclosure', track: 'description', replacement: '#ad' },
    ],
  };
}

const order = (finding: Finding) => finding.start ?? -1;

/**
 * Deterministic, synchronous, no network. Throws on malformed input so a
 * broken transcript can never read as a clean pass.
 */
export function runPreflight(input: PreflightInput): PreflightResult {
  if (input.destinations.length === 0)
    throw new Error('Preflight needs at least one destination.');
  for (const destination of input.destinations)
    if (!DESTINATIONS.includes(destination))
      throw new Error(`Unknown Preflight destination: ${destination}`);
  input.cues.forEach(validateCue);

  const terms = input.terms ?? defaultLanguageTerms();
  const languageRegex = compile(terms);
  const findings = input.cues.flatMap(cue => lintCue(cue, languageRegex));
  if (input.sponsored) {
    const missing = disclosureFinding(input.cues);
    if (missing) findings.push(missing);
  }
  findings.sort((a, b) => order(a) - order(b));

  const destinations: Partial<Record<Destination, DestinationVerdict>> = {};
  for (const destination of input.destinations) {
    const blocking = findings.filter(
      f => f.severity[destination] === 'block'
    ).length;
    const warnings = findings.filter(
      f => f.severity[destination] === 'warn'
    ).length;
    destinations[destination] = { ok: blocking === 0, blocking, warnings };
  }
  return {
    ok: Object.values(destinations).every(verdict => verdict?.ok),
    destinations,
    findings,
    slurListLoaded: terms.some(term => term.kind === 'slur'),
  };
}

/** Seconds as m:ss.s for reports. */
export function formatTime(seconds: number | undefined): string {
  if (seconds === undefined) return 'whole video';
  const minutes = Math.floor(seconds / 60);
  const rest = (seconds - minutes * 60).toFixed(1).padStart(4, '0');
  return `${minutes}:${rest}`;
}

/** Plain-text report: one line per finding, worst first per time. */
export function renderReport(
  result: PreflightResult,
  destinations: readonly Destination[]
): string {
  const head = destinations
    .map(destination => {
      const verdict = result.destinations[destination];
      return `${destination} ${verdict?.ok ? 'pass' : 'blocked'} (${verdict?.blocking ?? 0} block, ${verdict?.warnings ?? 0} warn)`;
    })
    .join(' · ');
  const lines = result.findings.map(finding => {
    const worst = destinations.some(d => finding.severity[d] === 'block')
      ? 'x'
      : destinations.some(d => finding.severity[d] === 'warn')
        ? '!'
        : '-';
    const fix = finding.fixes[0]?.kind ?? 'none';
    const match = finding.match ? ` "${finding.match}"` : '';
    return `${worst} ${formatTime(finding.start).padEnd(11)} ${finding.track.padEnd(11)} ${finding.rule}${match} -> ${fix}`;
  });
  return [
    `Preflight: ${result.ok ? 'pass' : 'blocked'} · ${head}`,
    ...lines,
    ...(result.slurListLoaded
      ? []
      : [
          'Note: slur list unavailable (JOVIE_PRIVATE_DIR not set), so slurs were not checked.',
        ]),
  ].join('\n');
}

export function isTrack(value: unknown): value is Track {
  return (
    value === 'speech' ||
    value === 'caption' ||
    value === 'onscreen' ||
    value === 'title' ||
    value === 'description'
  );
}
