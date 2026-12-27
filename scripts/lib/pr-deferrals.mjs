// api-budget: linear-requests 60/hr - one read and one write per deferred publication or merge
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { linearRequest } from './linear-cooldown.mjs';
import { classifyPrLane, LANE_NAMES } from './pr-lanes.mjs';
import { scrubPrText } from './pr-prose.mjs';
import { keepPublicationDraft } from './pr-publication.mjs';
import { agentSession } from './pr-wip-gate.mjs';

const prefix = 'Jovie deferred publication v1';
const maxAttempts = 3;
const week = 7 * 86400000;

export function retryCap(cap) {
  return ({ files }, repo) => {
    const verdict = cap({ files }, repo);
    if (verdict.mode === 'lane') return verdict;
    return {
      ...verdict,
      allowed: false,
      message: 'deferred publication: live lane unavailable',
    };
  };
}

export function validIntent(r) {
  return (
    r &&
    typeof r.branch === 'string' &&
    /^[a-zA-Z0-9][\w./-]{1,180}$/.test(r.branch) &&
    !/^(main|head)$|^refs\/|^gh-readonly-queue\/|\.\.|\/\/|\/\.|\.lock(?:\/|$)|[./]$/i.test(
      r.branch
    ) &&
    typeof r.sha === 'string' &&
    /^[a-f0-9]{40}$/.test(r.sha) &&
    typeof r.key === 'string' &&
    /^JOV-[1-9]\d*$/.test(r.key) &&
    LANE_NAMES.includes(r.lane) &&
    Number.isSafeInteger(r.time) &&
    Number.isInteger(r.tries) &&
    r.tries >= 0 &&
    r.tries <= maxAttempts &&
    (r.session === null ||
      (typeof r.session === 'string' &&
        agentSession({ AGENT_SESSION_ID: r.session }) === r.session)) &&
    typeof r.title === 'string' &&
    /^[^\s-][^\r\n\0]{1,240}$/.test(r.title) &&
    typeof r.body === 'string' &&
    r.body.length > 0 &&
    !r.body.includes('\0') &&
    Array.isArray(r.labels) &&
    r.labels.every(
      l => typeof l === 'string' && /^[\w][\w .:/-]{0,62}$/.test(l)
    ) &&
    !/<!--\s*(?:agent-session|linear-claim-key):/i.test(r.body) &&
    !keepPublicationDraft(r) &&
    [r.branch, r.title, r.body, ...r.labels].every(
      text => scrubPrText(text) === text
    )
  );
}

export function receipt(r) {
  if (!validIntent(r)) throw new Error('invalid publication intent');
  return `${prefix}: \`${r.key}\` (${r.lane})\n\nBranch: \`${r.branch}\` at \`${r.sha}\`. Deferred ${new Date(r.time).toISOString()}. Attempts: ${r.tries}/${maxAttempts}. Delete this comment to cancel.\n\n\`${Buffer.from(JSON.stringify(r)).toString('base64url')}\``;
}

export async function linear(query, variables) {
  const result = await linearRequest({
    key: process.env.LINEAR_API_KEY,
    query,
    variables,
  });
  if (!result.ok || result.data?.errors?.length || !result.data?.data)
    throw new Error('Linear unavailable');
  return result.data.data;
}

async function save(r) {
  const { issue } = await linear(
    'query DeferredIssue($id:String!){issue(id:$id){id identifier}}',
    { id: r.key }
  );
  if (!issue?.id || issue.identifier !== r.key) return false;
  const { commentCreate } = await linear(
    'mutation Defer($id:String!,$body:String!){commentCreate(input:{issueId:$id,body:$body}){success}}',
    { id: issue.id, body: receipt(r) }
  );
  return commentCreate?.success === true;
}

