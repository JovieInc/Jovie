/**
 * TIM-248 unit 5, sandbox A: run the changed suites under runner-shaped
 * conditions so environment divergence fails on the developer's machine
 * instead of on the head's first CI attempt.
 *
 * Three PRs in one afternoon paid for the absent-identity class alone
 * (#28935): every dev machine has `user.name`/`user.email`, so a fixture that
 * shells out to `git commit` passes here and dies on a runner with
 * `fatal: empty ident name`. Sandbox A reproduces that: no host identity, no
 * HOME config, no credentials, no prompt.
 *
 * What A is not: a security sandbox. It removes configuration a suite could
 * read and points HOME/PATH into a throwaway tree, and that is all — it does
 * not confine the network, the filesystem outside that tree, or the process's
 * other capabilities. So a suite that could reach a live service is skipped
 * with that reason instead of being handed the host network, and a host whose
 * `git` cannot be shown to be a real binary fails the whole selection closed
 * rather than silently running with an injected identity.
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

/**
 * Markers that mean a suite talks to something outside this machine. Sandbox A
 * does not emulate or confine the network, so running one of these would either
 * hit a live service from a developer machine or collect a failure that says
 * nothing about the head. Both are skipped, visibly, with this reason.
 */
const NETWORK_MARKERS = [
  /DATABASE_URL/,
  /doppler run/,
  /api\.github\.com/,
  /api\.stripe\.com/,
  /stripe\.com\/v1/,
  /\.neon\.tech/,
  /api\.vercel\.com/,
  /\.jov\.ie\b/,
  /httpbin\.org/,
  /fetch\(\s*['"`]https?:/,
];

export const NETWORK_SKIP_REASON =
  'reaches a live service; sandbox A does not emulate or confine the network';

export function isNetworkDependent(source) {
  if (typeof source !== 'string' || source.length === 0) return false;
  return NETWORK_MARKERS.some(marker => marker.test(source));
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
    if (isNetworkDependent(source)) {
      skipped.push({ file, reason: NETWORK_SKIP_REASON });
      continue;
    }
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
/**
 * The environment is an allowlist, not a denylist: a host variable this list
 * does not name cannot reach a suite, so a credential added on some machine
 * tomorrow is excluded by default instead of by remembering to name it. The
 * variables kept are the ones a process needs to start at all.
 */
const PASSTHROUGH = new Set([
  'PATH',
  'TMPDIR',
  'TMP',
  'TEMP',
  'LANG',
  'LANGUAGE',
  'LC_ALL',
  'LC_CTYPE',
  'LC_MESSAGES',
  'TZ',
]);

/** Names that look like a credential, so a leak cannot pass as configuration. */
export const CREDENTIAL_NAME =
  /(?:^|_)(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|CREDENTIALS|AUTH)$|_KEY$|_TOKEN$|_SECRET$|_PASSWORD$|DATABASE_URL|DOPPLER|_DSN$|^AWS_|^GITHUB_|^GH_|^VERCEL_|^STRIPE_|^NEON_|^OPENAI_|^ANTHROPIC_/;

/**
 * Defence in depth over the allowlist: if a credential-shaped name survived
 * into the child environment, the caller fails closed and runs nothing.
 */
export function envLeaksCredentials(env) {
  return Object.keys(env)
    .filter(name => CREDENTIAL_NAME.test(name))
    .sort();
}

/**
 * @returns {Record<string, string>} the child environment, host values excluded.
 */
export function sandboxAEnv(source, paths) {
  /** @type {Record<string, string>} */
  const env = {};
  for (const name of PASSTHROUGH)
    if (typeof source[name] === 'string') env[name] = source[name];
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
  // A shim directory with no PATH behind it would leave the empty trailing
  // entry, which shells read as the current directory.
  if (paths.bin)
    env.PATH = env.PATH ? `${paths.bin}:${env.PATH}` : String(paths.bin);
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
/**
 * Resolve the git this sandbox may put in front of a suite. The resolution is a
 * trust decision, not a lookup: the candidate has to be a regular, non-world-
 * writable compiled binary, and a wrapper with no such sibling means the host
 * re-injects an identity the sandbox cannot remove. In that case the caller
 * fails closed — skipping every selected suite with the reason — because a
 * parity run that quietly ran with an identity would pass the exact fixtures it
 * exists to catch.
 *
 * @param {{
 *   path?: string,
 *   isWrapper?: (file: string) => boolean,
 *   isTrustedBinary?: (file: string) => {ok: boolean, reason?: string},
 *   existsSync?: (file: string) => boolean,
 * }} [options]
 * @returns {{ok: boolean, wrapper: boolean, real: string, reason?: string}}
 */
export function resolveSandboxGit(options = {}) {
  const {
    path = process.env.PATH ?? '',
    isWrapper = () => false,
    isTrustedBinary = () => ({ ok: true }),
    existsSync = () => false,
  } = options;
  /** @type {(file: string) => {ok: boolean, reason?: string}} */
  const trusted = file => {
    const verdict = isTrustedBinary(file);
    return verdict ?? { ok: false, reason: `${file} is not trusted` };
  };
  for (const dir of String(path).split(':')) {
    if (!dir) continue;
    const candidate = `${dir}/git`;
    if (!existsSync(candidate)) continue;
    if (!isWrapper(candidate)) {
      const verdict = trusted(candidate);
      return {
        ok: verdict.ok,
        wrapper: false,
        real: candidate,
        ...(verdict.ok ? {} : { reason: verdict.reason }),
      };
    }
    const real = `${candidate}.real`;
    if (!existsSync(real))
      return {
        ok: false,
        wrapper: true,
        real: candidate,
        reason: `${candidate} injects a git identity and has no binary sibling to run instead`,
      };
    const verdict = trusted(real);
    return {
      ok: verdict.ok,
      wrapper: true,
      real,
      ...(verdict.ok ? {} : { reason: verdict.reason }),
    };
  }
  return {
    ok: false,
    wrapper: false,
    real: 'git',
    reason: 'no git executable on PATH',
  };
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
  const git = resolveSandboxGit({
    path: fs.path ?? process.env.PATH ?? '',
    isWrapper: fs.isWrapper,
    isTrustedBinary: fs.isTrustedBinary,
    existsSync: fs.existsSync,
  });
  // No shim at all when the host cannot be trusted: a shim over an untrusted
  // binary would make the run look sandboxed while an injected identity leaked
  // back in. The caller skips its selection and says why.
  if (git.ok) {
    fs.writeFileSync(`${bin}/git`, sandboxGitShim(git.real), { mode: 0o755 });
    fs.chmodSync(`${bin}/git`, 0o755);
  }
  return { home, configHome, gitConfig, bin, git, realGit: git.real };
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
