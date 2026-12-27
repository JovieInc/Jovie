import assert from 'node:assert/strict';

export function stackState({
  stackNumber,
  unstackStatus = 204,
  stackLayers = [{ number: 1, sha: 'a'.repeat(40) }],
  stackMerge = [],
}) {
  const effects = { unstacks: [], stackMerges: [], draftChanges: [] };
  return {
    number: stackNumber,
    unstackStatus,
    layers: stackLayers,
    merge: [...stackMerge],
    effects,
  };
}

/**
 * Fake `fetch` for one GitHub stack. `stack.layers` lists its open pull requests
 * bottom first; `stack.merge` holds the answers of the merge request, then of
 * each poll. Unlinking clears `stack.number`.
 */
export const stackApi = stack => async (input, init) => {
  const path = new URL(input).pathname.replace('/repos/JovieInc/Jovie/', '');
  const call = `${init.method} ${path}`;
  if (/^GET pulls\/\d+$/.test(call)) {
    return Response.json({
      stack: stack.number ? { number: stack.number } : null,
    });
  }
  if (call === `GET stacks/${stack.number}`) {
    return Response.json({
      number: stack.number,
      base: { ref: 'main' },
      pull_requests: stack.layers.map(({ number, sha, state = 'open' }) => ({
        number,
        state,
        head: { sha },
      })),
    });
  }
  if (/^(PUT|GET) pulls\/\d+\/merge-async/.test(call)) {
    stack.effects.stackMerges.push(
      init.method === 'PUT' ? { path, ...JSON.parse(init.body) } : path
    );
    const [status, body] = stack.merge.shift();
    return Response.json(body, { status });
  }
  assert.equal(call, `POST stacks/${stack.number}/unstack`);
  stack.effects.unstacks.push(stack.number);
  if (stack.unstackStatus < 400) stack.number = undefined;
  return new Response(null, { status: stack.unstackStatus });
};

const DRAFT_CHANGE = /(convertPullRequestToDraft|markPullRequestReady)/;
/** Record a draft change, or say this query is something else. */
export function recordDraftChange(stack, query, { id }) {
  const change = DRAFT_CHANGE.exec(query);
  if (change) stack.effects.draftChanges.push(`${id}:${change[1]}`);
  return Boolean(change);
}
