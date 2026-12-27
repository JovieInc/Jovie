#!/usr/bin/env node
/**
 * Auto-ready authorization is author-owned proof, not a branch prefix.
 *
 * A draft may be promoted when the PR body carries a complete
 * `jovie-writer-pr-proof/v1` receipt for the exact current head and PR
 * author. Bot/FX provenance remains useful diagnostic context, but branch
 * names and trusted automation authors never manufacture missing proof.
 *
 * The one other way in is ship-on-green by default. A draft opened by a
 * trusted writer (Tim's account, which every agent writer pushes as, a
 * Jovie App bot, or Capy's App) is treated as "ship this when green" with no receipt and no
 * marker, so a draft opened through the REST API ships like one opened by
 * `pnpm pr:open`. `<!-- jovie-auto-ready: on-green -->` still says the same
 * thing explicitly. The writer opts out with `<!-- jovie-auto-ready: park -->`
 * in the body, which wins over any opt-in or receipt. The default replaces
 * only the receipt. The caller still requires same-repo main base, exact head,
 * PR Ready + required checks SUCCESS and mergeable CLEAN, and holds, parks
 * (a draft converted back after its last push) and controlled-proof markers
 * still win. An untrusted author still needs a complete receipt. Tim, Nov 11
 * 2026: "all prs must merge automatically on green."
 */

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  CONTROLLED_PROOF_LABELS,
  extractLatestWriterProofReceipt,
  validateWriterProofReceipt,
  WRITER_PROMOTION_HOLD_LABELS,
} from './writer-owned-pr-promotion.mjs';

export const TRUSTED_BOT_AUTHORS = Object.freeze([
  'jovie-bot[bot]',
  'jovie-ci-lane[bot]',
  'jovie-symphony-lane[bot]',
  'jovie-agents-lane[bot]',
]);
export const FX_WRITER_NAME = 'jovie-fx[bot]';
export const FX_WRITER_EMAIL = 'jovie-fx[bot]@users.noreply.github.com';
export const FX_APP_LOGINS = Object.freeze([
  'jovie-bot[bot]',
  'jovie-ci-lane[bot]',
  'jovie-symphony-lane[bot]',
  'jovie-agents-lane[bot]',
]);
export const FX_SOURCE_HEAD_TRAILER = 'FX-Source-Head';
export const TRUSTED_FX_WORKFLOW_PATH =
  '.github/workflows/rolling-ci-dispatch.yml';
export const TRUSTED_FX_WORKFLOW_NAME = 'Rolling CI Dispatch';

// The writer's explicit opt-out from ship-on-green: the draft stays a draft
// however green it gets, until its park receipt ends (./park-receipt.mjs).
export const PARK_MARKER = 'jovie-auto-ready: park';
const PARK_RE = /<!--\s*jovie-auto-ready:\s*park\s*-->/i;

export function hasParkMarker(body) {
  return PARK_RE.test(String(body ?? ''));
}

export const ON_GREEN_MARKER = 'jovie-auto-ready: on-green';
// Capy's GitHub App. Capy's built-in rule forbids it from merging or enabling
// auto-merge itself, so its drafts reach main only through this green-source
// path, behind the same required checks, holds and park marker as every
// other trusted writer. Tim, Dec 14 2026: "Open the PR".
export const CAPY_PR_AUTHOR = 'capy-ai[bot]';
export const ON_GREEN_WRITERS = Object.freeze([
  'itstimwhite',
  ...TRUSTED_BOT_AUTHORS,
  CAPY_PR_AUTHOR,
]);
const ON_GREEN_RE = /<!--\s*jovie-auto-ready:\s*on-green\s*-->/i;

/**
 * The writer's ship intent on a PR body (`pnpm pr:open`). A new PR opts in by
 * default, so green ships without anyone marking it ready; a refreshed body
 * keeps the opt-in or park it already had; `--on-green` opts in (dropping a
 * park); `--park` writes the park marker, the only way to keep a draft parked,
 * since an unmarked writer draft ships on green by default.
 * @param {string} body
 * @param {{ cmd?: string, number?: string, park?: boolean, onGreen?: boolean }} [opts]
 * @param {string} [prior]
 */
export function shipIntent(body, { cmd, number, park, onGreen } = {}, prior) {
  const strip = re => new RegExp(`\\n*${re.source}\\n*`, 'gi');
  const bare = String(body ?? '')
    .replace(strip(ON_GREEN_RE), '\n')
    .replace(strip(PARK_RE), '\n')
    .trimEnd();
  const parked = `${bare}\n\n<!-- ${PARK_MARKER} -->\n`;
  // --park, or a park marker the writer put in the body itself, keeps it parked
  // unless --on-green explicitly replaces it.
  if (park || (hasParkMarker(body) && !onGreen)) return parked;
  const fresh = cmd === 'open' || (cmd === 'draft' && !number);
  if (!fresh && !onGreen) {
    if (hasParkMarker(prior)) return parked;
    if (!ON_GREEN_RE.test(String(prior ?? ''))) return body;
  }
  return `${bare}\n\n<!-- ${ON_GREEN_MARKER} -->\n`;
}

