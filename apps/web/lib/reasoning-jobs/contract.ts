export const REASONING_JOB_SCHEMA = 'summer.reasoning-job/v1';
export const REASONING_RESULT_SCHEMA = 'summer.reasoning-result/v1';
export const REASONING_RESULT_MARKER = '<!-- summer-reasoning-result:v1 -->';
export const REASONING_JOB_LABEL = 'reasoning-job';
export const HIGH_CONFIDENCE_FLOOR = 0.6;
export const JOV_TEAM_ID = 'bdc09edc-f91c-4a06-b308-74b4fcf093f8';
export const QUEUED_STATE_TYPE = 'unstarted';
export const OPEN_STATE_TYPES: ReadonlySet<string> = new Set([
  QUEUED_STATE_TYPE,
  'started',
]);

const DECISION_TYPES = new Set([
  'ranking',
  'prioritization',
  'strategy',
  'revenue-plan',
  'capability-gap',
  'bottleneck',
  'research',
]);
const JSON_BLOCK = /```json\s*(\{[\s\S]*?\})\s*```/g;
const ISSUE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type HostActivityKind =
  | 'gather'
  | 'propose'
  | 'review'
  | 'research'
  | 'record';

export interface ReasoningJob {
  readonly issueId: string;
  readonly identifier: string;
  readonly question: string;
  readonly decisionType: string;
  readonly contextRefs: readonly string[];
  readonly deadline: string | null;
  readonly topN: number | null;
  readonly escalation: Record<string, unknown> | null;
}

export interface RankingItem {
  readonly id?: unknown;
  readonly option?: unknown;
  readonly rationale?: unknown;
}

export interface Proposal {
  readonly summary?: string;
  readonly ranking?: readonly RankingItem[];
  readonly confidence?: unknown;
  readonly assumptions?: readonly string[];
  readonly precedentDisposition?: string;
  readonly materialDifference?: string;
  readonly newLearningNeeded?: readonly string[];
}

export interface Review {
  readonly verdict?: 'agree' | 'revise' | 'reject';
  readonly counterRanking?: readonly unknown[];
  readonly missingOptions?: readonly string[];
  readonly wrongAssumptions?: readonly string[];
  readonly attacks?: readonly string[];
}

export interface Verdict {
  readonly confidence: 'high' | 'low' | 'failed';
  readonly agreement: number;
  readonly reasons: readonly string[];
}

export interface ModelOutcome<T> {
  readonly model: string | null;
  readonly output: T | null;
  readonly error?: string | null;
}

export interface GatherOutcome {
  readonly context: string;
  readonly priorArt: Record<string, unknown> & {
    readonly status?: string;
    readonly precedents?: readonly Record<string, unknown>[];
  };
}

export function reasoningJobToken(issueId: string): string {
  return `reasoning:${issueId}`;
}

export function hostActivityToken(
  issueId: string,
  kind: HostActivityKind,
  runId: string,
  attempt: number
): string {
  return `reasoning:${issueId}:${runId}:${kind}:${attempt}`;
}

export function isHostActivityToken(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^reasoning:[0-9a-f-]{36}:[A-Za-z0-9_-]{1,128}:(gather|propose|review|research|record):[1-9]$/i.test(
      value
    )
  );
}

export function isLinearIssueId(value: unknown): value is string {
  return typeof value === 'string' && ISSUE_ID.test(value);
}

/** A signed Linear Issue event for a queued JOV reasoning job; returns its
 * issue id. The workflow rereads the issue, so the payload only names it. */
export function isReasoningJobWebhook(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const { type, action, data } = payload as {
    type?: unknown;
    action?: unknown;
    data?: {
      id?: unknown;
      identifier?: unknown;
      teamId?: unknown;
      team?: { key?: unknown };
      state?: { type?: unknown };
      labels?: Array<{ name?: unknown }>;
    };
  };
  if (type !== 'Issue' || (action !== 'create' && action !== 'update')) {
    return null;
  }
  const queued =
    isLinearIssueId(data?.id) &&
    /^JOV-\d+$/.test(String(data?.identifier ?? '')) &&
    (data?.teamId === JOV_TEAM_ID || data?.team?.key === 'JOV') &&
    data?.state?.type === QUEUED_STATE_TYPE &&
    data.labels?.some(label => label.name === REASONING_JOB_LABEL) === true;
  return queued ? (data?.id as string) : null;
}

