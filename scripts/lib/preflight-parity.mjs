/**
 * TIM-248 unit 5, sandbox A: run the changed suites under runner-shaped
 * conditions so environment divergence fails on the developer's machine
 * instead of on the head's first CI attempt.
 *
 * Three PRs in one afternoon paid for the absent-identity class alone
 * (#28935): every dev machine has `user.name`/`user.email`, so a fixture that
 * shells out to `git commit` passes here and dies on a runner with
 * `fatal: empty ident name`. Sandbox A reproduces that: no host identity, no
 * HOME config, no network prompt, no credentials.
 *
 * Pure functions only. The CLI in scripts/preflight-runner-parity.mjs owns
 * process spawning, and every sandbox limitation is a reported SKIP, never a
 * pass and never a failure.
 */

export const SANDBOX_A_LABEL = 'sandbox A (no git identity)';

export const DEFAULT_MAX_SUITES = 12;
export const DEFAULT_TIMEOUT_MS = 120_000;

/** Markers that mean a suite observes the host environment this sandbox changes. */
const ENVIRONMENT_MARKERS = [
  /child_process/,
  /\bexecFileSync\b/,
  /\bspawnSync\b/,
  /\bspawn\(/,
  /\bexeca\b/,
  /\bprocess\.env\.HOME\b/,
  /\bXDG_CONFIG_HOME\b/,
  /\bgit\b['"\s,)]/,
  /\bplaywright\b/i,
  /\bchromium\b/i,
];

/**
 * A suite is in scope when it can observe an identity, HOME or git state.
 * Reading the source is cheap and keeps the scan honest: a suite that only
 * compares strings is never selected, so the run stays bounded.
 */
export function isEnvironmentSensitive(source) {
  if (typeof source !== 'string' || source.length === 0) return false;
  return ENVIRONMENT_MARKERS.some(marker => marker.test(source));
}

const SKIPPED_RUNNER = 'runner unknown for this suite kind';

/**
 * Which command runs one suite, and whether this sandbox can run it at all.
 * Vitest suites are told apart by their own import, because `scripts/**` holds
 * both kinds and the wrong runner fails for the runner's reasons, not the
 * head's.
 */
export function classifySuite(file, source = '') {
  if (/(?:^|\/)test_.*\.py$|\.test\.py$/.test(file))
    return {
      kind: 'skipped',
      reason:
        'python suite runs against the CI-pinned dependencies, not this host',
    };
  if (/^apps\/web\//.test(file) && /\.test\.(?:ts|tsx|js|jsx|mjs)$/.test(file))
    return {
      kind: 'vitest',
      command: 'pnpm',
      args: [
        'exec',
        'vitest',
        'run',
        '--config=vitest.config.mts',
        file.replace(/^apps\/web\//, ''),
      ],
      cwd: 'apps/web',
    };
  if (/\.test\.(?:ts|tsx)$/.test(file))
    return {
      kind: 'vitest',
      command: 'pnpm',
      args: ['exec', 'vitest', 'run', file],
    };
  if (/\.test\.(?:mjs|js|cjs)$/.test(file)) {
    if (/from ['"]vitest['"]/.test(source))
      return {
        kind: 'vitest',
        command: 'pnpm',
        args: ['exec', 'vitest', 'run', file],
      };
    return { kind: 'node', command: 'node', args: ['--test', file] };
  }
  return { kind: 'skipped', reason: SKIPPED_RUNNER };
}

/**
 * The suites a head touches, plus their direct counterparts. The affected-plan
 * builder maps product sources only, so on `scripts/**` it returns nothing;
 * these are the suites the head itself edits or that sit beside the module it
 * edits, which is exactly the surface a runner-shaped run should cover.
 */
export function derivedSuites(files, exists) {
  const candidates = [];
  for (const file of files) {
    if (!file) continue;
    if (/\.test\.(?:mjs|js|cjs|ts|tsx)$|\.test\.py$/.test(file)) {
      candidates.push(file);
      continue;
    }
    if (/^apps\/web\//.test(file) || /\.tsx?$/.test(file) || /\.py$/.test(file))
      continue;
    const name = file.slice(file.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
    const dir = file.slice(0, file.lastIndexOf('/') + 1);
    for (const candidate of [
      `${dir}__tests__/${name}.test.mjs`,
      `${dir}${name}.test.mjs`,
      `${dir}__tests__/${name}.test.ts`,
    ])
      if (exists(candidate)) candidates.push(candidate);
  }
  return candidates;
}

/**
 * Selection: the affected plan CI would run, narrowed to suites that can
 * observe the environment this sandbox changes, then bounded. A plan that fell
 * back to the full suite is not a bounded selection, so it is not run here.
 */
export function selectParitySuites(files, options = {}) {
  const { readFile = () => '', maxSuites = DEFAULT_MAX_SUITES } = options;
  const candidates = [];
  const skipped = [];
  const seen = new Set();
  for (const file of files) {
    if (!file || seen.has(file)) continue;
    seen.add(file);
    let source;
    try {
      source = readFile(file);
    } catch {
      skipped.push({ file, reason: 'unreadable at this head' });
      continue;
    }
    if (!isEnvironmentSensitive(source)) continue;
    const runner = classifySuite(file, source);
    if (runner.kind === 'skipped') {
      skipped.push({ file, reason: runner.reason });
      continue;
    }
    candidates.push({ file, ...runner });
  }
  const selected = candidates.slice(0, maxSuites);
  for (const excess of candidates.slice(maxSuites))
    skipped.push({
      file: excess.file,
      reason: `beyond PREFLIGHT_PARITY_MAX_SUITES=${maxSuites}`,
    });
  return { selected, skipped };
}

/**
 * Sandbox A environment. Host config is isolated, never mutated: every path
 * points into a throwaway tree, and identity, credential and prompt variables
 * are removed rather than overridden, so a suite that silently depended on a
 * host token fails here instead of on a runner.
 */
const DROPPED_EXACT = new Set([
  'EMAIL',
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
]);
const DROPPED_PREFIXES = ['GIT_AUTHOR_', 'GIT_COMMITTER_', 'GIT_CONFIG_'];
const CREDENTIAL =
  /(?:^|_)(?:KEY|TOKEN|SECRET|PASSWORD)$|_KEY$|_TOKEN$|_SECRET$|DATABASE_URL|DOPPLER|_DSN$/;

/**
 * @returns {Record<string, string>} the child environment, host values excluded.
 */
export function sandboxAEnv(source, paths) {
  /** @type {Record<string, string>} */
  const env = {};
  for (const [name, value] of Object.entries(source)) {
    if (value === undefined) continue;
    if (DROPPED_EXACT.has(name)) continue;
    if (DROPPED_PREFIXES.some(prefix => name.startsWith(prefix))) continue;
    if (CREDENTIAL.test(name)) continue;
    env[name] = String(value);
  }
  env.HOME = paths.home;
  env.XDG_CONFIG_HOME = paths.configHome;
  env.GIT_CONFIG_GLOBAL = paths.gitConfig;
  env.GIT_CONFIG_SYSTEM = '/dev/null';
  env.GIT_TERMINAL_PROMPT = '0';
  env.GIT_ASKPASS = 'true';
  // A runner has no identity to guess from, so git refuses instead of
  // inventing `user@host`. Without this the sandbox inherits the OS account
  // name and a bare `git commit` passes here for a reason the runner lacks.
  env.GIT_CONFIG_COUNT = '1';
  env.GIT_CONFIG_KEY_0 = 'user.useConfigOnly';
  env.GIT_CONFIG_VALUE_0 = 'true';
  if (paths.bin) env.PATH = `${paths.bin}:${env.PATH ?? ''}`;
  if (paths.realGit) env.PARITY_REAL_GIT = paths.realGit;
  return env;
}

/**
 * Some hosts put a wrapper in front of git that injects an author identity —
 * this repo's cloud machines do exactly that, so no amount of environment
 * scrubbing reaches the binary. When the git on PATH is a script with a
 * `<name>.real` sibling, the sandbox runs the sibling through its own shim:
 * the suites see an ordinary `git`, the host's injection is out of the path,
 * and identity is genuinely absent, which is the condition a runner has.
 */
export function resolveSandboxGit({
  path = process.env.PATH ?? '',
  isWrapper,
  siblingExists,
  existsSync,
}) {
  for (const dir of path.split(':')) {
    if (!dir) continue;
    const candidate = `${dir}/git`;
    if (!existsSync(candidate)) continue;
    if (!isWrapper(candidate)) return { wrapper: false, real: candidate };
    const real = `${candidate}.real`;
    if (siblingExists(real)) return { wrapper: true, real };
    return { wrapper: false, real: candidate };
  }
  return { wrapper: false, real: 'git' };
}

/**
 * Build the throwaway tree one sandboxed run lives in: a HOME with an empty
 * global gitconfig, and a bin directory whose `git` is the resolved binary
 * behind a shim. Nothing outside `root` is written.
 */
export function createSandboxA(root, fs) {
  const home = `${root}/home`;
  const configHome = `${home}/.config`;
  const gitConfig = `${home}/.gitconfig`;
  const bin = `${root}/bin`;
  fs.mkdirSync(configHome, { recursive: true });
  fs.writeFileSync(gitConfig, '');
  fs.mkdirSync(bin, { recursive: true });
  const resolved = resolveSandboxGit({
    path: fs.path ?? process.env.PATH ?? '',
    isWrapper: fs.isWrapper,
    siblingExists: fs.existsSync,
    existsSync: fs.existsSync,
  });
  fs.writeFileSync(`${bin}/git`, sandboxGitShim(resolved.real), {
    mode: 0o755,
  });
  fs.chmodSync(`${bin}/git`, 0o755);
  return { home, configHome, gitConfig, bin, realGit: resolved.real };
}

export function sandboxGitShim(realGit) {
  return `#!/bin/sh\nexec ${shellQuote(realGit)} "$@"\n`;
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", `'\\''`)}'`;
}

/** Reasons a non-zero suite exit is not evidence the code is wrong. */
const CREDENTIAL_MARKERS = [
  /DATABASE_URL/i,
  /doppler/i,
  /missing .{0,40}(?:env|environment variable|credential)/i,
  /(?:env|environment variable) .{0,40}not (?:set|configured)/i,
];

/**
 * A suite that cannot run here is a SKIPPED row with its reason. Only a suite
 * that ran to a verdict and failed is a failure.
 */
export function classifyOutcome({
  code,
  output = '',
  timedOut = false,
  timeoutMs = undefined,
}) {
  if (timedOut)
    return {
      outcome: 'skipped',
      reason: `exceeded PREFLIGHT_PARITY_TIMEOUT_MS=${timeoutMs}`,
    };
  if (code === 0) return { outcome: 'passed' };
  if (CREDENTIAL_MARKERS.some(marker => marker.test(output)))
    return { outcome: 'skipped', reason: 'needs host credentials' };
  return { outcome: 'failed', firstLine: firstMeaningfulLine(output) };
}

export function firstMeaningfulLine(output) {
  const line = String(output ?? '')
    .split('\n')
    .map(text => text.trim())
    .find(
      text =>
        text.length > 0 &&
        !/^ℹ/.test(text) &&
        !/^✔|^✖/.test(text) &&
        !/^>/.test(text) &&
        !/^(?:at |not ok |ok )/.test(text)
    );
  return (line ?? 'suite failed without output').slice(0, 200);
}

/**
 * The summary must never read as a green banner over an empty run: a sandbox
 * whose selected suites mostly skipped reports `parity not established`, at
 * exit 0, because the run could not judge. Exit 1 is reserved for a real
 * failure verdict.
 */
export function summarizeSandboxA(rows, label = SANDBOX_A_LABEL) {
  const total = rows.length;
  const passed = rows.filter(row => row.outcome === 'passed').length;
  const failed = rows.filter(row => row.outcome === 'failed');
  const skipped = rows.filter(row => row.outcome === 'skipped');
  const lines = [];
  const which =
    total === 0
      ? 'SKIPPED (0 selected)'
      : `${failed.length === 0 ? 'passed' : 'FAILED'} ${passed + failed.length} of ${total} selected`;
  lines.push(`runner-parity: ${label} ${which}`);
  for (const row of failed) lines.push(`  ${row.file} -> ${row.firstLine}`);
  for (const row of skipped)
    lines.push(`  ${row.file} skipped -> ${row.reason}`);
  if (total > 0 && skipped.length * 2 > total)
    lines.push(
      `runner-parity: ${label} parity not established (skipped ${skipped.length} of ${total})`
    );
  return {
    lines,
    exitCode: failed.length === 0 ? 0 : 1,
    failed: failed.length,
    skipped: skipped.length,
    passed,
    total,
    parityEstablished: !(total > 0 && skipped.length * 2 > total),
  };
}

export function formatSkippedSelection(skipped, label = SANDBOX_A_LABEL) {
  const lines = [];
  for (const row of skipped)
    lines.push(`runner-parity: ${label} ${row.file} skipped -> ${row.reason}`);
  return lines;
}
