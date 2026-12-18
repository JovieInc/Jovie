import { randomUUID } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// A Git LFS pointer is a small text file that names the real object. CI
// checkouts leave LFS paths as pointers until .github/actions/lfs-pull runs, so
// a deploy job that skipped the pull would ship text where an image belongs.
// Refuse every static file that is still a pointer, before anything is written.
const LFS_POINTER_PREFIX = 'version https://git-lfs.github.com/spec/v1\n';

export function isLfsPointerFile(path) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > 1024) return false;
  return readFileSync(path, 'utf8').startsWith(LFS_POINTER_PREFIX);
}

function inside(root, path) {
  const name = relative(root, path);
  if (name === '..' || name.startsWith(`..${sep}`)) {
    throw new Error('Static asset target escapes repository');
  }
}

/** `vercel build` may run from repo root or `apps/web`; public paths differ. */
export function resolveWebAssetLayout(root) {
  if (existsSync(resolve(root, 'apps/web'))) {
    return {
      publicRoot: resolve(root, 'apps/web/public'),
      catalogDir: resolve(root, 'apps/web/screenshot-catalog/current'),
      allowedRoots: [
        resolve(root, 'apps/web/public'),
        resolve(root, 'apps/web/screenshot-catalog/current'),
        resolve(root, 'apps/web/.next/static'),
        resolve(root, '.vercel/output/static'),
      ],
    };
  }
  return {
    publicRoot: resolve(root, 'public'),
    catalogDir: resolve(root, 'screenshot-catalog/current'),
    allowedRoots: [
      resolve(root, 'public'),
      resolve(root, 'screenshot-catalog/current'),
      resolve(root, '.next/static'),
      resolve(root, '.vercel/output/static'),
    ],
  };
}

