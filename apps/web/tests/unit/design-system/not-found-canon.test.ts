import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * One not-found design.
 *
 * Every route `not-found.tsx` renders the canonical not-found component,
 * `NotFoundPageContent` from components/site/NotFoundPageContent.tsx (copy
 * from lib/routing/not-found-copy), or re-exports a not-found route that does.
 * A bespoke 404 with its own layout and its own giant "404" is a second
 * design. Seeded break s05 (prod audit 2026-11-28) added one under
 * app/(dynamic)/playlists and no rule caught it.
 *
 * The existing bespoke not-found routes are listed in
 * not-found-canon.baseline.json. The list may only shrink: remove an entry in
 * the SAME PR that moves the route onto NotFoundPageContent.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
// tests/unit/design-system → apps/web
const WEB_ROOT = join(__dirname, '..', '..', '..');
const APP_DIR = join(WEB_ROOT, 'app');
const BASELINE_PATH = join(__dirname, 'not-found-canon.baseline.json');

export const CANONICAL_NOT_FOUND = 'NotFoundPageContent';
const CANONICAL_IMPORT =
  /import\s*\{[^}]*\bNotFoundPageContent\b[^}]*\}\s*from\s*['"]@\/components\/site\/NotFoundPageContent['"]/;
const CANONICAL_RENDER = /<NotFoundPageContent[\s/>]/;
const REEXPORT_DEFAULT =
  /export\s*\{\s*default\b[^}]*\}\s*from\s*['"]([^'"]+)['"]/;
const NOT_FOUND_FILE = /^not-found\.(?:tsx|jsx|ts|js)$/;

/** True when the source imports and renders the canonical component. */
export function rendersCanonicalNotFound(source: string): boolean {
  return CANONICAL_IMPORT.test(source) && CANONICAL_RENDER.test(source);
}

/** Relative module a not-found route re-exports its default from, if any. */
export function reexportTarget(source: string): string | null {
  return REEXPORT_DEFAULT.exec(source)?.[1] ?? null;
}

function walk(dir: string, out: string[]): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules' || entry === '.next') continue;
      walk(full, out);
    } else if (NOT_FOUND_FILE.test(entry)) {
      out.push(full);
    }
  }
}

function resolveModule(fromFile: string, spec: string): string | null {
  const base = spec.startsWith('@/')
    ? join(WEB_ROOT, spec.slice(2))
    : spec.startsWith('.')
      ? join(dirname(fromFile), spec)
      : null;
  if (!base) return null;
  for (const ext of ['', '.tsx', '.ts', '.jsx', '.js']) {
    const candidate = `${base}${ext}`;
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function isCanonicalFile(file: string, seen = new Set<string>()): boolean {
  if (seen.has(file)) return false;
  seen.add(file);
  const source = readFileSync(file, 'utf8');
  if (rendersCanonicalNotFound(source)) return true;
  const target = reexportTarget(source);
  if (!target) return false;
  const resolved = resolveModule(file, target);
  return resolved ? isCanonicalFile(resolved, seen) : false;
}

/** Repo-relative (apps/web) not-found routes that skip the canonical 404. */
export function bespokeNotFoundRoutes(): string[] {
  const files: string[] = [];
  walk(APP_DIR, files);
  return files
    .filter(file => !isCanonicalFile(file))
    .map(file => relative(WEB_ROOT, file).split('\\').join(posix.sep))
    .sort();
}

/** Seeded break s05: a bespoke 404 with its own layout and a giant 404. */
export const SEED_S05 = `import Link from 'next/link';

export default function PlaylistsNotFound() {
  return (
    <div className='relative mx-auto flex min-h-[70vh] max-w-3xl flex-col items-center justify-center px-6 text-center'>
      <span aria-hidden='true' className='pointer-events-none select-none text-[12rem] font-bold leading-none text-tertiary-token opacity-10'>
        404
      </span>
      <h1 className='text-2xl font-semibold text-primary-token'>Playlist not found</h1>
      <Link href='/playlists' className='mt-6 text-secondary-token underline'>
        Browse playlists
      </Link>
    </div>
  );
}
`;

describe('one not-found design', () => {
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as {
    bespokeNotFoundRoutes: string[];
  };
  const allowed = new Set(baseline.bespokeNotFoundRoutes);

  it('tells the canonical 404 from a bespoke one', () => {
    expect(rendersCanonicalNotFound(SEED_S05)).toBe(false);
    expect(
      rendersCanonicalNotFound(
        [
          "import { NotFoundPageContent } from '@/components/site/NotFoundPageContent';",
          "export default () => <NotFoundPageContent variant='generic' surface='root' />;",
        ].join('\n')
      )
    ).toBe(true);
    // Importing without rendering, or a look-alike name, is not the canon.
    expect(
      rendersCanonicalNotFound(
        "import { NotFoundPageContent } from '@/components/site/NotFoundPageContent';\nexport default () => <div>404</div>;"
      )
    ).toBe(false);
    expect(
      rendersCanonicalNotFound(
        "import { NotFoundPageContent } from './local';\nexport default () => <NotFoundPageContent />;"
      )
    ).toBe(false);
    expect(reexportTarget("export { default } from '../not-found';")).toBe(
      '../not-found'
    );
    expect(reexportTarget(SEED_S05)).toBeNull();
  });

  it('every not-found route renders NotFoundPageContent or is a listed exception', () => {
    const fresh = bespokeNotFoundRoutes().filter(path => !allowed.has(path));
    expect(
      fresh,
      'Render NotFoundPageContent from @/components/site/NotFoundPageContent in not-found.tsx (inside the layout chrome). Do not build a bespoke 404.'
    ).toEqual([]);
  });

  it('lists only live exceptions, so the set only shrinks', () => {
    expect([...allowed].sort()).toEqual(bespokeNotFoundRoutes());
  });

  it('seed s05 would be a new bespoke route', () => {
    const seededPath = 'app/(dynamic)/playlists/not-found.tsx';
    expect(allowed.has(seededPath)).toBe(false);
    expect(rendersCanonicalNotFound(SEED_S05)).toBe(false);
  });
});
