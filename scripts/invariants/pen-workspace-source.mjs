/**
 * The Pen workspace committed in the repo. Pen is canonical, and Golden Path
 * certification exports from this folder (scripts/invariants/pen-golden-path.mjs).
 */
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, relative } from 'node:path';
import { applyAccepted } from '../design/pen-accepted.mjs';

/** The committed Pen workspace: the canonical .pen and the assets it loads. */
export const PEN_REPO_WORKSPACE = 'docs/design-system/pen-workspace';

function listFiles(dir) {
  const all = [];
  const walk = d => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const path = join(d, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) all.push(path);
    }
  };
  if (existsSync(dir)) walk(dir);
  return all.sort();
}

/** Every .pen file under `dir`, without the `._` metadata files macOS adds. */
export function penFiles(dir) {
  return listFiles(dir).filter(
    path => path.endsWith('.pen') && !basename(path).startsWith('._')
  );
}

/** The .pen file named `wanted` under `dir`, else the first one, else null. */
export function locatePen(dir, wanted) {
  const all = penFiles(dir);
  return all.find(path => basename(path) === wanted) ?? all[0] ?? null;
}

/**
 * The .pen file to read a frame from. A frame that names its own penFile is
 * only ever read from that file: null when the source lacks it, so its still
 * is reported as not exported instead of coming from another design.
 */
export function framePen({ work, download, isArchive, manifest }, name) {
  if (!isArchive) return download;
  const own = manifest.frames?.some(frame => frame.penFile === name);
  const pen = locatePen(work, name);
  return own && pen && basename(pen) !== name ? null : pen;
}

/**
 * Splice the approved drafts the canonical lacks (pen-accepted.mjs) into the
 * file their manifest frame names, so each keeps the components it was drawn
 * from. Returns nothing; the .pen copies under `work` are rewritten.
 */
export function overlayAccepted(source, accepted, log) {
  const byFile = new Map();
  for (const record of accepted) {
    const frame = source.manifest.frames.find(
      f =>
        f.penNodeId === record.stillNodeId || f.sectionId === record.sectionId
    );
    const name = frame?.penFile ?? source.manifest.penFile?.name;
    byFile.set(name, [...(byFile.get(name) ?? []), record]);
  }
  for (const [name, records] of byFile) {
    const pen = framePen(source, name);
    if (!pen) {
      if (!penFiles(source.work).length)
        throw new Error('the Pen download holds no .pen file');
      log(`Pen accepted overlay: ${name} is not in the Pen source`);
      continue;
    }
    const merged = applyAccepted(
      JSON.parse(readFileSync(pen, 'utf8')),
      records,
      log
    );
    writeFileSync(pen, JSON.stringify(merged.doc));
    log(`Pen accepted overlay: applied ${merged.applied.join(', ') || 'none'}`);
  }
}

/** True once the repo workspace holds a .pen file to certify against. */
export function hasRepoPen(root) {
  return locatePen(join(root, PEN_REPO_WORKSPACE), undefined) !== null;
}

/** sha256 over every file's path and bytes, so any asset change re-exports. */
export function workspaceSha256(dir) {
  const hash = createHash('sha256');
  for (const path of listFiles(dir)) {
    hash.update(`${relative(dir, path)}\0`);
    hash.update(readFileSync(path));
    hash.update('\0');
  }
  return hash.digest('hex');
}

const sha256 = data => createHash('sha256').update(data).digest('hex');

/**
 * Fill `work` with the Pen workspace and fingerprint it: the committed folder
 * when it holds a .pen (copied, so the overlay and the Pen CLI only touch a
 * throwaway copy), else the PEN_GOLDEN_PATH_FILE_URL download, logged as a
 * fallback.
 */
export async function loadPenWorkspace({
  root,
  work,
  env,
  run,
  fetchImpl,
  penName,
  log,
}) {
  if (hasRepoPen(root)) {
    const repoWorkspace = join(root, PEN_REPO_WORKSPACE);
    cpSync(repoWorkspace, work, { recursive: true });
    log(`Pen source: repo ${PEN_REPO_WORKSPACE}`);
    return {
      download: locatePen(work, penName),
      isArchive: true,
      baseSha256: workspaceSha256(repoWorkspace),
    };
  }
  const response = await fetchImpl(env.PEN_GOLDEN_PATH_FILE_URL);
  if (!response.ok)
    throw new Error(`Pen file download: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const isArchive = bytes[0] === 0x1f && bytes[1] === 0x8b;
  const download = join(work, isArchive ? 'workspace.tar.gz' : 'src.pen');
  writeFileSync(download, bytes);
  if (isArchive) {
    run('tar', ['-xzf', download, '-C', work]);
    for (const path of penFiles(work))
      log(`Pen file ${basename(path)} sha256 ${sha256(readFileSync(path))}`);
  }
  log(
    `Pen source: PEN_GOLDEN_PATH_FILE_URL, because ${PEN_REPO_WORKSPACE} holds no .pen file yet`
  );
  return { download, isArchive, baseSha256: sha256(bytes) };
}
