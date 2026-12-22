// Preload (node --import) that records every repository path a process
// touches outside its own package, so a merge-group unit shard can key its
// result on the root files it actually read (JOV-17598). Active only when
// JOVIE_ROOT_READ_TRACE_DIR and JOVIE_ROOT_READ_TRACE_ROOT are set. Each new
// path is appended synchronously, so a worker killed mid-run keeps its trace.
// Children inherit the preload; anything this file cannot see into (a
// non-node child, a worker thread, fs.glob) is written as "opaque", which
// forces that test file, or the whole shard outside a test file, to run.

import childProcess from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import workerThreads from 'node:worker_threads';

const TRACE_DIR = process.env.JOVIE_ROOT_READ_TRACE_DIR;
const TRACE_ROOT = process.env.JOVIE_ROOT_READ_TRACE_ROOT;
const TRACE_PACKAGE = process.env.JOVIE_ROOT_READ_TRACE_PACKAGE || '';
// A child spawned by a test file inherits that file's attribution.
const INHERITED_TEST_FILE = process.env.JOVIE_ROOT_READ_TRACE_FILE || '';
const PRELOAD_URL = import.meta.url;
const IGNORED_SEGMENTS = new Set(['node_modules', '.git', '.turbo']);

export function classifyTracePath(absolutePath, root, packageDir) {
  const relative = path.relative(root, absolutePath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    return null;
  }
  const segments = relative.split(path.sep);
  if (segments.some(segment => IGNORED_SEGMENTS.has(segment))) return null;
  const posix = segments.join('/');
  if (
    packageDir &&
    (posix === packageDir || posix.startsWith(`${packageDir}/`))
  ) {
    return null;
  }
  return posix;
}

const SHELL_UNQUOTED_META = new Set([...'|&;<>()$`*?[]{}~\n']);
const SHELL_SHELLS = new Set(['sh', 'bash', 'dash']);
const NODE_NAMES = new Set(['node', 'node.exe']);
// Turbo only hashes and schedules; its file inputs are the package graph that
// the --affected selection already keys. Its task children must inherit the
// trace through the passThroughEnv entries in turbo.json.
const GRAPH_RUNNERS = new Set(['turbo']);
// Commands whose output never depends on repository files.
const REPO_INDEPENDENT = new Set([
  'date',
  'hostname',
  'nproc',
  'ps',
  'sleep',
  'true',
  'false',
  'uname',
  'whoami',
]);

export function isTracedCommand(
  command,
  { execPath = process.execPath, binDirs = [] } = {}
) {
  if (typeof command !== 'string' || !command) return false;
  if (command === execPath) return true;
  const base = path.basename(command);
  if (
    NODE_NAMES.has(base) ||
    GRAPH_RUNNERS.has(base) ||
    REPO_INDEPENDENT.has(base)
  )
    return true;
  const normalized = command.split(path.sep).join('/');
  if (normalized.includes('/node_modules/.bin/')) return true;
  if (
    !command.includes('/') &&
    binDirs.some(dir => fs.existsSync(path.join(dir, command)))
  ) {
    return true;
  }
  return false;
}

