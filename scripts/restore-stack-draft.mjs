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
  await run(['pr', 'ready', number, '--undo']);
}

if (import.meta.main) await restoreDraft(process.env.PR_NUMBER);
