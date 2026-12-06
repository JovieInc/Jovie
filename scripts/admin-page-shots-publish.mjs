#!/usr/bin/env node
/**
 * Put admin page screenshots on a private Linear issue for founder review.
 *
 *   node scripts/admin-page-shots-publish.mjs --dir <shots dir> --run-id <run>
 *
 * `admin-page-shots.yml` captures admin-only pages as the time-boxed admin
 * fixture. Those pictures show unpublished pages, and this repository is
 * public, so they never go to an Actions artifact, the step summary or the
 * repo. This script uploads each PNG to Linear (private to the workspace),
 * then refuses to call the run good unless every uploaded picture is
 * unreadable without a Linear sign-in. One issue per page path, updated in
 * place on each run. Any failed upload, issue write or leak check exits 1.
 * Only the issue identifier is printed.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { linearRequest } from './lib/linear-cooldown.mjs';
import { JOVIE_TEAM_ID } from './lib/linear-issue-intake.mjs';

export const TITLE_PREFIX = 'Admin page shots: ';

/**
 * @typedef {{ok: false, reason: string, detail?: string}} Failure
 * @typedef {{apiKey?: string, fetchImpl: typeof fetch, env: NodeJS.ProcessEnv}} Context
 */

/** @param {{ok: boolean}} result */
const failed = result => !result.ok;

/**
 * @param {Context} ctx
 * @param {string} op
 * @param {string} query
 * @param {Record<string, unknown>} variables
 */
async function graphql(ctx, op, query, variables) {
  const result = await linearRequest({
    key: ctx.apiKey,
    query,
    variables,
    fetchImpl: ctx.fetchImpl,
    env: ctx.env,
  });
  if (!result.ok)
    return {
      ok: false,
      reason: `${op}_${result.status ?? result.reason ?? 'failed'}`,
    };
  if (Array.isArray(result.data?.errors) && result.data.errors.length > 0)
    return {
      ok: false,
      reason: `${op}_graphql_error`,
      detail: String(result.data.errors[0]?.message ?? '').slice(0, 200),
    };
  return { ok: true, data: result.data?.data ?? null };
}

/**
 * The privacy eval: a picture is private only when a request with no
 * credentials cannot read it. Any 2xx, or a redirect we cannot see past,
 * counts as a leak; so does a transport failure, because "could not check"
 * is not "private".
 * @param {string} assetUrl
 * @param {typeof fetch} fetchImpl
 * @returns {Promise<{ok: true} | Failure>}
 */
export async function assertNotPubliclyReadable(assetUrl, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(assetUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {},
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    return { ok: false, reason: 'leak_check_transport' };
  }
  const status = Number(response?.status ?? 0);
  if (status === 401 || status === 403 || status === 404) return { ok: true };
  return { ok: false, reason: `leak_check_public_${status}` };
}

/**
 * @param {Context} ctx
 * @param {{name: string, bytes: Buffer}} file
 * @returns {Promise<{ok: true, assetUrl: string} | Failure>}
 */
