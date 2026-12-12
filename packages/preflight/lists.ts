import fs from 'node:fs';
import path from 'node:path';

/**
 * Jovie's own language lists. These are ours, not a vendor's: no
 * inclusive-terminology rules (no "whitelist" bans). Public lists such as
 * LDNOOBW are seeds to review against, never imported wholesale.
 *
 * Each entry is a regex source matched on word boundaries, case-insensitive.
 * Spell out forms instead of open stems so "cocktail", "Scunthorpe" and
 * "shiitake" never match. Every change lands with a golden case in
 * golden.ts (a hit and, where a near miss exists, a non-hit).
 */

export type LanguageKind = 'profanity' | 'sexual' | 'slur';

export interface LanguageTerm {
  readonly kind: LanguageKind;
  readonly pattern: string;
  /** The pattern carries its own word boundaries; match it as written. */
  readonly bounded?: boolean;
}

const profanity = [
  "fuck(?:s|ed|er|ers|in[g']?|head|wit)?",
  "motherfuck(?:er|ers|in[g']?)",
  'shit(?:s|ty|ted|ting|head|show)?',
  'bullshit',
  'cunts?',
  'cocks?',
  'cocksuck(?:er|ers|ing)',
  'piss(?:ed|ing)?',
  "bitch(?:es|y|in[g']?)?",
  'bastards?',
  'assholes?',
  'dicks?',
  'pussy',
  'pussies',
  'tits',
  'goddamn(?:ed|it)?',
];

const sexual = [
  'blowjobs?',
  'handjobs?',
  'cum(?:ming|shot)?',
  'jerk(?:ing|ed)? off',
  'porn(?:o|ography)?',
  'dildos?',
];

export const LANGUAGE_TERMS: readonly LanguageTerm[] = [
  ...profanity.map(pattern => ({ kind: 'profanity' as const, pattern })),
  ...sexual.map(pattern => ({ kind: 'sexual' as const, pattern })),
];

/**
 * Slurs are not in this public repo. They are the offensive-slur rule of
 * JovieInc/Ops jovie-private/privacy/betterleaks.private.toml, the same list
 * the privacy lint enforces on our code, so one list covers both and no slur
 * sits in public git. Read from $JOVIE_PRIVATE_DIR; empty when it is absent.
 */
export const SLUR_RULE_ID = 'offensive-slur';

export function privateRulesFile(
  privateDir = process.env.JOVIE_PRIVATE_DIR ?? ''
): string {
  if (!privateDir) return '';
  const file = path.join(privateDir, 'privacy', 'betterleaks.private.toml');
  return fs.existsSync(file) ? file : '';
}

/** The slur rule's regex as a term; throws if the rule is there but broken. */
export function parseSlurTerms(toml: string): LanguageTerm[] {
  const table = toml
    .split(/^\[\[rules\]\]\s*$/m)
    .find(part => new RegExp(`^id\\s*=\\s*"${SLUR_RULE_ID}"`, 'm').test(part));
  if (!table) return [];
  const raw = /^regex\s*=\s*'''([\s\S]*?)'''/m.exec(table)?.[1];
  if (!raw) throw new Error(`${SLUR_RULE_ID} has no regex.`);
  const pattern = raw.replace(/^\(\?i\)/, '');
  new RegExp(pattern, 'gi');
  return [{ kind: 'slur', pattern, bounded: true }];
}

export function loadSlurTerms(privateDir?: string): LanguageTerm[] {
  const file = privateRulesFile(privateDir);
  return file ? parseSlurTerms(fs.readFileSync(file, 'utf8')) : [];
}

/** Words that count as a visible sponsorship disclosure (FTC and platforms). */
export const DISCLOSURE_PATTERN =
  /(?:^|\s)#(?:ad|sponsored|paidpartnership|partner)\b|\b(?:paid partnership|sponsored by|in partnership with|gifted by|thanks to [^.\n]{1,40} for sponsoring)\b/i;
