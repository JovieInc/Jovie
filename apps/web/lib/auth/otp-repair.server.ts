import 'server-only';
// api-budget: linear-requests 8/hr - one read and at most one state change per frequent sweep
import { createWebLinearClient } from '@/lib/api-client/server';
import { env } from '@/lib/env-server';
import type { deliverySummary } from './otp-delivery';

// Linear accepts caller-generated issue UUIDs. A retry, a concurrent sweep
// and a recurrence all target this same issue, even after a lost response.
const ISSUE = 'bf1e52a6-d9cf-45ae-9e46-b21be8e5ac76';
const TEAM = 'bdc09edc-f91c-4a06-b308-74b4fcf093f8';

type Snapshot = {
  issues: { nodes: Array<{ state: { type: string } }> };
  team: { states: { nodes: Array<{ type: string; id: string }> } };
};

export function repairClient(
  summary: ReturnType<typeof deliverySummary> & { proof: string }
) {
  let snapshot: Snapshot;
  async function call<T>(
    query: string,
    variables: Record<string, unknown>
  ): Promise<T> {
    const key = env.LINEAR_API_KEY;
    if (!key) throw new Error('Missing delivery repair configuration');
    try {
      return await createWebLinearClient({
        identity: key,
        authorization: () => key,
      }).graphql<T>(query, variables, {
        priority: query.includes('mutation ') ? 'repair' : 'poll',
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new Error('Delivery repair unavailable');
    }
  }
  return async (action: 'read' | 'open' | 'closed') => {
    if (action === 'read') {
      snapshot = await call<Snapshot>(
        `query OtpRepair($id: ID!, $team:String!){
 issues(filter:{id:{eq:$id}},includeArchived:true){nodes{state{type}}}
 team(id:$team){states{nodes{id type}}}
 }`,
        { id: ISSUE, team: TEAM }
      );
      const current = snapshot.issues.nodes[0];
      if (!current) return 'absent';
      return ['canceled', 'completed'].includes(current.state.type)
        ? 'closed'
        : 'open';
    }
    const stateId = snapshot.team.states.nodes.find(
      s => s.type === (action === 'closed' ? 'completed' : 'unstarted')
    )?.id;
    if (!stateId) throw new Error('Missing delivery repair workflow state');
    const description = `Production sign-up email delivery within 120 seconds. Latest settled real inbox proof was ${summary.proof}. Last 24 hours had ${summary.requests} requests, ${summary.failed} failures, ${summary.missing} missing reports, ${summary.bounced} bounces and ${summary.delayed} delays. Maximum timely delivery took ${summary.maxDeliveryMs} ms. Check the authenticated Resend event feed and transactional sender. JOV-17790.`;
    const result = await call<{ change: { success: boolean } }>(
      snapshot.issues.nodes.length
        ? 'mutation UpdateOtpRepair($id:String!,$input:IssueUpdateInput!){change:issueUpdate(id:$id,input:$input){success}}'
        : 'mutation OpenOtpRepair($input:IssueCreateInput!){change:issueCreate(input:$input){success}}',
      snapshot.issues.nodes.length
        ? { id: ISSUE, input: { stateId, description } }
        : {
            input: {
              id: ISSUE,
              teamId: TEAM,
              stateId,
              title: 'Restore sign-up email delivery and provider reports',
              priority: 1,
              description,
            },
          }
    );
    if (!result.change.success) throw new Error('Delivery repair write failed');
    return action;
  };
}
