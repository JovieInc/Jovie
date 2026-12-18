import {
  buildResultRecord,
  type GatherOutcome,
  type HostActivityKind,
  hostActivityToken,
  isExpired,
  type ModelOutcome,
  OPEN_STATE_TYPES,
  type Proposal,
  parseReasoningJob,
  REASONING_JOB_LABEL,
  type ReasoningJob,
  type Review,
  reconcile,
  renderResultComment,
  type Verdict,
} from '@jovie/agent-transport-contracts/reasoning-job';
import {
  createHook,
  getStepMetadata,
  getWorkflowMetadata,
  type Serializable,
  sleep,
} from 'workflow';

export interface ReasoningJobWorkflowInput {
  readonly issueId: string;
}

export interface HostActivityResult {
  readonly ok: boolean;
  readonly model?: string | null;
  readonly output?: unknown;
  readonly error?: string | null;
}

export type ReasoningJobWorkflowResult =
  | { readonly status: 'skipped'; readonly reason: string }
  | {
      readonly status: 'published';
      readonly identifier: string;
      readonly confidence: Verdict['confidence'];
      readonly state: 'Done' | 'Canceled';
    };

const MINUTE_MS = 60_000;

export const HOST_ACTIVITY_TIMEOUT_MS: Record<HostActivityKind, number> = {
  gather: 15 * MINUTE_MS,
  propose: 30 * MINUTE_MS,
  review: 20 * MINUTE_MS,
  research: 40 * MINUTE_MS,
  record: 10 * MINUTE_MS,
};
export const HOST_ACTIVITY_ATTEMPTS = 2;

type LoadedJob =
  | { readonly kind: 'skip'; readonly reason: string }
  | {
      readonly kind: 'job';
      readonly job: ReasoningJob;
      readonly teamId: string;
      readonly expired: boolean;
    };

export async function loadReasoningJob(issueId: string): Promise<LoadedJob> {
  'use step';
  const { readReasoningIssue } = await import(
    '@/lib/reasoning-jobs/linear.server'
  );
  const issue = await readReasoningIssue(issueId);
  if (!issue?.teamId) return { kind: 'skip', reason: 'issue not found' };
  if (!issue.labels.includes(REASONING_JOB_LABEL)) {
    return { kind: 'skip', reason: 'issue is not labeled reasoning-job' };
  }
  if (!OPEN_STATE_TYPES.has(issue.stateType ?? '')) {
    return {
      kind: 'skip',
      reason: `issue is ${issue.stateType ?? 'stateless'}`,
    };
  }
  const job = parseReasoningJob(issue);
  if (!job) return { kind: 'skip', reason: 'no summer.reasoning-job/v1 block' };
  return {
    kind: 'job',
    job,
    teamId: issue.teamId,
    expired: isExpired(job, Date.now()),
  };
}

export async function claimReasoningJob(
  job: ReasoningJob,
  teamId: string,
  runId: string
): Promise<void> {
  'use step';
  const { commentOnce, moveIssueToState } = await import(
    '@/lib/reasoning-jobs/linear.server'
  );
  const { stepId } = getStepMetadata();
  await moveIssueToState(job.issueId, teamId, 'In Progress');
  await commentOnce(
    job.issueId,
    `Reasoning workflow run \`${runId}\` owns this job. Linear shows its progress; the workflow holds the state.`,
    `${stepId}:claim`
  );
}

export async function requestHostActivity(
  runId: string,
  job: ReasoningJob,
  kind: HostActivityKind,
  token: string
): Promise<void> {
  'use step';
  const { dispatchHostActivity } = await import(
    '@/lib/reasoning-jobs/host-activity.server'
  );
  const { stepId } = getStepMetadata();
  await dispatchHostActivity({
    runId,
    issueId: job.issueId,
    identifier: job.identifier,
    kind,
    token,
    idempotencyKey: `${stepId}:dispatch`,
  });
}

export async function publishReasoningResult(
  job: ReasoningJob,
  runId: string,
  verdict: Verdict,
  outcomes: {
    readonly proposal: ModelOutcome<Proposal> | null;
    readonly review: ModelOutcome<Review> | null;
    readonly research: ModelOutcome<string> | null;
    readonly priorArt: GatherOutcome['priorArt'] | null;
    readonly gbrainSlug: string | null;
  }
): Promise<void> {
  'use step';
  const { commentOnce } = await import('@/lib/reasoning-jobs/linear.server');
  const { stepId } = getStepMetadata();
  const record = buildResultRecord({
    job,
    verdict,
    ...outcomes,
    runId,
    completedAt: new Date().toISOString(),
  });
  await commentOnce(
    job.issueId,
    renderResultComment(
      record,
      outcomes.proposal?.output ?? null,
      outcomes.review?.output ?? null,
      outcomes.research?.output ?? null
    ),
    `${stepId}:result`
  );
}

export async function notifySummer(
  job: ReasoningJob,
  teamId: string,
  state: 'Done' | 'Canceled'
): Promise<void> {
  'use step';
  const { moveIssueToState } = await import(
    '@/lib/reasoning-jobs/linear.server'
  );
  await moveIssueToState(job.issueId, teamId, state);
}

