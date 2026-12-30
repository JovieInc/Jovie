import { appendFileSync, readFileSync } from 'node:fs';
import { selectPrHeadingMatrixRoutes } from '../tests/e2e/utils/marketing-heading-matrix-routes';

const routing = JSON.parse(
  readFileSync(`${process.env.PR_VISUAL_OUT}/routing.json`, 'utf8')
) as { routes: string[] };
const changed = readFileSync(
  `${process.env.RUNNER_TEMP}/changed-files.txt`,
  'utf8'
)
  .split('\n')
  .filter(Boolean);
const routes = selectPrHeadingMatrixRoutes({
  captureRoutes: routing.routes ?? [],
  changedFiles: changed,
});
appendFileSync(
  process.env.GITHUB_ENV!,
  `MARKETING_HEADING_MATRIX_SCOPE=pr\nMARKETING_HEADING_MATRIX_ROUTES=${JSON.stringify(routes)}\n`
);
console.log(
  `[heading-matrix] PR scope: ${routes.length} route(s): ${routes.join(', ')}`
);
