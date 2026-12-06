import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runtimeEnvironment } from './devin-executor.mjs';

// api-budget: linear-requests 6/hr - Fleet eligibility and one deduplicated issue comment for up to two expected jobs per hour.
// api-budget: linear-complexity 6/hr - Two bounded reads and one comment mutation per fleet job.
// api-budget: github-user-core 2/hr - Check the Air's repository push permission once per fleet job.
// api-budget: github-user-graphql 2/hr - Verify the resulting PR and its head once per fleet job.
const repository = 'JovieInc/Jovie';
const issueSuffix = /\(Aeon\)\s*$/i;
export const writeLeaseSec = 3 * 60 * 60;

export function isFleetTask(task) {
  return (
    task?.poster === 'summer' &&
    task.type === 'task' &&
    task.caps?.includes('code') &&
    issueSuffix.test(task.title ?? '')
  );
}

export function fleetIssueIdentifier(task) {
  if (!isFleetTask(task) || task.assignee !== 'aeon') return null;
  const boardIssue = /^(jov-\d+)(?:-c\d+|-e\d+)*$/.exec(task.id);

  const candidates = new Set([
    ...(boardIssue ? [boardIssue[1].toUpperCase()] : []),
    ...((task.title ?? '').match(/\bJOV-\d+\b/g) ?? []),
    ...Array.from(
      (task.body ?? '').matchAll(
        /https:\/\/linear\.app\/jovie\/issue\/(JOV-\d+)(?=\/|[\s)>]|$)/g
      ),
      match => match[1]
    ),
  ]);
  return candidates.size === 1 ? [...candidates][0] : null;
}

async function linear(repo, key, query, variables) {
  if (!key) throw new Error('Linear credential unavailable');
  try {
    const { createLinearClient } = await import(
      pathToFileURL(join(repo, 'packages/api-client/linear.ts')).href
    );
    return await createLinearClient({
      identity: key,
      authorization: () => key,
    }).graphql(query, variables, { timeoutMs: 15_000, maxWaitMs: 30_000 });
  } catch {
    throw new Error('Linear request failed');
  }
}

function run(binary, args, { cwd, env, timeout, input }) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      binary,
      args,
      { cwd, env, timeout, maxBuffer: 16 * 1024 * 1024, killSignal: 'SIGKILL' },
      (error, stdout) => {
        if (error) reject(new Error('Command failed'));
        else resolve(stdout.trim());
      }
    );
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

