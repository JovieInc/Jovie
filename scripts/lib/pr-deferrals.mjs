// api-budget: linear-requests 60/hr - one read and one write per deferred publication or merge
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hasExplicitOnGreen, hasParkMarker } from './auto-ready-provenance.mjs';
import { linearRequest } from './linear-cooldown.mjs';
import { classifyPrLane, LANE_NAMES } from './pr-lanes.mjs';
import { scrubPrText } from './pr-prose.mjs';
import { keepPublicationDraft, publishHead } from './pr-publication.mjs';
import { agentSession } from './pr-wip-gate.mjs';

const prefix = 'Jovie deferred publication v1';
const maxAttempts = 3;
const week = 7 * 86400000;

function validHold(r) {
  return r.parked === undefined
    ? !hasParkMarker(r.body)
    : r.parked === true && hasParkMarker(r.body) && !hasExplicitOnGreen(r.body);
}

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
    validHold(r) &&
    !keepPublicationDraft({ ...r, body: '' }) &&
    [r.branch, r.title, r.body, ...r.labels].every(
      text => scrubPrText(text) === text
    )
  );
}

export function receipt(r) {
  if (!validIntent(r)) throw new Error('invalid publication intent');
  const hold = r.parked ? ' Parked draft only.' : '';
  return `${prefix}: \`${r.key}\` (${r.lane})${hold}\n\nBranch: \`${r.branch}\` at \`${r.sha}\`. Deferred ${new Date(r.time).toISOString()}. Attempts: ${r.tries}/${maxAttempts}. Delete this comment to cancel.\n\n\`${Buffer.from(JSON.stringify(r)).toString('base64url')}\``;
}

const failures = new Map([
  [41, 'Linear rate limit reached. Wait for the cooldown before resubmitting.'],
  [
    42,
    'Linear could not verify the issue. Confirm --linear-key and issue access.',
  ],
  [
    43,
    'Receipt expired or out of attempts. Review the branch before submitting a new head.',
  ],
  [
    44,
    'Existing receipt is held or damaged. Review it on the issue before resubmitting.',
  ],
  [
    45,
    'Linear did not confirm the write. Inspect the issue before resubmitting.',
  ],
  [
    46,
    'Linear request failed. Restore connectivity and verify the issue before resubmitting.',
  ],
]);

class RecordingError extends Error {
  constructor(code) {
    super(failures.get(code));
    this.code = code;
  }
}

export async function linear(query, variables) {
  const result = await linearRequest({
    key: process.env.LINEAR_API_KEY,
    query,
    variables,
  });
  if (!result.ok || result.data?.errors?.length || !result.data?.data)
    throw new RecordingError(result.reason === 'linear_rate_limited' ? 41 : 46);
  return result.data.data;
}

