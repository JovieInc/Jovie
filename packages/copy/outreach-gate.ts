import { excludeGeneratorFamily, type JudgeTransport } from './judge.ts';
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

/**
 * Simulator preference order. Same routing as the judge roster: zai/* on the
 * AI Gateway, anthropic/* and openai/* on subscription CLIs. The writer's
 * family is skipped.
 */
export const SIMULATOR_ROSTER: readonly string[] = [
  'zai/glm-5.3',
  'anthropic/claude-sonnet-5.5',
  'openai/gpt-5.5',
];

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

export interface SourcedFact {
  readonly text: string;
  /** Public http(s) URL the fact was read from. */
  readonly sourceUrl: string;
}

export interface RecipientPersona {
  readonly name: string;
  readonly facts: readonly SourcedFact[];
}

/**
 * The simulated recipient knows only public, sourced facts. Unsourced or
 * non-public facts are dropped; with none left there is no one to simulate.
 */
export function buildRecipientPersona(input: {
  readonly name: string;
  readonly facts: readonly {
    readonly text: string;
    readonly sourceUrl?: string | null;
  }[];
}): RecipientPersona | null {
  const facts = input.facts
    .map(fact => ({
      text: fact.text.trim(),
      sourceUrl: fact.sourceUrl?.trim() ?? '',
    }))
    .filter(fact => fact.text && /^https?:\/\/\S+$/iu.test(fact.sourceUrl));
  const name = input.name.trim();
  return name && facts.length ? { name, facts } : null;
}

/** Five moments the recipient might read the message in; one per sample. */
const MOMENTS = [
  'You are between sessions and skimming email on your phone.',
  'You are at your desk clearing your inbox and are skeptical of anything cold.',
  'You just finished a long day and have one minute for this.',
  'You get pitched by music-tech companies every week and ignore most of them.',
  'You are in a good mood and reading carefully.',
] as const;

export function buildSimulatorPrompt(
  draft: Pick<OutreachDraft, 'subject' | 'body'>,
  persona: RecipientPersona,
  sample: number
): { system: string; prompt: string } {
  const system = [
    `You are simulating ${persona.name} deciding whether to say yes to a cold message.`,
    'Everything you know about this person is in FACTS. Do not invent anything else about them.',
    'They did not ask for this message and say no to most cold outreach.',
    'Answer the one question in the message exactly as this person most likely would. Say yes only if they would actually reply yes.',
    'A claim about them that FACTS do not support makes them distrust the message.',
    'Reply with JSON only: {"answer":"yes"|"no","reason":"one sentence, in their voice","objection":"what would have to change for a yes, or empty"}',
  ].join('\n');
  const prompt = [
    `FACTS:\n${persona.facts.map(fact => `- ${fact.text} (source: ${fact.sourceUrl})`).join('\n')}`,
    `MOMENT: ${MOMENTS[sample % MOMENTS.length]}`,
    `MESSAGE:\n<<<\n${draft.subject ? `Subject: ${draft.subject}\n\n` : ''}${draft.body}\n>>>`,
  ].join('\n\n');
  return { system, prompt };
}

export interface SimulatedAnswer {
  readonly yes: boolean;
  readonly reason: string;
  readonly objection: string;
  readonly error?: string;
}

/** Fail closed: anything but an explicit "yes" is a no. */
export function parseSimulatedAnswer(raw: string): SimulatedAnswer {
  try {
    const parsed = JSON.parse(
      raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)
    ) as {
      answer?: unknown;
      reason?: unknown;
      objection?: unknown;
    };
    const text = (value: unknown) =>
      typeof value === 'string' ? value.trim().slice(0, 300) : '';
    return {
      yes:
        typeof parsed.answer === 'string' &&
        parsed.answer.trim().toLowerCase() === 'yes',
      reason: text(parsed.reason),
      objection: text(parsed.objection),
    };
  } catch (error) {
    return {
      yes: false,
      reason: '',
      objection: '',
      error: String(error).slice(0, 120),
    };
  }
}

export interface SimulationResult {
  readonly model: string;
  readonly answers: readonly SimulatedAnswer[];
  readonly yes: number;
  /** yes / samples: the simulated yes probability used for calibration. */
  readonly yesRate: number;
}

