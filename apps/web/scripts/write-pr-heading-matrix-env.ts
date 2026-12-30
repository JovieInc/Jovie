import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { selectPrHeadingMatrixRoutes } from '../tests/e2e/utils/marketing-heading-matrix-routes';

export function resolveVisualArtifactsRoot(
  visualOut: string,
  workspace: string
): string {
  return visualOut.startsWith('/') || visualOut.startsWith('\\')
    ? visualOut
    : resolve(workspace, visualOut);
}

/** Appends PR heading-matrix env lines; returns the selected route list. */
export function appendPrHeadingMatrixEnv(options: {
  visualRoot: string;
  changedFilesPath: string;
  githubEnvPath: string;
}): string[] {
  const routing = JSON.parse(
    readFileSync(`${options.visualRoot}/routing.json`, 'utf8')
  ) as { routes: string[] };
  const changed = readFileSync(options.changedFilesPath, 'utf8')
    .split('\n')
    .filter(Boolean);
  const routes = selectPrHeadingMatrixRoutes({
    captureRoutes: routing.routes ?? [],
    changedFiles: changed,
  });
  appendFileSync(
    options.githubEnvPath,
    `MARKETING_HEADING_MATRIX_SCOPE=pr\nMARKETING_HEADING_MATRIX_ROUTES=${JSON.stringify(routes)}\n`
  );
  return routes;
}

export function runWritePrHeadingMatrixEnvFromProcessEnv(
  env: Record<string, string | undefined>
): 0 | 1 {
  const visualOut = env.PR_VISUAL_OUT;
  const githubEnv = env.GITHUB_ENV;
  const runnerTemp = env.RUNNER_TEMP;
  const workspace = env.GITHUB_WORKSPACE ?? resolve(process.cwd(), '../..');
  if (!visualOut || !githubEnv || !runnerTemp) {
    return 1;
  }
  const visualRoot = resolveVisualArtifactsRoot(visualOut, workspace);
  const routes = appendPrHeadingMatrixEnv({
    visualRoot,
    changedFilesPath: `${runnerTemp}/changed-files.txt`,
    githubEnvPath: githubEnv,
  });
  console.log(
    `[heading-matrix] PR scope: ${routes.length} route(s): ${routes.join(', ')}`
  );
  return 0;
}

if (!process.env.VITEST) {
  const code = runWritePrHeadingMatrixEnvFromProcessEnv(process.env);
  if (code !== 0) process.exit(code);
}
