/**
 * Golden Path certification carry-forward (JOV-14402).
 *
 * A certification belongs to the release SHA it passed on. It does not decay
 * with time (the 24 h window and JOV-12639's 11 h exact-SHA reuse are gone).
 * For the served release, each step is one of:
 *
 * - current: it already passed on this exact SHA, so nothing runs (the 12 h
 *   clock tick on unchanged code certifies nothing again);
 * - carried: it passed on an earlier release and nothing between that
 *   release and this one touches the step's files, routes or deps, so its
 *   certification carries forward and a carried receipt is posted for this
 *   SHA naming where it came from;
 * - recertify: anything else. The release touches the step, the step never
 *   passed, a failure since then cleared its pass (new evidence, not decay),
 *   the ledger could not be read, or the run was forced.
 *
 * The rule is pure here; scripts/golden-path-cert-reuse.mjs feeds it the
 * ledger and a git diff, and golden-path-step-scope.mjs decides "touches".
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { SURFACE_IDS } from './prod-cert.mjs';
import { surfaceEvidenceProblem } from './prod-cert-evidence.mjs';

export const CARRY_SCHEMA = 'jovie.golden-path-carry/v1';
export const CERTIFIED_SCHEMA = 'jovie.prod-golden-path-certified/v1';
export const WORKFLOW_PATH = '.github/workflows/postdeploy-probes.yml';
const SHA = /^[0-9a-f]{40}$/u;
/** Allowed gap between this clock and the one that stamped a pass (5 minutes). */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

// Entry points whose relative-import closure decides a certification.
export const PRODUCER_ENTRIES = Object.freeze([
  'scripts/prod-cert.mjs',
  'scripts/golden-path-cert-reuse.mjs',
  'scripts/golden-path-served-check.mjs',
  'scripts/invariants/pen-golden-path.mjs',
  'scripts/invariants/pen-still-diff.mjs',
  'scripts/lib/golden-path-cert-reuse.mjs',
]);
// Data and policy files the closure reads rather than imports.
export const PRODUCER_DATA = Object.freeze([
  'docs/pen-stills/golden-path/manifest.json',
  WORKFLOW_PATH,
]);
// The design reference the checker compares production with: the canonical
// Pen workspace (PR #27023) and the approved drafts spliced over it. Every
// file under them counts, deleted ones included, so a design change
// re-certifies every step.
export const PRODUCER_DATA_DIRS = Object.freeze([
  'docs/design-system/pen-workspace/',
  'docs/design-system/pen-accepted/',
]);
const RELATIVE_IMPORT =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]+)['"]/gu;

/**
 * Sorted repo-relative files of the certification producer: the entries, every
 * module they reach by relative import, and the data files. A change to any of
 * them re-certifies every step.
 * @param {string} root
 * @returns {string[]}
 */
export function producerFiles(root) {
  const seen = new Set();
  const visit = (/** @type {string} */ file) => {
    if (seen.has(file) || !existsSync(join(root, file))) return;
    seen.add(file);
    const text = readFileSync(join(root, file), 'utf8');
    for (const match of text.matchAll(RELATIVE_IMPORT)) {
      const next = normalize(
        relative(root, join(root, dirname(file), match[1]))
      );
      if (/\.(?:mjs|js|cjs|json)$/u.test(next) && !next.startsWith('..'))
        visit(next);
    }
  };
  for (const entry of PRODUCER_ENTRIES) visit(entry);
  for (const file of PRODUCER_DATA)
    if (existsSync(join(root, file))) seen.add(file);
  for (const dir of PRODUCER_DATA_DIRS) {
    const abs = join(root, dir);
    if (!existsSync(abs) || !statSync(abs).isDirectory()) continue;
    for (const rel of readdirSync(abs, { recursive: true, encoding: 'utf8' }))
      if (statSync(join(abs, rel)).isFile()) seen.add(`${dir}${rel}`);
  }
  return [...seen].sort();
}

/**
 * True when a changed path belongs to the certification producer: one of
 * `files` (producerScope of this checkout) or anything under a design
 * reference folder, so a file deleted from the design still counts.
 * @param {string} path
 * @param {ReadonlySet<string>} files
 */
export function isProducerPath(path, files) {
  return (
    files.has(path) || PRODUCER_DATA_DIRS.some(dir => path.startsWith(dir))
  );
}

/**
 * @typedef {{ sha: string, endedAt: string, runUrl: string | null }} PassRef
 * @typedef {PassRef & { carriedFrom?: PassRef | null, checks?: any[], deploymentId?: string | null }} LastPassed
 * @typedef {{ servedSha: string | null, surfaces: Record<string, { lastPassed: LastPassed | null }> }} LedgerCertifications
 */

const isIso = (/** @type {unknown} */ value) =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value));

