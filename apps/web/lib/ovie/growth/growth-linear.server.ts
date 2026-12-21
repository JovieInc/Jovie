import 'server-only';

import { linearGraphql } from '@/lib/ovie/linear-coordination-live';
import {
  GROWTH_IDEA_LABEL,
  GROWTH_LINEAR,
  type GrowthIdeaIssue,
  type GrowthIdeaState,
} from './growth-ideas';
import {
  createGrowthProducer,
  decideGrowthIdea,
  type GrowthDecisionOutcome,
  type GrowthLinear,
} from './growth-loop';

type Graphql = <T>(
  query: string,
  variables: Record<string, unknown>
) => Promise<T>;

interface IdeaWire {
  readonly id: string;
  readonly identifier: string;
  readonly title: string;
  readonly url: string;
  readonly description: string | null;
  readonly createdAt: string;
  readonly state: { readonly type: string };
}

const IDEA_FIELDS =
  'id identifier title url description createdAt state { type }';
const CLOSED_TYPES = ['completed', 'canceled', 'duplicate'];

function stateOf(type: string): GrowthIdeaState {
  if (type === 'completed') return 'accepted';
  if (type === 'canceled' || type === 'duplicate') return 'declined';
  return 'open';
}

function toIssue(wire: IdeaWire): GrowthIdeaIssue {
  return {
    id: wire.id,
    identifier: wire.identifier,
    title: wire.title,
    url: wire.url,
    description: wire.description,
    createdAt: wire.createdAt,
    state: stateOf(wire.state.type),
  };
}

function ideaFilter(extra: Record<string, unknown>) {
  return {
    team: { id: { eq: GROWTH_LINEAR.teamId } },
    labels: { name: { eq: GROWTH_IDEA_LABEL } },
    ...extra,
  };
}

/** Growth loop Linear access over a GraphQL client (the live API by default). */
export function createGrowthLinear(
  graphql: Graphql = linearGraphql
): GrowthLinear {
  async function ideas(
    filter: Record<string, unknown>,
    first: number,
    orderBy: 'createdAt' | 'updatedAt'
  ): Promise<GrowthIdeaIssue[]> {
    const data = await graphql<{ issues: { nodes: IdeaWire[] } }>(
      `query GrowthIdeas($filter:IssueFilter!,$first:Int!,$orderBy:PaginationOrderBy){issues(first:$first,filter:$filter,orderBy:$orderBy){nodes{${IDEA_FIELDS}}}}`,
      { filter: ideaFilter(filter), first, orderBy }
    );
    return data.issues.nodes.map(toIssue);
  }

  async function issueExists(id: string): Promise<boolean> {
    const data = await graphql<{ issues: { nodes: { id: string }[] } }>(
      'query GrowthIssue($filter:IssueFilter!){issues(first:1,filter:$filter){nodes{id}}}',
      { filter: { id: { eq: id }, team: { id: { eq: GROWTH_LINEAR.teamId } } } }
    );
    return data.issues.nodes[0]?.id === id;
  }

  async function commentExists(id: string, issueId: string): Promise<boolean> {
    const data = await graphql<{ comments: { nodes: { id: string }[] } }>(
      'query GrowthComment($filter:CommentFilter!){comments(first:1,filter:$filter){nodes{id}}}',
      { filter: { id: { eq: id }, issue: { id: { eq: issueId } } } }
    );
    return data.comments.nodes[0]?.id === id;
  }

  async function stateId(type: 'completed' | 'canceled'): Promise<string> {
    const data = await graphql<{
      team: {
        states: { nodes: { id: string; type: string; position: number }[] };
      };
    }>(
      'query GrowthStates($id:String!){team(id:$id){states{nodes{id type position}}}}',
      { id: GROWTH_LINEAR.teamId }
    );
    const state = data.team.states.nodes
      .filter(node => node.type === type)
      .sort((a, b) => a.position - b.position)[0];
    if (!state) throw new Error(`growth_linear_state_missing:${type}`);
    return state.id;
  }

  return {
    listOpenIdeas() {
      return ideas({ state: { type: { nin: CLOSED_TYPES } } }, 50, 'createdAt');
    },
    async getIdea(id) {
      const [idea] = await ideas({ id: { eq: id } }, 1, 'createdAt');
      return idea ?? null;
    },
    async latestAnsweredIdea() {
      const [idea] = await ideas(
        { state: { type: { in: CLOSED_TYPES } } },
        1,
        'updatedAt'
      );
      return idea ?? null;
    },
    async ensureIssue(draft) {
      if (await issueExists(draft.id)) return 'existed';
      try {
        await graphql(
          'mutation GrowthIssueCreate($input:IssueCreateInput!){issueCreate(input:$input){success issue{id}}}',
          {
            input: {
              id: draft.id,
              teamId: GROWTH_LINEAR.teamId,
              parentId: GROWTH_LINEAR.ownerIssueId,
              delegateId: GROWTH_LINEAR.capyAgentId,
              title: draft.title,
              description: draft.description,
            },
          }
        );
      } catch (error) {
        // A duplicate id or an ambiguous timeout: the deterministic id decides.
        if (await issueExists(draft.id)) return 'existed';
        throw error;
      }
      if (!(await issueExists(draft.id))) {
        throw new Error('growth_linear_readback_missing');
      }
      return 'created';
    },
    async ensureComment({ id, issueId, body }) {
      if (await commentExists(id, issueId)) return;
      try {
        await graphql(
          'mutation GrowthComment($input:CommentCreateInput!){commentCreate(input:$input){success}}',
          { input: { id, issueId, body } }
        );
      } catch (error) {
        if (await commentExists(id, issueId)) return;
        throw error;
      }
    },
    async closeIdea(id, state) {
      await graphql(
        'mutation GrowthIdeaClose($id:String!,$stateId:String!){issueUpdate(id:$id,input:{stateId:$stateId}){success}}',
        {
          id,
          stateId: await stateId(
            state === 'accepted' ? 'completed' : 'canceled'
          ),
        }
      );
    },
  };
}

/** The founder queue's `growth` source. */
export const growthIdeaProducer = createGrowthProducer(() =>
  createGrowthLinear()
);

/** The founder's answer on a growth idea card, from the native Ov inbox. */
export function decideNativeGrowthIdea(input: {
  readonly id: string;
  readonly revision: string;
  readonly decision: 'approve' | 'reject';
  readonly note: string | null;
}): Promise<GrowthDecisionOutcome> {
  return decideGrowthIdea(createGrowthLinear(), input);
}
