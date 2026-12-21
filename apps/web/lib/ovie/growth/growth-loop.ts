import type { ApprovalDecision } from '@/lib/approvals/contract';
import type {
  ApprovalProducer,
  ProducedApproval,
} from '@/lib/approvals/queue-types';
import {
  cappedGrowthIdeas,
  GROWTH_UNAVAILABLE_ISSUE,
  type GrowthIdea,
  type GrowthIdeaIssue,
  type GrowthIssueDraft,
  growthBuildIssue,
  growthEvalCase,
  growthIdeaApproval,
  growthIdeaRevision,
  growthIdeationIssue,
  openGrowthIdeas,
  toGrowthIdea,
} from './growth-ideas';

/** The Linear reads and idempotent writes the growth loop needs. */
export interface GrowthLinear {
  /** Every open `growth-idea` issue (uncapped). */
  listOpenIdeas(): Promise<readonly GrowthIdeaIssue[]>;
  getIdea(id: string): Promise<GrowthIdeaIssue | null>;
  /** The most recently answered idea, for refill recovery. */
  latestAnsweredIdea(): Promise<GrowthIdeaIssue | null>;
  /** Create once under `draft.id`, delegated to Capy; a retry creates nothing. */
  ensureIssue(draft: GrowthIssueDraft): Promise<'created' | 'existed'>;
  /** Post once under a deterministic comment id. */
  ensureComment(input: {
    readonly id: string;
    readonly issueId: string;
    readonly body: string;
  }): Promise<void>;
  closeIdea(id: string, state: 'accepted' | 'declined'): Promise<void>;
}

/**
 * Opens the ideation issue for `batch` only when no growth idea is open, so
 * the queue refills to 3 after the last answer and never while ideas wait.
 */
export async function ensureGrowthIdeation(
  linear: GrowthLinear,
  batch: string
): Promise<'created' | 'existed' | 'not_drained'> {
  const open = openGrowthIdeas(await linear.listOpenIdeas());
  if (open.length > 0) return 'not_drained';
  return linear.ensureIssue(growthIdeationIssue(batch));
}

export type GrowthDecisionOutcome =
  | { readonly outcome: 'recorded'; readonly duplicate: boolean }
  | { readonly outcome: 'conflict' | 'closed' | 'unsupported' };

const STATE_FOR: Record<ApprovalDecision, 'accepted' | 'declined'> = {
  approve: 'accepted',
  reject: 'declined',
};

/**
 * Applies the founder's answer on a growth idea in Linear. Every write is
 * idempotent (deterministic ids, a state set), so a replay of the same answer
 * repeats nothing and still finishes any step a failed attempt left undone.
 * Only an accept opens a build issue.
 */
export async function decideGrowthIdea(
  linear: GrowthLinear,
  input: {
    readonly id: string;
    readonly revision: string;
    readonly decision: ApprovalDecision;
    readonly note: string | null;
  }
): Promise<GrowthDecisionOutcome> {
  const issue = await linear.getIdea(input.id);
  if (!issue) return { outcome: 'closed' };
  const idea = toGrowthIdea(issue);
  if (!idea) return { outcome: 'unsupported' };
  if (growthIdeaRevision(idea) !== input.revision) {
    return { outcome: 'conflict' };
  }
  const state = STATE_FOR[input.decision];
  if (issue.state !== 'open' && issue.state !== state) {
    return { outcome: 'conflict' };
  }
  await applyGrowthDecision(linear, idea, state, input.note);
  return { outcome: 'recorded', duplicate: issue.state === state };
}

async function applyGrowthDecision(
  linear: GrowthLinear,
  idea: GrowthIdea,
  state: 'accepted' | 'declined',
  note: string | null
): Promise<void> {
  if (state === 'accepted') {
    await linear.ensureIssue(growthBuildIssue(idea));
  } else {
    const evalCase = growthEvalCase(idea, note);
    await linear.ensureComment({ ...evalCase, issueId: idea.issue.id });
  }
  if (idea.issue.state === 'open') await linear.closeIdea(idea.issue.id, state);
  await ensureGrowthIdeation(linear, idea.spec.batch);
}

/**
 * The `growth` producer: at most 3 open ideas. When none is open it makes
 * sure the answered batch has its one ideation issue, which recovers a
 * decision that closed the last idea but failed before opening it.
 */
export function createGrowthProducer(
  linear: () => GrowthLinear
): ApprovalProducer {
  return {
    source: 'growth',
    workspace: 'ov',
    unavailableIssue: GROWTH_UNAVAILABLE_ISSUE,
    async produce(): Promise<readonly ProducedApproval[]> {
      const client = linear();
      const issues = await client.listOpenIdeas();
      const ideas = cappedGrowthIdeas(issues);
      if (ideas.length === 0) {
        const latest = await client.latestAnsweredIdea();
        const answered = latest ? toGrowthIdea(latest) : null;
        if (answered) await ensureGrowthIdeation(client, answered.spec.batch);
      }
      return ideas.map(growthIdeaApproval);
    },
  };
}
