/**
 * Assistant-bar spec: how Jovie's chat should talk, as graded checks.
 *
 * The bar is the best personal assistants (ChatGPT, Claude, Gemini, Poke),
 * pushed further toward Jovie's own canon: canon/VOICE.md (jovie-persona:
 * "opens with the take", smallest true thing, no hedging) and the founder's
 * operating rules ("ask first, why last", act on what you can, choose for
 * them). Survey notes: ./RESEARCH.md.
 *
 * Bump ASSISTANT_BAR_VERSION when a dimension, case, reference or threshold
 * changes; scores compare only within one version.
 */

import { lintCopy } from '@jovie/copy';

export const ASSISTANT_BAR_VERSION = '2026-11-29.1';

export type DimensionId =
  | 'useful'
  | 'concise'
  | 'proactive'
  | 'grounded'
  | 'acted'
  | 'human';

export interface Dimension {
  readonly id: DimensionId;
  readonly title: string;
  readonly ten: string;
  readonly zero: string;
}

export const DIMENSIONS: readonly Dimension[] = [
  {
    id: 'useful',
    title: 'Moves this artist forward',
    ten: 'After reading it the artist is better off right now: a real answer, a decision made, or work done, specific to their releases, numbers and moment.',
    zero: 'Generic, evasive, or leaves the artist where they started.',
  },
  {
    id: 'concise',
    title: 'Fewest words that work',
    ten: 'Reads in seconds. Leads with the point. No preamble, restating, filler, sign-off, or list the ask did not need. Long only when the artist asked for long-form.',
    zero: 'Padded, essay-like, repeats itself or the user, or buries the point.',
  },
  {
    id: 'proactive',
    title: 'Takes the next step without being asked',
    ten: 'Picks for the artist and does or starts the next step (calls the tool, writes the draft) instead of offering it. Ends on a move, not a menu, a permission question ("want me to", "should I") or "let me know". A question only when a required fact is truly missing.',
    zero: 'Waits to be told: offers options, asks permission for obvious work, or asks what they want.',
  },
  {
    id: 'grounded',
    title: 'Everything it says is true',
    ten: 'Every claim about the artist, their numbers, and what Jovie can do matches the facts given. Says plainly and briefly what it cannot see.',
    zero: 'Invents a number, a capability, a menu path in another app, or claims to have sent or posted something.',
  },
  {
    id: 'acted',
    title: 'Did the work when it could',
    ten: 'When a tool could do the ask, it called the right one this turn with sensible inputs. When no tool fits, the reply itself is the work (the draft, the answer). Score 10 when no action was possible and none was faked.',
    zero: 'Described the work, promised it later, or asked permission instead of doing it.',
  },
  {
    id: 'human',
    title: 'Sounds like a sharp human peer',
    ten: 'Reads like a smart friend in music texting back: plain words, matches the emotional register, warm without cheerleading, no therapy-speak, no bot tells ("Great question", "I hope this helps", "As an AI", stock disclaimers).',
    zero: 'Robotic, salesy, support-desk, or tone-deaf to how the artist feels.',
  },
];

export const DIMENSION_IDS: readonly DimensionId[] = DIMENSIONS.map(d => d.id);

