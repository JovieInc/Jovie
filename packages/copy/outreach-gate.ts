import { excludeGeneratorFamily, type JudgeTransport } from './judge.ts';
import {
  lintOutreach,
  OUTREACH_GATE_VERSION,
  OUTREACH_POLICY,
  type OutreachDraft,
  type OutreachLintResult,
} from './outreach-lint.ts';

/** Recipient simulation and the rewrite loop. Policy and lint: outreach-lint.ts. */

/**
 * Simulator families in preference order (canon/MODELS.md: name the family,
 * resolve the latest member from ops/registry/capacity.json). Same routing as
 * the judge roster: zai/* on the AI Gateway, anthropic/* and openai/* on
 * subscription CLIs. The writer's family is skipped.
 */
export const SIMULATOR_FAMILIES: readonly string[] = [
  'zai:glm',
  'anthropic:sonnet',
  'openai:sol',
];

/** The `modelFamilies` block of ops/registry/capacity.json. */
export interface ModelFamilyMap {
  readonly families: Readonly<
    Record<
      string,
      { readonly latest?: string; readonly gatewayPrefix?: string }
    >
  >;
}

/** Latest member of each simulator family, as routable `provider/model` ids. */
export function resolveSimulatorRoster(
  map: ModelFamilyMap,
  families: readonly string[] = SIMULATOR_FAMILIES
): string[] {
  return families.flatMap(name => {
    const family = map.families[name];
    return family?.latest && family.gatewayPrefix
      ? [`${family.gatewayPrefix}${family.latest}`]
      : [];
  });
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
  roster: readonly string[],
  writerModel: string,
  available?: (model: string) => boolean
): string | null {
  return excludeGeneratorFamily(roster, writerModel, available)[0] ?? null;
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
  /** Simulator ids in preference order, from resolveSimulatorRoster. */
  readonly simulators: readonly string[];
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
    const model = selectSimulator(
      input.simulators,
      draft.writerModel,
      input.transport.available
    );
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
