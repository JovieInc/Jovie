import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { ProducedApproval } from '@/lib/approvals/queue-types';

/**
 * Growth ideas in the Ovie founder queue (JOV-17772).
 *
 * An idea is an open JOV Linear issue labelled `growth-idea` whose description
 * carries one `growth-idea` JSON block. At most `GROWTH_IDEA_CAP` open ideas
 * reach the queue, oldest first. Nothing is built from an idea until the
 * founder accepts it: accept opens one build issue for that channel, decline
 * records the reason as an ideator eval case. When no idea is left open, one
 * ideation issue is opened for the answered batch, under a deterministic
 * Linear id, so duplicate events and retries open it once. There is no timer:
 * every write follows a decision or a queue refill.
 *
 * Pure module: shared by the producer, the decider and the evals.
 */

export const GROWTH_IDEA_LABEL = 'growth-idea';
export const GROWTH_IDEA_ITEM_TYPE = 'ov.growth.idea';
/** Most growth ideas that wait on the founder at once. */
export const GROWTH_IDEA_CAP = 3;
export const GROWTH_IDEATOR_VERSION = 'growth-ideator/v1';
export const GROWTH_SEED_BATCH = 'seed-2026-12-21';
export const GROWTH_EVAL_CASE_MARKER = 'jovie-growth-eval-case';

/** JOV team, the growth owner issue and the Capy agent user in Linear. */
export const GROWTH_LINEAR = {
  teamId: 'bdc09edc-f91c-4a06-b308-74b4fcf093f8',
  ownerIssueId: '2d948eaf-360e-485e-97b8-26db46a8a5b0',
  ownerIdentifier: 'JOV-17772',
  scoreboardIdentifier: 'JOV-17766',
  capyAgentId: 'd8cbf2f3-6b61-4956-be72-744ba96d8e76',
} as const;

export const GROWTH_UNAVAILABLE_ISSUE =
  'Growth ideas could not be loaded. Retry to check this source.';

const text = z.string().trim().min(1).max(500);

/** The `growth-idea` block. Ideas cost $0 beyond existing subscriptions. */
export const growthIdeaSpecSchema = z.object({
  summary: text,
  channel: text,
  scoreboardRow: text,
  stat: text,
  gate: text,
  endEvent: text,
  costUsd: z.literal(0),
  costNote: text,
  outbound: z.boolean(),
  batch: z.string().trim().min(1).max(100),
  ideator: z.string().trim().min(1).max(100),
});
export type GrowthIdeaSpec = z.infer<typeof growthIdeaSpecSchema>;

export type GrowthIdeaState = 'open' | 'accepted' | 'declined';

export interface GrowthIdeaIssue {
  readonly id: string;
  readonly identifier: string;
  readonly title: string;
  readonly url: string;
  readonly description: string | null;
  readonly createdAt: string;
  readonly state: GrowthIdeaState;
}

export interface GrowthIdea {
  readonly issue: GrowthIdeaIssue;
  readonly spec: GrowthIdeaSpec;
}

const BLOCK = /```growth-idea\s*\n([\s\S]*?)\n```/u;

