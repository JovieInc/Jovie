import 'server-only';

// api-budget: linear-requests 120/hr - HUD tim-action inbox reads and founder responses
import { LinearGraphQLError } from '@jovie/api-client';

import { createWebLinearClient } from '@/lib/api-client/server';
import { env } from '@/lib/env-server';
import { LINEAR_ASK_BODY_MAX_LENGTH } from '@/lib/hud/linear-issue-body';
import { logger } from '@/lib/utils/logger';

// Label ID for tim-action-required (created 2026-05-08)
const TIM_ACTION_REQUIRED_LABEL_ID = '518b8d3f-30b4-46ad-85e7-b5cd2546a85f';

export interface TimActionIssue {
  id: string;
  identifier: string;
  title: string;
  url: string;
  priority: number; // 0=none, 1=urgent, 2=high, 3=medium, 4=low
  priorityLabel: string;
  createdAt: string; // ISO
  /** Issue description (markdown); may carry an `Options: A | B` line. */
  description?: string | null;
  /** Days since created (rounded down) */
  daysOld: number;
  stateType: string;
}

export type TimActionsObservation =
  | 'ok'
  | 'empty'
  | 'unavailable'
  | 'not_configured';

export interface TimActionsResponse {
  issues: TimActionIssue[];
  fetchedAt: string; // ISO
  /** True when LINEAR_API_KEY is present — not a successful observation. */
  available: boolean;
  observation: TimActionsObservation;
  errorMessage: string | null;
}

interface LinearIssueNode {
  id: string;
  identifier: string;
  title: string;
  url: string;
  priority: number;
  priorityLabel: string;
  createdAt: string;
  description?: string | null;
  state: {
    type: string;
  };
}

