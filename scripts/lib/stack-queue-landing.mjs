/**
 * Land a GitHub stack as one unit (JOV-17568).
 *
 * GitHub refuses to enqueue a stacked pull request with `enqueuePullRequest`.
 * Its asynchronous merge endpoint takes the highest layer and puts that layer and
 * every open one below it into the merge queue together, bottom first. Required
 * checks still run on each layer and on the queue's combined build.
 *
 * Only layers that are green, unheld and unparked go in. The first layer that is
 * not ends the run, so what lands is always a contiguous piece from the bottom.
 * When GitHub refuses the stack, the caller lands the root alone, as before.
 */

export const STACK_CHECK_WAIT_MS = 60 * 60 * 1000;
export const STACK_POLLS = 20;

/** The lowest open layer of a pull request's stack on main, or null. */
export async function stackRootNumber({ rest, stack }) {
  if (!stack?.number || stack.base?.ref !== 'main') return null;
  const { open } = await readStack({ rest, stackNumber: stack.number });
  return open[0]?.number ?? null;
}

async function readStack({ rest, stackNumber }) {
  const stack = (await rest('GET', `stacks/${stackNumber}`)).json();
  const layers = Array.isArray(stack?.pull_requests) ? stack.pull_requests : [];
  if (stack?.base?.ref !== 'main' || layers.length === 0)
    throw new Error(`stack ${stackNumber} does not target main`);
  return {
    open: layers
      .filter(layer => layer.state === 'open')
      .map(layer => ({ number: layer.number, sha: layer.head?.sha })),
  };
}

/**
 * The layers above the root that may land with it.
 * @param {{
 *   root: number,
 *   open: { number: number, sha: string }[],
 *   inspect: (layer: { number: number, sha: string }) => Promise<{ state: 'ready' | 'pending' | 'held', reason: string, draft?: boolean, id?: string, pushedAt?: string }>,
 *   now?: number,
 * }} input
 */
export async function landingLayers({ root, open, inspect, now = Date.now() }) {
  if (open[0]?.number !== root)
    throw new Error(`#${root} is not the lowest open layer of its stack`);
  const ready = [];
  for (const layer of open.slice(1)) {
    const seen = await inspect(layer);
    if (seen.state === 'ready') {
      ready.push({ ...layer, draft: seen.draft === true, id: seen.id });
      continue;
    }
    // Checks still running: wait for them, but never longer than an hour, so a
    // stuck layer cannot hold a green one below it.
    const age = now - Date.parse(seen.pushedAt ?? '');
    const wait =
      seen.state === 'pending' && age >= 0 && age < STACK_CHECK_WAIT_MS;
    return { ready, stop: { ...layer, reason: seen.reason }, wait };
  }
  return { ready, stop: null, wait: false };
}

/** Ask GitHub to queue `top` and everything under it, then read the outcome. */
export async function enqueueStack({ rest, top, sleep, pollMs = 3_000 }) {
  const path = `pulls/${top.number}/merge-async`;
  const request = await rest(
    'PUT',
    path,
    { sha: top.sha, merge_action: 'merge_queue' },
    [409]
  );
  let result = request.json();
  const uuid = result?.details?.uuid ?? result?.uuid;
  for (
    let poll = 0;
    result?.status === 'pending' || !result?.status;
    poll += 1
  ) {
    if (!uuid) throw new Error('stack merge request returned no id');
    // Accepted and still working: reporting a failure here could queue it twice.
    if (poll >= STACK_POLLS) return 'pending';
    await sleep(pollMs);
    result = (await rest('GET', `${path}/${uuid}`)).json();
  }
  if (result.status === 'enqueued' || result.status === 'merged')
    return result.status;
  throw new Error(
    `GitHub refused the stack: ${result.details?.message ?? result.message ?? result.status}`
  );
}

/**
 * @returns {Promise<{ action: 'landed' | 'waiting' | 'alone', detail: string, layers: number[] }>}
 *   `alone` means the caller should drop the link and enqueue the root by itself.
 */
export async function landStack({
  rest,
  root,
  stackNumber,
  inspect,
  setDraft,
  sleep,
  pollMs,
  now = Date.now(),
}) {
  const { open } = await readStack({ rest, stackNumber });
  if (open[0]?.sha !== root.sha)
    throw new Error(`#${root.number} moved while its stack was read`);
  const plan = await landingLayers({ root: root.number, open, inspect, now });
  if (plan.wait)
    return {
      action: 'waiting',
      detail: `#${plan.stop.number} ${plan.stop.reason}`,
      layers: [],
    };
  const layers = [root.number, ...plan.ready.map(layer => layer.number)];
  if (plan.ready.length === 0)
    return {
      action: 'alone',
      detail: plan.stop
        ? `#${plan.stop.number} ${plan.stop.reason}`
        : 'single layer',
      layers,
    };
  const readied = [];
  try {
    for (const layer of plan.ready) {
      if (!layer.draft) continue;
      await setDraft(layer.id, false);
      readied.push(layer);
    }
    const status = await enqueueStack({
      rest,
      top: plan.ready.at(-1),
      sleep,
      pollMs,
    });
    return { action: 'landed', detail: status, layers };
  } catch (error) {
    // A child on its parent's branch must not stay ready outside a stack.
    for (const layer of readied) await setDraft(layer.id, true).catch(() => {});
    return { action: 'alone', detail: String(error.message), layers };
  }
}
