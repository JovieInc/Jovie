// Shared fixtures for the Vercel static materialization suites: one throwaway
// build tree, plus the function config writer the trace tests read back.
// Split from materialize-vercel-static.test.mjs to stay under the size-500 guard.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repo = fileURLToPath(new URL('../..', import.meta.url));

export function fixture(t) {
  const root = mkdtempSync(resolve(tmpdir(), 'jovie-static-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (name, bytes = 'asset bytes') => {
    const path = resolve(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
    return path;
  };
  put('.vercel/output/config.json', '{"version":3}');
  mkdirSync(resolve(root, '.vercel/output/static'));
  const link = (name, target) => {
    const path = resolve(root, name);
    mkdirSync(dirname(path), { recursive: true });
    symlinkSync(target, path);
    return path;
  };
  return { root, put, link };
}

export function withFunctionConfig(f, name, filePathMap) {
  const path = f.put(
    `.vercel/output/functions/${name}.func/.vc-config.json`,
    JSON.stringify({ runtime: 'nodejs22.x', filePathMap })
  );
  return {
    path,
    read: () => JSON.parse(readFileSync(path, 'utf8')).filePathMap,
  };
}
