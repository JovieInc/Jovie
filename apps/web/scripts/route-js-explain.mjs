#!/usr/bin/env node
// Extend the budget reader with chunk attribution, without changing its verdict.
// Capture a baseline with --route and --next-dir, redirecting stdout to JSON.
// Compare against it with --baseline <json> on the same route in a second build.
// Use --current <json> to compare two retained artifacts without either build.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { collectDiagnosticFiles } from './route-js-budget.mjs';
import {
  chunkContributions,
  compareRouteJs,
  routeJsArtifact,
} from './route-js-diagnostics.mjs';

function explainRoute(nextDir, route) {
  const [entry] = chunkContributions(
    nextDir,
    collectDiagnosticFiles(nextDir),
    new Set([route])
  );
  if (!entry) throw new Error('No client manifest for ' + route);
  return entry;
}

export function explainRouteJs(nextDir, route) {
  return explainRoute(nextDir, route).chunks;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { values } = parseArgs({
    options: {
      route: { type: 'string' },
      baseline: { type: 'string' },
      current: { type: 'string' },
      'next-dir': { type: 'string', default: 'apps/web/.next' },
    },
  });
  if (!values.route) throw new Error('--route is required');
  const nextDir = resolve(values['next-dir']);
  const artifact = values.current
    ? JSON.parse(readFileSync(values.current, 'utf8'))
    : routeJsArtifact(nextDir, [explainRoute(nextDir, values.route)]);
  if (artifact.schema !== 'jovie.route-js-attribution/v1')
    throw new Error('Expected a route JS attribution artifact');
  const route = artifact.routes.find(row => row.route === values.route);
  if (!route)
    throw new Error('Current artifact has no evidence for ' + values.route);
  let comparison;
  if (values.baseline) {
    const baseline = JSON.parse(readFileSync(values.baseline, 'utf8'));
    if (
      baseline.schema !== artifact.schema ||
      baseline.build?.repository !== artifact.build.repository
    )
      throw new Error(
        'Expected a route JS attribution artifact from the same repository'
      );
    const previous = baseline.routes.find(row => row.route === route.route);
    if (!previous)
      throw new Error('Baseline artifact has no evidence for ' + route.route);
    comparison = {
      baseline: baseline.build,
      ...compareRouteJs(route, previous),
    };
  }
  console.log(JSON.stringify({ ...artifact, ...route, comparison }, null, 2));
}
