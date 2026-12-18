#!/usr/bin/env node
// Privacy lint: Betterleaks on the lines a change adds (ratchet), on the whole
// tree (sweep) or on the eval cases (eval). Tim White, 2026-12-06: keep private
// thoughts and chat conversations out of public git, plus a word lint "for
// pivate hsit" and hate words. 2026-12-17: design files are fine in public;
// personal non-company data, financial data and pay or raises are not.
//
// Rules: scripts/privacy/betterleaks.toml (public, structural) plus, when
// present, $JOVIE_PRIVATE_DIR/privacy/betterleaks.private.toml (JovieInc/Ops:
// offensive-word list and private terms, never in public git).
//
// Benchmark (2026-12-06, full tree, same rules, 4 vCPU): Betterleaks 2.4-4.0s,
// gitleaks 245s, woke 10.9s (word lists only), blocklint 11.3s (substring
// matches, 2116 false hits). A typical 20-commit PR range: Betterleaks 0.3s,
// gitleaks 3.1s. Betterleaks caught every seeded case with no false hit.
//
// Output never prints matched text: rule, file and line only.
//
//   node scripts/privacy/privacy-lint.mjs --base <sha>   lines added since <sha> (default mode)
//   node scripts/privacy/privacy-lint.mjs --full         every tracked file at HEAD
//   node scripts/privacy/privacy-lint.mjs --eval         public + private eval cases
//   options: --report <file.json>  --warn (exit 0 on findings)

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '../..');
export const BETTERLEAKS_VERSION = '1.10.1';
const PUBLIC_RULES = path.join(HERE, 'betterleaks.toml');

export function privateRulesPath(
  privateDir = process.env.JOVIE_PRIVATE_DIR || ''
) {
  if (!privateDir) return '';
  const p = path.join(privateDir, 'privacy', 'betterleaks.private.toml');
  return fs.existsSync(p) ? p : '';
}

// The private file holds only [[rules]] tables, so appending it is valid TOML.
export function buildConfig(outDir, privateDir) {
  const priv = privateRulesPath(privateDir);
  const parts = [fs.readFileSync(PUBLIC_RULES, 'utf8')];
  if (priv) parts.push(fs.readFileSync(priv, 'utf8'));
  const file = path.join(outDir, 'privacy-lint.toml');
  fs.writeFileSync(file, parts.join('\n'), { mode: 0o600 });
  return { file, private: Boolean(priv) };
}

export function resolveBinary() {
  if (process.env.BETTERLEAKS_BIN) return process.env.BETTERLEAKS_BIN;
  const found = spawnSync('bash', ['-c', 'command -v betterleaks'], {
    encoding: 'utf8',
  });
  const onPath = found.stdout.trim();
  if (found.status === 0 && onPath) {
    const v = spawnSync(onPath, ['version'], {
      encoding: 'utf8',
    }).stdout.trim();
    if (v === BETTERLEAKS_VERSION) return onPath;
  }
  return execFileSync(
    'bash',
    [
      path.join(ROOT, 'scripts/security/fetch-scanner.sh'),
      'betterleaks',
      BETTERLEAKS_VERSION,
    ],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    }
  ).trim();
}

function unquote(p) {
  if (!p.startsWith('"')) return p;
  try {
    return JSON.parse(p);
  } catch {
    return p.slice(1, -1);
  }
}

// Added lines of base..head, keyed by path, as [lineNumber, text]. Renames and
// copies count as the new path. Binary files appear with no lines, so path
// rules (design source files) still see them.
export function addedLines(base, head = 'HEAD', cwd = ROOT) {
  const git = (...a) =>
    execFileSync('git', ['-c', 'core.quotePath=false', ...a], {
      cwd,
      encoding: 'utf8',
      maxBuffer: 1 << 30,
    });
  const added = new Map();
  for (const p of git(
    'diff',
    '--name-only',
    '--diff-filter=AMRC',
    '-z',
    base,
    head
  ).split('\0'))
    if (p) added.set(p, []);
  let cur = null;
  let ln = 0;
  for (const line of git(
    'diff',
    '-U0',
    '--no-color',
    '--no-ext-diff',
    '--diff-filter=AMRC',
    base,
    head
  ).split('\n')) {
    if (line.startsWith('+++ ')) {
      const p = unquote(line.slice(4));
      cur = p === '/dev/null' ? null : p.replace(/^b\//, '');
      if (cur && !added.has(cur)) added.set(cur, []);
    } else if (line.startsWith('@@')) {
      const m = /\+(\d+)/.exec(line);
      ln = m ? Number(m[1]) : 0;
    } else if (cur && line.startsWith('+')) {
      added.get(cur).push([ln, line.slice(1)]);
      ln += 1;
    }
  }
  return added;
}

// Writes each path with only its added lines, at their own line numbers, so a
// finding points at the real file and line and old content never counts.
export function materialize(added, dir) {
  for (const [p, lines] of added) {
    const dest = path.join(dir, p);
    if (!dest.startsWith(dir + path.sep)) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const out = [];
    for (const [n, text] of lines) {
      while (out.length < n - 1) out.push('');
      out[n - 1] = text;
    }
    // An empty file is skipped by the scanner; a newline keeps path rules live.
    fs.writeFileSync(dest, out.length ? out.join('\n') : '\n');
  }
}

export function scan(bin, config, dir) {
  const report = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'privacy-lint-out-')),
    'report.json'
  );
  const r = spawnSync(
    bin,
    [
      'dir',
      '.',
      '-c',
      config,
      '--no-banner',
      '--no-color',
      '--redact',
      '-f',
      'json',
      '-r',
      report,
      '--exit-code',
      '0',
      '--max-target-megabytes',
      '5',
    ],
    { encoding: 'utf8', cwd: dir }
  );
  if (r.status !== 0)
    throw new Error(
      `betterleaks exited ${r.status}: ${(r.stderr || '').slice(-400)}`
    );
  const raw = JSON.parse(fs.readFileSync(report, 'utf8') || '[]');
  return raw.map(f => ({
    rule: f.RuleID,
    file: path.relative(dir, path.resolve(dir, f.File)),
    line: f.StartLine || 0,
  }));
}

