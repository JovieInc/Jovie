import { pathToFileURL } from 'node:url';

export async function publishStagingWalk(env, send = fetch) {
  const run = `${env.GITHUB_RUN_ID}:${env.GITHUB_RUN_ATTEMPT}`;
  if (
    !env.CRON_SECRET ||
    !/^[1-9]\d*:[1-9]\d*$/u.test(run) ||
    !/^[a-f0-9]{40}$/u.test(env.WALK_SHA ?? '') ||
    !['passed', 'failed', 'unavailable'].includes(env.WALK_STATE)
  ) {
    throw new Error('Staging walk identity or publishing credentials missing');
  }
  const response = await send(
    'https://jov.ie/api/internal/ovie/golden-path-evidence',
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.CRON_SECRET}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        stagingWalk: { run, sha: env.WALK_SHA, state: env.WALK_STATE },
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    }
  );
  const body = await response.json();
  if (
    response.status === 400 &&
    body.error === 'invalid_receipts' &&
    body.issues?.some(
      issue =>
        issue.code === 'unrecognized_keys' &&
        issue.keys?.includes('stagingWalk')
    )
  ) {
    console.warn(
      '::warning::Production predates staging walk ingestion. No staging credit recorded.'
    );
    return;
  }
  if (!response.ok || body.ok !== true) {
    throw new Error(`Staging walk not recorded (HTTP ${response.status})`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await publishStagingWalk(process.env);
}
