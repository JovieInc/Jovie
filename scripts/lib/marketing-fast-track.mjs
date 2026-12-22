/**
 * Marketing fast-track lane (Tim 2026-12-19: design is the number one
 * go-to-market blocker on the marketing side; homepage and marketing parts
 * "should ship through its own CI lane. It should not be waiting behind
 * everything else" and "can we start shipping those parts without holding
 * them?").
 *
 * A PR is in the lane when every file it changes sits on a marketing surface
 * (the design gate's gated prefixes, the homepage components and their tests
 * and fixtures). The Marketing PR Lane workflow writes the
 * `marketing-fast-track` label from the PR's file list, and removes it when a
 * push adds any file outside those surfaces. Merge Queue Green Enroll
 * (compounding-queue-jump.mjs) admits a labeled PR with `jump: true`, behind
 * security jumps only. No check is skipped or weakened: the merge group still
 * runs every required check, and production deploys from main, so a landed
 * marketing PR is live without waiting for the rest of the queue.
 */

export const MARKETING_FAST_TRACK_LABEL = 'marketing-fast-track';

/**
 * Marketing-only surfaces. The first four are the design gate's
 * GATED_PATH_PREFIXES (scripts/lanes/design_gate.py); keep them in step.
 */
export const MARKETING_PATH_PREFIXES = Object.freeze([
  'apps/web/app/(marketing)/',
  'apps/web/app/(home)/',
  'apps/web/components/marketing/',
  'apps/web/data/marketing/',
  'apps/web/components/homepage/',
  'apps/web/tests/components/marketing/',
  'apps/web/tests/fixtures/marketing/',
  'apps/web/tests/unit/marketing/',
  'docs/marketing/',
]);

/** Above this many changed files the PR is not classified as marketing-only. */
export const MAX_MARKETING_FILES = 300;

function labelList(pr) {
  const nodes = pr?.labels?.nodes ?? pr?.labels ?? [];
  return nodes.map(item =>
    String(typeof item === 'string' ? item : (item?.name ?? '')).toLowerCase()
  );
}

export function isMarketingPath(path) {
  const text = String(path ?? '');
  if (!text || text.includes('..')) return false;
  return MARKETING_PATH_PREFIXES.some(prefix => text.startsWith(prefix));
}

/**
 * @param {Array<{ filename: string; previous_filename?: string } | string>} files
 * @returns {{ marketingOnly: boolean; reason: string; outside: string[] }}
 */
export function classifyMarketingFiles(files) {
  const list = files ?? [];
  if (list.length === 0) {
    return { marketingOnly: false, reason: 'no-files', outside: [] };
  }
  if (list.length > MAX_MARKETING_FILES) {
    return { marketingOnly: false, reason: 'too-many-files', outside: [] };
  }
  const outside = [];
  for (const file of list) {
    const paths =
      typeof file === 'string'
        ? [file]
        : [file?.filename, file?.previous_filename].filter(Boolean);
    if (paths.length === 0) {
      outside.push('(unnamed)');
      continue;
    }
    for (const path of paths) {
      if (!isMarketingPath(path)) outside.push(path);
    }
  }
  return outside.length === 0
    ? { marketingOnly: true, reason: 'marketing-only', outside }
    : { marketingOnly: false, reason: 'touches-non-marketing', outside };
}

export function isMarketingJumpPr(pr) {
  return labelList(pr).includes(MARKETING_FAST_TRACK_LABEL);
}

/**
 * @param {object} pr
 * @param {{ marketingOnly: boolean }} classification
 */
export function planMarketingLabelChange(pr, classification) {
  const has = isMarketingJumpPr(pr);
  if (classification.marketingOnly && !has) {
    return { add: [MARKETING_FAST_TRACK_LABEL], remove: [] };
  }
  if (!classification.marketingOnly && has) {
    return { add: [], remove: [MARKETING_FAST_TRACK_LABEL] };
  }
  return { add: [], remove: [] };
}