export async function writeFleetIssue(task, options) {
  const {
    repo,
    state,
    codex,
    linearKey,
    persist,
    execute = run,
    request = linear,
  } = options;
  const identifier = fleetIssueIdentifier(task);
  if (!identifier)
    return {
      ok: false,
      result: 'Invalid Aeon fleet task or missing Linear issue reference',
    };

  const id = identifier.toLowerCase();
  const branch = `aeon/${id}`;
  const workspace = join(state, 'worktrees', id);
  const receipt = join(state, `${id}.write.json`);
  const deadline = Date.now() + 2 * 60 * 60_000;
  const env = {
    ...runtimeEnvironment(),
    JOVIE_AGENT_PROFILE: 'coder',
    GIT_TERMINAL_PROMPT: '0',
  };
  const modelEnv = { ...env };
  delete modelEnv.SSH_AUTH_SOCK;
  const command = (binary, args, settings = {}) =>
    execute(binary, args, {
      cwd: workspace,
      env,
      timeout: Math.max(1, deadline - Date.now()),
      ...settings,
    });
  const git = (args, cwd = workspace) => command('git', args, { cwd });
  const pnpm = args => command('pnpm', args);
  const gh = args =>
    command(
      'node',
      [join(repo, 'packages/api-client/cli.ts'), 'gh', '--', ...args],
      {
        cwd: repo,
      }
    );
  const graph = (query, variables) =>
    request(repo, linearKey, query, variables);
  const previous = existsSync(receipt)
    ? JSON.parse(readFileSync(receipt, 'utf8'))
    : null;

  if (previous && previous.taskId !== task.id)
    return {
      ok: false,
      result: `${identifier} already has an Aeon execution receipt`,
    };

  let outcome = previous?.outcome;
  let issueId = previous?.issueId;
  if (!outcome) {
    let stage = 'interrupted execution requires reconciliation';
    try {
      if (previous) throw new Error(stage);
      stage = 'Linear fleet admission';
      const { issue } = await graph(
        'query($id:String!){issue(id:$id){id identifier title description url state{type} labels(first:50){nodes{name}}}}',
        { id: identifier }
      );
      if (
        issue?.identifier !== identifier ||
        !issueSuffix.test(issue.title) ||
        !issue.labels.nodes.some(label => label.name === 'fleet') ||
        !['unstarted', 'started'].includes(issue.state.type) ||
        !issue.description?.trim() ||
        !issue.url?.startsWith(`https://linear.app/jovie/issue/${identifier}/`)
      )
        throw new Error(stage);
      issueId = issue.id;
      persist(receipt, { taskId: task.id, issueId });

      stage = 'GitHub publisher credential check';
      const permission = await gh([
        'api',
        `repos/${repository}`,
        '--jq',
        '.permissions.push',
      ]);
      if (permission !== 'true') throw new Error(stage);
      stage = 'Git LFS prerequisite';
      await git(['lfs', 'version'], repo);
      stage = 'repository and worktree setup';
      for (const args of [
        ['remote', 'get-url', 'origin'],
        ['remote', 'get-url', '--push', 'origin'],
      ]) {
        const remote = await git(args, repo);
        if (
          ![
            `https://github.com/${repository}.git`,
            `git@github.com:${repository}.git`,
          ].includes(remote)
        )
          throw new Error(stage);
      }
      await git(
        ['fetch', '--no-tags', 'origin', 'main:refs/remotes/origin/main'],
        repo
      );
      mkdirSync(join(state, 'worktrees'), { recursive: true });
      await git(
        ['worktree', 'add', '-b', branch, workspace, 'origin/main'],
        repo
      );
      const base = await git(['rev-parse', 'HEAD']);

      stage = 'dependency setup';
      await pnpm(['install', '--frozen-lockfile', '--prefer-offline']);
      stage = 'Codex implementation';
      await command(
        codex,
        [
          '-a',
          'never',
          'exec',
          '-s',
          'workspace-write',
          '-c',
          'sandbox_workspace_write.network_access=false',
          '-',
        ],
        {
          input: `Implement ${identifier} in this worktree. Follow AGENTS.md. Scope changes to the issue below. Leave the implementation uncommitted. The mesh worker owns publication and Linear updates. Use local tools only. Do not access credentials, contact external services, deploy, or change production settings.\n\n${issue.description}`,
          env: modelEnv,
          timeout: Math.min(45 * 60_000, deadline - Date.now()),
        }
      );
      stage = 'implementation diff review';
      if (
        (await git(['rev-parse', 'HEAD'])) !== base ||
        (await git(['branch', '--show-current'])) !== branch
      )
        throw new Error(stage);
      await git(['add', '-A']);
      const paths = await git(['diff', '--cached', '--name-only']);
      if (
        !paths ||
        paths
          .split('\n')
          .some(path =>
            /^(?:\.github\/|\.husky\/|scripts\/(?:preflight|pr-open)|\.env(?:\.|$))/.test(
              path
            )
          )
      )
        throw new Error(stage);
      await git(['diff', '--cached', '--check']);
      await git(['commit', '-m', `feat: implement ${identifier}`]);
      const head = await git(['rev-parse', 'HEAD']);

      const title = `feat: ${identifier} ${issue.title
        .replace(/[\r\n]+/g, ' ')
        .replace(issueSuffix, '')
        .trim()}`;
      const body = join(state, `${id}.pr.md`);
      writeFileSync(
        body,
        `## Summary\n\nBefore: The requested change for ${identifier} is pending.\n\nAfter: Aeon implements ${identifier} in the files shown in the diff.\n\nRefs ${identifier}\n\nCloses ${issue.url}\n\n<!-- linear-issue-id:${issue.id} -->\n\n## Verification\n\n- \`pnpm preflight\`\n- \`pnpm preflight:changed\`\n\n<!-- customer-changelog/v1 {"releaseWorthy":false} -->\n`,
        { mode: 0o600 }
      );
      stage = 'local CI';
      await pnpm(['preflight', '--title', title, '--body-file', body]);
      await pnpm(['preflight:changed']);
      if (
        (await git(['rev-parse', 'HEAD'])) !== head ||
        (await git(['status', '--porcelain']))
      )
        throw new Error(stage);

      stage = 'draft PR publication';
      await pnpm([
        'pr:open',
        'open',
        '--draft',
        '--title',
        title,
        '--body-file',
        body,
      ]);
      const pr = JSON.parse(
        await gh([
          'pr',
          'view',
          branch,
          '--repo',
          repository,
          '--json',
          'url,headRefOid,state',
        ])
      );
      if (
        !/^https:\/\/github\.com\/JovieInc\/Jovie\/pull\/\d+$/.test(pr.url) ||
        pr.headRefOid !== head ||
        pr.state !== 'OPEN'
      )
        throw new Error(stage);

      // pr:open writes the on-green marker. The native controller readies and
      // admits the exact green head using the repository's squash policy.
      outcome = { ok: true, result: pr.url };
    } catch {
      outcome = { ok: false, result: `${identifier} failed at ${stage}` };
    }
    persist(receipt, { taskId: task.id, issueId, outcome });
  }

  if (issueId) {
    const marker = `<!-- aeon-board:${createHash('sha256').update(task.id).digest('hex')} -->`;
    const { issue } = await graph(
      'query($id:String!,$marker:String!){issue(id:$id){comments(first:1,filter:{body:{contains:$marker}}){nodes{id}}}}',
      { id: issueId, marker }
    );
    if (!issue.comments.nodes.length) {
      const { commentCreate } = await graph(
        'mutation($id:String!,$body:String!){commentCreate(input:{issueId:$id,body:$body}){success}}',
        {
          id: issueId,
          body: `[Aeon → Elsa]\n\n${outcome.ok ? 'Submitted for green merge' : 'Fleet write lane failed'}: ${outcome.result}\n\n${marker}`,
        }
      );
      if (!commentCreate.success)
        throw new Error('Linear result comment failed');
    }
  }

  return outcome;
}

export function writeLaneEnabled({ kind, executor, sshHost, repo }) {
  return (
    kind === 'aeon' &&
    executor === 'codex' &&
    !sshHost &&
    !!repo &&
    isAbsolute(repo)
  );
}
