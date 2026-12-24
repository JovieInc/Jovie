#!/usr/bin/env node
/**
 * How many workflows start only because another workflow finished
 * (`on: workflow_run`). Each one is a step GitHub can drop without a trace.
 * Exit 0 when none are left, 1 when some are.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const DIR = new URL('../workflows/', import.meta.url);

/** `workflow_run` as a trigger key, or inside `on: x` / `on: [x, y]`. */
export const isChained = yaml =>
  /^\s+["']?workflow_run["']?:|^["']?on["']?:.*\bworkflow_run\b|^\s+- workflow_run\s*$/mu.test(
    yaml
  );

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const files = readdirSync(DIR).filter(f => /\.ya?ml$/u.test(f));
  const chained = files.filter(f =>
    isChained(readFileSync(new URL(f, DIR), 'utf8'))
  );
  console.log(
    JSON.stringify({
      workflows: files.length,
      chained: chained.length,
      files: chained,
    })
  );
  process.exitCode = chained.length ? 1 : 0;
}
