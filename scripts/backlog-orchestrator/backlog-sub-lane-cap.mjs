/**
 * Urgent/P0 event admission respects each code sub-lane's Todo depth (JOV-14475).
 *
 * The lane admission tick (scripts/lanes/priority_admission.py) is the Backlog -> Todo writer and keeps
 * each code sub-lane at its depth, displacing within a sub-lane by priority. The signed Urgent event path
 * (backlog-event-admission.mjs) used to promote without looking at depth, so one class of auto-filed work
 * could refill Todo past every sub-lane (Todo held 394 against a code target of 12 on 2026-11-28). This
 * wrapper holds that path when the issue's sub-lane is already at depth; the tick then admits it by
 * priority when there is room. Speed and non-code lanes hold their own depth and pass straight through.
 */

import { codeSubLane, laneOf, SUB_LANE_DEPTH } from '../lanes/lane-rules.mjs';
import { admitBacklogEvent } from './backlog-event-admission.mjs';

const TODO = 'c6c00506-dc9f-4910-8ff7-3874dd77174c';
const PAGE = 250;
const MAX_PAGES = 8;
const OWNER = 'JOV-14475 code sub-lane depth';
const QUERY = `query($state:ID!,$first:Int!,$after:String){issues(filter:{state:{id:{eq:$state}}},first:$first,after:$after){nodes{title labels(first:50){nodes{name}}} pageInfo{hasNextPage endCursor}}}`;

/** Todo issues in one code sub-lane (speed and non-code rows are not counted). */
export async function todoInSubLane(client, subLane, options) {
  let count = 0,
    after = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await client.graphql(
      QUERY,
      { state: TODO, first: PAGE, after },
      options
    );
    const issues = data?.issues;
    if (!Array.isArray(issues?.nodes))
      throw new Error('sub-lane-todo-read-invalid');
    for (const row of issues.nodes)
      if (laneOf(row) === 'code' && codeSubLane(row) === subLane) count++;
    if (!issues.pageInfo?.hasNextPage) return count;
    after = issues.pageInfo.endCursor;
  }
  throw new Error('sub-lane-todo-read-unbounded');
}

const hold = (reason, details) => ({
  disposition: 'held',
  reason,
  holds: [reason],
  owner: OWNER,
  mutations: 0,
  wakeSymphony: false,
  authorizesTransition: false,
  authorizesDispatch: false,
  ...details,
});

/**
 * Wrap an admission writer so it never promotes past a full code sub-lane.
 * @param {(...args: any[]) => Promise<any>} [admit]
 * @param {{ countTodo?: (client: any, subLane: string) => Promise<number> }} [options]
 */
export function admitWithinSubLane(
  admit = admitBacklogEvent,
  { countTodo = todoInSubLane } = {}
) {
  return async (delivery, issue, receipt, client, summer, deps) => {
    if (laneOf(issue) === 'code') {
      const subLane = codeSubLane(issue);
      const depth = SUB_LANE_DEPTH[subLane];
      let todo;
      try {
        todo = await countTodo(client, subLane);
      } catch {
        return hold('code-sub-lane-depth-unavailable', {
          subLane,
          depth,
          nextAction:
            'The lane admission tick admits it by priority from Backlog.',
        });
      }
      if (todo >= depth)
        return hold('code-sub-lane-at-depth', {
          subLane,
          depth,
          todo,
          nextAction:
            'The lane admission tick admits it by priority when its sub-lane has room.',
        });
    }
    return admit(delivery, issue, receipt, client, summer, deps);
  };
}

export const cappedBacklogAdmission = admitWithinSubLane();