export async function uploadPng(ctx, { name, bytes }) {
  const signed = await graphql(
    ctx,
    'shots_upload_sign',
    `mutation AdminPageShotUpload($contentType: String!, $filename: String!, $size: Int!) {
      fileUpload(contentType: $contentType, filename: $filename, size: $size) {
        success
        uploadFile { uploadUrl assetUrl headers { key value } }
      }
    }`,
    { contentType: 'image/png', filename: name, size: bytes.length }
  );
  if (failed(signed)) return /** @type {Failure} */ (signed);
  const file = signed.data?.fileUpload?.uploadFile;
  if (
    !signed.data?.fileUpload?.success ||
    !/^https:\/\//u.test(String(file?.uploadUrl ?? '')) ||
    !/^https:\/\//u.test(String(file?.assetUrl ?? ''))
  )
    return { ok: false, reason: 'shots_upload_sign_unsuccessful' };
  /** @type {Record<string, string>} */
  const headers = { 'Content-Type': 'image/png', 'Cache-Control': 'private' };
  for (const header of file.headers ?? [])
    if (header?.key) headers[header.key] = String(header.value ?? '');
  let response;
  try {
    response = await ctx.fetchImpl(file.uploadUrl, {
      method: 'PUT',
      headers,
      body: /** @type {BodyInit} */ (/** @type {unknown} */ (bytes)),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    return { ok: false, reason: 'shots_upload_put_transport' };
  }
  const status = Number(response?.status ?? 0);
  if (status === 0 || status >= 400)
    return { ok: false, reason: `shots_upload_put_${status}` };
  return { ok: true, assetUrl: file.assetUrl };
}

/**
 * @param {string} path
 * @param {Array<{size: string, assetUrl: string}>} shots
 * @param {string} runUrl
 */
export function issueDescription(path, shots, runUrl) {
  return [
    `Read-only screenshots of \`${path}\` as the time-boxed admin test account.`,
    '',
    ...shots.map(
      shot => `**${shot.size}**\n\n![${shot.size}](${shot.assetUrl})\n`
    ),
    `Captured by ${runUrl}. Private to this workspace; the run checks each picture is unreadable without sign-in.`,
  ].join('\n');
}

/**
 * @param {Context} ctx
 * @param {{path: string, description: string}} page
 */
async function upsertIssue(ctx, { path, description }) {
  const title = `${TITLE_PREFIX}${path}`.slice(0, 250);
  const found = await graphql(
    ctx,
    'shots_issue_find',
    `query AdminPageShotIssue($teamId: ID!, $title: String!) {
      issues(filter: { team: { id: { eq: $teamId } }, title: { eq: $title } }, first: 5) {
        nodes { id identifier }
      }
    }`,
    { teamId: JOVIE_TEAM_ID, title }
  );
  if (failed(found)) return found;
  const existing = found.data?.issues?.nodes?.[0];
  if (existing?.id) {
    const updated = await graphql(
      ctx,
      'shots_issue_update',
      `mutation AdminPageShotUpdate($id: String!, $input: IssueUpdateInput!) {
        issueUpdate(id: $id, input: $input) { success }
      }`,
      { id: existing.id, input: { description } }
    );
    if (failed(updated)) return updated;
    if (!updated.data?.issueUpdate?.success)
      return { ok: false, reason: 'shots_issue_update_unsuccessful' };
    return { ok: true, identifier: existing.identifier ?? null };
  }
  const created = await graphql(
    ctx,
    'shots_issue_create',
    `mutation AdminPageShotCreate($input: IssueCreateInput!) {
      issueCreate(input: $input) { success issue { identifier } }
    }`,
    { input: { teamId: JOVIE_TEAM_ID, title, description } }
  );
  if (failed(created)) return created;
  if (!created.data?.issueCreate?.success)
    return { ok: false, reason: 'shots_issue_create_unsuccessful' };
  return {
    ok: true,
    identifier: created.data.issueCreate.issue?.identifier ?? null,
  };
}

/**
 * @typedef {{ok: boolean, reason?: string, detail?: string, pages: Array<{path: string, identifier: string | null, count: number}>}} PublishResult
 * @param {{dir: string, runUrl: string, apiKey?: string, fetchImpl?: typeof fetch, env?: NodeJS.ProcessEnv}} options
 * @returns {Promise<PublishResult>}
 */
export async function publishShots({
  dir,
  runUrl,
  apiKey = process.env.LINEAR_API_KEY,
  fetchImpl = globalThis.fetch,
  env = process.env,
}) {
  const ctx = { apiKey, fetchImpl, env };
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  } catch {
    return { ok: false, reason: 'manifest_missing', pages: [] };
  }
  const shots = Array.isArray(manifest?.shots) ? manifest.shots : [];
  const pngs = new Set(readdirSync(dir).filter(name => name.endsWith('.png')));
  if (shots.length === 0 || shots.some(shot => !pngs.has(shot.file)))
    return { ok: false, reason: 'manifest_shots_missing', pages: [] };

  /** @type {Map<string, Array<{size: string, assetUrl: string}>>} */
  const byPath = new Map();
  for (const shot of shots) {
    const uploaded = await uploadPng(ctx, {
      name: shot.file,
      bytes: readFileSync(join(dir, shot.file)),
    });
    if (failed(uploaded)) return { ...uploaded, pages: [] };
    const privateCheck = await assertNotPubliclyReadable(
      /** @type {{assetUrl: string}} */ (uploaded).assetUrl,
      fetchImpl
    );
    if (failed(privateCheck)) return { ...privateCheck, pages: [] };
    const list = byPath.get(shot.path) ?? [];
    list.push({
      size: shot.size,
      assetUrl: /** @type {{assetUrl: string}} */ (uploaded).assetUrl,
    });
    byPath.set(shot.path, list);
  }

  const pages = [];
  for (const [path, list] of byPath) {
    const issue = await upsertIssue(ctx, {
      path,
      description: issueDescription(path, list, runUrl),
    });
    if (failed(issue)) return { ...issue, pages };
    pages.push({ path, identifier: issue.identifier, count: list.length });
  }
  return { ok: true, pages };
}

async function main() {
  const { values } = parseArgs({
    options: { dir: { type: 'string' }, 'run-id': { type: 'string' } },
  });
  if (!values.dir || !values['run-id'])
    throw new Error(
      'usage: admin-page-shots-publish.mjs --dir <dir> --run-id <id>'
    );
  const repo = process.env.GITHUB_REPOSITORY ?? 'JovieInc/Jovie';
  const result = await publishShots({
    dir: resolve(values.dir),
    runUrl: `https://github.com/${repo}/actions/runs/${values['run-id']}`,
  });
  for (const page of result.pages)
    console.log(
      `admin-page-shots: ${page.count} shots on ${page.identifier ?? 'issue'}`
    );
  if (!result.ok) {
    console.log(
      `admin-page-shots: FAILED ${result.reason}${result.detail ? ` (${result.detail})` : ''}`
    );
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
