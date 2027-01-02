import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/** @param {string} repo */
export function objectsDir(repo) {
  const nested = join(repo, '.git/objects');
  return existsSync(nested) ? nested : join(repo, 'objects');
}

/** @param {string} repo @param {NodeJS.ProcessEnv} env */
export function makeObjectsLoose(repo, env) {
  // Fetch integrity verification may retain a pack despite unpackLimit. Unpack
  // each pack directly so this fixture's objects are independently removable
  // without repacking reachable history that may intentionally be absent.
  const directory = join(objectsDir(repo), 'pack');
  const packs = readdirSync(directory).filter(file => file.endsWith('.pack'));
  for (const name of packs) {
    const pack = readFileSync(join(directory, name));
    rmSync(join(directory, name));
    rmSync(join(directory, name.replace(/\.pack$/, '.idx')));
    execFileSync('git', ['unpack-objects'], {
      cwd: repo,
      env,
      input: pack,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  }
}

/** @param {string} repo @param {string} oid */
export function removeObject(repo, oid) {
  rmSync(join(objectsDir(repo), oid.slice(0, 2), oid.slice(2)));
}
