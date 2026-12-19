import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const HEAP_MB = process.env.JOVIE_PREFLIGHT_HEAP_MB || '4096';
const WEB_HEAP_MB = process.env.JOVIE_PREFLIGHT_WEB_HEAP_MB || '8192';

/**
 * Workspace packages whose typecheck the diff touches.
 *
 * @param {{ filename: string, status?: string }[]} files
 * @param {string} cwd
 * @param {{ thorough?: boolean }} [opts]  `--thorough` restores CI-equivalent fan-out.
 */
export function typecheckTargets(files, cwd, { thorough = false } = {}) {
  const out = new Set();
  for (const f of files) {
    // scripts/ is checkJs (typecheck:scripts), so .mjs/.js count there.
    const ext = /^scripts\//.test(f.filename)
      ? /\.(?:tsx?|mts|cts|mjs|js)$/
      : /\.(?:tsx?|mts|cts)$/;
    if (f.status === 'removed' || !ext.test(f.filename)) continue;
    const isTest = /\.(?:test|spec)\.[^/]+$|\/tests?\//.test(f.filename);
    const isStory = /\.stories\.[^/]+$/.test(f.filename);
    const web = f.filename.startsWith('apps/web/');
    if (web) {
      if (isTest) out.add('web-tests');
      else if (isStory) out.add('web-stories');
      else {
        out.add('web');
        if (thorough) {
          // App, test and story projects have separate includes. Prop changes
          // can break stories even when both the app and test projects compile.
          out.add('web-tests');
          out.add('web-stories');
          out.add('pkg:@jovie/ovie');
        }
      }
    } else if (/^scripts\//.test(f.filename)) out.add('scripts');
    else {
      let dir = path.dirname(f.filename);
      while (dir && dir !== '.') {
        const pj = path.join(cwd, dir, 'package.json');
        if (existsSync(pj)) {
          const pkg = JSON.parse(readFileSync(pj, 'utf8'));
          if (pkg.scripts?.typecheck && pkg.name) out.add(`pkg:${pkg.name}`);
          break;
        }
        dir = path.dirname(dir);
      }
    }
  }
  return [...out];
}

/**
 * Gem's host semaphore (scripts/typecheck-slot.mjs, GEM_TYPECHECK_SLOTS from environment.d) for
 * preflight's heavy checks. Unset off Gem, so CI and laptops run the command untouched.
 */
export function hostSlotted(command) {
  return `node scripts/typecheck-slot.mjs -- bash -c '${command.replace(/'/g, `'\\''`)}'`;
}

/** @param {string} target */
export function typecheckCommand(target) {
  const cap = `NODE_OPTIONS=--max-old-space-size=${target.startsWith('web') ? WEB_HEAP_MB : HEAP_MB}`;
  if (target === 'web')
    return `cd apps/web && ${cap} pnpm exec node ../../scripts/typecheck-singleflight.mjs -- node ../../scripts/typecheck-compiler.mjs -p tsconfig.typecheck.json --noEmit --incremental --tsBuildInfoFile .cache/tsbuildinfo`;
  if (target === 'web-tests')
    return `cd apps/web && ${cap} node ../../scripts/typecheck-singleflight.mjs -- node ../../scripts/typecheck-web-tests.mjs`;
  if (target === 'web-stories')
    return `cd apps/web && ${cap} node ../../scripts/typecheck-singleflight.mjs -- node ../../scripts/typecheck-web-stories.mjs`;
  if (target === 'scripts') return `${cap} pnpm typecheck:scripts`;
  return `${cap} pnpm --filter ${target.slice(4)} run typecheck`;
}
