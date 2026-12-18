import 'server-only';
import {
  isLinearIssueId,
  isReasoningJobWebhook,
  reasoningJobToken,
} from '@jovie/agent-transport-contracts/reasoning-job';
import { start } from 'workflow/api';
import { HookConflictError } from 'workflow/errors';
import { env } from '@/lib/env-server';
import { reasoningJobWorkflow } from '@/workflows/reasoning-job';

export type StartReasoningJobResult =
  | { readonly started: true; readonly runId: string }
  | {
      readonly started: false;
      readonly duplicate: true;
      readonly runId: string | null;
    }
  | {
      readonly started: false;
      readonly duplicate: false;
      readonly reason: string;
    };

export function isReasoningJobWorkflowEnabled(): boolean {
  return env.REASONING_JOB_WORKFLOW_ENABLED === 'true';
}

export async function startReasoningJobRun(
  issueId: string
): Promise<StartReasoningJobResult> {
  if (!isLinearIssueId(issueId)) {
    return { started: false, duplicate: false, reason: 'invalid issue id' };
  }
  try {
    const run = await start(reasoningJobWorkflow, [{ issueId }], {
      hook: {
        token: reasoningJobToken(issueId),
        metadata: { issueId },
      },
    });
    return { started: true, runId: run.runId };
  } catch (error) {
    if (!HookConflictError.is(error)) throw error;
    return {
      started: false,
      duplicate: true,
      runId: error.conflictingRunId ?? null,
    };
  }
}

export async function startReasoningJobFromWebhook(
  payload: unknown
): Promise<StartReasoningJobResult | undefined> {
  if (!isReasoningJobWorkflowEnabled()) return undefined;
  const issueId = isReasoningJobWebhook(payload);
  return issueId ? startReasoningJobRun(issueId) : undefined;
}
