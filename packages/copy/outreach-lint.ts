import { lintCopy } from './lint.ts';

/**
 * Outreach simulated-yes gate (Tim, 2026-12-21, JOV-17768). Policy:
 * canon/VOICE.md "Outreach: simulated yes".
 *
 * The number one metric for a message sent in Tim's name is whether the
 * recipient would say yes. Every draft makes exactly one yes/no ask, stays
 * short, and is put to a simulated recipient built only from that person's
 * public, sourced facts. A model family other than the writer's plays the
 * recipient five times; four yeses pass. A failing draft is rewritten (at most
 * three rounds), then the lead is dropped. Passing drafts are queued for Tim;
 * nothing sends without his explicit yes on that message.
 */
export const OUTREACH_GATE_VERSION = 'outreach-simulated-yes/v1';

export const OUTREACH_POLICY = Object.freeze({
  /** Body words, URLs excluded. "If you can say it in less words, that's better." */
  maxWords: 90,
  samples: 5,
  /** Yes answers out of `samples` needed to pass. Calibration only raises it. */
  passYes: 4,
  /** Rewrites after the first draft before the lead is dropped. */
  maxRewrites: 3,
});

export interface OutreachDraft {
  readonly subject?: string | undefined;
  readonly body: string;
  /** Model (or template id, e.g. `jovie/cold-template`) that wrote the draft. */
  readonly writerModel: string;
}

export type OutreachLintRule =
  | 'no-ask'
  | 'multiple-asks'
  | 'non-binary-ask'
  | 'over-length'
  | 'unsourced-number'
  | (string & {});

export interface OutreachLintFinding {
  readonly rule: OutreachLintRule;
  readonly message: string;
  readonly match?: string | undefined;
}

export interface OutreachLintResult {
  readonly ok: boolean;
  readonly words: number;
  /** The one binary ask, when the draft has exactly one. */
  readonly ask: string | null;
  readonly asks: readonly string[];
  readonly findings: readonly OutreachLintFinding[];
}

const URL_PATTERN = /\bhttps?:\/\/\S+/giu;

// Asks that are not phrased as a question still count as asks, and none of
// them can be answered with a plain yes or no.
const SOFT_ASK =
  /\b(?:let me know|lmk|thoughts\b|reach out|get back to me|hop on (?:a )?call|grab (?:a |some )?(?:time|coffee)|book (?:a )?(?:call|time|slot)|(?:would|i'?d) love to (?:chat|hear|connect)|happy to (?:chat|jump on)|feel free to (?:reply|reach|book)|reply (?:with|and tell))\b/iu;

const BINARY_OPENER =
  /^(?:(?:so|and|but|also|quick one|quick question)[,:]?\s+)?(?:still\s+)?(?:do|does|did|are|is|was|were|can|could|would|will|should|shall|may|might|want|wanna|ok|okay|mind|worth|interested|open|any chance|got|have|has|cool if|fine if)\b/iu;

/** Sentences of the body with URLs removed. */
function sentences(text: string): string[] {
  return (
    text
      .replace(URL_PATTERN, ' ')
      .match(/[^.!?\n]+[.!?]*/gu)
      ?.map(sentence => sentence.trim())
      .filter(sentence => /\w/u.test(sentence)) ?? []
  );
}

function isBinaryQuestion(question: string): boolean {
  const core = question.replace(/\?+$/u, '').trim();
  if (!BINARY_OPENER.test(core)) return false;
  // "Tuesday or Thursday?" is a choice, not a yes or no.
  return !/\bor\b(?!\s+not\b)/iu.test(core);
}

export function countOutreachWords(body: string): number {
  return body
    .replace(URL_PATTERN, ' ')
    .split(/\s+/u)
    .filter(word => /\w/u.test(word)).length;
}

const NUMBER_PATTERN = /\d[\d,.]*\s?(?:[kKmMbB]\b|%)?/gu;
const normalizeNumber = (raw: string) =>
  raw.replace(/[,\s]/gu, '').replace(/\.$/u, '').toLowerCase();

/**
 * Deterministic lint: exactly one binary ask, word cap, the founder-tim copy
 * rules from canon/VOICE.md, and no number the supplied facts do not state.
 */
export function lintOutreach(
  draft: Pick<OutreachDraft, 'subject' | 'body'>,
  options: {
    readonly facts?: readonly string[] | undefined;
    readonly maxWords?: number | undefined;
  } = {}
): OutreachLintResult {
  const findings: OutreachLintFinding[] = [];
  const parts = sentences(draft.body);
  const questions = parts.filter(sentence => sentence.endsWith('?'));
  const soft = parts.filter(
    sentence => !sentence.endsWith('?') && SOFT_ASK.test(sentence)
  );
  const asks = [...questions, ...soft];
  if (asks.length === 0)
    findings.push({
      rule: 'no-ask',
      message: 'Make one clear yes/no ask, e.g. "Want it?".',
    });
  else if (asks.length > 1)
    findings.push({
      rule: 'multiple-asks',
      message:
        'One ask per message. Keep the one that gets the yes and cut the rest.',
      match: asks.join(' | '),
    });
  else if (soft.length === 1 || !isBinaryQuestion(asks[0] ?? ''))
    findings.push({
      rule: 'non-binary-ask',
      message:
        'The ask must be answerable with yes or no. Replace open questions and "let me know" with one yes/no question.',
      match: asks[0],
    });

  const maxWords = options.maxWords ?? OUTREACH_POLICY.maxWords;
  const words = countOutreachWords(draft.body);
  if (words > maxWords)
    findings.push({
      rule: 'over-length',
      message: `${words} words; the cap is ${maxWords}. Say it in fewer words.`,
    });

  const factNumbers = new Set(
    [...(options.facts ?? []).join(' ').matchAll(NUMBER_PATTERN)].map(match =>
      normalizeNumber(match[0])
    )
  );
  const text = `${draft.subject ?? ''}\n${draft.body}`.replace(
    URL_PATTERN,
    ' '
  );
  for (const match of text.matchAll(NUMBER_PATTERN)) {
    if (!factNumbers.has(normalizeNumber(match[0])))
      findings.push({
        rule: 'unsourced-number',
        message:
          'Every number must come from a sourced fact about this person. Cut it or source it.',
        match: match[0].trim(),
      });
  }

  for (const finding of lintCopy(`${draft.subject ?? ''}\n\n${draft.body}`, {
    register: 'founder-tim',
  }).blocking)
    findings.push({
      rule: finding.rule,
      message: finding.message,
      match: finding.match,
    });

  const ask =
    asks.length === 1 &&
    !findings.some(finding => finding.rule === 'non-binary-ask')
      ? (asks[0] ?? null)
      : null;
  return { ok: findings.length === 0, words, ask, asks, findings };
}