interface LinearGraphQLResponse {
  issues?: {
    nodes: LinearIssueNode[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  };
}

// Backlog counts: agents file tim-action-required asks (Pen drafts for
// approval, setup steps) into Backlog, and dropping them hid every one from
// Ovie's Inbox.
const ACTIVE_STATE_TYPES = new Set([
  'backlog',
  'triage',
  'unstarted',
  'started',
]);

function computeDaysOld(createdAt: string): number {
  const created = new Date(createdAt).getTime();
  const now = Date.now();
  return Math.floor((now - created) / (1000 * 60 * 60 * 24));
}

function hudLinearClient() {
  const apiKey = env.LINEAR_API_KEY;
  if (!apiKey) {
    throw new Error('LINEAR_API_KEY is not configured');
  }
  return createWebLinearClient({
    identity: apiKey,
    authorization: () => apiKey,
  });
}

function linearUnavailableMessage(error: unknown): string {
  if (error instanceof LinearGraphQLError) {
    const first = error.errors[0] as { message?: string } | undefined;
    return first?.message ?? error.message;
  }
  return error instanceof Error ? error.message : 'Linear request failed';
}

/**
 * Fetches all Linear issues labeled `tim-action-required` that are in an
 * open state (backlog, triage, unstarted, started). Sorted by urgency and age.
 *
 * Returns an empty list if LINEAR_API_KEY is not configured.
 */
export async function fetchTimActionIssues(): Promise<TimActionsResponse> {
  const apiKey = env.LINEAR_API_KEY;
  const fetchedAt = new Date().toISOString();

  if (!apiKey) {
    logger.warn('[hud/linear-actions] LINEAR_API_KEY not configured');
    return {
      issues: [],
      fetchedAt,
      available: false,
      observation: 'not_configured',
      errorMessage: 'LINEAR_API_KEY is not configured.',
    };
  }

  const query = `
    query TimActionIssues($labelId: ID!, $after: String) {
      issues(
        filter: {
          labels: { id: { eq: $labelId } }
          state: {
            type: { in: ["backlog", "triage", "unstarted", "started"] }
          }
        }
        first: 50
        after: $after
        orderBy: createdAt
      ) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          identifier
          title
          url
          priority
          priorityLabel
          createdAt
          description
          state {
            type
          }
        }
      }
    }
  `;

  try {
    const linear = hudLinearClient();
    const nodes = new Map<string, LinearIssueNode>();
    const cursors = new Set<string>();
    const signal = AbortSignal.timeout(10000);
    let after: string | null = null;
    for (;;) {
      const page: LinearGraphQLResponse = await linear.graphql(
        query,
        { labelId: TIM_ACTION_REQUIRED_LABEL_ID, after },
        { priority: 'poll', signal, coalesce: true }
      );

      const connection = page.issues;
      if (!connection) throw new Error('Linear issue page missing.');
      for (const node of connection.nodes) nodes.set(node.id, node);
      if (!connection.pageInfo.hasNextPage) break;
      const cursor: string | null = connection.pageInfo.endCursor;
      if (!cursor || cursors.has(cursor)) {
        throw new Error('Linear returned an invalid issue page cursor.');
      }
      cursors.add(cursor);
      after = cursor;
    }

    // Filter to active states defensively (Linear filter may not be perfect)
    const active = [...nodes.values()].filter(n =>
      ACTIVE_STATE_TYPES.has(n.state.type)
    );

    // Sort: priority ASC (1=urgent is best) then createdAt ASC (oldest first = most urgent)
    // In the UI this renders as: most-urgent priority at top, oldest within same priority at top
    active.sort((a, b) => {
      const aPriority = a.priority === 0 ? 5 : a.priority; // treat "no priority" as lowest
      const bPriority = b.priority === 0 ? 5 : b.priority;
      if (aPriority !== bPriority) return aPriority - bPriority;
      // Within same priority, older issues first (more urgent to close)
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });

    const issues: TimActionIssue[] = active.map(node => ({
      id: node.id,
      identifier: node.identifier,
      title: node.title,
      url: node.url,
      priority: node.priority,
      priorityLabel: node.priorityLabel,
      createdAt: node.createdAt,
      description:
        node.description?.slice(0, LINEAR_ASK_BODY_MAX_LENGTH) ?? null,
      daysOld: computeDaysOld(node.createdAt),
      stateType: node.state.type,
    }));

    return {
      issues,
      fetchedAt,
      available: true,
      observation: issues.length === 0 ? 'empty' : 'ok',
      errorMessage: null,
    };
  } catch (error) {
    logger.error(
      '[hud/linear-actions] Failed to fetch tim-action issues',
      error
    );
    return {
      issues: [],
      fetchedAt,
      available: true,
      observation: 'unavailable',
      errorMessage: linearUnavailableMessage(error),
    };
  }
}

/**
 * Closes a Linear issue by transitioning it to "Done" state via the Linear
 * GraphQL API. Returns true on success, false on failure.
 */
export async function closeLinearIssue(issueId: string): Promise<boolean> {
  const apiKey = env.LINEAR_API_KEY;

  if (!apiKey) {
    logger.warn(
      '[hud/linear-actions] LINEAR_API_KEY not configured; cannot close issue'
    );
    return false;
  }

  const findStateQuery = `
    query FindCompletedState($issueId: String!) {
      issue(id: $issueId) {
        team {
          states {
            nodes {
              id
              type
              name
            }
          }
        }
      }
    }
  `;

  interface FindStateResponse {
    issue?: {
      team?: {
        states?: {
          nodes: Array<{ id: string; type: string; name: string }>;
        };
      };
    };
  }

  try {
    const linear = hudLinearClient();
    const signal = AbortSignal.timeout(10000);
    const statePayload = await linear.graphql<FindStateResponse>(
      findStateQuery,
      { issueId },
      { priority: 'default', signal }
    );
    const states = statePayload.issue?.team?.states?.nodes ?? [];
    const completedState = states.find(s => s.type === 'completed');

    if (!completedState) {
      logger.error(
        '[hud/linear-actions] No completed state found for issue',
        issueId
      );
      return false;
    }

    const updateMutation = `
      mutation CloseIssue($issueId: String!, $stateId: String!) {
        issueUpdate(id: $issueId, input: { stateId: $stateId }) {
          success
        }
      }
    `;

    interface UpdateResponse {
      issueUpdate?: { success: boolean };
    }

    const updatePayload = await linear.graphql<UpdateResponse>(
      updateMutation,
      { issueId, stateId: completedState.id },
      { priority: 'default', signal, write: true }
    );

    const success = updatePayload.issueUpdate?.success ?? false;
    if (!success) {
      logger.error(
        '[hud/linear-actions] issueUpdate returned success=false for',
        issueId
      );
    }
    return success;
  } catch (error) {
    logger.error(
      `[hud/linear-actions] Failed to close issue ${issueId}`,
      error
    );
    return false;
  }
}

/**
 * Posts the founder's answer as a comment so the asking agent can read it
 * back from Linear. Returns true on success.
 */
export async function commentOnLinearIssue(
  issueId: string,
  body: string
): Promise<boolean> {
  const apiKey = env.LINEAR_API_KEY;
  if (!apiKey) {
    logger.warn(
      '[hud/linear-actions] LINEAR_API_KEY not configured; cannot comment'
    );
    return false;
  }
  const mutation = `
    mutation AnswerIssue($issueId: String!, $body: String!) {
      commentCreate(input: { issueId: $issueId, body: $body }) {
        success
      }
    }
  `;
  try {
    const linear = hudLinearClient();
    const payload = await linear.graphql<{
      commentCreate?: { success: boolean };
    }>(
      mutation,
      { issueId, body },
      {
        priority: 'default',
        signal: AbortSignal.timeout(10000),
        write: true,
      }
    );
    return payload.commentCreate?.success ?? false;
  } catch (error) {
    logger.error('[hud/linear-actions] Comment request failed', error);
    return false;
  }
}
