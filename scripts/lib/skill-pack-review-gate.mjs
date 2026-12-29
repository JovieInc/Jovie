import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import {
  fetchComparison,
  fetchPullRequest,
  githubPages,
  githubRequest,
  latestOpinionatedReviewsByReviewer,
  MERGE_GROUP_JOB_BUDGET_MS,
  MergeGroupPolicyEvidenceError,
} from './merge-group-member-policy.mjs';

function fail(message) {
  throw new MergeGroupPolicyEvidenceError(message);
}

function requireSha(value, field) {
  if (!/^[0-9a-f]{40}$/.test(value))
    fail(`skill-pack-review-gate: invalid ${field}`);
  return value;
}

export const PACK_MANIFEST = 'scripts/skill-packs/packs.json';
const ASSOCIATIONS = new Set(['COLLABORATOR', 'MEMBER', 'OWNER']);

// Eval evidence can cover pin updates for existing packs. Changes to which
// content is tracked or how it is sourced require independent review.
const PIN_FIELDS = new Set([
  'ref',
  'previousRef',
  'resolvedAt',
  'upstreamVersion',
  'computedHash',
]);
const packDefinition = pack =>
  Object.fromEntries(
    Object.entries(pack).filter(([key]) => !PIN_FIELDS.has(key))
  );

// A second agent may review one thing: the updater moving packs we already
// have to a newer upstream revision. Everything else still needs a person.
const PACK_UPDATER = 'jovie-bot[bot]';
const AGENT_REVIEWER = 'capy-ai[bot]';
const VERSION_UPDATE_FIELDS = new Set(['note', 'scope']);

/** True when the new scope is the old one, or leaves out more of upstream. */
function scopeOnlyNarrows(before = {}, after = {}) {
  const { excludeSections: oldSections = {}, ...oldScope } = before;
  const { excludeSections: newSections = {}, ...newScope } = after;
  return (
    canonicalize(oldScope) === canonicalize(newScope) &&
    Object.entries(oldSections).every(([file, headings]) =>
      headings.every(heading => newSections[file]?.includes(heading))
    )
  );
}

function isVersionUpdate(pack, next) {
  const sourceOf = entry =>
    Object.fromEntries(
      Object.entries(packDefinition(entry)).filter(
        ([key]) => !VERSION_UPDATE_FIELDS.has(key)
      )
    );
  return (
    next.ref !== pack.ref &&
    next.previousRef === pack.ref &&
    canonicalize(sourceOf(pack)) === canonicalize(sourceOf(next)) &&
    scopeOnlyNarrows(pack.scope, next.scope)
  );
}

export function changedSkillPacks(files, manifest, manifestChange = null) {
  const paths = files.flatMap(file =>
    [file.filename, file.previous_filename].filter(Boolean)
  );
  const touches = (file, root) => file === root || file.startsWith(root + '/');
  const packs = manifest.packs.filter(pack =>
    pack.localPaths.some(root => paths.some(file => touches(file, root)))
  );
  const strayVendorFile = paths.some(
    file =>
      file.startsWith('docs/vendor/') &&
      !packs.some(pack => pack.localPaths.some(root => touches(file, root)))
  );
  let requiresReview = strayVendorFile;
  let versionUpdate = false;
  if (paths.includes(PACK_MANIFEST)) {
    const { before, after } = manifestChange ?? {};
    const { packs: oldPacks, ...oldMetadata } = before ?? {};
    const { packs: newPacks, ...newMetadata } = after ?? {};
    if (
      !Array.isArray(oldPacks) ||
      !Array.isArray(newPacks) ||
      oldPacks.length !== newPacks.length ||
      canonicalize(oldMetadata) !== canonicalize(newMetadata)
    ) {
      requiresReview = true;
    } else {
      oldPacks.forEach((pack, index) => {
        const next = newPacks[index];
        if (
          !next ||
          canonicalize(packDefinition(pack)) !==
            canonicalize(packDefinition(next))
        ) {
          requiresReview = true;
        } else if (
          canonicalize(pack) !== canonicalize(next) &&
          !packs.some(changed => changed.name === pack.name)
        ) {
          // A pin with no corresponding content in the diff has no eval target.
          requiresReview = true;
        }
      });
      requiresReview ||= packs.length === 0;
      // Every touched pack moved, and no pack changed without its content.
      const touched = new Set(packs.map(pack => pack.name));
      versionUpdate =
        !strayVendorFile &&
        packs.length > 0 &&
        oldPacks.every((pack, index) =>
          touched.has(pack.name)
            ? isVersionUpdate(pack, newPacks[index] ?? {})
            : canonicalize(pack) === canonicalize(newPacks[index])
        );
    }
  }
  return { packs, requiresReview, versionUpdate };
}