export function hasOnGreenOptIn(input = {}) {
  const author = String(input.authorLogin ?? input.writerLogin ?? '').trim();
  // Ship on green is the default for a trusted writer; only park opts out.
  return (
    ON_GREEN_WRITERS.includes(author) &&
    !hasParkMarker(input.body ?? input.prBody)
  );
}

export function hasExplicitOnGreen(body) {
  return ON_GREEN_RE.test(String(body ?? ''));
}

const SHA_RE = /^[0-9a-f]{40}$/;
const TRAILER_RE = /^FX-Source-Head:\s*([0-9a-f]{40})\s*$/im;
// JOV-13139: labels that pin a draft the undraft controllers must never ready:
// a designated outside review is pending (`needs-outside-review`) or the PR
// must not be readied at all (`do-not-ready`). No machine releaser — a person
// removes the label when the hold ends.
export const UNDRAFT_HOLD_LABELS = Object.freeze([
  'needs-outside-review',
  'do-not-ready',
]);
export const AUTO_READY_HOLD_LABELS = Object.freeze([
  ...WRITER_PROMOTION_HOLD_LABELS,
  ...UNDRAFT_HOLD_LABELS,
]);
const CONTROLLED_PROOF_TITLE_RE =
  /[\[(](?:canary|controlled-proof|deliberate-red)[\])]/i;
const CONTROLLED_PROOF_BRANCH_RE =
  /(^|\/)(?:canary|controlled-proof|deliberate-red)(\/|$)/i;

function exactSha(value) {
  return typeof value === 'string' && SHA_RE.test(value.toLowerCase())
    ? value.toLowerCase()
    : '';
}

function labelName(label) {
  if (typeof label === 'string') return label;
  if (label && typeof label === 'object' && typeof label.name === 'string') {
    return label.name;
  }
  return '';
}

function normalizeLogin(login) {
  return typeof login === 'string' ? login.trim().toLowerCase() : '';
}

function labelsOf(labels) {
  return (labels ?? []).map(labelName).filter(Boolean);
}

export function isTrustedBotAuthor(login) {
  const normalized = normalizeLogin(login);
  return TRUSTED_BOT_AUTHORS.some(
    author => author.toLowerCase() === normalized
  );
}

export function hasAutoReadyHold(labels = []) {
  const holds = new Set(
    AUTO_READY_HOLD_LABELS.map(label => label.toLowerCase())
  );
  return labelsOf(labels).some(label => holds.has(label.toLowerCase()));
}

export function autoReadyHoldRegex() {
  const escaped = AUTO_READY_HOLD_LABELS.map(name =>
    name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  );
  return `^(${escaped.join('|')})$`;
}

export function hasControlledProofMarker(input = {}) {
  const labels = labelsOf(input.labels).map(label => label.toLowerCase());
  if (labels.some(label => CONTROLLED_PROOF_LABELS.includes(label))) {
    return true;
  }
  const branch = typeof input.branch === 'string' ? input.branch : '';
  const title = typeof input.title === 'string' ? input.title : '';
  return (
    CONTROLLED_PROOF_BRANCH_RE.test(branch) ||
    CONTROLLED_PROOF_TITLE_RE.test(title)
  );
}

export function parseFxSourceHeadTrailer(message) {
  if (typeof message !== 'string' || message.length === 0) return '';
  const matches = [...message.matchAll(new RegExp(TRAILER_RE, 'gim'))];
  if (matches.length !== 1) return '';
  return exactSha(matches[0][1]);
}

function loginIsTrustedApp(login) {
  const normalized = normalizeLogin(login);
  return FX_APP_LOGINS.some(app => app.toLowerCase() === normalized);
}

export function classifyFxRunProvenance(run, parentSha) {
  const parent = exactSha(parentSha);
  if (!run || typeof run !== 'object' || !parent) {
    return { ok: false, reason: 'fx-run-missing' };
  }
  const path = String(run.workflowPath ?? run.path ?? '');
  const name = String(run.workflowName ?? run.name ?? '');
  const conclusion = String(run.conclusion ?? '');
  const event = String(run.event ?? '');
  const headSha = exactSha(run.headSha ?? run.head_sha ?? '');
  const pathOk =
    path === TRUSTED_FX_WORKFLOW_PATH ||
    path.endsWith('rolling-ci-dispatch.yml');
  const nameOk = name === TRUSTED_FX_WORKFLOW_NAME || name.length === 0;
  if (!pathOk || !nameOk) {
    return { ok: false, reason: 'fx-run-untrusted-workflow' };
  }
  if (conclusion !== 'success') {
    return { ok: false, reason: 'fx-run-not-successful' };
  }
  if (event && event !== 'workflow_run') {
    return { ok: false, reason: 'fx-run-untrusted-event' };
  }
  if (headSha !== parent) {
    return { ok: false, reason: 'fx-run-head-mismatch' };
  }
  return { ok: true, reason: 'trusted-fx-run' };
}

