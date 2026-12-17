import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectCatalogVisibleSkills } from '../skill-catalog.mjs';
import { coveredSkills } from './coverage.mjs';
import { green, proxyPass } from './proxy.mjs';
import { privateSkills } from './release.mjs';
import { loadCases } from './route.mjs';

export function affected(path, text, changed) {
  const directory = dirname(path);
  if (changed.some(file => file.startsWith(`${directory}/`))) return true;
  for (const match of text.matchAll(/\]\(([^)#\s]+)|`([^`\s]+)`/g)) {
    const ref = match[1] ?? match[2];
    if (
      changed.includes(normalize(join(directory, ref))) ||
      changed.includes(normalize(ref))
    )
      return true;
  }
  return false;
}

export function requireReceipts(rows, receipts, head) {
  if (receipts.length !== rows.length) throw new Error('Missing proxy receipt');
  for (const [index, row] of rows.entries()) {
    const receipt = receipts[index];
    if (
      !green(receipt) ||
      receipt.head !== head ||
      receipt.skill !== row.name ||
      receipt.repo !== row.repo ||
      receipt.tasks !== row.tasks.length ||
      receipt.green !== true
    )
      throw new Error(`Missing or red proxy receipt: ${row.name}`);
  }
}

function selected(repo, base, head) {
  if (
    !['jovie', 'summer-config'].includes(repo) ||
    ![base, head].every(sha => /^[0-9a-f]{40}$/.test(sha))
  )
    throw new Error('Invalid evaluation scope');
  const git = (...args) =>
    execFileSync('git', args, {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    });
  if (git('rev-parse', 'HEAD').trim() !== head)
    throw new Error('Checkout is not the requested head');
  const changed = git('diff', '--no-renames', '--name-only', '-z', base, head)
    .split('\0')
    .filter(Boolean);
  const tracked = new Set(
    git('ls-tree', '-r', '-z', head)
      .split('\0')
      .filter(line => line.startsWith('100'))
      .map(line => line.split('\t')[1])
  );
  const read = path => {
    if (!tracked.has(path))
      throw new Error('Only regular tracked skill files can be evaluated');
    return git('show', `${head}:${path}`);
  };
  const catalog = repo === 'jovie' ? collectCatalogVisibleSkills() : [];
  const rows =
    repo === 'jovie'
      ? coveredSkills(
          catalog,
          loadCases(),
          JSON.parse(read('scripts/skill-evals/release-cases.json'))
        )
      : privateSkills('.');
  const matches = [];
  for (const row of rows) {
    const paths = catalog.find(skill => skill.name === row.name)?.paths ?? [
      row.path,
    ];
    const sources = new Set();
    for (const alias of paths) {
      const path = relative(process.cwd(), realpathSync(alias));
      if (sources.has(path)) continue;
      const text = read(path);
      if (
        !affected(path, text, changed) &&
        !affected(alias, text, changed) &&
        !changed.includes(dirname(alias))
      )
        continue;
      sources.add(path);
      const files = changed.filter(
        file =>
          file !== path &&
          file.startsWith(`${dirname(path)}/`) &&
          tracked.has(file) &&
          /\.(md|txt|ya?ml|json|ts|mjs|py|sh)$/i.test(file)
      );
      if (row.name === 'design-system')
        files.push(join(dirname(path), 'guides/components.md'));
      matches.push({
        ...row,
        repo,
        text: [text, ...[...new Set(files)].map(read)].join('\n\n'),
      });
    }
  }
  return matches;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [repo, base, head, file, cap] = process.argv.slice(2);
  const rows = selected(repo, base, head);
  if (rows.length) {
    await proxyPass({ rows, head, file, limit: Math.min(Number(cap), 24) });
    const receipts = readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map(line => JSON.parse(line));
    requireReceipts(rows, receipts, head);
  }
  console.log(`Verified ${rows.length} changed skill proxy receipts`);
}
