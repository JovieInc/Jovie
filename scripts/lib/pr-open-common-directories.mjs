import path from 'node:path';

/** Collapse changed file paths to a few parent directories for PR summaries. */
export function commonDirectories(paths) {
  let dirs = [...new Set(paths.map(p => path.posix.dirname(p)))].sort();
  while (dirs.length > 3) {
    const candidates = dirs
      .flatMap((a, i) =>
        dirs.slice(i + 1).map(b => {
          const parts = a.split('/');
          let n = 0;
          while (n < parts.length && parts[n] === b.split('/')[n]) n++;
          return parts.slice(0, n).join('/');
        })
      )
      .filter(Boolean)
      .sort(
        (a, b) =>
          b.split('/').length - a.split('/').length || a.localeCompare(b)
      );
    const parent = candidates[0];
    if (!parent) return ['.'];
    dirs = [
      ...new Set(
        dirs.map(d => (d === parent || d.startsWith(`${parent}/`) ? parent : d))
      ),
    ].sort();
  }
  return dirs.slice(0, 3);
}