export function classifyFxChildCommit(input = {}) {
  const commit = input.commit;
  const headSha = exactSha(input.headSha ?? commit?.sha ?? '');
  if (!commit || typeof commit !== 'object' || !headSha) {
    return { eligible: false, reason: 'commit-provenance-required' };
  }
  const commitSha = exactSha(commit.sha ?? '');
  if (!commitSha || commitSha !== headSha) {
    return { eligible: false, reason: 'moved-head' };
  }
  const parents = Array.isArray(commit.parentShas)
    ? commit.parentShas.map(exactSha).filter(Boolean)
    : exactSha(commit.parentSha)
      ? [exactSha(commit.parentSha)]
      : [];
  if (parents.length !== 1) {
    return { eligible: false, reason: 'ambiguous-provenance' };
  }
  const trailer = parseFxSourceHeadTrailer(commit.message ?? '');
  if (!trailer) {
    return { eligible: false, reason: 'human-authored-unrepaired' };
  }
  if (trailer !== parents[0]) {
    return { eligible: false, reason: 'fx-parent-mismatch' };
  }
  const authorName = String(commit.authorName ?? '').trim();
  const authorEmail = String(commit.authorEmail ?? '')
    .trim()
    .toLowerCase();
  if (authorName !== FX_WRITER_NAME || authorEmail !== FX_WRITER_EMAIL) {
    return { eligible: false, reason: 'fx-writer-identity-mismatch' };
  }
  const verified = commit.verified === true;
  const appLogin =
    loginIsTrustedApp(commit.authorLogin) ||
    loginIsTrustedApp(commit.committerLogin);
  if (!verified && !appLogin) {
    return { eligible: false, reason: 'fx-app-provenance-missing' };
  }
  const run = classifyFxRunProvenance(input.fxRun, trailer);
  if (!run.ok) {
    return { eligible: false, reason: run.reason };
  }
  return { eligible: true, reason: 'trusted-fx-child' };
}

export function classifyAutoReadyPromotion(input = {}) {
  if (hasControlledProofMarker(input)) {
    return { eligible: false, reason: 'controlled-proof' };
  }
  if (hasAutoReadyHold(input.labels)) {
    return { eligible: false, reason: 'held' };
  }
  const body = input.body ?? input.prBody ?? '';
  if (hasParkMarker(body)) {
    return { eligible: false, reason: 'writer-parked' };
  }
  const proof = validateWriterProofReceipt(
    input.writerProofReceipt ?? extractLatestWriterProofReceipt(body),
    {
      expectedHeadSha: input.headSha,
      writerLogin: input.writerLogin ?? input.authorLogin,
      prNumber: input.prNumber,
    }
  );
  if (proof.ok) return { eligible: true, reason: 'writer-proof-complete' };
  // Only the green-source path may ship on green: it has already proven the
  // head green and CLEAN. The writer-proof path readies drafts with pending
  // checks, so it never may.
  if (input.greenSource === true && hasOnGreenOptIn(input)) {
    return {
      eligible: true,
      reason: hasExplicitOnGreen(body)
        ? 'writer-on-green-opt-in'
        : 'writer-on-green-default',
    };
  }
  return { eligible: false, reason: `writer-proof-${proof.reason}` };
}

function readStdin() {
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function main(argv) {
  const cmd = argv[2] ?? 'classify';
  if (cmd === 'hold-re') {
    process.stdout.write(`${autoReadyHoldRegex()}\n`);
    return 0;
  }
  if (cmd === 'trailer') {
    process.stdout.write(`${parseFxSourceHeadTrailer(readStdin())}\n`);
    return 0;
  }
  if (cmd === 'classify') {
    const raw = readStdin().trim();
    if (!raw) {
      process.stdout.write(
        `${JSON.stringify({ eligible: false, reason: 'malformed-input' })}\n`
      );
      return 0;
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      process.stdout.write(
        `${JSON.stringify({ eligible: false, reason: 'malformed-input' })}\n`
      );
      return 0;
    }
    process.stdout.write(
      `${JSON.stringify(classifyAutoReadyPromotion(parsed))}\n`
    );
    return 0;
  }
  console.error('Usage: auto-ready-provenance.mjs <classify|hold-re|trailer>');
  return 2;
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  process.exitCode = main(process.argv);
}