function receipts(body) {
  const rows = [];
  const pattern =
    /^<!-- (skill-pack-review\/v1|skill-pack-agent-review\/v1|jovie-skill-eval-receipt\/v1|jovie-skill-rule-ab-receipt\/v1)\s+(\{[\s\S]*?\})\s*-->[ \t]*$/gm;
  for (const [, kind, json] of (body ?? '').matchAll(pattern)) {
    try {
      const value = JSON.parse(json);
      rows.push({ kind, value });
    } catch {
      // Malformed receipts supply no evidence.
    }
  }
  return rows;
}

function canonicalize(value) {
  return JSON.stringify(value, (_key, entry) =>
    entry && typeof entry === 'object' && !Array.isArray(entry)
      ? Object.fromEntries(
          Object.entries(entry).sort(([a], [b]) => a.localeCompare(b))
        )
      : entry
  );
}

const identity = value =>
  typeof value === 'string' ? value.trim().replace(/^@/, '').toLowerCase() : '';

/**
 * The agent route: the reviewing app's newest review of this exact head must
 * approve every moved pack and name a model other than the one that wrote the
 * change. The app's identity can't be copied into a PR body by its author.
 */
function hasAgentReview({ pr, latestReviews, reviews, changed }) {
  if (!changed.versionUpdate || pr.user?.login !== PACK_UPDATER) return false;
  if (
    [...latestReviews.values()].some(
      review => review.state === 'CHANGES_REQUESTED'
    )
  )
    return false;
  const [newest] = reviews
    .filter(
      review =>
        review.user?.type === 'Bot' &&
        review.user.login === AGENT_REVIEWER &&
        review.commit_id === pr.head.sha
    )
    .sort((a, b) => b.id - a.id);
  if (!['COMMENTED', 'APPROVED'].includes(newest?.state)) return false;
  return receipts(newest.body).some(
    ({ kind, value }) =>
      kind === 'skill-pack-agent-review/v1' &&
      value.head === pr.head.sha &&
      value.verdict === 'approve' &&
      identity(value.reviewer) &&
      identity(value.author) &&
      identity(value.reviewer) !== identity(value.author) &&
      Array.isArray(value.packs) &&
      changed.packs.every(pack => value.packs.includes(pack.name))
  );
}

export function hasSkillPackEvidence({ pr, latestReviews, reviews, changed }) {
  const author = identity(pr.user?.login);
  const head = pr.head?.sha;
  if (!author || !/^[0-9a-f]{40}$/.test(head)) return false;
  const independent = review =>
    review.user?.type === 'User' &&
    identity(review.user.login) &&
    identity(review.user.login) !== author &&
    ASSOCIATIONS.has(review.author_association) &&
    review.commit_id === head;
  if (
    [...latestReviews.values()].some(
      review => independent(review) && review.state === 'APPROVED'
    )
  )
    return true;
  if (hasAgentReview({ pr, latestReviews, reviews, changed })) return true;

  // A PR author can edit its body. Require the same receipt in an
  // independently authored GitHub review so a copied identity can't approve.
  const attested = new Set(
    reviews
      .filter(
        review =>
          independent(review) &&
          review.state === 'COMMENTED' &&
          !['CHANGES_REQUESTED', 'DISMISSED'].includes(
            latestReviews.get(review.user.login)?.state
          )
      )
      .flatMap(review => receipts(review.body))
      .map(({ kind, value }) => kind + canonicalize(value))
  );
  const recorded = receipts(pr.body).filter(
    ({ kind, value }) =>
      value.head === head && attested.has(kind + canonicalize(value))
  );
  if (
    recorded.some(
      ({ kind, value }) =>
        kind === 'skill-pack-review/v1' &&
        value.verdict === 'approve' &&
        identity(value.reviewer) &&
        identity(value.reviewer) !== author
    )
  )
    return true;

  return (
    !changed.requiresReview &&
    changed.packs.length > 0 &&
    changed.packs.every(pack =>
      recorded.some(
        ({ kind, value }) =>
          kind === 'jovie-skill-eval-receipt/v1' &&
          value.verdict === 'earns-its-place' &&
          value.skill === pack.name
      )
    )
  );
}

export async function enforceSkillPackReview({
  pr,
  files,
  manifest,
  manifestChange,
  repository,
  token,
  deadlineMs,
  request,
  log,
}) {
  const changed = changedSkillPacks(files, manifest, manifestChange);
  if (!changed.requiresReview && changed.packs.length === 0) return;
  const reviews = await githubPages(
    `/repos/${repository}/pulls/${pr.number}/reviews`,
    {
      token,
      deadlineMs,
      request,
    }
  );
  if (
    !hasSkillPackEvidence({
      pr,
      reviews,
      latestReviews: latestOpinionatedReviewsByReviewer(reviews),
      changed,
    })
  ) {
    fail(
      `skill-pack-review-gate: PR #${pr.number} needs an independent current-head approval or a head-bound receipt attested in an independent GitHub review`
    );
  }
  log(`skill-pack-review-gate: PR #${pr.number} passed for ${pr.head.sha}`);
}

async function readPackManifest(env) {
  return JSON.parse(await readFile(env.SKILL_PACK_MANIFEST, 'utf8'));
}