export function findReasoningJobBlock(
  description: string | null | undefined
): Record<string, unknown> | null {
  for (const match of (description ?? '').matchAll(JSON_BLOCK)) {
    try {
      const candidate: unknown = JSON.parse(match[1] ?? '');
      if (
        candidate &&
        typeof candidate === 'object' &&
        !Array.isArray(candidate) &&
        Reflect.get(candidate, 'schema') === REASONING_JOB_SCHEMA
      ) {
        return candidate as Record<string, unknown>;
      }
    } catch {}
  }
  return null;
}

export function parseReasoningJob(issue: {
  readonly id: string;
  readonly identifier: string;
  readonly title: string;
  readonly description?: string | null;
}): ReasoningJob | null {
  const block = findReasoningJobBlock(issue.description);
  if (!block) return null;
  const decisionType =
    typeof block.decisionType === 'string' &&
    DECISION_TYPES.has(block.decisionType)
      ? block.decisionType
      : 'ranking';
  const refs = Array.isArray(block.contextRefs) ? block.contextRefs : [];
  const topN = block.topN;
  const escalation = block.escalation;
  return {
    issueId: issue.id,
    identifier: issue.identifier,
    question: String(block.question ?? issue.title)
      .trim()
      .slice(0, 4000),
    decisionType,
    contextRefs: refs
      .map(ref => String(ref).trim())
      .filter(Boolean)
      .slice(0, 25),
    deadline: typeof block.deadline === 'string' ? block.deadline : null,
    topN:
      typeof topN === 'number' &&
      Number.isInteger(topN) &&
      topN >= 1 &&
      topN <= 10
        ? topN
        : null,
    escalation:
      escalation &&
      typeof escalation === 'object' &&
      !Array.isArray(escalation) &&
      Reflect.get(escalation, 'schema') === 'summer.judgment-escalation/v1' &&
      Reflect.get(escalation, 'model') === 'claude-opus-5-5'
        ? (escalation as Record<string, unknown>)
        : null,
  };
}

export function isExpired(job: ReasoningJob, nowMs: number): boolean {
  if (!job.deadline) return false;
  const at = Date.parse(job.deadline);
  return Number.isFinite(at) && nowMs > at;
}

export function topIds(ranking: readonly unknown[], n = 3): string[] {
  return ranking.slice(0, n).map(item => {
    const raw =
      item && typeof item === 'object' ? Reflect.get(item, 'id') : item;
    const text = String(raw ?? '').trim();
    const issue = /\b((?:JOV|LYB)-\d+)\b/i.exec(text);
    return issue?.[1] ? issue[1].toUpperCase() : text.toLowerCase();
  });
}

export function reconcile(
  proposal: Proposal | null,
  review: Review | null,
  floor = HIGH_CONFIDENCE_FLOOR
): Verdict {
  if (!proposal) {
    return {
      confidence: 'failed',
      agreement: 0,
      reasons: ['proposer produced no decision'],
    };
  }
  if (!review) {
    return {
      confidence: 'low',
      agreement: 0,
      reasons: ['adversarial review unavailable'],
    };
  }
  const mine = topIds(proposal.ranking ?? []);
  const theirs = topIds(review.counterRanking ?? []);
  const shared = new Set(mine.filter(id => theirs.includes(id)));
  const agreement = Number((shared.size / Math.max(1, mine.length)).toFixed(2));
  const reasons: string[] = [];
  if (review.verdict === 'reject')
    reasons.push('reviewer rejected the #1 option');
  if (mine.length === 0 || theirs.length === 0 || mine[0] !== theirs[0]) {
    reasons.push(
      `top pick differs (${mine[0] ?? 'none'} vs ${theirs[0] ?? 'none'})`
    );
  }
  if (agreement < 0.66) reasons.push(`top-3 overlap ${agreement}`);
  const own = Number(proposal.confidence);
  const ownConfidence = Number.isFinite(own) ? own : 0;
  if (ownConfidence < floor) {
    reasons.push(`proposer confidence ${ownConfidence} below ${floor}`);
  }
  return {
    confidence: reasons.length > 0 ? 'low' : 'high',
    agreement,
    reasons:
      reasons.length > 0 ? reasons : ['reviewer kept the #1 and the top three'],
  };
}

