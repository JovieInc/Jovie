import { execFileSync, spawn } from 'node:child_process';
import {
  accessSync,
  closeSync,
  constants,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import { crc32 } from 'node:zlib';

/**
 * Contract-faithful harness for workflow shell that calls the GitHub CLI
 * (JOV-7698). It runs the real `gh` binary, so argument grammar and `--jq`
 * evaluation are the CLI's own. Only the network is replaced: gh treats
 * `github.localhost` as a plain-HTTP host, and HTTP_PROXY routes that host to
 * a loopback server serving the caller's fixture routes. Nothing leaves the
 * machine and no token is real.
 */

export const GH_FAKE_HOST = 'github.localhost';

/**
 * Watchdog budget for one harnessed script. A healthy run takes seconds on a
 * workstation, but a loaded CI runner took 38 s for the TestFlight lease CLI
 * test and a fixed 20 s kill turned PR #24572 red with no code cause. CI gets
 * a CI-sized default; REAL_GH_HARNESS_TIMEOUT_MS overrides either default.
 */
export const REAL_GH_HARNESS_TIMEOUT_MS = Object.freeze({
  local: 20_000,
  ci: 90_000,
});

/** @param {Record<string, string | undefined>} [env] @returns {number} */
export function realGhHarnessTimeoutMs(env = process.env) {
  const raw = env.REAL_GH_HARNESS_TIMEOUT_MS?.trim();
  if (!raw)
    return env.CI && env.CI !== 'false'
      ? REAL_GH_HARNESS_TIMEOUT_MS.ci
      : REAL_GH_HARNESS_TIMEOUT_MS.local;
  if (!/^[1-9]\d*$/.test(raw))
    throw new Error(
      `REAL_GH_HARNESS_TIMEOUT_MS must be a positive integer, got ${JSON.stringify(raw)}`
    );
  return Number(raw);
}

function isExecutableFile(path) {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function isNativeExecutable(path, platform = process.platform) {
  if (!isExecutableFile(path)) return false;
  let fd;
  try {
    fd = openSync(path, 'r');
    const head = Buffer.alloc(4);
    if (readSync(fd, head, 0, head.length, 0) !== head.length) return false;
    if (platform === 'win32') return head.readUInt16BE() === 0x4d5a;
    const magic = head.toString('hex');
    if (platform === 'darwin')
      return [
        'feedface',
        'cefaedfe',
        'feedfacf',
        'cffaedfe',
        'cafebabe',
        'bebafeca',
        'cafebabf',
        'bfbafeca',
      ].includes(magic);
    return magic === '7f454c46';
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/**
 * Prefer native gh on PATH, then a native gh.real beside a shim. Never execute
 * wrappers: they can replace the fixture host and config with real settings.
 */
export function resolveRealGh() {
  const names = process.platform === 'win32' ? ['gh.exe', 'gh'] : ['gh'];
  const siblings = [];
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      const candidate = resolve(dir, name);
      if (isNativeExecutable(candidate)) return candidate;
      if (name === 'gh' && isExecutableFile(candidate))
        siblings.push(resolve(dir, 'gh.real'));
    }
  }
  return siblings.find(path => isNativeExecutable(path)) ?? null;
}

/** First line of `gh --version`, recorded as the exercised boundary version. */
export function realGhVersion(gh = resolveRealGh()) {
  if (!gh) return null;
  return execFileSync(gh, ['--version'], { encoding: 'utf8' }).split('\n')[0];
}

/** Reuse an installed CLI-only directory without copying a macOS executable. */
export function realGhOnlyDirectory(binary, platform = process.platform) {
  if (platform !== 'darwin') return null;
  try {
    const realBinary = realpathSync(binary);
    if (
      basename(realBinary) !== 'gh' ||
      !isNativeExecutable(realBinary, platform)
    )
      return null;
    const directory = dirname(realBinary);
    if (directory.includes(delimiter)) return null;
    const entries = readdirSync(directory);
    return entries.length === 1 && entries[0] === 'gh' ? directory : null;
  } catch {
    return null;
  }
}

/** Minimal stored (uncompressed) zip, so real `unzip` can read fixtures. */
export function storedZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = Buffer.from(name);
    const data = Buffer.from(text);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(centrals.length / 2, 8);
  end.writeUInt16LE(centrals.length / 2, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

/**
 * Run a bash script with the real gh against fixture routes.
 * `route(pathWithQuery)` returns `{ status?, headers?, body }` (string, Buffer or JSON
 * value) or null for a 404. Resolves with exit code, output and the API paths
 * gh actually requested.
 * @param {object} opts
 * @param {string} opts.script
 * @param {Record<string, string | undefined>} [opts.env]
 * @param {(path: string) => { status?: number, headers?: Record<string, string>, body: unknown } | null} opts.route
 * @param {string} [opts.gh]
 * @param {boolean} [opts.allowCallerGhOverride] Let a deliberate caller `gh`
 * fixture win for negative-control tests. Normal harness runs must leave this
 * false so host shims cannot replace the resolved real CLI.
 * @param {number} [opts.timeoutMs] Watchdog budget; defaults to
 * realGhHarnessTimeoutMs(). A fired watchdog resolves `timedOut: true`.
 */
export async function runWithRealGh({
  script,
  env = {},
  route,
  gh,
  allowCallerGhOverride = false,
  timeoutMs = realGhHarnessTimeoutMs(),
}) {
  const binary = gh ?? resolveRealGh();
  if (!binary) throw new Error('real gh binary is not installed');
  const requests = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, `http://api.${GH_FAKE_HOST}`);
    const path = `${url.pathname.replace(/^\//, '')}${url.search}`;
    requests.push(`${req.method} ${path}`);
    const hit = route(path);
    if (!hit) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end('{"message":"Not Found"}');
      return;
    }
    const raw =
      typeof hit.body === 'string' || Buffer.isBuffer(hit.body)
        ? hit.body
        : JSON.stringify(hit.body);
    res.writeHead(hit.status ?? 200, {
      'content-type': Buffer.isBuffer(raw)
        ? 'application/zip'
        : 'application/json',
      ...hit.headers,
    });
    res.end(raw);
  });
  await new Promise(done => server.listen(0, '127.0.0.1', () => done(null)));
  const address = /** @type {import('node:net').AddressInfo} */ (
    server.address()
  );
  const proxy = `http://127.0.0.1:${address.port}`;
  const home = mkdtempSync(join(tmpdir(), 'real-gh-harness-'));
  mkdirSync(join(home, 'config'));
  // The resolved binary must win `gh` lookup even when the caller supplies its
  // own PATH (e.g. to shadow `node`): a CLI-only dir is prepended after env
  // merge, leaving caller shadows for every other executable intact. On macOS,
  // Chrome can quarantine a newly copied binary, so reuse the installed real
  // executable when its directory contains only gh. Linux stages an absolute
  // symlink in a private directory, avoiding a binary copy per invocation.
  const installedGhDir = realGhOnlyDirectory(binary);
  const ownedGhDir = installedGhDir
    ? null
    : mkdtempSync(join(tmpdir(), 'real-gh-bin-'));
  const ghDir = installedGhDir ?? ownedGhDir;
  const basePath = process.env.PATH ?? '';
  const callerPath = env.PATH ?? basePath;
  const callerPrefix = callerPath.endsWith(basePath)
    ? callerPath.slice(0, callerPath.length - basePath.length)
    : '';
  const childPath = allowCallerGhOverride
    ? `${callerPrefix}${ghDir}${delimiter}${basePath}`
    : `${ghDir}${delimiter}${callerPath}`;
  try {
    if (ownedGhDir) {
      const stagedGh = join(
        ownedGhDir,
        process.platform === 'win32' ? 'gh.exe' : 'gh'
      );
      if (process.platform === 'linux') symlinkSync(resolve(binary), stagedGh);
      else copyFileSync(binary, stagedGh);
    }
    return await new Promise((done, fail) => {
      const child = spawn('bash', ['-c', script], {
        env: {
          HOME: home,
          GH_CONFIG_DIR: join(home, 'config'),
          GH_HOST: GH_FAKE_HOST,
          GH_TOKEN: 'harness-token',
          GH_ENTERPRISE_TOKEN: 'harness-token',
          GH_NO_UPDATE_NOTIFIER: '1',
          GH_PROMPT_DISABLED: '1',
          HTTP_PROXY: proxy,
          http_proxy: proxy,
          ...env,
          PATH: childPath,
        },
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', chunk => {
        stdout += chunk;
      });
      child.stderr.on('data', chunk => {
        stderr += chunk;
      });
      let timedOut = false;
      // Say so on the runner's stderr and in the result, so a real hang reads
      // as one instead of a bare `code: null`.
      const timer = setTimeout(() => {
        timedOut = true;
        const note = `real-gh harness killed after ${timeoutMs} ms (REAL_GH_HARNESS_TIMEOUT_MS sets the budget)\n`;
        stderr += note;
        process.stderr.write(note);
        child.kill('SIGKILL');
      }, timeoutMs);
      child.on('error', fail);
      child.on('close', code => {
        clearTimeout(timer);
        done({ code, timedOut, stdout, stderr, requests });
      });
    });
  } finally {
    server.close();
    rmSync(home, { recursive: true, force: true });
    if (ownedGhDir) rmSync(ownedGhDir, { recursive: true, force: true });
  }
}