function treeAtHead(dir) {
  const tar = spawnSync(
    'bash',
    ['-c', `git -C "${ROOT}" archive HEAD | tar -x -C "${dir}"`],
    { stdio: 'inherit' }
  );
  if (tar.status !== 0) throw new Error('git archive failed');
}

function caseResults(bin, config, cases, work) {
  return cases.map((c, i) => {
    const dir = path.join(work, `case-${i}`);
    fs.mkdirSync(path.dirname(path.join(dir, c.path)), { recursive: true });
    fs.writeFileSync(path.join(dir, c.path), c.text || '\n');
    return {
      id: c.id,
      expect: c.expect,
      flagged: scan(bin, config, dir).length > 0,
    };
  });
}

function summary(lines) {
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
}

async function main(argv) {
  const arg = name => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const mode = argv.includes('--eval')
    ? 'eval'
    : argv.includes('--full')
      ? 'full'
      : 'diff';
  const warn = argv.includes('--warn');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'privacy-lint-'));
  const privateDir = process.env.JOVIE_PRIVATE_DIR || '';
  const config = buildConfig(work, privateDir);
  if (!config.private) {
    const msg =
      'privacy-lint: private word lists unavailable (JOVIE_PRIVATE_DIR); public rules only';
    if (process.env.PRIVACY_LINT_REQUIRE_PRIVATE === 'true') {
      console.error(`::error::${msg}`);
      return 1;
    }
    console.log(`::warning::${msg}`);
  }
  const bin = resolveBinary();
  const t0 = Date.now();

  if (mode === 'eval') {
    const { loadCases, grade } = await import('./privacy-audit.mjs');
    // Cases marked layer "model" need judgment (a founder quote, a role-tagged export);
    // the model audit owns them, the lint does not.
    const cases = loadCases(config.private ? privateDir : '').filter(
      c => c.layer !== 'model'
    );
    const g = grade(
      caseResults(bin, config.file, cases, path.join(work, 'cases'))
    );
    console.log(
      `privacy-lint eval: ${cases.length} cases, recall ${g.recall.toFixed(2)}, precision ${g.precision.toFixed(2)}${g.misses.length ? `, misses ${g.misses.join(', ')}` : ''}`
    );
    summary([
      `### Privacy lint eval`,
      `${cases.length} cases: recall ${g.recall.toFixed(2)}, precision ${g.precision.toFixed(2)}`,
    ]);
    return g.recall === 1 && g.precision === 1 ? 0 : 1;
  }

  const target = path.join(work, 'target');
  fs.mkdirSync(target);
  if (mode === 'full') {
    treeAtHead(target);
  } else {
    const ref = arg('--base');
    const resolved =
      ref && /^[\w./~^@-]+$/.test(ref)
        ? spawnSync(
            'git',
            ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`],
            { cwd: ROOT, encoding: 'utf8' }
          )
        : null;
    const base = resolved?.status === 0 ? resolved.stdout.trim() : '';
    if (!base) {
      console.error(
        '::error::privacy-lint: --base <commit> is required in diff mode and must resolve'
      );
      return 2;
    }
    materialize(addedLines(base), target);
  }
  const findings = scan(bin, config.file, target);
  const seconds = ((Date.now() - t0) / 1000).toFixed(1);
  for (const f of findings) {
    console.log(
      `::error file=${f.file}${f.line ? `,line=${f.line}` : ''}::privacy-lint rule=${f.rule} at ${f.file}:${f.line} (value withheld)`
    );
  }
  const report = arg('--report');
  if (report)
    fs.writeFileSync(
      report,
      JSON.stringify(
        { mode, private: config.private, seconds: Number(seconds), findings },
        null,
        2
      )
    );
  console.log(
    `privacy-lint scanned ${mode === 'full' ? 'tree' : 'added lines'} in ${seconds}s: ${findings.length} finding(s)`
  );
  summary([
    `### Privacy lint (${mode})`,
    `${findings.length} finding(s) in ${seconds}s${config.private ? '' : ' (public rules only)'}`,
  ]);
  if (findings.length) {
    console.log(
      'Move private material to JovieInc/Ops jovie-private/ (see docs/privacy/README.md). Rules: scripts/privacy/betterleaks.toml.'
    );
    return warn ? 0 : 1;
  }
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then(
    code => process.exit(code),
    err => {
      console.error(`::error::privacy-lint: ${err.message}`);
      process.exit(2);
    }
  );
}
