// Non-rendering source paths for the PR visual capture router.
//
// To add a path, edit the sibling pr-visual-non-rendering-<area>.mjs that owns it, or add a
// new one that exports a list. Every sibling is discovered here, so this file never grows and
// two pull requests adding paths never meet in it.
//
// Keep paths explicit: a library neighbor can contain presentation logic, and each path still
// needs its functional check (JOV-15384, JOV-8731).
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const AREA_MODULE = /^pr-visual-non-rendering-(?!files\.mjs$)[a-z0-9-]+\.mjs$/;

export async function loadNonRenderingFiles(directory) {
  const files = new Set();
  const modules = readdirSync(directory).filter(name => AREA_MODULE.test(name));
  if (modules.length === 0)
    throw new Error(`No non-rendering area lists found in ${directory}`);
  for (const name of modules.sort()) {
    const lists = Object.entries(
      await import(pathToFileURL(join(directory, name)).href)
    );
    if (lists.length === 0) throw new Error(`${name} exports no path list`);
    for (const [exportName, list] of lists) {
      const paths = Array.isArray(list) || list instanceof Set ? [...list] : [];
      if (
        paths.length === 0 ||
        paths.some(path => typeof path !== 'string' || !path)
      )
        throw new Error(`${name}: ${exportName} must be a list of paths`);
      for (const path of paths) files.add(path);
    }
  }
  return files;
}

export const NON_RENDERING_FILES = await loadNonRenderingFiles(
  dirname(fileURLToPath(import.meta.url))
);