/** @param {any} value @returns {value is PassRef} */
function isPassRef(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    SHA.test(String(value.sha)) &&
    isIso(value.endedAt) &&
    (value.runUrl === null || typeof value.runUrl === 'string')
  );
}

/**
 * Read the ledger GET body (golden-path-evidence route.ts). Anything that is
 * not the current shape returns null, and null re-certifies every step: a
 * build that predates per-surface certifications carries nothing.
 * @param {any} body
 * @returns {LedgerCertifications | null}
 */
export function readLedgerCertifications(body) {
  if (
    typeof body !== 'object' ||
    body === null ||
    body.schema !== CERTIFIED_SCHEMA ||
    body.ledger !== 'present' ||
    typeof body.surfaces !== 'object' ||
    body.surfaces === null
  )
    return null;
  /** @type {LedgerCertifications['surfaces']} */
  const surfaces = {};
  for (const id of SURFACE_IDS) {
    const last = /** @type {LastPassed | null} */ (
      body.surfaces[id]?.lastPassed ?? null
    );
    if (last === null) {
      surfaces[id] = { lastPassed: null };
      continue;
    }
    const from = last.carriedFrom ?? null;
    if (!isPassRef(last) || (from !== null && !isPassRef(from))) return null;
    surfaces[id] = {
      lastPassed: {
        sha: last.sha,
        endedAt: last.endedAt,
        runUrl: last.runUrl,
        carriedFrom: from,
        checks: Array.isArray(last.checks) ? last.checks : [],
        deploymentId: last.deploymentId ?? null,
      },
    };
  }
  return {
    servedSha: SHA.test(String(body.servedSha)) ? body.servedSha : null,
    surfaces,
  };
}

/**
 * The run that actually exercised a step: a carried pass names it in
 * carriedFrom, so a chain of carries always diffs from the real evidence.
 * @param {LastPassed} last
 * @returns {PassRef}
 */
export function exercisedPass(last) {
  const from = last.carriedFrom ?? last;
  return { sha: from.sha, endedAt: from.endedAt, runUrl: from.runUrl };
}

/**
 * The workflow run id in a pass's runUrl, when it is a run of `repository`.
 * @param {string | null} runUrl
 * @param {string} repository owner/name
 * @returns {string | null}
 */
export function runIdOf(runUrl, repository) {
  const match =
    /^https:\/\/github\.com\/([^/]+\/[^/]+)\/actions\/runs\/([1-9]\d*)$/u.exec(
      String(runUrl ?? '')
    );
  if (!match || match[1].toLowerCase() !== repository.toLowerCase())
    return null;
  return match[2];
}

/**
 * @typedef {{ all: boolean, steps: readonly string[], why?: Record<string, string>, reason?: string | null }} Touched
 * @typedef {{ schema: string, servedSha: string, decidedAt: string, current: string[], currentEvidence: Record<string, LastPassed>, carried: { surface: string, from: PassRef, checks: any[] }[], recertify: { surface: string, why: string }[] }} CarryPlan
 */

/**
 * Decide, per step, whether the served release is already certified, carries
 * a certification forward, or re-certifies.
 *
 * A step already certified on the served SHA is re-judged when the checker
 * changed since the run that judged it: `checker` gets that run's pass and
 * says whether the certification producer (code or design reference) changed
 * between that run's checkout and this one. Without `checker` such a step
 * stays current; the CLI always passes one.
 * @param {{
 *   servedSha: string,
 *   ledger: LedgerCertifications | null,
 *   touched: (fromSha: string) => Touched,
 *   checker?: (pass: PassRef) => Touched,
 *   force?: boolean,
 *   nowMs?: number,
 * }} input
 * @returns {CarryPlan}
 */
