/**
 * Shadow record of which model family built a pull request, bound to the
 * exact head SHA. Report only. Never guesses.
 *
 * Evidence the PR author can type does not count: PR body, commit message,
 * and a git author such as "Cursor Agent" (a tool, not a model family).
 * A family is known only when a trusted runtime check run, written by an
 * allowlisted GitHub App and bound to this head SHA, names the model.
 * No such app is allowlisted today, so live PRs record unknown.
 */
import { modelFamily } from './agent-pr-review.mjs';

export const BUILDER_FAMILY_RECORD_SCHEMA = 'builder-family-record/v1';

/**
 * GitHub App slugs whose check runs may name the builder model.
 * Empty until a runtime publishes a check the PR author cannot forge.
 * @type {readonly string[]}
 */
export const TRUSTED_BUILDER_RUNTIME_APPS = Object.freeze([]);

const TOOL_GIT_AUTHORS = Object.freeze([
  'cursor agent',
  'cursoragent',
  'claude',
  'codex',
  'capy',
  'dependabot[bot]',
  'jovie-bot[bot]',
]);

const SHA40 = /^[0-9a-f]{40}$/i;
const RUNTIME_MODEL_RE =
  /(?:^|\n)\s*(?:Builder-model|builderModel|model)\s*[:=]\s*([^\n]+)/i;

/**
 * @param {string} name
 * @param {string} email
 */
export function gitAuthorNamesATool(name = '', email = '') {
  const n = String(name ?? '')
    .trim()
    .toLowerCase();
  const e = String(email ?? '')
    .trim()
    .toLowerCase();
  if (TOOL_GIT_AUTHORS.includes(n)) return true;
  if (e === 'cursoragent@cursor.com') return true;
  return false;
}

/**
 * @param {{
 *   headSha: string,
 *   gitAuthorName?: string,
 *   gitAuthorEmail?: string,
 *   gitHubAuthorLogin?: string,
 *   prBody?: string,
 *   commitMessage?: string,
 *   checkRuns?: Array<{
 *     name?: string,
 *     head_sha?: string,
 *     app?: { slug?: string },
 *     output?: { title?: string, summary?: string, text?: string },
 *   }>,
 * }} input
 */
export function recordBuilderFamily(input) {
  const headSha = String(input?.headSha ?? '').toLowerCase();
  const ignored = [];
  if (String(input?.prBody ?? '').trim()) {
    ignored.push({
      source: 'pr-body',
      reason: 'PR body text is author-typed and does not count alone',
    });
  }
  if (String(input?.commitMessage ?? '').trim()) {
    ignored.push({
      source: 'commit-message',
      reason: 'commit messages are author-typed and do not count alone',
    });
  }
  const gitName = String(input?.gitAuthorName ?? '');
  const gitEmail = String(input?.gitAuthorEmail ?? '');
  if (gitName || gitEmail) {
    ignored.push({
      source: 'git-author',
      value: gitName || gitEmail,
      reason: gitAuthorNamesATool(gitName, gitEmail)
        ? 'git author names a tool, not a model family'
        : 'git author is not a model-family proof',
    });
  }
  if (input?.gitHubAuthorLogin) {
    ignored.push({
      source: 'github-commit-author',
      value: String(input.gitHubAuthorLogin),
      reason: 'GitHub commit author login names an account, not a model family',
    });
  }

  if (!SHA40.test(headSha)) {
    return unknownRecord(headSha, 'missing-head-sha', ignored, {
      needed:
        'Bind the record to the pull request head SHA from GitHub, not from author text.',
    });
  }

  const trusted = [];
  for (const run of input?.checkRuns ?? []) {
    const app = String(run?.app?.slug ?? '');
    const runHead = String(run?.head_sha ?? '').toLowerCase();
    if (!TRUSTED_BUILDER_RUNTIME_APPS.includes(app)) continue;
    if (runHead !== headSha) continue;
    const blob = [run?.output?.title, run?.output?.summary, run?.output?.text]
      .filter(Boolean)
      .join('\n');
    const named = blob.match(RUNTIME_MODEL_RE)?.[1]?.trim() ?? '';
    const family = named ? modelFamily(named) : '';
    if (!named || !family) {
      ignored.push({
        source: 'trusted-runtime-check',
        app,
        reason: 'trusted runtime check on this head named no model',
      });
      continue;
    }
    trusted.push({ app, model: named, family, checkName: run?.name ?? '' });
  }

  if (trusted.length === 1) {
    return {
      schema: BUILDER_FAMILY_RECORD_SCHEMA,
      headSha,
      family: trusted[0].family,
      status: 'known',
      reason: `trusted runtime check from ${trusted[0].app} named ${trusted[0].model}`,
      source: 'trusted-runtime-check',
      model: trusted[0].model,
      ignored,
      needed: null,
    };
  }
  if (trusted.length > 1) {
    const families = [...new Set(trusted.map(row => row.family))];
    if (families.length === 1) {
      return {
        schema: BUILDER_FAMILY_RECORD_SCHEMA,
        headSha,
        family: families[0],
        status: 'known',
        reason: `trusted runtime checks agreed on ${families[0]}`,
        source: 'trusted-runtime-check',
        model: trusted.map(row => row.model).join(', '),
        ignored,
        needed: null,
      };
    }
    return unknownRecord(headSha, 'trusted-runtime-checks-disagree', ignored, {
      needed: 'Trusted runtime checks on this head must name one model family.',
    });
  }

  const tool = gitAuthorNamesATool(gitName, gitEmail);
  return unknownRecord(
    headSha,
    tool
      ? 'git-author-names-tool-not-family'
      : 'no-unforgeable-builder-family-evidence',
    ignored,
    {
      needed: tool
        ? 'The builder runtime must publish a check run, from an allowlisted GitHub App, bound to this head SHA, that names the model. Git author Cursor Agent is a tool. PR body and commit message do not count.'
        : 'A trusted runtime check run bound to this head SHA must name the builder model. Author-typed body, commit message, and git author do not count.',
    }
  );
}

function unknownRecord(headSha, reason, ignored, extra) {
  return {
    schema: BUILDER_FAMILY_RECORD_SCHEMA,
    headSha: headSha || '',
    family: 'unknown',
    status: 'unknown',
    reason,
    source: 'none',
    model: null,
    ignored,
    needed: extra.needed,
  };
}