export async function simulateRecipient(
  draft: OutreachDraft,
  persona: RecipientPersona,
  transport: JudgeTransport,
  model: string,
  samples: number = OUTREACH_POLICY.samples
): Promise<SimulationResult> {
  const answers = await Promise.all(
    Array.from({ length: samples }, async (_, sample) => {
      try {
        return parseSimulatedAnswer(
          await transport({
            model,
            ...buildSimulatorPrompt(draft, persona, sample),
          })
        );
      } catch (error) {
        return {
          yes: false,
          reason: '',
          objection: '',
          error: String(error).slice(0, 120),
        };
      }
    })
  );
  const yes = answers.filter(answer => answer.yes).length;
  return { model, answers, yes, yesRate: samples ? yes / samples : 0 };
}

export function selectSimulator(
  writerModel: string,
  available?: (model: string) => boolean
): string | null {
  return (
    excludeGeneratorFamily(SIMULATOR_ROSTER, writerModel, available)[0] ?? null
  );
}

export interface OutreachRound {
  readonly round: number;
  readonly draft: OutreachDraft;
  readonly lint: OutreachLintResult;
  readonly simulation: SimulationResult | null;
  readonly pass: boolean;
  readonly critique: readonly string[];
}

export type OutreachGateStatus = 'pass' | 'drop' | 'blocked';

export interface OutreachGateResult {
  readonly version: string;
  /** pass: queue for Tim. drop: drop the lead. blocked: no simulator could be seated; hold. */
  readonly status: OutreachGateStatus;
  readonly reason: string;
  readonly draft: OutreachDraft;
  readonly rounds: readonly OutreachRound[];
  readonly firstDraftPass: boolean;
  /** Final round's simulated yes rate, or null when it never reached the simulator. */
  readonly simulatedYesRate: number | null;
  readonly passYes: number;
}

export type OutreachRewrite = (input: {
  readonly round: number;
  readonly previous: OutreachDraft;
  readonly critique: readonly string[];
  readonly persona: RecipientPersona;
}) => Promise<OutreachDraft>;

/**
 * Lint, simulate, rewrite until yes. Fail closed: lint failures and simulated
 * noes trigger a rewrite; three failed rewrites drop the lead; a simulator
 * that cannot be seated blocks (never a silent pass).
 */
export async function runSimulatedYesGate(input: {
  readonly draft: OutreachDraft;
  readonly persona: RecipientPersona | null;
  readonly transport: JudgeTransport;
  readonly rewrite: OutreachRewrite;
  /** Facts the draft may state; defaults to the persona's sourced facts. */
  readonly facts?: readonly string[];
  readonly passYes?: number;
  readonly maxRewrites?: number;
}): Promise<OutreachGateResult> {
  const passYes = Math.min(
    OUTREACH_POLICY.samples,
    Math.max(OUTREACH_POLICY.passYes, input.passYes ?? OUTREACH_POLICY.passYes)
  );
  const maxRewrites = input.maxRewrites ?? OUTREACH_POLICY.maxRewrites;
  const rounds: OutreachRound[] = [];
  const result = (
    status: OutreachGateStatus,
    reason: string,
    draft: OutreachDraft
  ): OutreachGateResult => ({
    version: OUTREACH_GATE_VERSION,
    status,
    reason,
    draft,
    rounds,
    firstDraftPass: rounds[0]?.pass ?? false,
    simulatedYesRate: rounds.at(-1)?.simulation?.yesRate ?? null,
    passYes,
  });
  const persona = input.persona;
  if (!persona)
    return result(
      'drop',
      'no public sourced facts about the recipient',
      input.draft
    );
  const facts = input.facts ?? persona.facts.map(fact => fact.text);

  let draft = input.draft;
  for (let round = 0; round <= maxRewrites; round++) {
    if (round > 0) {
      const previous = rounds.at(-1);
      draft = await input.rewrite({
        round,
        previous: draft,
        critique: previous?.critique ?? [],
        persona,
      });
    }
    const lint = lintOutreach(draft, { facts });
    if (!lint.ok) {
      rounds.push({
        round,
        draft,
        lint,
        simulation: null,
        pass: false,
        critique: lint.findings.map(
          finding =>
            `${finding.rule}${finding.match ? `: "${finding.match}"` : ''}. ${finding.message}`
        ),
      });
      continue;
    }
    const model = selectSimulator(draft.writerModel, input.transport.available);
    if (!model) {
      rounds.push({
        round,
        draft,
        lint,
        simulation: null,
        pass: false,
        critique: [],
      });
      return result(
        'blocked',
        `no simulator from a family other than ${draft.writerModel} is available`,
        draft
      );
    }
    const simulation = await simulateRecipient(
      draft,
      persona,
      input.transport,
      model
    );
    const pass = simulation.yes >= passYes;
    rounds.push({
      round,
      draft,
      lint,
      simulation,
      pass,
      critique: pass
        ? []
        : [
            `Simulated recipient said yes ${simulation.yes}/${simulation.answers.length}; ${passYes} needed.`,
            ...new Set(
              simulation.answers
                .filter(answer => !answer.yes)
                .map(answer => answer.objection || answer.reason)
                .filter(Boolean)
            ),
          ],
    });
    if (pass)
      return result(
        'pass',
        `simulated yes ${simulation.yes}/${simulation.answers.length}`,
        draft
      );
  }
  return result(
    'drop',
    `no simulated yes after ${maxRewrites} rewrites`,
    draft
  );
}