/** The idea's spec, or null when the issue has no valid `growth-idea` block. */
export function parseGrowthIdeaSpec(
  description: string | null
): GrowthIdeaSpec | null {
  const match = description?.match(BLOCK);
  if (!match?.[1]) return null;
  try {
    const parsed = growthIdeaSpecSchema.safeParse(JSON.parse(match[1]));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function growthIdeaSpecBlock(spec: GrowthIdeaSpec): string {
  return ['```growth-idea', JSON.stringify(spec, null, 2), '```'].join('\n');
}

export function toGrowthIdea(issue: GrowthIdeaIssue): GrowthIdea | null {
  const spec = parseGrowthIdeaSpec(issue.description);
  return spec ? { issue, spec } : null;
}

/** Open, valid ideas in queue order: oldest first, then identifier. */
export function openGrowthIdeas(
  issues: readonly GrowthIdeaIssue[]
): readonly GrowthIdea[] {
  return issues
    .filter(issue => issue.state === 'open')
    .flatMap(issue => toGrowthIdea(issue) ?? [])
    .sort(
      (a, b) =>
        Date.parse(a.issue.createdAt) - Date.parse(b.issue.createdAt) ||
        a.issue.identifier.localeCompare(b.issue.identifier)
    );
}

/** The ideas the queue holds: never more than `GROWTH_IDEA_CAP`. */
export function cappedGrowthIdeas(
  issues: readonly GrowthIdeaIssue[]
): readonly GrowthIdea[] {
  return openGrowthIdeas(issues).slice(0, GROWTH_IDEA_CAP);
}

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** A UUID derived from `value`: Linear's create id, so a retry creates nothing. */
export function growthUuid(value: string): string {
  const h = digest(value);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export function growthIdeaRevision(idea: GrowthIdea): string {
  return digest(
    JSON.stringify([idea.issue.identifier, idea.issue.title, idea.spec])
  ).slice(0, 32);
}

export function growthIdeaApproval(idea: GrowthIdea): ProducedApproval {
  const { issue, spec } = idea;
  return {
    sourceRef: issue.id,
    revision: growthIdeaRevision(idea),
    itemType: GROWTH_IDEA_ITEM_TYPE,
    title: issue.title,
    recommendation:
      'Accept to build it as an always-on channel. Decline with a reason to teach the ideator.',
    facts: [
      spec.summary,
      `Channel: ${spec.channel}`,
      `Moves: ${spec.scoreboardRow}`,
      `Stat gate: ${spec.stat}, ${spec.gate}`,
      `End event: ${spec.endEvent}`,
      `Cost: $0 (${spec.costNote})`,
      issue.identifier,
      issue.url,
    ],
    risk: 'low',
    screenshotUrl: null,
    decisionDefault: null,
    rank: 2,
    createdAt: issue.createdAt,
    payload: { identifier: issue.identifier, url: issue.url, spec },
  };
}

/** One Linear issue Capy is delegated, created under a deterministic id. */
export interface GrowthIssueDraft {
  readonly id: string;
  readonly title: string;
  readonly description: string;
}

export function growthBuildIssue(idea: GrowthIdea): GrowthIssueDraft {
  const { issue, spec } = idea;
  return {
    id: growthUuid(`growth-build:${issue.id}`),
    title: `Growth channel: ${spec.channel}`,
    description: [
      `Tim accepted growth idea ${issue.identifier} (${issue.url}). Build this channel, ship it, and keep it on. Owner: ${GROWTH_LINEAR.ownerIdentifier}.`,
      '',
      `**Idea:** ${spec.summary}`,
      '',
      `- **Primary stat:** ${spec.stat}`,
      `- **Stat gate:** ${spec.gate}`,
      `- **End event:** ${spec.endEvent}`,
      `- **Scoreboard row:** ${spec.scoreboardRow}. Write the channel's numbers to the sprint scoreboard (${GROWTH_LINEAR.scoreboardIdentifier}).`,
      `- **Cost:** $0 beyond existing subscriptions (${spec.costNote}). No ads before the first paid customer.`,
      '',
      '## Rules',
      '',
      '- The channel runs always-on once shipped. Put an eval behind it: failures become eval cases, and a change is kept only if it beats the baseline.',
      '- Kill rule: kill the channel only if it misses its stat gate by its end event. No bake-offs against other channels.',
      spec.outbound
        ? '- Outbound stays behind Tim: anything public or sent to a person is a draft in the Ovie inbox until he approves it.'
        : '- Nothing in this channel is sent to a person or published without a draft in the Ovie inbox first.',
    ].join('\n'),
  };
}

export function growthIdeationIssue(batch: string): GrowthIssueDraft {
  return {
    id: growthUuid(`growth-ideation:${batch}`),
    title: `Growth ideation: 3 new ideas after batch ${batch}`,
    description: [
      `Every growth idea of batch \`${batch}\` is answered, so the queue needs 3 new ideas. Owner: ${GROWTH_LINEAR.ownerIdentifier}.`,
      '',
      '## Do',
      '',
      `1. Read the eval cases: comments marked \`${GROWTH_EVAL_CASE_MARKER}\` on canceled \`${GROWTH_IDEA_LABEL}\` issues are Tim's decline reasons. Read the live channels (\`Growth channel:\` issues under ${GROWTH_LINEAR.ownerIdentifier}) so no idea repeats one.`,
      `2. Create exactly 3 JOV issues labelled \`${GROWTH_IDEA_LABEL}\`. The title is the idea. The description ends with one \`growth-idea\` JSON block with \`summary\`, \`channel\`, \`scoreboardRow\`, \`stat\`, \`gate\`, \`endEvent\`, \`costUsd\` (0), \`costNote\`, \`outbound\`, \`batch\` (this issue's identifier) and \`ideator\` (\`${GROWTH_IDEATOR_VERSION}\`).`,
      '3. Close this issue. Build nothing: an idea is built only after Tim accepts it in the Ovie inbox.',
      '',
      '## Rules',
      '',
      '- Each idea costs $0 beyond existing subscriptions. No ads before the first paid customer.',
      '- Each idea names a primary stat, a stat gate and an end event (a date or an event) by which the gate is judged.',
      '- Anything public or sent to a person stays a draft in the Ovie inbox until Tim approves it.',
    ].join('\n'),
  };
}

/** The decline reason as an ideator eval case, posted once on the idea. */
export function growthEvalCase(
  idea: GrowthIdea,
  note: string | null
): { readonly id: string; readonly body: string } {
  const evalCase = {
    idea: idea.issue.identifier,
    channel: idea.spec.channel,
    batch: idea.spec.batch,
    ideator: idea.spec.ideator,
    reason: note ?? 'No reason given.',
  };
  return {
    id: growthUuid(`growth-eval-case:${idea.issue.id}`),
    body: [
      `Declined. Reason: ${evalCase.reason}`,
      '',
      '```json',
      JSON.stringify(evalCase, null, 2),
      '```',
      '',
      GROWTH_EVAL_CASE_MARKER,
    ].join('\n'),
  };
}

/** One accepted idea's channel, judged at its end event. */
export interface GrowthChannelOutcome {
  readonly ideator: string;
  readonly passedGate: boolean;
}

/**
 * Ideator quality: the share of an ideator version's accepted ideas whose
 * channel passed its gate. Null until the version has a judged channel.
 */
export function growthIdeatorPassRate(
  outcomes: readonly GrowthChannelOutcome[],
  ideator: string
): number | null {
  const judged = outcomes.filter(outcome => outcome.ideator === ideator);
  if (judged.length === 0) return null;
  return judged.filter(outcome => outcome.passedGate).length / judged.length;
}

/** A new ideator version is kept only if its pass rate beats the previous one. */
export function growthIdeatorBeatsBaseline(
  outcomes: readonly GrowthChannelOutcome[],
  candidate: string,
  baseline: string
): boolean {
  const next = growthIdeatorPassRate(outcomes, candidate);
  const previous = growthIdeatorPassRate(outcomes, baseline);
  if (next === null) return false;
  return previous === null || next > previous;
}