export async function runSourceSkillPackReview({
  env = process.env,
  request = githubRequest,
  log = console.log,
} = {}) {
  const event = JSON.parse(await readFile(env.GITHUB_EVENT_PATH, 'utf8'));
  const repository = event.repository.full_name;
  const number = event.pull_request?.number;
  if (
    !/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(repository) ||
    !Number.isSafeInteger(number) ||
    number < 1
  ) {
    fail('skill-pack-review-gate: invalid pull request event');
  }
  const head = requireSha(env.PR_HEAD_SHA, 'PR head');
  const base = requireSha(env.PR_DIFF_BASE, 'PR diff base');
  // Disable rename detection so old and new paths are both evaluated.
  const files = execFileSync(
    'git',
    ['diff', '--no-renames', '--name-only', '-z', base, head],
    {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    }
  )
    .split('\0')
    .filter(Boolean)
    .map(filename => ({ filename }));
  const manifest = await readPackManifest(env);
  const changed = changedSkillPacks(files, manifest);
  if (!changed.requiresReview && changed.packs.length === 0) return;
  const token = env.GH_TOKEN || env.GITHUB_TOKEN;
  const deadlineMs = Date.now() + MERGE_GROUP_JOB_BUDGET_MS;
  const pr = await fetchPullRequest(
    repository,
    number,
    token,
    deadlineMs,
    request
  );
  if (
    pr.number !== number ||
    pr.head?.sha !== head ||
    pr.state !== 'open' ||
    pr.base?.ref !== event.pull_request.base?.ref
  ) {
    fail(
      `skill-pack-review-gate: PR #${number} changed after the workflow was triggered`
    );
  }
  const manifestChange = files.some(file => file.filename === PACK_MANIFEST)
    ? {
        before: readManifestAt(base),
        after: readManifestAt(head),
      }
    : undefined;
  await enforceSkillPackReview({
    pr,
    files,
    manifest,
    manifestChange,
    repository,
    token,
    deadlineMs,
    request,
    log,
  });

  function readManifestAt(sha) {
    try {
      return JSON.parse(
        execFileSync('git', ['show', `${sha}:${PACK_MANIFEST}`], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        })
      );
    } catch {
      // A removed or malformed manifest can only use the review route.
      return null;
    }
  }
}

export async function runQueuedSkillPackReview({
  env,
  baseSha,
  headSha,
  rangeFiles,
  comparison,
  compareFileCap,
  pullRequests,
  repository,
  token,
  deadlineMs,
  request,
  log,
}) {
  const manifest = await readPackManifest(env);
  const files = rangeFiles ?? comparison.files;
  if (
    !Array.isArray(files) ||
    (!rangeFiles && files.length >= compareFileCap)
  ) {
    fail('skill-pack-review-gate: exact merge-group paths unavailable');
  }
  const changed = changedSkillPacks(files, manifest);
  if (changed.requiresReview || changed.packs.length) {
    const exact =
      rangeFiles && rangeFiles !== comparison.files
        ? await fetchComparison(
            repository,
            baseSha,
            headSha,
            token,
            deadlineMs,
            request
          )
        : comparison;
    const [pr] = pullRequests;
    // Establish that the queued pack delta still matches the source PR
    // whose receipt we are about to read. The native queue admits one member.
    const sourceFiles = await githubPages(
      `/repos/${repository}/pulls/${pr.number}/files`,
      { token, deadlineMs, request }
    );
    const packDelta = rows =>
      rows
        .filter(file => {
          const change = changedSkillPacks([file], manifest);
          return change.requiresReview || change.packs.length > 0;
        })
        .map(file => {
          requireSha(file.sha, 'changed pack blob sha');
          return JSON.stringify([
            file.filename,
            file.previous_filename,
            file.status,
            file.sha,
          ]);
        })
        .sort();
    if (
      !Array.isArray(exact.files) ||
      exact.files.length >= compareFileCap ||
      sourceFiles.length !== pr.changed_files ||
      JSON.stringify(packDelta(sourceFiles)) !==
        JSON.stringify(packDelta(exact.files))
    ) {
      fail(
        `skill-pack-review-gate: queued pack changes differ from PR #${pr.number}`
      );
    }
    const manifestChange =
      files.some(file => file.filename === PACK_MANIFEST) &&
      sourceFiles.some(
        file => file.filename === PACK_MANIFEST && file.status !== 'removed'
      )
        ? {
            before: await readManifestAt(baseSha),
            after: await readManifestAt(headSha),
          }
        : undefined;
    await enforceSkillPackReview({
      pr,
      files,
      manifest,
      manifestChange,
      repository,
      token,
      deadlineMs,
      request,
      log,
    });
  }

  async function readManifestAt(sha) {
    const { data } = await request(
      `/repos/${repository}/contents/${PACK_MANIFEST}?ref=${sha}`,
      { token, deadlineMs }
    );
    try {
      return JSON.parse(Buffer.from(data.content, 'base64').toString('utf8'));
    } catch {
      return null;
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runSourceSkillPackReview().catch(error => {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  });
}