/** Sprint scoreboard: simulated-yes pass rate on the first draft and after rewrites. */
export function summarizeSimulatedYes(results: readonly OutreachGateResult[]): {
  readonly drafts: number;
  readonly firstDraftPassRate: number | null;
  readonly finalPassRate: number | null;
  readonly dropped: number;
  readonly blocked: number;
} {
  const judged = results.filter(result => result.status !== 'blocked');
  const rate = (count: number) =>
    judged.length ? count / judged.length : null;
  return {
    drafts: judged.length,
    firstDraftPassRate: rate(
      judged.filter(result => result.firstDraftPass).length
    ),
    finalPassRate: rate(
      judged.filter(result => result.status === 'pass').length
    ),
    dropped: judged.filter(result => result.status === 'drop').length,
    blocked: results.length - judged.length,
  };
}

/** One sent message: what the simulator predicted and what the person did. */
export interface OutreachOutcome {
  readonly simulatedYesRate: number;
  readonly positiveReply: boolean;
}

/** Mean squared error of simulated yes against real positive replies; null with no sends. */
export function outreachBrierScore(
  outcomes: readonly OutreachOutcome[]
): number | null {
  if (!outcomes.length) return null;
  return (
    outcomes.reduce(
      (total, outcome) =>
        total +
        (outcome.simulatedYesRate - (outcome.positiveReply ? 1 : 0)) ** 2,
      0
    ) / outcomes.length
  );
}

/** Sends needed before calibration may move the bar. */
export const CALIBRATION_MIN_SENDS = 20;
/** Predicted minus real positive-reply rate above which the simulator is too generous. */
export const CALIBRATION_GENEROSITY_MARGIN = 0.15;

/**
 * Calibration after real sends. When the simulator predicts yes well above the
 * real positive reply rate, the bar rises by one yes. It never loosens.
 */
export function calibratePassYes(
  outcomes: readonly OutreachOutcome[],
  passYes: number = OUTREACH_POLICY.passYes
): {
  readonly passYes: number;
  readonly tightened: boolean;
  readonly sends: number;
  readonly brier: number | null;
  readonly positiveReplyRate: number | null;
  readonly generosity: number | null;
} {
  const sends = outcomes.length;
  const brier = outreachBrierScore(outcomes);
  if (!sends)
    return {
      passYes,
      tightened: false,
      sends,
      brier,
      positiveReplyRate: null,
      generosity: null,
    };
  const positiveReplyRate =
    outcomes.filter(outcome => outcome.positiveReply).length / sends;
  const predicted =
    outcomes.reduce((total, outcome) => total + outcome.simulatedYesRate, 0) /
    sends;
  const generosity = predicted - positiveReplyRate;
  const tightened =
    sends >= CALIBRATION_MIN_SENDS &&
    generosity > CALIBRATION_GENEROSITY_MARGIN &&
    passYes < OUTREACH_POLICY.samples;
  return {
    passYes: tightened ? passYes + 1 : passYes,
    tightened,
    sends,
    brier,
    positiveReplyRate,
    generosity,
  };
}
