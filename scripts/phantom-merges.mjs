// api-budget: github-app-graphql 10/hr - daily merged search, at most ten pages
// api-budget: linear-requests 40/hr - ten review candidates per sweep at four requests each
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { runGh } from '../packages/api-client/gh.ts';
import { upsertLinearIssueByTitleFingerprint } from './lib/linear-issue-intake.mjs';

function runGit(...args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
  });
}

function states(raw) {
  const fields = raw.split('\0');
  const result = [];
  let time;
  for (let i = 0; i < fields.length; i++) {
    if (fields[i].startsWith('@')) time = Number(fields[i].slice(1)) * 1000;
    if (!fields[i].trimStart().startsWith(':')) continue;
    const [, mode, , oid] = fields[i].split(' ');
    const path = fields[++i];
    result.push({ time, path, key: `${mode}:${oid}:${path}` });
  }
  return result;
}

export function audit(pulls, main, git = runGit) {
  const ancestors = new Set(git('rev-list', main).trim().split('\n'));
  const flags = ['--raw', '-z', '--no-abbrev', '--no-renames'];
  const seen = new Map();
  for (const { time, key } of states(
    git('log', main, '--first-parent', '--format=@%ct', ...flags)
  )) {
    seen.set(key, Math.max(time, seen.get(key) ?? 0));
  }
  return pulls.map(({ number, mergeCommit, mergedAt }) => {
    const sha = mergeCommit?.oid;
    if (!/^[a-f0-9]{40}$/.test(sha) || !Number.isSafeInteger(number))
      throw new Error('Incomplete merge evidence');
    if (ancestors.has(sha)) return { number, status: 'ancestor' };
    const changes = states(git('diff-tree', '-r', ...flags, `${sha}^1`, sha));
    const missing = changes
      .filter(s => !(seen.get(s.key) >= Date.parse(mergedAt)))
      .map(s => s.path);
    return {
      number,
      status: missing.length ? 'review' : 'equivalent',
      missing,
    };
  });
}

async function recent() {
  const since = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
  const query = `query($endCursor:String){search(query:"repo:JovieInc/Jovie is:pr is:merged -base:main merged:>=${since}",type:ISSUE,first:100,after:$endCursor){issueCount pageInfo{hasNextPage endCursor} nodes{... on PullRequest{number mergedAt mergeCommit{oid}}}}}`;
  const result = await runGh(
    ['api', 'graphql', '--paginate', '--slurp', '-f', `query=${query}`],
    { priority: 'report' }
  );
  if (result.code !== 0) throw new Error('Merged PR search failed');
  const pages = JSON.parse(result.stdout);
  const pulls = pages.flatMap(p => p.data.search.nodes);
  if (pulls.length !== pages[0].data.search.issueCount)
    throw new Error('Incomplete merged PR search');
  return pulls.filter(p => Date.parse(p.mergedAt) < Date.now() - 86400000);
}

if (import.meta.main) {
  const file = process.argv[2];
  const pulls = file
    ? readFileSync(file, 'utf8')
        .trim()
        .split('\n')
        .map(line => JSON.parse(line))
    : await recent();
  if (!pulls.length) process.exit(0);
  if (!file) {
    const refs = pulls.map(p => {
      if (!/^[a-f0-9]{40}$/.test(p.mergeCommit?.oid))
        throw new Error('Missing merge commit');
      return p.mergeCommit.oid;
    });
    runGit(
      '-c',
      'credential.helper=!gh auth git-credential',
      'fetch',
      '--no-tags',
      '--filter=blob:none',
      '--depth=5000',
      'origin',
      'main:refs/remotes/origin/main',
      ...refs
    );
  }
  const rows = audit(pulls, 'origin/main');
  const reviews = rows.filter(row => row.status === 'review');
  const overflow = reviews.length > 10;
  for (const row of rows) {
    console.log(JSON.stringify(row));
    if (file || process.env.DRY_RUN === 'true' || row.status !== 'review')
      continue;
    const batch = overflow ? reviews : [row];
    const fingerprint = `remediation:phantom-merge-${overflow ? `batch-${reviews.at(-1).number}` : row.number}`;
    const result = await upsertLinearIssueByTitleFingerprint({
      fingerprint,
      preserveExisting: !overflow,
      preserveOpenState: true,
      priority: 2,
      title: `Verify delivery of ${overflow ? 'off-main merges' : `Jovie#${row.number}`} (${fingerprint})`,
      description: `A squash with edits may be equivalent. Unmatched file results:\n${batch.map(r => `- https://github.com/JovieInc/Jovie/pull/${r.number}: ${r.missing.length}`).join('\n')}\n\n## Definition of done\nVerify each diff. Link the landed equivalent, recover missing changes through a PR to main, or record why the work was dropped.`,
    });
    if (!result.ok) throw new Error(result.reason);
    if (overflow) break;
  }
}
