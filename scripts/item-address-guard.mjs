// JOV-9701. Keep legacy expressions working while callers move to the item
// resolver. The allowance belongs to a specific expression in a specific file.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { stripComments, tighten, violations } from './price-literal-guard.mjs';

const ledger = 'scripts/lib/item-address-guard.ratchet.json';
const scope =
  /^apps\/(?:web\/(?:app|components|lib|hooks)|ios|macos|desktop)\/.+\.(?:[mc]?[jt]sx?|swift)$/u;
const tests =
  /(?:^|\/)(?:__tests__|tests?|[^/]*Tests|__snapshots__)\/|\.(?:test|spec|stories)\.|Tests?\.swift$/iu;
export function scannable(file) {
  return (
    scope.test(file) &&
    !tests.test(file) &&
    file !== 'apps/web/lib/library/item-link.ts'
  );
}

// Match absolute URLs, reserved item prefixes and relative artist/slug pairs.
// Keep the expression in the identity so replacing a release with a short
// code in the same file cannot spend the old allowance.
const address =
  /(?:https:\/\/jov\.ie\/|\$\{(?:[\w.]+\.)?(?:BASE_URL|baseUrl|baseURL)\}\/|\\\([\w.]*[bB]aseURL\)\/|(?<=["'`}])\/(?=(?:s|p|a|l|drop|e|r)\/|(?:\$\{[^}]+\}|\\\([^)]+\))\/(?:merch\/|\$\{|\\\()))[^\s"'`<>]*/gu;
const fixed =
  /^\/(?:$|[#?]|\.\.\.|…|(?:\.well-known|favicon\.ico|llms(?:-full)?\.txt|openapi\.json|og|sitemap\.xml|investor-portal|claim|report|start|pay|alternatives|playlists|support|legal|privacy|terms|changelog|about|pricing|blog|download|developers|careers|contact|press|security|help|docs|app|api|auth|onboarding|signin|signup|login|dashboard|settings|billing|waitlist|brand|integrations|product|compare|solutions|values|engineering|smart-links|artists|go|out)(?:[/?#)\\]|[.]$|$))/u;
export function expressions(source) {
  return (stripComments(source).match(address) ?? []).filter(
    value =>
      !/^\/[a-z]+\/\[/u.test(value) &&
      !fixed.test(
        value.slice(value.indexOf('/', value.startsWith('https:') ? 8 : 0))
      )
  );
}

export function scan(root, files) {
  const counts = {};
  for (const file of files) {
    if (!scannable(file)) continue;
    for (const value of expressions(readFileSync(join(root, file), 'utf8'))) {
      const site = `${file}  ${value}`;
      counts[site] = (counts[site] ?? 0) + 1;
    }
  }
  return counts;
}

function main() {
  const git = (...args) =>
    execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
  const root = git('rev-parse', '--show-toplevel').trim();
  const files = git(
    '-C',
    root,
    'ls-files',
    '-z',
    'apps/web',
    'apps/ios',
    'apps/macos',
    'apps/desktop'
  ).split('\0');
  const counts = scan(root, files);
  const path = join(root, ledger);
  // A minimal source checkout without a ledger allows zero legacy sites.
  const entries = existsSync(path)
    ? JSON.parse(readFileSync(path, 'utf8')).entries
    : {};
  // A PR cannot increase its allowance by editing the ledger alongside code.
  // The initial rollout (and source archives) have no base ledger.
  const base = 'origin/main:' + ledger;
  if (spawnSync('git', ['cat-file', '-e', base]).status === 0) {
    const previous = JSON.parse(git('show', base)).entries;
    if (violations(entries, previous).length) {
      console.error('Item address allowances can only shrink.');
      return 1;
    }
  }
  if (process.argv.includes('--write')) {
    writeFileSync(
      path,
      `${JSON.stringify({ entries: tighten(counts, entries) }, null, 2)}\n`
    );
  }
  const bad = violations(counts, entries);
  for (const { file, found, allowed } of bad)
    console.error(`${file}: ${found} found, ${allowed} allowed`);
  if (bad.length) {
    console.error(
      'Use the shared item resolver. See canon/PRODUCT.md#item-addresses (JOV-9701).'
    );
    return 1;
  }
  return 0;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  process.exitCode = main();
