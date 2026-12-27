// api-budget: github-actions-token 80/hr - ten non-main events at eight attempts each
import { runGh } from '../packages/api-client/gh.ts';

async function gh(args) {
  const result = await runGh(args, { priority: 'merge' });
  if (result.code !== 0) throw new Error('Stack draft reconciliation failed');
  return result.stdout;
}

export async function restoreDraft(number, run = gh) {
  if (!/^[1-9]\d*$/.test(number)) throw new Error('PR number required');
  const live = JSON.parse(
    await run(['pr', 'view', number, '--json', 'state,isDraft,baseRefName'])
  );
  if (
    live.state !== 'OPEN' ||
    live.isDraft ||
    live.baseRefName === 'main' ||
    live.baseRefName.startsWith('integration/')
  )
    return;
  // Green enroll readies a layer of a linked stack just before the whole stack
  // enters the merge queue (stack-queue-landing.mjs). Redrafting it there would
  // pull it back out. Such a layer lands on main, never in its parent's branch.
  const stackBase = await run([
    'api',
    `repos/{owner}/{repo}/pulls/${number}`,
    '--jq',
    '.stack.base.ref // ""',
  ]);
  if (stackBase.trim() === 'main') return;
  await run(['pr', 'ready', number, '--undo']);
}

if (import.meta.main) await restoreDraft(process.env.PR_NUMBER);
