import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export const ROUTES_FILE = 'docs/metrics/golden-path-routes.json';
const STEPS_SOURCE = 'apps/web/lib/ovie/certifications/golden-path-status.ts';
const API = /^(GET|POST|PUT|PATCH|DELETE) \/\S*$/;

export type StepRoutes = {
  pages: string[];
  apis: string[];
  lab: { path: string; type?: string } | null;
  labBlocker?: string;
};
export type RouteMap = { steps: Record<string, StepRoutes> };

export function goldenPathSteps(source = readFileSync(STEPS_SOURCE, 'utf8')) {
  const list = /export const GOLDEN_PATH_STEPS = \[([^\]]*)\]/.exec(
    source
  )?.[1];
  if (!list) throw new Error(`GOLDEN_PATH_STEPS not found in ${STEPS_SOURCE}`);
  return [...list.matchAll(/'([a-z-]+)'/g)].map(match => match[1]);
}

export function validateRoutes(map: RouteMap, steps = goldenPathSteps()) {
  const keys = Object.keys(map.steps ?? {});
  if (keys.join() !== steps.join()) {
    throw new Error(
      `Route map steps [${keys}] must equal GOLDEN_PATH_STEPS [${steps}]`
    );
  }
  for (const [step, routes] of Object.entries(map.steps)) {
    const pagesOk =
      routes.pages.length > 0 &&
      routes.pages.every(page => /^\/\S*$/.test(page));
    if (!pagesOk || !routes.apis.every(api => API.test(api))) {
      throw new Error(`Invalid routes for ${step}`);
    }
    if (!routes.lab && !routes.labBlocker) {
      throw new Error(`${step} needs a lab path or a labBlocker`);
    }
  }
  return map;
}

export function loadRoutes(path = ROUTES_FILE) {
  return validateRoutes(JSON.parse(readFileSync(path, 'utf8')));
}

export function transactions(routes: StepRoutes) {
  return new Set([
    ...routes.pages.flatMap(page => [`GET ${page}`, page]),
    ...routes.apis,
  ]);
}

export function previousVersion(file: string) {
  const git = (...args: string[]) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  const base = git('rev-parse', '--verify', 'HEAD^1^{commit}');
  return git('ls-tree', '--name-only', base, '--', file)
    ? JSON.parse(git('show', `${base}:${file}`))
    : undefined;
}