// Returns the command a simple shell line runs, or null when the line could
// run anything else (pipes, substitutions, globs, redirections, lists).
export function shellCommandHead(commandLine) {
  if (typeof commandLine !== 'string') return null;
  let quote = null;
  let escaped = false;
  for (const char of commandLine) {
    if (escaped) {
      if (char === '\n') return null;
      escaped = false;
    } else if (quote === "'") {
      if (char === "'") quote = null;
    } else if (quote === '"') {
      if (char === '"') quote = null;
      else if (char === '$' || char === '`' || char === '\\') return null;
    } else if (char === '\\') {
      escaped = true;
    } else if (char === "'" || char === '"') {
      quote = char;
    } else if (SHELL_UNQUOTED_META.has(char)) {
      return null;
    }
  }
  if (quote || escaped) return null;
  const head = commandLine
    .trim()
    .split(/\s+/)[0]
    ?.replace(/^['"]|['"]$/g, '');
  if (!head || head.includes('=')) return null;
  return head;
}

// pnpm and npm run scripts through `sh -c "<script>"`; a simple line whose
// command is itself traced keeps the trace (the shell passes env through).
export function isTracedShellInvocation(file, args, options) {
  if (!SHELL_SHELLS.has(path.basename(String(file)))) return false;
  if (!Array.isArray(args) || args.length !== 2 || args[0] !== '-c')
    return false;
  const head = shellCommandHead(args[1]);
  return Boolean(head) && isTracedCommand(head, options);
}

function install() {
  fs.mkdirSync(TRACE_DIR, { recursive: true });
  const traceFile = path.join(
    TRACE_DIR,
    `${process.pid}-${randomUUID()}.jsonl`
  );
  const append = fs.appendFileSync.bind(fs);
  const seen = new Set();
  const binDirs = [
    path.join(TRACE_ROOT, 'node_modules', '.bin'),
    ...(TRACE_PACKAGE
      ? [path.join(TRACE_ROOT, TRACE_PACKAGE, 'node_modules', '.bin')]
      : []),
  ];

  // Isolated Vitest forks run one test file per process; tag each record with
  // it so reuse can be decided per file. Untagged records apply shard-wide.
  const packageRoot = path.join(TRACE_ROOT, TRACE_PACKAGE);
  let processTestFile;
  let sharedProcessFlagged = false;
  const currentTestFile = () => {
    const filepath = globalThis.__vitest_worker__?.filepath;
    if (typeof filepath !== 'string') return INHERITED_TEST_FILE || undefined;
    const relative = path.relative(packageRoot, filepath);
    if (relative.startsWith('..')) return undefined;
    const file = relative.split(path.sep).join('/');
    // Without per-file isolation, reads cannot be attributed to one file.
    if (processTestFile && processTestFile !== file && !sharedProcessFlagged) {
      sharedProcessFlagged = true;
      append(
        traceFile,
        `${JSON.stringify({ k: 'opaque', r: 'multi-file-process' })}\n`
      );
    }
    processTestFile ??= file;
    return sharedProcessFlagged ? undefined : file;
  };
  const write = entry => {
    const file = entry.k === 'proc' ? undefined : currentTestFile();
    const record = file ? { ...entry, f: file } : entry;
    const key = `${record.k}:${record.p ?? record.r}:${record.f ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    append(traceFile, `${JSON.stringify(record)}\n`);
  };
  const opaque = reason => write({ k: 'opaque', r: reason });
  write({ k: 'proc', r: path.basename(process.argv[1] ?? process.argv0) });

  const toAbsolute = target => {
    if (target == null || typeof target === 'number') return null;
    if (target instanceof URL)
      return target.protocol === 'file:' ? fileURLToPath(target) : null;
    if (Buffer.isBuffer(target)) target = target.toString();
    if (typeof target !== 'string') return null;
    if (target.startsWith('file:')) {
      try {
        return fileURLToPath(target);
      } catch {
        return null;
      }
    }
    return path.resolve(target);
  };
  // Fast rejects keep the per-call cost low: most calls hit node_modules or
  // the package itself.
  const rootPrefix = `${path.resolve(TRACE_ROOT)}${path.sep}`;
  const packagePrefix = `${path.join(path.resolve(TRACE_ROOT), TRACE_PACKAGE)}${path.sep}`;
  const nodeModulesSegment = `${path.sep}node_modules${path.sep}`;
  const touch = (kind, target) => {
    const absolute = toAbsolute(target);
    if (
      !absolute ||
      !absolute.startsWith(rootPrefix) ||
      (TRACE_PACKAGE && absolute.startsWith(packagePrefix)) ||
      absolute.includes(nodeModulesSegment)
    ) {
      return;
    }
    const relative = classifyTracePath(absolute, TRACE_ROOT, TRACE_PACKAGE);
    if (relative) write({ k: kind, p: relative });
  };

  const wrap = (object, name, kind, argCount = 1) => {
    const original = object?.[name];
    if (typeof original !== 'function' || original.__jovieTraced) return;
    const wrapped = function traced(...args) {
      for (let index = 0; index < argCount; index += 1)
        touch(kind, args[index]);
      return original.apply(this, args);
    };
    for (const key of Object.keys(original)) wrapped[key] = original[key];
    const customPromisified = original[promisify.custom];
    if (typeof customPromisified === 'function') {
      wrapped[promisify.custom] = function tracedPromisified(...args) {
        for (let index = 0; index < argCount; index += 1)
          touch(kind, args[index]);
        return customPromisified.apply(this, args);
      };
    }
    if (typeof original.native === 'function') {
      const nativeOriginal = original.native;
      wrapped.native = function tracedNative(...args) {
        touch(kind, args[0]);
        return nativeOriginal.apply(this, args);
      };
    }
    Object.defineProperty(wrapped, '__jovieTraced', { value: true });
    object[name] = wrapped;
  };

  const pathCalls = [
    'readFile',
    'open',
    'exists',
    'stat',
    'lstat',
    'access',
    'realpath',
    'readlink',
    'createReadStream',
    'statfs',
  ];
  for (const name of pathCalls) {
    wrap(fs, name, 'path');
    wrap(fs, `${name}Sync`, 'path');
  }
  for (const name of ['readdir', 'opendir']) {
    wrap(fs, name, 'list');
    wrap(fs, `${name}Sync`, 'list');
  }
  for (const name of ['copyFile', 'cp']) {
    wrap(fs, name, 'path');
    wrap(fs, `${name}Sync`, 'path');
  }
  for (const name of [
    'readFile',
    'open',
    'stat',
    'lstat',
    'access',
    'realpath',
    'readlink',
    'copyFile',
    'cp',
    'statfs',
  ]) {
    wrap(fsp, name, 'path');
  }
  for (const name of ['readdir', 'opendir']) wrap(fsp, name, 'list');
  for (const target of [fs, fsp]) {
    for (const name of ['glob', 'globSync']) {
      const original = target[name];
      if (typeof original !== 'function') continue;
      target[name] = function tracedGlob(...args) {
        opaque(`fs.${name}`);
        return original.apply(this, args);
      };
    }
  }

  const tracedEnv = env => {
    const base = env ?? process.env;
    const nodeOptions = base.NODE_OPTIONS ?? '';
    return {
      ...base,
      JOVIE_ROOT_READ_TRACE_DIR: TRACE_DIR,
      JOVIE_ROOT_READ_TRACE_ROOT: TRACE_ROOT,
      JOVIE_ROOT_READ_TRACE_PACKAGE: TRACE_PACKAGE,
      JOVIE_ROOT_READ_TRACE_FILE: currentTestFile() ?? '',
      NODE_OPTIONS: nodeOptions.includes(PRELOAD_URL)
        ? nodeOptions
        : `--import=${PRELOAD_URL} ${nodeOptions}`.trim(),
    };
  };
  const optionsSlot = args => {
    if (Array.isArray(args[1])) return 2;
    if (args[1] == null && args.length > 2) return 2;
    return 1;
  };
  const withEnv = args => {
    const next = [...args];
    const index = optionsSlot(next);
    if (next[index] == null) next[index] = {};
    else if (typeof next[index] !== 'object') next.splice(index, 0, {});
    next[index] = { ...next[index], env: tracedEnv(next[index].env) };
    return next;
  };
  const checkFile = (name, file, args) => {
    if (isTracedShellInvocation(file, args, { binDirs })) return;
    if (!isTracedCommand(file, { binDirs })) {
      opaque(`child_process.${name}:${path.basename(String(file))}`);
    }
  };
  const checkShell = (name, commandLine) => {
    const head = shellCommandHead(commandLine);
    if (!head || !isTracedCommand(head, { binDirs })) {
      opaque(`child_process.${name}:${head ? path.basename(head) : 'shell'}`);
    }
  };
  const wrapChild = (name, check) => {
    const original = childProcess[name];
    const prepare = args => {
      const next = withEnv(args);
      if (next[optionsSlot(next)].shell) opaque(`child_process.${name}:shell`);
      else check(name, args[0], Array.isArray(args[1]) ? args[1] : []);
      return next;
    };
    const wrapped = function tracedChild(...args) {
      return original.apply(this, prepare(args));
    };
    const customPromisified = original[promisify.custom];
    if (typeof customPromisified === 'function') {
      wrapped[promisify.custom] = function tracedPromisified(...args) {
        return customPromisified.apply(this, prepare(args));
      };
    }
    childProcess[name] = wrapped;
  };
  wrapChild('spawn', checkFile);
  wrapChild('spawnSync', checkFile);
  wrapChild('execFile', checkFile);
  wrapChild('execFileSync', checkFile);
  wrapChild('fork', () => {});
  for (const name of ['exec', 'execSync']) {
    const original = childProcess[name];
    const prepare = (command, rest) => {
      checkShell(name, command);
      const options = rest[0] && typeof rest[0] === 'object' ? rest[0] : null;
      const tail = options ? rest.slice(1) : rest;
      return [command, { ...options, env: tracedEnv(options?.env) }, ...tail];
    };
    const wrapped = function tracedExec(command, ...rest) {
      return original.apply(this, prepare(command, rest));
    };
    const customPromisified = original[promisify.custom];
    if (typeof customPromisified === 'function') {
      wrapped[promisify.custom] = function tracedPromisified(command, ...rest) {
        return customPromisified.apply(this, prepare(command, rest));
      };
    }
    childProcess[name] = wrapped;
  }

  const OriginalWorker = workerThreads.Worker;
  workerThreads.Worker = class TracedWorker extends OriginalWorker {
    constructor(filename, options) {
      opaque('worker_threads.Worker');
      super(filename, options);
    }
  };

  syncBuiltinESMExports();

  registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      if (result?.url?.startsWith('file:')) touch('path', result.url);
      return result;
    },
  });
}

if (TRACE_DIR && TRACE_ROOT) install();