// Vercel relocates public symlinks without their relative targets. Resolve those
// links through the canonical public export, then seal bytes in the artifact.
// Source links remain intact; provenance captures the resulting immutable files.
export function materializeStatic(root) {
  root = realpathSync(root);
  const layout = resolveWebAssetLayout(root);
  const output = resolve(root, '.vercel/output');
  for (const path of [
    resolve(root, '.vercel'),
    output,
    resolve(output, 'static'),
  ]) {
    if (!lstatSync(path).isDirectory() || lstatSync(path).isSymbolicLink()) {
      throw new Error('Static artifact root must be a real directory');
    }
  }
  const pending = [];
  const pointers = [];
  function walk(directory) {
    for (const name of readdirSync(directory).sort()) {
      if (name.startsWith('.jovie-materialize-')) {
        throw new Error('Unexpected temporary materializer entry in output');
      }
      const path = resolve(directory, name);
      const stat = lstatSync(path);
      if (stat.isDirectory()) {
        walk(path);
      } else if (stat.isSymbolicLink()) {
        const publicFile = resolve(
          layout.publicRoot,
          relative(resolve(output, 'static'), path)
        );
        let publicStat;
        try {
          publicStat = lstatSync(publicFile);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
        const catalogFile = resolve(layout.catalogDir, basename(path));
        const resolveExistingFile = candidate => {
          try {
            const resolved = realpathSync(candidate);
            if (!lstatSync(resolved).isFile()) {
              throw new Error('Static symlink target must be a file');
            }
            return resolved;
          } catch (error) {
            if (error.code === 'ENOENT') return null;
            throw error;
          }
        };
        let target;
        if (publicStat?.isSymbolicLink()) {
          // The source export is authoritative even if its relocated relative
          // link happens to resolve to different bytes in the output namespace.
          target =
            resolveExistingFile(publicFile) ?? resolveExistingFile(catalogFile);
          if (!target) {
            throw new Error(
              `Static symlink target is missing for ${relative(root, publicFile) || publicFile}`
            );
          }
          const outputTarget = resolveExistingFile(path);
          if (
            readlinkSync(publicFile) !== readlinkSync(path) &&
            outputTarget !== target
          ) {
            throw new Error('Static link does not match public export');
          }
        } else if (publicStat?.isFile()) {
          target = resolveExistingFile(publicFile);
          if (!target) {
            throw new Error(
              `Static file export is missing for ${relative(root, publicFile) || publicFile}`
            );
          }
        } else {
          // Vercel relocates symlinks; blob:none CI may omit apps/web/public
          // paths until lfs-pull + checkout. Resolve through the link text,
          // then the screenshot catalog basename (never arbitrary names).
          const linkText = readlinkSync(path);
          const relUnderStatic = relative(resolve(output, 'static'), path);
          const publicDir = resolve(layout.publicRoot, dirname(relUnderStatic));
          target =
            resolveExistingFile(resolve(publicDir, linkText)) ??
            resolveExistingFile(catalogFile);
          if (!target) {
            throw new Error(
              `Static symlink target is missing for ${relative(root, path) || path}`
            );
          }
        }
        inside(root, target);
        if (
          !layout.allowedRoots.some(allowed =>
            target.startsWith(`${allowed}${sep}`)
          )
        ) {
          throw new Error('Static target is outside an approved asset root');
        }
        if (!lstatSync(target).isFile())
          throw new Error('Static symlink target must be a file');
        if (isLfsPointerFile(target)) pointers.push(relative(root, target));
        pending.push({ path, target });
      } else if (!stat.isFile()) {
        throw new Error('Unsupported static artifact entry');
      } else if (isLfsPointerFile(path)) {
        pointers.push(relative(root, path));
      }
    }
  }
  walk(resolve(output, 'static'));
  if (pointers.length > 0) {
    throw new Error(
      `Static assets are Git LFS pointers, not files; pull them with .github/actions/lfs-pull before the build: ${pointers.join(', ')}`
    );
  }
  // Validate the complete tree before replacing any link. Stage outside output
  // on the build filesystem, then rename. SIGKILL can leave a partial staging
  // file, but it cannot become a deployable asset on a subsequent invocation.
  for (const { path, target } of pending) {
    const temporary = resolve(
      root,
      '.vercel',
      `.jovie-materialize-${randomUUID()}`
    );
    let copied = false;
    try {
      copyFileSync(target, temporary, 1); // COPYFILE_EXCL
      copied = true;
      renameSync(temporary, path);
    } finally {
      try {
        if (copied) unlinkSync(temporary);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
  }
  return pending.length;
}

// Next adds every file an outputFileTracingIncludes glob matches to the route
// trace as-is, so a symlinked source file (apps/web/public/product-screenshots
// links into screenshot-catalog/current) becomes a function filePathMap target
// that is itself a symlink. The prebuilt tgz archive then carries symlink
// entries Vercel's remote build cannot extract ("Extracting deployment
// files... Error: Unexpected error"), which blocked every staging deploy after
// those includes landed (JOV-6576). Point each such key at the link's real
// file: the function reads identical bytes at the same path, and the archive
// holds a regular file. Directory links (pnpm's node_modules layer) stay as
// traced, but files traced through one are re-pointed at their real path, and a
// link whose target uploads nothing is dropped.
// A function gets a symlink at every key that is a directory link (pnpm's
// hoisted node_modules/.pnpm/node_modules/import-in-the-middle) and a file at
// every other key. A file key beneath a linked key would be written through
// that link, and Vercel fails "Deploying outputs" ("task failed", ENOENT) on
// the workflow flow function. Move such keys to their real path: the link
// still resolves to the same bytes.
function relocateKeysUnderLinkedKeys(root, map) {
  const keys = new Set(Object.keys(map));
  let moved = 0;
  for (const key of [...keys]) {
    let underLink = false;
    for (
      let at = key.lastIndexOf('/');
      at > 0;
      at = key.lastIndexOf('/', at - 1)
    ) {
      if (keys.has(key.slice(0, at))) {
        underLink = true;
        break;
      }
    }
    if (!underLink) continue;
    let real;
    try {
      real = realpathSync(resolve(root, key));
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    inside(root, real);
    const target = relative(root, real).split(sep).join('/');
    if (target === key) continue;
    if (!Object.hasOwn(map, target)) map[target] = map[key];
    delete map[key];
    moved += 1;
  }
  return moved;
}

export function dereferenceFunctionFileLinks(root) {
  root = realpathSync(root);
  const functions = resolve(root, '.vercel/output/functions');
  let functionsStat;
  try {
    functionsStat = lstatSync(functions);
  } catch (error) {
    if (error.code === 'ENOENT') return 0;
    throw error;
  }
  if (!functionsStat.isDirectory()) {
    throw new Error('Function artifact root must be a real directory');
  }
  const configs = [];
  // Directory links kept as traced, keyed by config, with their real target.
  const directoryLinks = [];
  function walk(directory) {
    for (const name of readdirSync(directory).sort()) {
      const path = resolve(directory, name);
      const stat = lstatSync(path);
      // Linked .func directories alias a sibling walked on its own.
      if (stat.isDirectory()) walk(path);
      if (name !== '.vc-config.json' || !stat.isFile()) continue;
      const config = JSON.parse(readFileSync(path, 'utf8'));
      const map = config.filePathMap;
      if (!map || typeof map !== 'object') continue;
      let changed = 0;
      for (const [key, value] of Object.entries(map)) {
        const traced = resolve(root, String(value));
        inside(root, traced);
        let tracedStat;
        try {
          tracedStat = lstatSync(traced);
        } catch (error) {
          if (error.code === 'ENOENT') continue; // Not a link; CLI reports it.
          throw error;
        }
        if (!tracedStat.isSymbolicLink()) {
          // A regular file reached THROUGH a symlinked directory (pnpm's hoisted
          // .pnpm/node_modules layer, e.g. import-in-the-middle since Sentry
          // 10.75.3): the archive would hold the directory link and a file entry
          // beneath it, and Vercel rejects that path at "Extracting deployment
          // files" ("... is not a valid path"). Upload the real file instead.
          if (tracedStat.isFile()) {
            const real = realpathSync(traced);
            if (real !== traced) {
              inside(root, real);
              map[key] = relative(root, real).split(sep).join('/');
              changed += 1;
            }
          }
          continue;
        }
        let target;
        try {
          target = realpathSync(traced);
        } catch {
          throw new Error(`Function trace link is dangling: ${value}`);
        }
        inside(root, target);
        const targetStat = lstatSync(target);
        if (targetStat.isDirectory()) {
          directoryLinks.push({
            map,
            key,
            target: relative(root, target).split(sep).join('/'),
          });
          continue;
        }
        if (!targetStat.isFile()) {
          throw new Error(`Function trace link target is not a file: ${value}`);
        }
        map[key] = relative(root, target).split(sep).join('/');
        changed += 1;
      }
      changed += relocateKeysUnderLinkedKeys(root, map);
      configs.push({ path, config, map, changed });
    }
  }
  walk(functions);
  // The upload is .vercel/output plus the union of every filePathMap value, so
  // a directory link whose target holds none of those values arrives dangling.
  // Vercel then fails "Deploying outputs" with ENOENT (pnpm's hoisted
  // supports-color and statsig's optional linux-x64-musl binary). Nothing in
  // such a target was traced, so no function reads it: drop the link.
  const uploaded = new Set();
  for (const { map } of configs) {
    for (const value of Object.values(map)) {
      // Every value and each of its ancestor directories.
      for (let path = String(value); path && !uploaded.has(path); ) {
        uploaded.add(path);
        path = path.slice(0, Math.max(path.lastIndexOf('/'), 0));
      }
    }
  }
  const changes = new Map(configs.map(entry => [entry.map, entry]));
  for (const { map, key, target } of directoryLinks) {
    if (uploaded.has(target)) continue;
    delete map[key];
    changes.get(map).changed += 1;
  }
  // Validate every config before rewriting any of them.
  let total = 0;
  for (const { path, config, changed } of configs) {
    if (changed === 0) continue;
    writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
    total += changed;
  }
  return total;
}

function parseMaterializeCliRoot(argv) {
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--root') {
      return resolve(argv[index + 1] ?? '');
    }
  }
  return process.cwd();
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const root = parseMaterializeCliRoot(process.argv.slice(2));
  console.log(
    `Materialized ${materializeStatic(root)} Vercel static symlinks.`
  );
  console.log(
    `Dereferenced ${dereferenceFunctionFileLinks(root)} function trace file symlinks.`
  );
}