export interface ResultInput {
  readonly job: ReasoningJob;
  readonly verdict: Verdict;
  readonly proposal: ModelOutcome<Proposal> | null;
  readonly review: ModelOutcome<Review> | null;
  readonly research: ModelOutcome<string> | null;
  readonly priorArt: GatherOutcome['priorArt'] | null;
  readonly gbrainSlug: string | null;
  readonly runId: string;
  readonly completedAt: string;
}

export function buildResultRecord(input: ResultInput): Record<string, unknown> {
  const proposal = input.proposal?.output ?? null;
  const review = input.review?.output ?? null;
  const research = input.research?.output ?? null;
  const priorArt = input.priorArt ?? {
    schema: 'summer.business-prior-art/v1',
    status: 'not-applicable',
    precedents: [],
  };
  const precedents = Array.isArray(priorArt.precedents)
    ? priorArt.precedents
    : [];
  const internal = [
    ...input.job.contextRefs.filter(ref => !ref.startsWith('http')),
    ...precedents
      .filter(p => p.sourceKind === 'internal')
      .map(p => `gbrain:${String(p.slug)}`),
  ];
  return {
    schema: REASONING_RESULT_SCHEMA,
    job: input.job.identifier,
    decisionType: input.job.decisionType,
    confidence: input.verdict.confidence,
    agreement: input.verdict.agreement,
    reasons: input.verdict.reasons,
    summary: (proposal?.summary ?? (research ?? '').slice(0, 600)).slice(
      0,
      1200
    ),
    ranking: (proposal?.ranking ?? []).map(item => ({
      id: item.id,
      option: item.option,
    })),
    missingOptions: (review?.missingOptions ?? []).slice(0, 8),
    proposer: input.proposal?.model ?? input.research?.model ?? null,
    reviewer: input.review?.model ?? null,
    reviewVerdict: review?.verdict ?? null,
    priorArt,
    decisionEvidence: {
      sourcedPrecedent: precedents
        .filter(p => p.sourceKind === 'yc-prior-art')
        .map(
          p => (p.sourceUrl as string | undefined) ?? `gbrain:${String(p.slug)}`
        ),
      internalEvidence: [...new Set(internal)],
      inference: {
        precedentDisposition: proposal?.precedentDisposition ?? 'no-match',
        materialDifference: proposal?.materialDifference ?? 'not assessed',
      },
      newLearning:
        proposal?.newLearningNeeded ?? (research ? ['research memo'] : []),
    },
    gbrainSlug: input.gbrainSlug,
    completedAt: input.completedAt,
    runtime: { kind: 'vercel-workflow', runId: input.runId },
    ...(input.job.escalation ? { escalation: input.job.escalation } : {}),
  };
}

export function renderResultComment(
  record: Record<string, unknown>,
  proposal: Proposal | null,
  review: Review | null,
  research: string | null
): string {
  const reasons = (record.reasons as string[]).join(', ');
  const lines = [
    `Reasoning result: **${String(record.confidence)} confidence** (agreement ${String(record.agreement)}; ${reasons})`,
    '',
  ];
  if (research)
    lines.push('**Research memo**', '', research.slice(0, 12000), '');
  if (proposal) {
    lines.push(
      `**Decision (${String(record.proposer)})**: ${proposal.summary ?? ''}`,
      ''
    );
    (proposal.ranking ?? []).forEach((item, index) => {
      lines.push(
        `${index + 1}. \`${String(item.id)}\` ${String(item.option)}: ${String(item.rationale ?? '')}`
      );
    });
    if (proposal.assumptions?.length) {
      lines.push(
        '',
        `Assumptions: ${proposal.assumptions.slice(0, 6).join('; ')}`
      );
    }
  }
  if (review) {
    lines.push(
      '',
      `**Adversarial review (${String(record.reviewer)})**: verdict \`${String(review.verdict)}\`, counter-ranking ${(review.counterRanking ?? []).slice(0, 6).map(String).join(', ')}`
    );
    for (const [title, entries] of [
      ['Attacks', review.attacks],
      ['Missing options', review.missingOptions],
      ['Wrong assumptions', review.wrongAssumptions],
    ] as const) {
      if (entries?.length) {
        lines.push(
          `${title}:`,
          ...entries.slice(0, 6).map(entry => `- ${entry}`)
        );
      }
    }
  }
  if (record.gbrainSlug)
    lines.push('', `GBrain: \`${String(record.gbrainSlug)}\``);
  lines.push(
    '',
    REASONING_RESULT_MARKER,
    '```json',
    JSON.stringify(record, null, 1),
    '```'
  );
  return lines.join('\n');
}
