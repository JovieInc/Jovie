#!/usr/bin/env node
// api-budget: github-app-core 120/hr - worst case two GitHub reads per pull_request Company Guards run when pin drift defers
/**
 * On pull_request only: when pin drift fails on main's pin, allow the check to
 * pass if the newest open compounding/ci-pin-* bump PR carries a ci-ref that
 * satisfies drift. Merge groups and main pushes still fail closed until the
 * bump lands.
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGitHubClient } from '../../packages/api-client/github.ts';
import {
  CI_PIN_HEAD_PREFIX,
  isCiPinBumpPr,
  readCiRefFromGuardsYaml,
} from '../lib/ci-pin-bump.mjs';

const EVENT = process.env.GITHUB_EVENT_NAME ?? '';
const PR_NUMBER = Number(
  process.env.GITHUB_EVENT_PULL_REQUEST_NUMBER ?? process.env.PR_NUMBER ?? 0
);

function verifyPinSha(ciRef) {
  const drift = resolve(
    fileURLToPath(
      new URL('../../.company-ci/guards/drift.mjs', import.meta.url)
    )
  );
  const result = spawnSync(process.execPath, [drift], {
    env: { ...process.env, CI_PIN: ciRef },
    encoding: 'utf8',
  });
  return result.status === 0;
}

async function newestInflightCiPin(gh, owner, repo) {
  const data = await gh.graphql(
    `query($owner:String!,$repo:String!){
      repository(owner:$owner,name:$repo){
        pullRequests(states:OPEN,first:30,labels:["compounding"],orderBy:{field:UPDATED_AT,direction:DESC}){
          nodes{ number headRefName headRefOid title }
        }
      }
    }`,
    { owner, repo }
  );
  const nodes = data?.repository?.pullRequests?.nodes ?? [];
  return nodes.find(node =>
    String(node?.headRefName ?? '').startsWith(CI_PIN_HEAD_PREFIX)
  );
}

async function readGuardsYamlAtRef(gh, owner, repo, ref) {
  const encoded = encodeURIComponent('.github/workflows/company-guards.yml');
  const response = await gh.rest(
    'GET',
    `/repos/${owner}/${repo}/contents/${encoded}?ref=${encodeURIComponent(ref)}`
  );
  if (response.status < 200 || response.status >= 300) {
    throw new Error(
      `company-guards.yml lookup failed (HTTP ${response.status})`
    );
  }
  const payload = response.json();
  const text = Buffer.from(String(payload.content ?? ''), 'base64').toString(
    'utf8'
  );
  return readCiRefFromGuardsYaml(text);
}

async function inflightPinSatisfiesDrift(gh, owner, repo) {
  const pr = await newestInflightCiPin(gh, owner, repo);
  if (!pr) return null;
  const ciRef = await readGuardsYamlAtRef(gh, owner, repo, pr.headRefOid);
  if (!ciRef || !verifyPinSha(ciRef)) return null;
  return { number: pr.number, headRefName: pr.headRefName, ciRef };
}

async function main() {
  const driftStatus = Number(process.env.DRIFT_STATUS);
  if (driftStatus === 0) {
    console.log('pin-drift-grace: drift already ok');
    return;
  }
  if (EVENT !== 'pull_request') {
    console.error('pin-drift-grace: refuse grace outside pull_request');
    process.exitCode = 1;
    return;
  }
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    console.error(
      'pin-drift-grace: GITHUB_TOKEN required to find in-flight bump'
    );
    process.exitCode = 1;
    return;
  }
  if (Number.isFinite(PR_NUMBER) && PR_NUMBER > 0) {
    const current = { headRefName: process.env.PR_HEAD_REF ?? '' };
    if (isCiPinBumpPr({ ...current, title: process.env.PR_TITLE ?? '' })) {
      console.error(
        'pin-drift-grace: pin bump PR must pass drift on its own head'
      );
      process.exitCode = 1;
      return;
    }
  }
  const [owner, repo] = String(process.env.GITHUB_REPOSITORY ?? '').split('/');
  if (!owner || !repo) {
    console.error('pin-drift-grace: GITHUB_REPOSITORY is required');
    process.exitCode = 1;
    return;
  }
  try {
    const gh = createGitHubClient({ token });
    const match = await inflightPinSatisfiesDrift(gh, owner, repo);
    if (!match) {
      console.error('pin-drift-grace: no open ci-pin bump satisfies drift');
      process.exitCode = 1;
      return;
    }
    console.log(
      `pin-drift-grace: defer while #${match.number} (${match.headRefName}, ci-ref ${match.ciRef.slice(0, 8)}) is landing`
    );
  } catch (error) {
    console.error(`pin-drift-grace: ${error.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