export function decideCarry({
  servedSha,
  ledger,
  touched,
  checker,
  force = false,
  nowMs = Date.now(),
}) {
  /** @type {CarryPlan} */
  const plan = {
    schema: CARRY_SCHEMA,
    servedSha,
    decidedAt: new Date(nowMs).toISOString(),
    current: [],
    currentEvidence: {},
    carried: [],
    recertify: [],
  };
  const everyStep = (/** @type {string} */ why) => {
    plan.recertify = SURFACE_IDS.map(surface => ({ surface, why }));
    return plan;
  };
  if (!SHA.test(String(servedSha))) return everyStep('no exact served SHA');
  if (force) return everyStep('forced');
  if (!ledger) return everyStep('the certification ledger was not readable');
  /** @type {Map<string, Touched>} */
  const diffs = new Map();
  /** @type {Map<string, Touched>} */
  const judged = new Map();
  const checkerOf = (/** @type {PassRef} */ pass) => {
    const key = pass.runUrl ?? `unknown:${pass.sha}`;
    let verdict = judged.get(key);
    if (!verdict) {
      try {
        verdict = /** @type {(pass: PassRef) => Touched} */ (checker)(pass);
      } catch (error) {
        verdict = {
          all: true,
          steps: SURFACE_IDS,
          reason: `checker of ${pass.runUrl ?? 'an unknown run'} unavailable (${error instanceof Error ? error.message : 'unknown'})`,
        };
      }
      judged.set(key, verdict);
    }
    return verdict;
  };
  for (const surface of SURFACE_IDS) {
    const last = ledger.surfaces[surface]?.lastPassed ?? null;
    if (!last) {
      plan.recertify.push({
        surface,
        why: 'no pass to carry (never passed, or failed since)',
      });
      continue;
    }
    const problem = surfaceEvidenceProblem(last.checks, surface, {
      appSha: last.sha,
      deploymentId: last.deploymentId,
      carriedFrom: last.carriedFrom?.sha,
    });
    if (problem) {
      plan.recertify.push({
        surface,
        why: `the last pass lacks reusable proof: ${problem}`,
      });
      continue;
    }
    // A certification never expires on age (it lasts until the code changes),
    // but a pass dated after now cannot have happened yet: a bad clock or a
    // hand-edited ledger. Do not carry it.
    const endedMs = Date.parse(exercisedPass(last).endedAt);
    if (Number.isNaN(endedMs) || endedMs > nowMs + CLOCK_SKEW_MS) {
      plan.recertify.push({
        surface,
        why: 'the last pass is dated in the future (or has no valid time)',
      });
      continue;
    }
    if (last.sha === servedSha) {
      const verdict = checker ? checkerOf(exercisedPass(last)) : null;
      if (verdict && (verdict.all || verdict.steps.includes(surface)))
        plan.recertify.push({
          surface,
          why:
            verdict.why?.[surface] ??
            verdict.reason ??
            'the checker changed since this step was certified',
        });
      else {
        plan.current.push(surface);
        plan.currentEvidence[surface] = last;
      }
      continue;
    }
    const from = exercisedPass(last);
    let diff = diffs.get(from.sha);
    if (!diff) {
      try {
        diff = touched(from.sha);
      } catch (error) {
        diff = {
          all: true,
          steps: SURFACE_IDS,
          reason: `diff from ${from.sha.slice(0, 8)} unavailable (${error instanceof Error ? error.message : 'unknown'})`,
        };
      }
      diffs.set(from.sha, diff);
    }
    if (diff.all || diff.steps.includes(surface)) {
      plan.recertify.push({
        surface,
        why:
          diff.why?.[surface] ??
          diff.reason ??
          `touched since ${from.sha.slice(0, 8)}`,
      });
      continue;
    }
    plan.carried.push({ surface, from, checks: last.checks ?? [] });
  }
  return plan;
}

/** True when every step already passed on the served SHA. */
export function allCurrent(/** @type {CarryPlan} */ plan) {
  return plan.current.length === SURFACE_IDS.length;
}

/**
 * Check a plan read back from a file or a workflow output before it is used
 * to post receipts. Anything off returns null, and the caller certifies every
 * step instead.
 * @param {any} plan
 * @returns {CarryPlan | null}
 */
export function parseCarryPlan(plan) {
  if (
    typeof plan !== 'object' ||
    plan === null ||
    plan.schema !== CARRY_SCHEMA ||
    !SHA.test(String(plan.servedSha)) ||
    !Array.isArray(plan.current) ||
    !Array.isArray(plan.carried) ||
    !Array.isArray(plan.recertify)
  )
    return null;
  const named = [
    ...plan.current,
    ...plan.carried.map(c => c?.surface),
    ...plan.recertify.map(r => r?.surface),
  ];
  if (
    named.length !== SURFACE_IDS.length ||
    new Set(named).size !== SURFACE_IDS.length ||
    !SURFACE_IDS.every(id => named.includes(id)) ||
    !plan.carried.every(
      c =>
        isPassRef(c.from) &&
        c.from.sha !== plan.servedSha &&
        !surfaceEvidenceProblem(c.checks, c.surface, { appSha: c.from.sha })
    ) ||
    !plan.current.every(surface => {
      const proof = /** @type {LastPassed | undefined} */ (
        plan.currentEvidence?.[surface]
      );
      return (
        isPassRef(proof) &&
        proof.sha === plan.servedSha &&
        !surfaceEvidenceProblem(proof.checks, surface, {
          appSha: proof.sha,
          deploymentId: proof.deploymentId,
          carriedFrom: proof.carriedFrom?.sha,
        })
      );
    })
  )
    return null;
  return plan;
}
