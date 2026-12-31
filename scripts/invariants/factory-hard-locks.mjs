/**
 * JOV-INV-053 hard locks and public-repo instruction authors.
 * Split from factory-invariants.mjs to stay inside the size-500 budget.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const INSTRUCTION_ALLOWLIST_PATH =
  'scripts/invariants/instruction-author-allowlist.json';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const INSTRUCTION_TRIGGERS = Object.freeze([
  'issue_comment',
  'pull_request_review_comment',
  'issues',
]);

const ALLOWLIST_MARKERS = Object.freeze([
  'instruction-author-allowlist',
  'isAllowlistedInstructionAuthor',
  'allowlisted_instruction_author',
]);

const HARD_LOCK_EXACT = Object.freeze([
  '.github/CODEOWNERS',
  'scripts/lib/merge-queue-guard.mjs',
  'apps/web/tests/quarantine.json',
  'scripts/propose-flip-quarantine.mjs',
  'apps/web/lib/config/pricing.ts',
  'apps/web/lib/config/plan-prices.ts',
  'apps/web/data/homepageCopy.ts',
  'apps/web/data/homepageV2Copy.ts',
  'apps/web/data/homepageLaunchCopy.ts',
  'apps/web/data/homepageEditorialCopy.ts',
  'apps/web/data/homepageRound2Copy.ts',
  'apps/web/data/homepageSearchCopy.ts',
  'apps/web/data/artistNotificationsCopy.ts',
  'apps/web/data/artistProfileCopy.ts',
  'apps/web/lib/email/gateway/fan-consent.ts',
  INSTRUCTION_ALLOWLIST_PATH,
]);

const HARD_LOCK_PREFIXES = Object.freeze([
  '.github/rulesets/',
  'apps/web/lib/stripe/',
  'apps/web/lib/billing/',
  'apps/web/lib/notifications/',
  'apps/web/lib/email/templates/',
  'apps/web/lib/email/campaigns/fan-',
]);

function read(root, rel) {
  return readFileSync(join(root, rel), 'utf8');
}

export function isHardLockPath(path) {
  if (HARD_LOCK_EXACT.includes(path)) return true;
  return HARD_LOCK_PREFIXES.some(prefix => path.startsWith(prefix));
}

export function isTestPath(path) {
  return (
    /\.(test|spec)\.[cm]?[jt]sx?$/.test(path) ||
    path.includes('/__tests__/') ||
    path.startsWith('apps/web/tests/') ||
    path.startsWith('scripts/tests/')
  );
}

export function isAgentReviewer({ login = '', type = '' } = {}) {
  if (type === 'Bot') return true;
  if (/\[bot\]$/i.test(login)) return true;
  const lower = String(login).toLowerCase();
  return (
    lower.startsWith('cursor') ||
    lower.startsWith('capy') ||
    lower.includes('jovie-') ||
    lower === 'github-actions'
  );
}

export function readInstructionAllowlist(root = ROOT) {
  return JSON.parse(read(root, INSTRUCTION_ALLOWLIST_PATH));
}

/**
 * @param {{ source?: string, login?: string }} [input]
 * @param {{ trustedSources?: string[], githubLogins?: string[] }} [allowlist]
 */
export function isAllowlistedInstructionAuthor(
  { source, login } = {},
  allowlist = readInstructionAllowlist()
) {
  if (allowlist?.trustedSources?.includes(source)) return true;
  return Boolean(login) && allowlist?.githubLogins?.includes(login);
}