export async function save(r, request = linear) {
  const { viewer, issue } = await request(
    `query DeferredIssue($id:String!,$branch:String!){
      viewer{id}
      issue(id:$id){id identifier comments(first:50,filter:{body:{contains:$branch}}){
        pageInfo{hasNextPage} nodes{id user{id} body}
      }}
    }`,
    { id: r.key, branch: `Branch: \`${r.branch}\`` }
  );
  if (
    !viewer?.id ||
    !issue?.id ||
    issue.identifier !== r.key ||
    issue.comments?.pageInfo?.hasNextPage !== false
  )
    throw new RecordingError(42);
  for (const row of issue.comments.nodes) {
    if (row.user?.id !== viewer.id || !row.body.startsWith(prefix)) continue;
    const prior = parseReceipt(row.body);
    if (prior.branch !== r.branch || prior.key !== r.key) continue;
    if (prior.parked && !r.parked) throw new RecordingError(44);
    if (prior.sha === r.sha) {
      r = { ...r, time: prior.time, tries: prior.tries };
      if (r.tries >= maxAttempts || Date.now() - r.time > week)
        throw new RecordingError(43);
    }
    return update(row.id, r, request);
  }
  const { commentCreate } = await request(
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
  const sha = a.expectedHead ?? git(['rev-parse', 'HEAD']).stdout.trim();
  let published;
  try {
    published = publishHead(git, { noPush: true, expectedHead: sha });
  } catch {
    log(
      'DEFER  not recorded: the remote branch is missing, unreadable or at a different SHA'
    );
    return 75;
  }
  return deferPublication(
    {
      branch: published.branch,
      sha,
      key: wip.claim.linearKey,
      subject: { ...subject, parked: a.park },
      record,
      log,
    },
    write
  );
}

export async function deferPublication(
  { branch, sha, key, subject, record, log },
  write = save,
  {
    env = process.env,
    run = (cmd, args, options) => spawnSync(cmd, args, options).status,
  } = {}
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
    ...(subject.parked || hasParkMarker(subject.body) ? { parked: true } : {}),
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
  let reason = failures.get(45);
  try {
    if (!key) reason = 'Missing issue key. Pass --linear-key JOV-N.';
    else if (!validHold(r))
      reason =
        'Park hold disagrees with the body. Restore the park marker and resubmit with --park.';
    else if (keepPublicationDraft({ ...r, body: '' }))
      reason =
        'Controlled proof or label hold. Ask the hold owner to review the branch.';
    else if (!validIntent(r))
      reason =
        'Invalid publication metadata. Validate branch, title, labels and body with pr:open check.';
    else {
      if (env.LINEAR_API_KEY || write !== save) saved = await write(r);
      else if (env.DOPPLER_TOKEN) {
        const status = run(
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
        );
        saved = status === 0;
        reason =
          failures.get(status) ??
          'Doppler helper failed. Verify the provisioned dev configuration.';
      } else
        reason =
          'No Linear credentials provisioned. Use the configured Jovie dev environment.';
    }
  } catch (error) {
    reason = error instanceof RecordingError ? error.message : failures.get(46);
  }
  log(
    saved
      ? `DEFER  recorded on ${key} for retry after a merge`
      : `DEFER  not recorded in Linear; no automatic retry. ${reason}`
  );
  return 75;
}

export async function pending(request = linear) {
  const rows = [];
  let actor,
    after = null;
  do {
    const { viewer, comments } = await request(
      `query DeferredBranches($prefix:String!,$after:String){
    viewer{id}
    comments(first:25,after:$after,filter:{body:{startsWith:$prefix},updatedAt:{gt:"-P7D"}}){
      pageInfo{hasNextPage endCursor}
      nodes{id body createdAt updatedAt user{id} issue{identifier state{type} labels(first:12){pageInfo{hasNextPage} nodes{name}}}}
    }
  }`,
      { prefix, after }
    );
    if (
      !viewer?.id ||
      !Array.isArray(comments?.nodes) ||
      typeof comments.pageInfo?.hasNextPage !== 'boolean' ||
      (actor && actor !== viewer.id)
    )
      throw new Error('incomplete deferral inventory');
    actor = viewer.id;
    rows.push(...comments.nodes);
    if (!comments.pageInfo.hasNextPage) break;
    if (
      !comments.pageInfo.endCursor ||
      comments.pageInfo.endCursor === after ||
      rows.length >= 500
    )
      throw new Error('incomplete deferral inventory');
    after = comments.pageInfo.endCursor;
  } while (after);
  return { actor, rows };
}

function parseReceipt(body) {
  try {
    const encoded = body.match(/`([\w-]+)`\s*$/)?.[1];
    const r = JSON.parse(Buffer.from(encoded, 'base64url').toString());
    if (receipt(r) === body.trim()) return r;
  } catch {
    throw new RecordingError(44);
  }
  throw new RecordingError(44);
}

export function decode(row, actor, now) {
  if (!actor || row.user?.id !== actor) return 'foreign author';
  try {
    const r = parseReceipt(row.body);
    if (row.issue?.identifier !== r.key || !row.id) return 'invalid record';
    const updated = Date.parse(row.updatedAt ?? row.createdAt);
    if (
      !Number.isFinite(updated) ||
      r.time > updated + 3600000 ||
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
    return 'unreadable record or inconsistent park hold';
  }
}

export function reserve(id, r) {
  return update(id, { ...r, tries: r.tries + 1 }, linear);
}

async function update(id, r, request) {
  const { commentUpdate } = await request(
    'mutation Attempt($id:String!,$body:String!){commentUpdate(id:$id,input:{body:$body}){success}}',
    { id, body: receipt(r) }
  );
  return commentUpdate?.success === true;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    process.exitCode = (await save(JSON.parse(readFileSync(0, 'utf8'))))
      ? 0
      : 45;
  } catch (error) {
    process.exitCode = error instanceof RecordingError ? error.code : 46;
  }
}
