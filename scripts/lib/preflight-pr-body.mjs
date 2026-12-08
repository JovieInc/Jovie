import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * @param {{ pr?: string | number, bodyFile?: string, title?: string }} args
 * @param {string} cwd
 * @param {(cwd: string, ghArgs: string[]) => { status: number; stdout: string }} ghClient
 */
export function loadBodyForPreflight(args, cwd, ghClient) {
  const remote = args.pr ? pullRequestMetadata(args, cwd, ghClient) : null;
  if (args.bodyFile) {
    return {
      body: readFileSync(args.bodyFile, 'utf8'),
      title: args.title ?? remote?.title ?? '',
      labels: remote?.labels ?? [],
    };
  }
  const envBody = process.env.JOVIE_PR_BODY_FILE;
  if (envBody && existsSync(envBody)) {
    return {
      body: readFileSync(envBody, 'utf8'),
      title: args.title ?? remote?.title ?? '',
      labels: remote?.labels ?? [],
    };
  }
  if (!remote) return null;
  return {
    body: remote.body,
    title: args.title ?? remote.title ?? '',
    labels: remote.labels,
  };
}

/**
 * @param {NodeJS.ProcessEnv} childEnv
 * @param {{ body: string, labels: string[] } | null | undefined} bodyInfo
 */
export function writeGithubPullRequestEvent(childEnv, bodyInfo) {
  if (!bodyInfo) return;
  const eventPath = path.join(
    childEnv.TMPDIR,
    `jovie-preflight-pr-${process.pid}.json`
  );
  writeFileSync(
    eventPath,
    JSON.stringify({
      pull_request: {
        body: bodyInfo.body,
        labels: bodyInfo.labels.map(name => ({ name })),
      },
    })
  );
  childEnv.GITHUB_EVENT_PATH = eventPath;
}

function pullRequestMetadata(args, cwd, ghClient) {
  const r = ghClient(cwd, [
    'pr',
    'view',
    ...(args.pr ? [String(args.pr)] : []),
    '--json',
    'body,title,labels',
  ]);
  if (r.status !== 0) return null;
  try {
    const j = JSON.parse(r.stdout);
    return {
      body: j.body ?? '',
      title: j.title ?? '',
      labels: (j.labels ?? []).map(l => l.name),
    };
  } catch {
    return null;
  }
}
