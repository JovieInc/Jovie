import assert from 'node:assert/strict';

/** Fake `fetch` for one PR's GitHub stack link; clears `stack.number` once unlinked. */
export const stackApi = stack => async (input, init) => {
  const path = new URL(input).pathname.replace('/repos/JovieInc/Jovie/', '');
  const call = `${init.method} ${path}`;
  if (/^GET pulls\/\d+$/.test(call)) {
    return Response.json({
      stack: stack.number ? { number: stack.number } : null,
    });
  }
  assert.equal(call, `POST stacks/${stack.number}/unstack`);
  stack.unstacks.push(stack.number);
  if (stack.unstackStatus < 400) stack.number = undefined;
  return new Response(null, { status: stack.unstackStatus });
};
