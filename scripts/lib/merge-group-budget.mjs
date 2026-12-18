const context = 'jovie-queue-budget/v1';

export function admissionBudget(resources, now, groups = 1) {
  let resetAt = 0;
  for (const [resource, cost] of Object.entries({ core: 4, graphql: 2 })) {
    const { remaining, reset } = resources?.[resource] ?? {};
    if (
      !Number.isSafeInteger(remaining) ||
      remaining < 0 ||
      !Number.isSafeInteger(reset) ||
      reset * 1000 <= now ||
      reset * 1000 > now + 3_660_000
    ) {
      return {
        available: false,
        description: 'waiting for a fresh quota reading',
      };
    }
    if (remaining < cost * groups) resetAt = Math.max(resetAt, reset * 1000);
  }
  if (!resetAt)
    return { available: true, description: 'Admission quota available' };
  const time = new Date(resetAt).toISOString().slice(11, 16);
  return {
    available: false,
    resetAt,
    description: `waiting for quota until ${time} UTC`,
  };
}

export async function deferEnrollment({ sample, statuses, write, now }) {
  const budget = admissionBudget(JSON.parse(sample || 'null'), now, 8);
  const previous = statuses.find(status => status.context === context);
  const state = budget.available ? 'success' : 'pending';
  if (
    (!budget.available || previous?.state === 'pending') &&
    (previous?.state !== state || previous.description !== budget.description)
  ) {
    await write({ context, state, description: budget.description });
  }
  return budget.available ? null : budget.description;
}

export async function hasProofBudget(request, options, latestStart, sleep) {
  const response = await request('/rate_limit', {
    ...options,
    deadlineMs: Math.min(latestStart, options.now() + 5000),
  }).catch(() => null);
  if (!response) return true;
  const budget = admissionBudget(response.data?.resources, options.now());
  if (budget.available) return true;
  console.log(`::notice::${budget.description}`);
  if (options.token === options.env.ADMISSION_APP_TOKEN) return false;
  if (!budget.resetAt) return true;
  const retryAt = budget.resetAt + 1000;
  if (retryAt > latestStart) return false;
  await sleep(Math.max(0, retryAt - options.now()));
  return true;
}