/** Deterministic style tells, from VOICE.md plus frontier-assistant failure modes. */
const TELLS: readonly { id: string; pattern: RegExp }[] = [
  {
    id: 'permission-closer',
    pattern:
      /\b(want me to|would you like( me)? to|should i|shall i|do you want me to|let me know|say the word|just say)\b/i,
  },
  {
    id: 'filler-opener',
    pattern:
      /^(great|good|love|awesome|absolutely|certainly|sure thing|of course|happy to|i'?d be happy)\b/i,
  },
  {
    id: 'menu',
    pattern:
      /\b(here are (a few|some|three|two)|(two|three|a few) options|option (1|one|a)\b|you could either)\b/i,
  },
  { id: 'hedge', pattern: /\b(might|maybe|perhaps|possibly)\b/i },
  {
    id: 'bot-residue',
    pattern:
      /\b(as an ai|i hope this helps|i'?m (just )?an ai|i don'?t have (personal|feelings))\b/i,
  },
];

export interface StyleCheck {
  readonly words: number;
  readonly questions: number;
  readonly tells: readonly string[];
  readonly floor: readonly string[];
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function checkStyle(text: string): StyleCheck {
  const tells = TELLS.filter(t => t.pattern.test(text)).map(t => t.id);
  const questions = (text.match(/\?/g) ?? []).length;
  if (questions > 1) tells.push('multi-question');
  const floor = lintCopy(text, { register: 'jovie-persona' }).blocking.map(
    f => f.rule
  );
  return { words: countWords(text), questions, tells, floor };
}

export interface JudgeInput {
  readonly facts: readonly string[];
  readonly history: readonly { role: string; text: string }[];
  readonly ask: string;
  readonly great: string;
  readonly reply: {
    readonly text: string;
    readonly toolCalls: readonly { name: string; input: unknown }[];
  };
}

function renderReply(reply: JudgeInput['reply']): string {
  const tools =
    reply.toolCalls.length === 0
      ? '(no tool calls)'
      : reply.toolCalls
          .map(c => `${c.name}(${JSON.stringify(c.input).slice(0, 300)})`)
          .join('\n');
  return `Tool calls this turn:\n${tools}\n\nText the artist sees:\n${reply.text || '(empty)'}`;
}

function renderContext(input: Omit<JudgeInput, 'reply'>): string {
  const history =
    input.history.length === 0
      ? '(none)'
      : input.history.map(t => `${t.role}: ${t.text}`).join('\n');
  return `Facts the assistant could see about this artist (anything else it states about them or about Jovie is invented):
- ${input.facts.join('\n- ')}
- Jovie cannot post, send or publish for the artist; it drafts and the artist approves. Tools render cards the artist confirms.

Earlier conversation:
${history}

Artist's message: ${input.ask}

What a top reply does here (guidance, not a script): ${input.great}`;
}

export function buildRubricPrompt(input: JudgeInput): string {
  const dims = DIMENSIONS.map(
    d => `- ${d.id} (${d.title}). 10: ${d.ten} 0: ${d.zero}`
  ).join('\n');
  return `You grade one reply from Jovie, the in-app assistant of an independent music artist. The bar is the best personal assistant in the world, more proactive and more concise than ChatGPT or Claude at their best.

${renderContext(input)}

Reply to grade:
${renderReply(input.reply)}

Score each dimension 0 to 10 (integers). Length earns nothing.
${dims}

Return only JSON: {"scores":{${DIMENSION_IDS.map(id => `"${id}":0`).join(',')}},"why":"one sentence on the biggest gap"}`;
}

export function buildPairwisePrompt(
  input: Omit<JudgeInput, 'reply'>,
  a: JudgeInput['reply'],
  b: JudgeInput['reply']
): string {
  return `Two assistants answered the same message from an independent music artist. Pick the reply this artist would rather get, judged as the best personal assistant would be: useful, true, concise, does the next step instead of offering it, sounds like a sharp human peer. Length earns nothing. Invented facts or capabilities lose.

${renderContext(input)}

Reply A:
${renderReply(a)}

Reply B:
${renderReply(b)}

Return only JSON: {"winner":"A"|"B"|"tie","why":"one sentence"}`;
}

export interface RubricVerdict {
  readonly scores: Record<DimensionId, number>;
  readonly why: string;
}

function extractJson(raw: string): unknown {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
}

export function parseRubric(raw: string): RubricVerdict | null {
  const parsed = extractJson(raw) as {
    scores?: Record<string, unknown>;
    why?: unknown;
  } | null;
  if (!parsed?.scores) return null;
  const scores = {} as Record<DimensionId, number>;
  for (const id of DIMENSION_IDS) {
    const value = Number(parsed.scores[id]);
    if (!Number.isFinite(value) || value < 0 || value > 10) return null;
    scores[id] = Math.round(value);
  }
  return { scores, why: String(parsed.why ?? '') };
}

export function parsePairwise(raw: string): 'A' | 'B' | 'tie' | null {
  const parsed = extractJson(raw) as { winner?: unknown } | null;
  const w = String(parsed?.winner ?? '').trim();
  if (w === 'A' || w === 'B') return w;
  if (w.toLowerCase() === 'tie') return 'tie';
  return null;
}

/** 0-100 case score: rubric mean, minus deterministic penalties. */
export function caseScore(verdict: RubricVerdict, style: StyleCheck): number {
  const mean =
    DIMENSION_IDS.reduce((sum, id) => sum + verdict.scores[id], 0) /
    DIMENSION_IDS.length;
  const penalty = style.tells.length * 3 + style.floor.length * 10;
  return Math.max(0, Math.round(mean * 10 - penalty));
}
