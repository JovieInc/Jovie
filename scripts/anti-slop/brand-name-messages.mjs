/** Scan PR metadata and commit messages independently so fences cannot leak. */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXCEPTIONS, scanText, stripCommitScopes } from './brand-name.mjs';

/** ASR-036 over PR title and body: the one check CI and pnpm pr:open both run. */
export function scanPullRequestMetadata({
  title = '',
  body = '',
  exceptions = EXCEPTIONS,
}) {
  return scanSections(
    [
      ['PR title', title],
      ['PR body', body],
    ],
    exceptions
  );
}

function scanSections(sections, exceptions) {
  return sections.flatMap(([file, text]) =>
    scanText(stripCommitScopes(text ?? ''), { file, prose: true, exceptions })
  );
}

export function scanPullRequestText({
  title = '',
  body = '',
  base,
  head,
  root = process.cwd(),
  exceptions = EXCEPTIONS,
}) {
  const commits = execFileSync(
    'git',
    ['log', '--format=%H%x00%B%x00', `${base}..${head}`],
    {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    }
  ).split('\0');
  const sections = [];
  for (let i = 0; i + 1 < commits.length; i += 2)
    sections.push([`commit ${commits[i].trim()}`, commits[i + 1]]);
  return [
    ...scanPullRequestMetadata({ title, body, exceptions }),
    ...scanSections(sections, exceptions),
  ];
}

/** What to write instead, per hit kind, so the first run names the repair. */
export const FIX_HINT = {
  casing: 'write "Jovie" with a capital J',
  misspelling: 'write "Jovie"',
  domain: 'link jov.ie; jovie.com and jovie.io name the other company',
  'jovi-outside-agent-context': 'write "Jovie" unless "Jovi" names the agent',
};

/** One line naming the hit and its repair, shared by CI output and pr:open. */
export function describeHit(hit) {
  return `ASR-036 ${hit.file}:${hit.line} ${hit.kind} "${hit.text}": fix: ${FIX_HINT[hit.kind] ?? 'use the canonical brand "Jovie"'}`;
}

export function main(argv, options = {}) {
  const [base, head] = argv;
  if (!base || !/^[0-9a-f]{40}$/u.test(head ?? ''))
    throw new Error('Expected trusted base and full head SHA');
  const hits = scanPullRequestText({
    title: process.env.PR_TITLE,
    body: process.env.PR_BODY,
    ...options,
    base,
    head,
  });
  for (const hit of hits)
    process.stderr.write(
      `ASR-036 ${hit.file}:${hit.line} ${hit.kind} "${hit.text}": ${hit.context}\n` +
        `  fix: ${FIX_HINT[hit.kind] ?? 'use the canonical brand "Jovie"'}, in ${hit.file} line ${hit.line} quoted above.\n`
    );
  if (hits.length)
    process.stderr.write(
      '  PR metadata is not a repository file: edit the text named above (PR title, PR body, or that commit message) and Source Validation re-runs this guard on the edit.\n'
    );
  return hits.length ? 1 : 0;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  process.exitCode = main(process.argv.slice(2));
