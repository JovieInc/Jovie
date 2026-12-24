#!/usr/bin/env node
/**
 * Rebuild and re-upload the Pen golden-path workspace archive when its source
 * files change, so CI (scripts/invariants/pen-golden-path.mjs) always fetches
 * the current design. Runs as a launchd agent (install-pen-golden-path-sync.sh).
 *
 *   node pen-golden-path-sync.mjs [--force] [--dry-run] [--first-setup]
 *
 * Archive = the library and the live canvas, each with the asset folders it
 * resolves against (fonts, images, assets), never the 3 GB workspace. Paths in
 * the archive are relative to home, so the two files keep their distance from
 * each other and a relative library import still resolves. It reads what is
 * saved on disk: unsaved edits in an open canvas are not in the archive, and
 * no .pen file is ever written. Upload goes to a private
 * R2 bucket under an unguessable key kept only in the state dir; the
 * jovie-pen-files Worker serves that one key. Receipt with a timestamp per
 * stage and the archive sha256: <state>/receipt.json (+ ledger.jsonl). A run
 * that fails writes a `failed` receipt with the reason, never the key.
 * The key is <state>/object-key and must match the Worker's OBJECT_KEY. Without
 * it nothing is uploaded, because CI would keep reading the old archive;
 * --first-setup makes a new key, which the Worker and CI must then be given.
 * Kill switch: touch <state>/disabled.
 *
 * Env overrides: PEN_SYNC_WORKSPACE, PEN_SYNC_LIVE_DIR, PEN_SYNC_STATE,
 * PEN_SYNC_BUCKET.
 */
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// The library most Golden Path frames still live in (their manifest penFile).
export const PEN_FILES = ['Jovie Design Studio — canonical.lib.pen'];
// The live canvas, canonical since 2026-12-05 (pen-workspace-locks.json,
// profile jovie-canonical). It sits in its own folder, not the workspace.
export const LIVE_PEN_FILES = ['jovie-homepage-live.pen'];
export const WORKSPACE_DIR = 'Documents/Jovie/Jovie Marketing Workspace';
export const LIVE_DIR =
  'Documents/Codex/2026-12-02/ope/work/Jovie-profile-current';
export const ASSET_DIRS = ['fonts', 'images', 'assets'];
export const BUCKET = 'jovie-pen-golden-path';

const sha256 = data => createHash('sha256').update(data).digest('hex');

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (entry.isFile()) out.push(path);
  }
  return out;
}

/** Sorted relative paths that go into the archive; missing pen files throw. */
export function archiveFiles(
  workspace,
  penFiles = PEN_FILES,
  assetDirs = ASSET_DIRS
) {
  for (const name of penFiles) {
    if (!existsSync(join(workspace, name)))
      throw new Error(`missing pen file: ${name}`);
  }
  const files = [...penFiles];
  for (const dir of assetDirs) {
    const abs = join(workspace, dir);
    if (existsSync(abs))
      files.push(...walk(abs).map(p => relative(workspace, p)));
  }
  return files.sort();
}

/** Cheap change detector: pen content hashes plus asset size and mtime. */
export function fingerprint(workspace, files) {
  const h = createHash('sha256');
  for (const rel of files) {
    const abs = join(workspace, rel);
    if (rel.endsWith('.pen'))
      h.update(`${rel}\0${sha256(readFileSync(abs))}\n`);
    else {
      const st = statSync(abs);
      h.update(`${rel}\0${st.size}\0${Math.floor(st.mtimeMs)}\n`);
    }
  }
  return h.digest('hex');
}

/** `text` without the upload key, its address or any URL. */
export function redact(text, bucket, key) {
  let out = String(text);
  if (key)
    for (const secret of [`${bucket}/${key}`, key, key.split('/')[0]])
      out = out.replaceAll(secret, '<redacted>');
  return out.replace(/https?:\/\/\S+/g, '<url>');
}

const defaultRun = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'], ...opts });

/**
 * `live` is the folder of the live canvas and `base` the folder archive paths
 * are relative to; both default to the workspace-only archive.
 * @param {{ workspace: string, live?: string, base?: string, state: string, bucket?: string, force?: boolean, dryRun?: boolean, firstSetup?: boolean, run?: typeof defaultRun, now?: () => Date }} o
 */
