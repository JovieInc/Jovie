#!/usr/bin/env node
/**
 * Advisory CI gate: agent PRs should carry builder model/family metadata and
 * stay inside the cross-family review contract (JOV-18433). RUN_MODE=report
 * (default in CI) always exits 0; RUN_MODE=enforce fails on missing metadata.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  evaluateAgentPrReview,
  METRIC_LOG_PREFIX,
  missingBuilderMetadata,
  SCHEMA,
} from './lib/agent-pr-review.mjs';

export { METRIC_LOG_PREFIX, SCHEMA };

/** @returns {{ body: string, headRefName: string, authorLogin: string, number?: number } | null} */
export function resolvePrFromEnv() {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (eventPath) {
    try {
      const event = JSON.parse(readFileSync(eventPath, 'utf8'));
      const pr = event.pull_request;
      if (pr) {
        return {
          body: pr.body ?? '',
          headRefName: pr.head?.ref ?? pr.headRef ?? '',
          authorLogin: pr.user?.login ?? '',
          number: pr.number,
        };
      }
    } catch {
      /* fall through */
    }
  }
  const body = process.env.PR_BODY ?? '';
  const headRefName =
    process.env.PR_HEAD_REF ?? process.env.GITHUB_HEAD_REF ?? '';
  if (body || headRefName) {
    return {
      body,
      headRefName,
      authorLogin: process.env.PR_AUTHOR ?? '',
      number: process.env.PR_NUMBER ? Number(process.env.PR_NUMBER) : undefined,
    };
  }
  return null;
}

/** @param {{ ok: boolean, missingBuilderFields: string[], agentPr: boolean }} result */
export function emitMetricLine(result) {
  const payload = {
    schema: METRIC_LOG_PREFIX,
    ok: result.ok,
    agentPr: result.agentPr,
    missingCount: result.missingBuilderFields.length,
  };
  const line = `${METRIC_LOG_PREFIX} ${JSON.stringify(payload)}`;
  console.log(line);
  return line;
}

export function main(options = {}) {
  const pr =
    options.pr ??
    resolvePrFromEnv() ??
    (options.body !== undefined
      ? {
          body: options.body,
          headRefName: options.headRefName ?? '',
          authorLogin: options.authorLogin ?? '',
        }
      : null);
  if (!pr) {
    throw new Error(
      'Need pull_request event (GITHUB_EVENT_PATH) or PR_BODY + PR_HEAD_REF'
    );
  }
  const result = evaluateAgentPrReview(pr);
  const missing = missingBuilderMetadata(pr);
  for (const field of missing) {
    process.stderr.write(
      `agent-pr-review: missing ${field} on agent PR ${pr.headRefName || '(unknown branch)'}\n`
    );
  }
  emitMetricLine({ ...result, missingBuilderFields: missing });
  console.log(JSON.stringify(result, null, 2));
  const mode = (process.env.RUN_MODE ?? 'report').toLowerCase();
  if (mode === 'enforce' && missing.length) process.exitCode = 1;
  return result;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    main();
  } catch (error) {
    const mode = (process.env.RUN_MODE ?? 'report').toLowerCase();
    process.stderr.write(
      String(error instanceof Error ? error.message : error)
    );
    process.exitCode = mode === 'enforce' ? 1 : 0;
  }
}
