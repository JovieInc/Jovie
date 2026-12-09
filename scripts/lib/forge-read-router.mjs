/**
 * Read-only forge routing: prefer Cursor Origin for open-PR listings when
 * CURSOR_AUTH_TOKEN/CURSOR_API_KEY is present. Writes still use GitHub.
 */
import { spawnSync } from 'node:child_process';

/** @typedef {(bin: string, args: string[], options?: object) => {status: number | null, stdout?: string, stderr?: string}} RunCommand */

function originRepo(owner, name) {
  if (owner === 'JovieInc') return `jovie/${name}`;
  return `${owner}/${name}`;
}

function originTokenPresent(env = process.env) {
  return Boolean(env.CURSOR_AUTH_TOKEN?.trim() || env.CURSOR_API_KEY?.trim());
}

/**
 * @param {string} repo `owner/name` on GitHub
 * @param {RunCommand} [run]
 */
export function listOpenPullRequests(repo, run = spawnSync) {
  const [owner, name] = String(repo ?? '').split('/');
  if (!owner || !name) throw new Error('repo required as owner/name');
  if (originTokenPresent()) {
    const listed = run(
      'origin',
      [
        'pr',
        'list',
        '-R',
        originRepo(owner, name),
        '--state',
        'open',
        '--limit',
        '100',
        '--json',
        'number,createdAt,headRefName,labels,body',
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );
    if (listed.status === 0 && listed.stdout?.trim()) {
      return JSON.parse(listed.stdout).map(row => ({
        number: row.number,
        createdAt: row.createdAt,
        headRefName: row.headRefName,
        labels: (row.labels ?? []).map(l =>
          typeof l === 'string' ? l : l?.name
        ),
        autoMerge: false,
        body: row.body ?? '',
      }));
    }
  }
  const listed = run(
    'gh',
    [
      'api',
      '--paginate',
      `repos/${owner}/${name}/pulls?state=open&per_page=100`,
      '--jq',
      '.[] | {number, createdAt: .created_at, headRefName: .head.ref, labels: [.labels[].name], autoMerge: (.auto_merge != null), body: (.body // "")}',
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
  if (listed.status !== 0)
    throw new Error(`open PR list failed: ${(listed.stderr ?? '').trim()}`);
  return listed.stdout
    .split('\n')
    .filter(Boolean)
    .map(line => JSON.parse(line));
}