export function sync({
  workspace,
  live,
  base = workspace,
  state,
  bucket = BUCKET,
  force = false,
  dryRun = false,
  firstSetup = false,
  run = defaultRun,
  now = () => new Date(),
}) {
  mkdirSync(state, { recursive: true });
  const stages = {};
  const stamp = name => {
    stages[name] = now().toISOString();
  };
  const receipt = {
    schema: 'pen-golden-path-sync/v1',
    stages,
    result: 'started',
  };
  const finish = result => {
    receipt.result = result;
    writeFileSync(
      join(state, 'receipt.json'),
      `${JSON.stringify(receipt, null, 2)}\n`
    );
    appendFileSync(join(state, 'ledger.jsonl'), `${JSON.stringify(receipt)}\n`);
    return receipt;
  };
  stamp('start');
  const keyFile = join(state, 'object-key');
  let key = '';
  try {
    if (existsSync(join(state, 'disabled'))) return finish('disabled');

    const from = (dir, names) =>
      archiveFiles(dir, names).map(rel => relative(base, join(dir, rel)));
    const files = [
      ...from(workspace, PEN_FILES),
      ...(live ? from(live, LIVE_PEN_FILES) : []),
    ].sort();
    const print = fingerprint(base, files);
    receipt.fingerprint = print;
    receipt.fileCount = files.length;
    receipt.penFiles = Object.fromEntries(
      files
        .filter(rel => rel.endsWith('.pen'))
        .map(rel => [basename(rel), sha256(readFileSync(join(base, rel)))])
    );
    stamp('detected');
    if (existsSync(keyFile)) key = readFileSync(keyFile, 'utf8').trim();
    if (!key && !dryRun && !firstSetup)
      throw new Error(
        `no upload key at ${keyFile}: CI would not see this upload. Run the sync on the Mac that has the key`
      );
    const prior = existsSync(join(state, 'fingerprint'))
      ? readFileSync(join(state, 'fingerprint'), 'utf8').trim()
      : null;
    if (!force && prior === print) return finish('unchanged');

    const list = join(state, 'files.txt');
    writeFileSync(list, `${files.join('\n')}\n`);
    const archive = join(state, 'workspace.tar.gz');
    // COPYFILE_DISABLE keeps macOS tar from adding a `._` file beside each real
    // one, which readers have opened as the design (JOV-16531).
    run('tar', ['-czf', archive, '-C', base, '-T', list], {
      env: { ...process.env, COPYFILE_DISABLE: '1' },
    });
    const bytes = readFileSync(archive);
    receipt.archiveSha256 = sha256(bytes);
    receipt.archiveBytes = bytes.length;
    stamp('archived');
    if (dryRun) return finish('dry-run');

    if (!key) {
      key = `${randomBytes(16).toString('hex')}/workspace.tar.gz`;
      writeFileSync(keyFile, `${key}\n`, { mode: 0o600 });
    }
    run(
      'npx',
      [
        '-y',
        'wrangler@4',
        'r2',
        'object',
        'put',
        `${bucket}/${key}`,
        '--file',
        archive,
        '--content-type',
        'application/gzip',
        '--remote',
      ],
      { stdio: 'pipe' }
    );
    stamp('uploaded');
    writeFileSync(join(state, 'fingerprint'), `${print}\n`);
    return finish('uploaded');
  } catch (error) {
    receipt.error = redact(error?.message ?? error, bucket, key);
    stamp('failed');
    finish('failed');
    throw new Error(receipt.error);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const workspace =
    process.env.PEN_SYNC_WORKSPACE ?? join(homedir(), WORKSPACE_DIR);
  const live = process.env.PEN_SYNC_LIVE_DIR ?? join(homedir(), LIVE_DIR);
  const state =
    process.env.PEN_SYNC_STATE ??
    join(homedir(), '.local/state/pen-golden-path-sync');
  try {
    const r = sync({
      workspace,
      live,
      base: homedir(),
      state,
      bucket: process.env.PEN_SYNC_BUCKET ?? BUCKET,
      force: argv.includes('--force'),
      dryRun: argv.includes('--dry-run'),
      firstSetup: argv.includes('--first-setup'),
    });
    process.stdout.write(
      `pen-golden-path-sync: ${r.result} ${r.archiveSha256 ?? ''} ${Object.keys(r.penFiles ?? {}).join(', ')}\n`
    );
  } catch (error) {
    process.stderr.write(
      `pen-golden-path-sync failed: ${error?.message ?? error}\n`
    );
    process.exit(1);
  }
}