export function saveDeferral(
  { a, git, subject, wip, record, log },
  write = save
) {
  if (a.hostedDraft || a.base !== 'main') return 75;
  const origin = git(['remote', 'get-url', 'origin']).stdout.trim();
  if (
    !/^(?:https:\/\/(?:github\.com|git\.capy\.ai)\/|git@github\.com:)jovieinc\/jovie(?:\.git)?$/i.test(
      origin
    )
  ) {
    log('DEFER  not recorded: cannot verify Jovie origin');
    return 75;
  }
  return deferPublication(
    {
      branch: git(['branch', '--show-current']).stdout.trim(),
      sha: a.expectedHead ?? git(['rev-parse', 'HEAD']).stdout.trim(),
      key: wip.claim.linearKey,
      subject,
      record,
      log,
    },
    write
  );
}

export async function deferPublication(
  { branch, sha, key, subject, record, log },
  write = save
) {
  const session = agentSession();
  const r = {
    branch,
    sha,
    key,
    lane: classifyPrLane(subject.files).lane,
    time: Date.now(),
    tries: 0,
    session,
    title: subject.title,
    body: subject.body
      .replace(`<!-- linear-claim-key: ${key} -->`, '')
      .replace(`<!-- agent-session: ${session} -->`, ''),
    labels: subject.labels,
  };
  record({
    cmd: 'deferred-publication',
    branch,
    sha,
    key,
    lane: r.lane,
    time: r.time,
  });
  let saved = false;
  try {
    if (validIntent(r)) {
      if (process.env.LINEAR_API_KEY || write !== save) saved = await write(r);
      else
        saved =
          spawnSync(
            'doppler',
            [
              'run',
              '--project',
              'jovie-web',
              '--config',
              'dev',
              '--',
              process.execPath,
              fileURLToPath(import.meta.url),
            ],
            { input: JSON.stringify(r), timeout: 40000 }
          ).status === 0;
    }
  } catch {
    saved = false;
  }
  log(
    saved
      ? `DEFER  recorded on ${key} for retry after a merge`
      : 'DEFER  not recorded in Linear; no automatic retry. Check the issue key, publication inputs and Linear access.'
  );
  return 75;
}

export async function pending(request = linear) {
  const { viewer, comments } = await request(
    `query DeferredBranches($prefix:String!){
    viewer{id}
    comments(first:50,filter:{body:{startsWith:$prefix},createdAt:{gt:"-P7D"}}){
      pageInfo{hasNextPage}
      nodes{id body createdAt user{id} issue{identifier state{type} labels(first:50){pageInfo{hasNextPage} nodes{name}}}}
    }
  }`,
    { prefix }
  );
  if (
    !viewer?.id ||
    !Array.isArray(comments?.nodes) ||
    comments.pageInfo?.hasNextPage !== false
  )
    throw new Error('incomplete deferral inventory');
  return { actor: viewer.id, rows: comments.nodes };
}

export function decode(row, actor, now) {
  if (!actor || row.user?.id !== actor) return 'foreign author';
  try {
    const encoded = row.body.match(/`([\w-]+)`\s*$/)?.[1];
    const r = JSON.parse(Buffer.from(encoded, 'base64url').toString());
    if (
      !validIntent(r) ||
      row.issue?.identifier !== r.key ||
      !row.id ||
      receipt(r) !== row.body.trim()
    )
      return 'invalid record';
    const created = Date.parse(row.createdAt);
    if (
      !Number.isFinite(created) ||
      Math.abs(created - r.time) > 3600000 ||
      now < r.time ||
      now - r.time > week
    )
      return 'expired';
    if (r.tries >= maxAttempts) return 'attempt limit';
    if (!['started', 'unstarted'].includes(row.issue.state?.type))
      return 'inactive issue';
    const labels = row.issue.labels;
    if (
      labels?.pageInfo?.hasNextPage !== false ||
      !Array.isArray(labels.nodes) ||
      labels.nodes.some(
        l => !l?.name || /hold|blocked|park|do-not-ready/i.test(l.name)
      )
    )
      return 'issue hold';
    return r;
  } catch {
    return 'unreadable record';
  }
}

export async function reserve(id, r) {
  const { commentUpdate } = await linear(
    'mutation Attempt($id:String!,$body:String!){commentUpdate(id:$id,input:{body:$body}){success}}',
    { id, body: receipt({ ...r, tries: r.tries + 1 }) }
  );
  return commentUpdate?.success === true;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = (await save(JSON.parse(readFileSync(0, 'utf8')))) ? 0 : 1;
}