export function toModelOutcome<T>(
  result: HostActivityResult | null,
  isOutput: (value: unknown) => value is T
): ModelOutcome<T> {
  if (!result)
    return { model: null, output: null, error: 'host activity timed out' };
  if (!result.ok || !isOutput(result.output)) {
    return {
      model: result.model ?? null,
      output: null,
      error: result.error ?? 'host activity returned no usable output',
    };
  }
  return { model: result.model ?? null, output: result.output };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isProposal(value: unknown): value is Proposal {
  return isRecord(value) && Array.isArray(value.ranking);
}

export function isReview(value: unknown): value is Review {
  return isRecord(value) && Array.isArray(value.counterRanking);
}

export function isGather(value: unknown): value is GatherOutcome {
  return (
    isRecord(value) &&
    typeof value.context === 'string' &&
    isRecord(value.priorArt)
  );
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isRecordReceipt(value: unknown): value is { gbrainSlug: string } {
  return isRecord(value) && typeof value.gbrainSlug === 'string';
}

async function awaitHostActivity(
  runId: string,
  job: ReasoningJob,
  kind: HostActivityKind,
  input: Record<string, unknown>
): Promise<HostActivityResult | null> {
  let last: HostActivityResult | null = null;
  for (let attempt = 1; attempt <= HOST_ACTIVITY_ATTEMPTS; attempt++) {
    const token = hostActivityToken(job.issueId, kind, runId, attempt);
    const hook = createHook<HostActivityResult>({
      token,
      metadata: JSON.parse(
        JSON.stringify({ kind, attempt, job, input })
      ) as Serializable,
    });
    try {
      if (await hook.getConflict()) {
        return {
          ok: false,
          error: `host activity token ${token} is held by another run`,
        };
      }
      await requestHostActivity(runId, job, kind, token);
      last = await Promise.race([
        hook,
        sleep(HOST_ACTIVITY_TIMEOUT_MS[kind]).then(() => null),
      ]);
    } finally {
      hook.dispose();
    }
    if (last?.ok) return last;
  }
  return last;
}

export async function reasoningJobWorkflow(
  input: ReasoningJobWorkflowInput
): Promise<ReasoningJobWorkflowResult> {
  'use workflow';
  const { workflowRunId: runId } = getWorkflowMetadata();
  const loaded = await loadReasoningJob(input.issueId);
  if (loaded.kind === 'skip')
    return { status: 'skipped', reason: loaded.reason };
  const { job, teamId } = loaded;
  const empty = {
    proposal: null,
    review: null,
    research: null,
    priorArt: null,
    gbrainSlug: null,
  };

  const finish = async (
    verdict: Verdict,
    outcomes: Parameters<typeof publishReasoningResult>[3]
  ): Promise<ReasoningJobWorkflowResult> => {
    const state = verdict.confidence === 'failed' ? 'Canceled' : 'Done';
    await publishReasoningResult(job, runId, verdict, outcomes);
    await notifySummer(job, teamId, state);
    return {
      status: 'published',
      identifier: job.identifier,
      confidence: verdict.confidence,
      state,
    };
  };

  if (loaded.expired) {
    return finish(
      { confidence: 'failed', agreement: 0, reasons: ['deadline passed'] },
      empty
    );
  }
  await claimReasoningJob(job, teamId, runId);

  const gathered = toModelOutcome(
    await awaitHostActivity(runId, job, 'gather', {}),
    isGather
  );
  const priorArt = gathered.output?.priorArt ?? null;
  if (!gathered.output || priorArt?.status === 'retrieval-failed') {
    return finish(
      {
        confidence: 'failed',
        agreement: 0,
        reasons: [
          `context gather failed: ${gathered.error ?? 'business prior-art retrieval failed'}`,
        ],
      },
      { ...empty, priorArt }
    );
  }
  const context = gathered.output.context;

  let proposal: ModelOutcome<Proposal> | null = null;
  let review: ModelOutcome<Review> | null = null;
  let research: ModelOutcome<string> | null = null;
  let verdict: Verdict;
  if (job.decisionType === 'research') {
    research = toModelOutcome(
      await awaitHostActivity(runId, job, 'research', { context }),
      isText
    );
    verdict = research.output
      ? {
          confidence: 'low',
          agreement: 0,
          reasons: ['research memo; no adversarial review'],
        }
      : {
          confidence: 'failed',
          agreement: 0,
          reasons: [`research failed: ${research.error}`],
        };
  } else {
    proposal = toModelOutcome(
      await awaitHostActivity(runId, job, 'propose', { context }),
      isProposal
    );
    if (proposal.output) {
      review = toModelOutcome(
        await awaitHostActivity(runId, job, 'review', {
          context,
          proposal: proposal.output,
        }),
        isReview
      );
    }
    verdict = reconcile(proposal.output, review?.output ?? null);
  }

  let gbrainSlug: string | null = null;
  if (verdict.confidence !== 'failed') {
    const recorded = toModelOutcome(
      await awaitHostActivity(runId, job, 'record', {
        verdict,
        proposal: proposal?.output ?? null,
        review: review?.output ?? null,
        research: research?.output ?? null,
      }),
      isRecordReceipt
    );
    gbrainSlug = recorded.output?.gbrainSlug ?? null;
  }
  return finish(verdict, { proposal, review, research, priorArt, gbrainSlug });
}