function workflowOnBlock(text) {
  const match = text.match(/^on:\n((?:[ \t#].*\n|[ \t]*\n)*)/m);
  return match ? match[1] : '';
}

function workflowHasTrigger(text, name) {
  return new RegExp(`(?:^|\\n)[ \\t]*${name}\\s*:`).test(workflowOnBlock(text));
}

function workflowIsAllowlistGuarded(text) {
  return ALLOWLIST_MARKERS.some(marker => text.includes(marker));
}

export function listUnguardedInstructionWorkflows(root = ROOT) {
  const dir = join(root, '.github/workflows');
  const unguarded = [];
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith('.yml') && !name.endsWith('.yaml')) continue;
    const text = read(root, `.github/workflows/${name}`);
    const instructionTrigger = INSTRUCTION_TRIGGERS.some(trigger =>
      workflowHasTrigger(text, trigger)
    );
    if (!instructionTrigger) continue;
    if (!workflowIsAllowlistGuarded(text)) unguarded.push(name);
  }
  return unguarded;
}

/**
 * @param {{
 *   root?: string,
 *   baseline: { unguardedInstructionWorkflows: readonly string[] },
 *   allowlist?: object,
 *   unguardedInstructionWorkflows?: string[],
 *   laneEventsSource?: string,
 *   instructionAuthorSource?: string,
 *   agentPr?: boolean,
 *   changedPaths?: string[],
 *   deletedPaths?: string[],
 *   existingProtectedPaths?: Set<string>,
 *   reviews?: object[],
 * }} options
 */
export function collectHardLockErrors({
  root = ROOT,
  baseline,
  allowlist,
  unguardedInstructionWorkflows,
  laneEventsSource,
  instructionAuthorSource,
  agentPr,
  changedPaths,
  deletedPaths = [],
  existingProtectedPaths,
  reviews,
}) {
  const errors = [];
  const instructionAllowlist = allowlist ?? readInstructionAllowlist(root);
  const laneEvents =
    laneEventsSource ?? read(root, 'scripts/lanes/pr_events.py');
  const instructionAuthor =
    instructionAuthorSource ??
    read(root, 'scripts/lanes/instruction_author.py');

  if (
    instructionAllowlist?.schema !== 'jovie-instruction-author-allowlist/v1' ||
    !instructionAllowlist.trustedSources?.includes('linear') ||
    !instructionAllowlist.githubLogins?.includes('itstimwhite')
  ) {
    errors.push(
      'untrusted-author: instruction allowlist must keep Linear and itstimwhite'
    );
  }
  if (
    !laneEvents.includes('allowlisted_instruction_author') ||
    !instructionAuthor.includes('instruction-author-allowlist') ||
    !instructionAuthor.includes('JOV-INV-053')
  ) {
    errors.push(
      'untrusted-author: lane relay must refuse GitHub comments from authors outside the allowlist'
    );
  }

  const unguarded =
    unguardedInstructionWorkflows ?? listUnguardedInstructionWorkflows(root);
  const baselineUnguarded = new Set(baseline.unguardedInstructionWorkflows);
  for (const name of unguarded) {
    if (!baselineUnguarded.has(name)) {
      errors.push(
        `untrusted-author: workflow ${name} acts on issue/PR/comment instructions without an author allowlist`
      );
    }
  }

  if (agentPr) {
    for (const path of changedPaths ?? []) {
      if (!isHardLockPath(path)) continue;
      const bootstrapAllowlist =
        path === INSTRUCTION_ALLOWLIST_PATH &&
        existingProtectedPaths &&
        !existingProtectedPaths.has(path);
      if (bootstrapAllowlist) continue;
      errors.push(
        `hard-lock: agent-authored PRs cannot change ${path}; no agent can approve this surface`
      );
    }
    for (const path of deletedPaths ?? []) {
      if (isTestPath(path)) {
        errors.push(
          `hard-lock: agent-authored PRs cannot delete test file ${path}`
        );
      }
    }
  }

  const hardLockTouched = (changedPaths ?? []).some(isHardLockPath);
  if (hardLockTouched && Array.isArray(reviews)) {
    for (const review of reviews) {
      if (String(review?.state).toUpperCase() !== 'APPROVED') continue;
      if (
        isAgentReviewer({
          login: review?.user?.login ?? review?.author?.login ?? '',
          type: review?.user?.type ?? '',
        })
      ) {
        errors.push(
          'hard-lock: an agent APPROVE cannot authorize CODEOWNERS, required checks, quarantine, tests, pricing, locked copy, or messaging'
        );
        break;
      }
    }
  }

  return errors;
}
