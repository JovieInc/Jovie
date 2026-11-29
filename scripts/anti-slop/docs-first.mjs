/**
 * ASR-047 docs-first: flag added code that hand-rolls what an installed
 * library or the platform already does in a line or two. Scans only lines a
 * PR adds (trusted base..head), so existing code is not re-litigated.
 *
 * Waive one line with a `docs-first-ok: <reason>` comment on it or the line
 * above. Waive the whole PR with a `Docs-first: <reason>` line in the PR body
 * saying why ours is meaningfully better. Library doc pointers live in
 * docs/agent-context/LIBRARY_DOCS.md.
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CODE = /\.(?:[cm]?[jt]sx?)$/u;
const SKIP =
  /(?:^|\/)(?:node_modules|dist|build|\.next|coverage|__tests__|__fixtures__|fixtures|vendor)\/|\.(?:test|spec|stories)\.[cm]?[jt]sx?$|\.d\.ts$|^scripts\/anti-slop\//u;
const WAIVE_LINE = /docs-first-ok:\s*\S/u;
const WAIVE_PR = /^\s*Docs-first:\s*\S.{8,}/imu;

/**
 * `needs` is a dependency that must be declared in the root or apps/web
 * package.json for the rule to fire; `platform` rules always fire.
 * `near` requires another added line within `window` lines above.
 */
export const RULES = Object.freeze([
  {
    id: 'debounce',
    needs: '@tanstack/react-pacer',
    pattern:
      /\bfunction\s+(?:debounce|throttle)\w*\s*[<(]|\b(?:const|let)\s+(?:debounce|throttle)\w*\s*=\s*(?:<|\(|function\b)/u,
    use: 'useDebouncedCallback / useThrottledCallback from @tanstack/react-pacer',
  },
  {
    id: 'effect-fetch',
    needs: '@tanstack/react-query',
    pattern: /\bfetch\(/u,
    near: /\buseEffect\(/u,
    window: 12,
    use: 'useQuery / useMutation from @tanstack/react-query (caching, dedupe, retries, abort)',
  },
  {
    id: 'deep-equal',
    needs: 'lodash-es',
    pattern:
      /\bfunction\s+(?:deep(?:Strict)?Equal|isDeepEqual|deepCompare)\s*[<(]|\b(?:const|let)\s+(?:deep(?:Strict)?Equal|isDeepEqual|deepCompare)\s*=/u,
    use: "isEqual from 'lodash-es' (or isDeepStrictEqual from 'node:util' on the server)",
  },
  {
    id: 'json-clone',
    platform: true,
    pattern: /\bJSON\.parse\(\s*JSON\.stringify\(/u,
    use: 'structuredClone(value)',
  },
  {
    id: 'random-id',
    platform: true,
    pattern: /\bMath\.random\(\)\s*\.toString\(\s*36\s*\)/u,
    use: 'crypto.randomUUID()',
  },
  {
    id: 'timeout-abort',
    platform: true,
    pattern:
      /\bsetTimeout\(\s*(?:\(\s*\)|\w+)\s*=>\s*\{?\s*\w+(?:\.current)?\.abort\(/u,
    use: 'AbortSignal.timeout(ms) (combine with AbortSignal.any([...]))',
  },
  {
    id: 'date-format',
    needs: 'date-fns',
    pattern: /\.getMonth\(\)\s*\+\s*1\b/u,
    use: "format(date, 'yyyy-MM-dd') from 'date-fns' (or Intl.DateTimeFormat)",
  },
]);

/** Added lines from a unified=0 diff, grouped per file with line numbers. */
export function parseAddedLines(diff) {
  const files = new Map();
  let file = null;
  let line = 0;
  for (const raw of diff.split('\n')) {
    if (raw.startsWith('+++ ')) {
      const path = raw.slice(4).replace(/^b\//u, '');
      file = path === '/dev/null' ? null : path;
      if (file && !files.has(file)) files.set(file, []);
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/u.exec(raw);
    if (hunk) {
      line = Number(hunk[1]);
      continue;
    }
    if (!file) continue;
    if (raw.startsWith('+')) {
      files.get(file).push({ line, text: raw.slice(1) });
      line += 1;
    }
  }
  return files;
}

/** Pure scan: files Map from parseAddedLines, deps Set of declared names. */
export function scanAddedLines(files, deps, { prBody = '' } = {}) {
  if (WAIVE_PR.test(prBody)) return [];
  const hits = [];
  for (const [file, lines] of files) {
    if (!CODE.test(file) || SKIP.test(file)) continue;
    lines.forEach((entry, index) => {
      const prev = lines[index - 1];
      const waived =
        WAIVE_LINE.test(entry.text) ||
        (prev && prev.line === entry.line - 1 && WAIVE_LINE.test(prev.text));
      if (waived || /^\s*(?:\/\/|\*|\/\*)/u.test(entry.text)) return;
      for (const rule of RULES) {
        if (!rule.platform && !deps.has(rule.needs)) continue;
        if (!rule.pattern.test(entry.text)) continue;
        if (rule.near) {
          const above = lines
            .slice(0, index + 1)
            .filter(other => entry.line - other.line <= rule.window);
          if (!above.some(other => rule.near.test(other.text))) continue;
        }
        hits.push({ file, line: entry.line, rule: rule.id, use: rule.use });
      }
    });
  }
  return hits;
}

const git = (root, args) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });

export function declaredDeps(root, ref) {
  const deps = new Set();
  for (const pkg of ['package.json', 'apps/web/package.json']) {
    let text;
    try {
      text = git(root, ['show', `${ref}:${pkg}`]);
    } catch {
      continue;
    }
    const json = JSON.parse(text);
    for (const key of ['dependencies', 'devDependencies', 'peerDependencies'])
      for (const name of Object.keys(json[key] ?? {})) deps.add(name);
  }
  return deps;
}

export function scanRange({ base, head, root = process.cwd(), prBody = '' }) {
  const diff = git(root, [
    'diff',
    '--unified=0',
    '--no-color',
    '--no-ext-diff',
    '--diff-filter=AM',
    `${base}...${head}`,
  ]);
  return scanAddedLines(parseAddedLines(diff), declaredDeps(root, head), {
    prBody,
  });
}

export function main(argv, options = {}) {
  const [base, head] = argv;
  if (!base || !/^[0-9a-f]{40}$/u.test(head ?? ''))
    throw new Error('Expected trusted base and full head SHA');
  const hits = scanRange({
    prBody: process.env.PR_BODY ?? '',
    ...options,
    base,
    head,
  });
  for (const hit of hits)
    process.stderr.write(
      `ASR-047 ${hit.file}:${hit.line} ${hit.rule}: the library or platform already does this. Use ${hit.use}. If ours is meaningfully better, add "docs-first-ok: <why>" on the line or a "Docs-first: <why>" line in the PR body.\n`
    );
  return hits.length ? 1 : 0;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  process.exitCode = main(process.argv.slice(2));
